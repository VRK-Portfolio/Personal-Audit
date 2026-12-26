import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, FindOperator } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { Workspace } from '../workspace/entities/workspace.entity.js';
import { WorkspaceMember } from '../workspace/entities/workspace-member.entity.js';
import { BudgetRule } from '../workspace/enum/workspace.enum.js';
import { ownerAccess } from '../workspace/workspace-access.js';
import { FinanceCategory, FinanceEntry, RecurringAllotment, RecurringApplication, RecurringTemplate, TravelTrip } from './finance.entity.js';
import { FinanceService } from './finance.service.js';
import { UserEntity } from '../users/entity/users.entity.js';
import { FinanceController } from './finance.controller.js';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';

describe('Finance categories and recurring snapshots', () => {
    const ownerId = randomUUID();
    const memberId = randomUUID();
    const workspaceId = randomUUID();
    const otherCategoryId = randomUUID();
    const expense = { name: 'Groceries', kind: 'expense' as const, amount: 100, budgetGroup: 'needs' as const, date: '2026-12-05' };
    type Row = Record<string, unknown>;
    let records: Map<unknown, Row[]>;
    let manager: EntityManager;
    let service: FinanceService;
    let deleteRecord: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        records = new Map([
            [Workspace, [{ id: workspaceId, ownerId, budgetRule: BudgetRule.RULE_50_20_20_10, cycleStartDate: 5 }]],
            [FinanceCategory, [{ id: otherCategoryId, workspaceId, name: 'Other', kind: 'expense' }]],
        ]);
        const matches = (row: Row, where: Row = {}) => Object.entries(where).every(([key, value]) => {
            if (value instanceof FindOperator) {
                if (value.type === 'in') return value.value.includes(row[key]);
                if (value.type === 'lessThanOrEqual') return String(row[key]) <= String(value.value);
            }
            return row[key] === value;
        });
        const find = (entity: unknown, where?: Row) => (records.get(entity) ?? []).filter(row => matches(row, where)).map(row => {
            const category = (records.get(FinanceCategory) ?? []).find(item => item.id === row.categoryId);
            return { ...row, ...(entity === FinanceEntry || entity === RecurringTemplate || entity === RecurringAllotment ? { category: category ?? null } : {}) };
        });
        deleteRecord = vi.fn(async (entity, where) => {
            const rows = records.get(entity) ?? [];
            const kept = rows.filter(row => !matches(row, where));
            records.set(entity, kept);
            return { affected: rows.length - kept.length };
        });
        manager = {
            find: vi.fn(async (entity, options) => find(entity, options?.where)),
            findOne: vi.fn(async (entity, options) => find(entity, options.where)[0] ?? null),
            findOneBy: vi.fn(async (entity, where) => find(entity, where)[0] ?? null),
            create: vi.fn((entity, data) => Object.assign(new entity(), entity === RecurringTemplate ? { isActive: true } : {}, data)),
            merge: vi.fn((_entity, row, data) => Object.assign(row, data)),
            save: vi.fn(async (entity, row) => {
                row.id ??= randomUUID();
                const rows = records.get(entity) ?? [];
                const index = rows.findIndex(item => item.id === row.id);
                const stored = { ...row };
                delete stored.category;
                if (index < 0) rows.push(stored);
                else rows[index] = stored;
                records.set(entity, rows);
                return row;
            }),
            delete: deleteRecord,
            update: vi.fn(async (entity, where, data) => {
                for (const row of records.get(entity) ?? []) {
                    if (matches(row, where)) Object.assign(row, data);
                }
                return { affected: 1 };
            }),
        } as unknown as EntityManager;
        service = new FinanceService({
            manager,
            transaction: async (...args: unknown[]) => (args.at(-1) as (manager: EntityManager) => Promise<unknown>)(manager),
        } as unknown as DataSource);
    });

    const membership = (views: string[], actions: string[] = []) => {
        const permissions = ownerAccess().permissions;
        for (const [module, modulePermissions] of Object.entries(permissions)) {
            for (const action of Object.keys(modulePermissions)) {
                Reflect.set(modulePermissions, action, views.includes(module) && (action === 'view' || actions.includes(action)));
            }
        }
        records.set(WorkspaceMember, [{ workspaceId, userId: memberId, permissions }]);
    };

    it.each(['income', 'expense', 'savings'] as const)('requires a category for %s allotments without changing ordinary entries', async kind => {
        const fields = { ...expense, kind, budgetGroup: kind === 'savings' ? 'savings' as const : 'needs' as const };
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Required', kind });
        for (const categoryId of [undefined, null, '']) {
            await expect(service.createTemplate(workspaceId, ownerId, { ...fields, categoryId })).rejects.toThrow('category for this allotment');
            await expect(service.createTemplate(workspaceId, ownerId, { ...fields, categoryAllocations: [{ categoryId: categoryId ?? null, amount: 100 }] }))
                .rejects.toThrow('category for this allotment');
        }
        await expect(service.createEntry(workspaceId, ownerId, fields)).resolves.toMatchObject({ categoryId: null });
        const template = await service.createTemplate(workspaceId, ownerId, { ...fields, categoryId: category.id });
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { categoryId: null })).rejects.toThrow('category for this allotment');
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { notes: 'Valid edit' })).resolves.toMatchObject({ categoryId: category.id });
        const split = await service.createTemplate(workspaceId, ownerId, { ...fields, categoryAllocations: [{ categoryId: category.id, amount: 100 }] });
        await expect(service.updateTemplate(workspaceId, ownerId, split.id, { categoryAllocations: [] })).rejects.toThrow('category for this allotment');
        await service.createAllotments(workspaceId, ownerId, '2026-12-05');
        await expect(service.updateActual(workspaceId, ownerId, split.id, { cycleStart: '2026-12-05', actualAmount: 0,
            categoryAllocations: [{ categoryId: null, allottedAmount: 100, actualAmount: 0 }] })).rejects.toThrow('category for every allotment');
        await service.deleteCategory(workspaceId, ownerId, category.id);
        expect((await service.recurring(workspaceId, ownerId)).templates).toHaveLength(2);
        expect(await service.allotments(workspaceId, ownerId, '2026-12-05')).toHaveLength(2);
        await expect(service.createAllotments(workspaceId, ownerId, '2027-01-05')).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.generate(workspaceId, ownerId, '2027-01-05')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('returns visible HTTP validation errors for missing allotment categories and required entry fields', async () => {
        const module = await Test.createTestingModule({
            controllers: [FinanceController], providers: [{ provide: FinanceService, useValue: service }],
        }).overrideGuard(JwtGaurd).useValue({
            canActivate(context: ExecutionContext) {
                context.switchToHttp().getRequest<{ userId: string }>().userId = ownerId;
                return true;
            },
        }).compile();
        const app = module.createNestApplication();
        app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
        await app.init();
        try {
            const base = `/workspace/${workspaceId}/finance`;
            for (const kind of ['income', 'expense', 'savings'] as const) {
                const input = { name: 'Allotment', kind, amount: 10, budgetGroup: kind === 'savings' ? 'savings' : 'needs' };
                const missing = await request(app.getHttpServer()).post(`${base}/recurring`).send(input).expect(400);
                expect(missing.body.message).toContain('Create a category first');
                const split = await request(app.getHttpServer()).post(`${base}/recurring`)
                    .send({ ...input, categoryAllocations: [{ categoryId: null, amount: 10 }] }).expect(400);
                expect(split.body.message).toContain('category for this allotment');
            }
            const missingFields = await request(app.getHttpServer()).post(`${base}/entries`).send({ kind: 'income' }).expect(400);
            expect(missingFields.body.message).toEqual(expect.arrayContaining([
                expect.stringContaining('name'), expect.stringContaining('amount'), expect.stringContaining('date'),
            ]));
            await request(app.getHttpServer()).post(`${base}/entries`).send(expense).expect(201);
            expect(records.get(RecurringTemplate) ?? []).toHaveLength(0);
        } finally { await app.close(); }
    });

    it('allows expense readers to list USER travelers and trips without member management access', async () => {
        membership(['expense']);
        records.set(UserEntity, [
            { id: ownerId, fullName: 'Owner', email: 'owner@example.test', password: 'hidden' },
            { id: memberId, fullName: 'Member', email: 'member@example.test' },
            { id: randomUUID(), fullName: 'Outsider' },
        ]);
        const trip = await service.createTrip(workspaceId, ownerId, { name: ' Vacation ', destination: ' Goa ' });
        expect(await service.travelers(workspaceId, memberId)).toEqual([
            { id: ownerId, name: 'Owner', email: 'owner@example.test' },
            { id: memberId, name: 'Member', email: 'member@example.test' },
        ]);
        expect(await service.trips(workspaceId, memberId)).toEqual([{
            ...trip, name: 'Vacation', destination: 'Goa', startDate: null, endDate: null, budget: null,
        }]);
        expect(await service.trip(workspaceId, memberId, trip.id)).toEqual(trip);
        await expect(service.createTrip(workspaceId, memberId, { name: 'No', destination: 'No' })).rejects.toBeInstanceOf(ForbiddenException);
        await expect(service.updateTrip(workspaceId, memberId, trip.id, { name: 'No' })).rejects.toBeInstanceOf(ForbiddenException);
        await expect(service.deleteTrip(workspaceId, memberId, trip.id)).rejects.toBeInstanceOf(ForbiddenException);
        membership(['income']);
        await expect(service.travelers(workspaceId, memberId)).rejects.toBeInstanceOf(ForbiddenException);
        await expect(service.trips(workspaceId, memberId)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('validates trip date ranges against preserved dates and supports clearing optional fields', async () => {
        const trip = await service.createTrip(workspaceId, ownerId, {
            name: 'Trip', destination: 'Goa', startDate: '2026-12-01', endDate: '2026-12-05', budget: 0,
        });
        await expect(service.updateTrip(workspaceId, ownerId, trip.id, { startDate: '2026-12-06' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateTrip(workspaceId, ownerId, trip.id, { destination: 'Delhi' })).resolves.toMatchObject({
            name: 'Trip', destination: 'Delhi', startDate: '2026-12-01', budget: 0,
        });
        await expect(service.updateTrip(workspaceId, ownerId, trip.id, { startDate: null, endDate: null, budget: null }))
            .resolves.toMatchObject({ startDate: null, endDate: null, budget: null });
        await expect(service.createTrip(workspaceId, ownerId, { name: 'Trip', destination: 'Goa', budget: 1.001 })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.trip(workspaceId, ownerId, randomUUID())).rejects.toBeInstanceOf(NotFoundException);
        records.set(TravelTrip, [{ ...trip, workspaceId: randomUUID() }]);
        await expect(service.updateTrip(workspaceId, ownerId, trip.id, { name: 'No' })).rejects.toBeInstanceOf(NotFoundException);
        await expect(service.deleteTrip(workspaceId, ownerId, trip.id)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('preserves travel metadata on legacy edits, validates changed totals, and detaches without double accounting', async () => {
        membership(['expense'], ['add', 'edit', 'delete']);
        const trip = await service.createTrip(workspaceId, memberId, { name: 'Trip', destination: 'Goa' });
        const travelSplit = { paidByUserId: ownerId, shares: [{ userId: ownerId, amount: 60.15 }, { userId: memberId, amount: 39.85 }] };
        const entry = await service.createEntry(workspaceId, memberId, { ...expense, tripId: trip.id, travelSplit });
        await expect(service.updateEntry(workspaceId, memberId, entry.id, { notes: 'Updated' }))
            .resolves.toMatchObject({ tripId: trip.id, travelSplit, amount: 100 });
        await expect(service.updateEntry(workspaceId, memberId, entry.id, { amount: 101 })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateEntry(workspaceId, memberId, entry.id, { kind: 'income' })).rejects.toBeInstanceOf(ForbiddenException);
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { kind: 'income' })).rejects.toBeInstanceOf(BadRequestException);
        expect(await service.entries(workspaceId, memberId)).toEqual([expect.objectContaining({ travelSplit, tripId: trip.id, amount: 100 })]);
        expect(await service.balance(workspaceId, ownerId, expense.date, expense.date)).toMatchObject({ expenses: 100, closingBalance: -100 });
        await service.deleteTrip(workspaceId, memberId, trip.id);
        expect(await service.entries(workspaceId, memberId)).toEqual([expect.objectContaining({ tripId: null, travelSplit: null, amount: 100 })]);
        expect(await service.balance(workspaceId, ownerId, expense.date, expense.date)).toMatchObject({ expenses: 100 });
        const second = await service.createTrip(workspaceId, ownerId, { name: 'Second', destination: 'Delhi' });
        await service.updateEntry(workspaceId, ownerId, entry.id, { tripId: second.id, travelSplit });
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { tripId: null })).resolves.toMatchObject({ tripId: null, travelSplit: null });
        await service.updateEntry(workspaceId, ownerId, entry.id, { tripId: second.id, travelSplit });
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { travelSplit: null })).resolves.toMatchObject({ tripId: second.id, travelSplit: null });
    });

    it('rejects invalid splits, cross-workspace trips and users, non-expenses, and recurring actual tagging', async () => {
        membership(['expense']);
        const trip = await service.createTrip(workspaceId, ownerId, { name: 'Trip', destination: 'Goa' });
        const foreignTrip = randomUUID();
        records.get(TravelTrip)!.push({ id: foreignTrip, workspaceId: randomUUID() });
        const valid = { paidByUserId: ownerId, shares: [{ userId: ownerId, amount: 100 }] };
        for (const travelSplit of [
            { ...valid, paidByUserId: randomUUID() },
            { ...valid, shares: [{ userId: randomUUID(), amount: 100 }] },
            { ...valid, shares: [{ userId: ownerId, amount: 50 }, { userId: ownerId, amount: 50 }] },
            { ...valid, shares: [{ userId: ownerId, amount: 99.99 }] },
            { ...valid, shares: [{ userId: ownerId, amount: 100.001 }] },
            { ...valid, shares: [{ userId: ownerId, amount: -1 }, { userId: memberId, amount: 101 }] },
            { ...valid, shares: [] },
        ]) {
            await expect(service.createEntry(workspaceId, ownerId, { ...expense, tripId: trip.id, travelSplit })).rejects.toBeInstanceOf(BadRequestException);
        }
        await expect(service.createEntry(workspaceId, ownerId, { ...expense, travelSplit: valid })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.createEntry(workspaceId, ownerId, { ...expense, tripId: foreignTrip })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.createEntry(workspaceId, ownerId, { ...expense, tripId: trip.id, kind: 'income' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.createEntry(workspaceId, ownerId, { ...expense, tripId: trip.id, travelSplit: {
            paidByUserId: memberId, shares: [{ userId: ownerId, amount: 100 }, { userId: memberId, amount: 0 }],
        } })).resolves.toMatchObject({ amount: 100 });
        const entry = await service.createEntry(workspaceId, ownerId, expense);
        Object.assign(records.get(FinanceEntry)!.find(row => row.id === entry.id)!, { recurringTemplateId: randomUUID() });
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { tripId: trip.id })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { notes: 'Legacy edit' })).resolves.toMatchObject({ notes: 'Legacy edit' });
    });

    it('retains historical splits on unrelated edits after a participant leaves, but validates travel changes', async () => {
        membership(['expense']);
        const trip = await service.createTrip(workspaceId, ownerId, { name: 'Trip', destination: 'Goa' });
        const travelSplit = { paidByUserId: memberId, shares: [{ userId: ownerId, amount: 50 }, { userId: memberId, amount: 50 }] };
        const entry = await service.createEntry(workspaceId, ownerId, { ...expense, tripId: trip.id, travelSplit });
        records.set(WorkspaceMember, []);
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { ...expense, notes: 'Historical' }))
            .resolves.toMatchObject({ travelSplit, tripId: trip.id, notes: 'Historical' });
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { ...expense, notes: 'Full payload', tripId: trip.id, travelSplit }))
            .resolves.toMatchObject({ travelSplit, tripId: trip.id, notes: 'Full payload' });
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { amount: 101 })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { travelSplit: {
            ...travelSplit, shares: [{ userId: ownerId, amount: 60 }, { userId: memberId, amount: 40 }],
        } })).rejects.toBeInstanceOf(BadRequestException);
        const second = await service.createTrip(workspaceId, ownerId, { name: 'Second', destination: 'Delhi' });
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { tripId: second.id })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { travelSplit: null, amount: 101 }))
            .resolves.toMatchObject({ travelSplit: null, tripId: trip.id, amount: 101 });
    });

    it('validates split cents, unique categories, tenant/kind, and explicit partial defaults', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Member', kind: 'expense' });
        const allocations = [{ categoryId: category.id, amount: 60.15 }, { categoryId: otherCategoryId, amount: 39.85 }];
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, categoryAllocations: allocations });
        expect(template.categoryAllocations).toEqual([expect.objectContaining({ categoryName: 'Member' }), expect.objectContaining({ categoryName: 'Other' })]);
        for (const categoryAllocations of [
            [{ categoryId: null, amount: 100.001 }],
            [{ categoryId: null, amount: 50 }, { categoryId: null, amount: 50 }],
            [{ categoryId: null, amount: 0 }, { categoryId: category.id, amount: 100 }],
            [{ categoryId: randomUUID(), amount: 100 }],
        ]) {
            await expect(service.createTemplate(workspaceId, ownerId, { ...expense, categoryAllocations })).rejects.toBeInstanceOf(BadRequestException);
        }
        const foreign = randomUUID();
        records.get(FinanceCategory)!.push({ id: foreign, workspaceId: randomUUID(), kind: 'expense', name: 'Foreign' });
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { categoryAllocations: [{ categoryId: foreign, amount: 100 }] })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { kind: 'income' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { amount: 101 })).resolves.toMatchObject({ amount: 100 });
        for (const categoryAllocations of [
            allocations,
            allocations.map(item => ({ ...item, defaultPartialAmount: 30 })),
        ]) {
            await expect(service.createTemplate(workspaceId, ownerId, { ...expense, defaultPaymentStatus: 'partial', defaultPartialAmount: 50, categoryAllocations })).rejects.toBeInstanceOf(BadRequestException);
        }
        const partial = await service.createTemplate(workspaceId, ownerId, { ...expense, defaultPaymentStatus: 'partial', defaultPartialAmount: 20.15,
            categoryAllocations: [{ ...allocations[0], defaultPartialAmount: 20.15 }, { ...allocations[1], defaultPartialAmount: 0 }] });
        const rows = await service.createAllotments(workspaceId, ownerId, '2026-12-05');
        expect(rows.find(row => row.id === partial.id)).toMatchObject({ actualAmount: 20.15, categoryAllocations: [
            { actualAmount: 20.15, allottedAmount: 60.15 }, { actualAmount: 0, allottedAmount: 39.85 },
        ] });
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { categoryId: category.id, categoryAllocations: [] })).resolves.toMatchObject({ categoryAllocations: [] });
    });

    it('requires exact manual payments and counts category actuals once without hiding outstanding dues', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Member', kind: 'expense' });
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense,
            categoryAllocations: [{ categoryId: category.id, amount: 60 }, { categoryId: otherCategoryId, amount: 40 }] });
        await service.generate(workspaceId, ownerId, '2026-11-05');
        expect(records.get(FinanceEntry)).toHaveLength(2);
        await service.createAllotments(workspaceId, ownerId, '2026-11-05');
        const input = { cycleStart: '2026-11-05', actualAmount: 100 };
        for (const categoryPayments of [
            undefined, [], [{ categoryId: category.id, actualAmount: 100 }],
            [{ categoryId: category.id, actualAmount: 50 }, { categoryId: category.id, actualAmount: 50 }],
            [{ categoryId: randomUUID(), actualAmount: 60 }, { categoryId: null, actualAmount: 40 }],
            [{ categoryId: category.id, actualAmount: 60 }, { categoryId: null, actualAmount: 39.99 }],
            [{ categoryId: category.id, actualAmount: 101 }, { categoryId: null, actualAmount: -1 }],
        ]) {
            await expect(service.updateActual(workspaceId, ownerId, template.id, { ...input, categoryPayments })).rejects.toBeInstanceOf(BadRequestException);
        }
        await service.updateActual(workspaceId, ownerId, template.id, { ...input, categoryPayments: [
            { categoryId: otherCategoryId, actualAmount: 20 }, { categoryId: category.id, actualAmount: 80 },
        ] });
        expect(await service.applyAllotments(workspaceId, ownerId, input.cycleStart)).toMatchObject({ count: 0 });
        expect(await service.recurringHistory(workspaceId, ownerId, '2026-12-05')).toEqual([expect.objectContaining({
            totalActual: 100, totalAllotted: 100, priorOutstanding: 20, outstandingCycles: [expect.objectContaining({ remaining: 20 })],
        })]);
        const entries = await service.entries(workspaceId, ownerId);
        expect(entries).toHaveLength(2);
        expect(new Set(entries.map(row => row.id)).size).toBe(2);
        expect(entries).toEqual(expect.arrayContaining([
            expect.objectContaining({ categoryId: category.id, amount: 80, recurringAllottedAmount: 60, recurringStatus: 'paid' }),
            expect.objectContaining({ categoryId: otherCategoryId, amount: 20, recurringAllottedAmount: 40, recurringStatus: 'partial' }),
        ]));
        expect(await service.balance(workspaceId, ownerId, '2026-12-05', '2027-01-04')).toMatchObject({ openingBalance: -100, expenses: 0, closingBalance: -100 });
        const pay = (member: number, uncategorized: number) => service.updateActual(workspaceId, ownerId, template.id, {
            cycleStart: input.cycleStart, actualAmount: member + uncategorized,
            categoryPayments: [{ categoryId: category.id, actualAmount: member }, { categoryId: otherCategoryId, actualAmount: uncategorized }],
        });
        await pay(70, 50);
        expect(await service.applyAllotments(workspaceId, ownerId, input.cycleStart)).toMatchObject({ count: 1 });
        expect(await service.applyAllotments(workspaceId, ownerId, input.cycleStart)).toMatchObject({ count: 0 });
        await pay(80, 40);
        expect(await service.allotments(workspaceId, ownerId)).toEqual([expect.objectContaining({ appliedAmount: undefined })]);
        expect(await service.applyAllotments(workspaceId, ownerId, input.cycleStart)).toMatchObject({ count: 1 });
        expect(await service.applyAllotments(workspaceId, ownerId, input.cycleStart)).toMatchObject({ count: 0 });
        await pay(80, 40);
        expect(await service.allotments(workspaceId, ownerId)).toEqual([expect.objectContaining({ appliedAmount: 120 })]);
        expect(await service.applyAllotments(workspaceId, ownerId, input.cycleStart)).toMatchObject({ count: 0 });
        expect((await service.entries(workspaceId, ownerId)).reduce((total, row) => total + row.amount, 0)).toBe(120);
        expect(records.get(FinanceEntry)).toHaveLength(2);
        await pay(120, 0);
        expect(await service.entries(workspaceId, ownerId)).toHaveLength(1);
        expect(await service.applyAllotments(workspaceId, ownerId, input.cycleStart)).toMatchObject({ count: 0 });
    });

    it('freezes split snapshots and merges deleted live categories into a unique Uncategorized row', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Original', kind: 'expense' });
        const second = await service.createCategory(workspaceId, ownerId, { name: 'Third', kind: 'expense' });
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, defaultPaymentStatus: 'partial', defaultPartialAmount: 30.15,
            categoryAllocations: [{ categoryId: category.id, amount: 60.15, defaultPartialAmount: 20.15 },
                { categoryId: otherCategoryId, amount: 39.85, defaultPartialAmount: 10 }] });
        const noNull = await service.createTemplate(workspaceId, ownerId, { ...expense, defaultPaymentStatus: 'paid',
            categoryAllocations: [{ categoryId: second.id, amount: 100 }] });
        await service.createAllotments(workspaceId, ownerId, '2026-12-05');
        await service.updateCategory(workspaceId, ownerId, category.id, { name: 'Renamed' });
        expect((await service.recurring(workspaceId, ownerId)).templates.find(row => row.id === template.id)?.categoryAllocations[0].categoryName).toBe('Renamed');
        await service.deleteCategory(workspaceId, ownerId, category.id);
        await service.deleteCategory(workspaceId, ownerId, otherCategoryId);
        await service.deleteCategory(workspaceId, ownerId, second.id);
        expect((await service.recurring(workspaceId, ownerId)).templates.find(row => row.id === template.id)).toMatchObject({
            categoryAllocations: [{ categoryId: null, categoryName: null, amount: 100, defaultPartialAmount: 30.15 }],
        });
        expect((await service.recurring(workspaceId, ownerId)).templates.find(row => row.id === noNull.id)).toMatchObject({
            categoryAllocations: [{ categoryId: null, amount: 100 }],
        });
        expect((await service.allotments(workspaceId, ownerId)).find(row => row.id === template.id)).toMatchObject({
            categoryAllocations: [{ categoryId: category.id, categoryName: 'Original', allottedAmount: 60.15, actualAmount: 20.15 },
                { categoryId: otherCategoryId, categoryName: 'Other', allottedAmount: 39.85, actualAmount: 10 }],
        });
        await expect(service.createAllotments(workspaceId, ownerId, '2027-01-05')).rejects.toThrow('category for this allotment');
    });

    it('keeps old unsplit snapshots and actuals unchanged when a live template acquires splits', async () => {
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, categoryId: otherCategoryId });
        await service.createAllotments(workspaceId, ownerId, '2026-11-05');
        await service.updateActual(workspaceId, ownerId, template.id, { cycleStart: '2026-11-05', actualAmount: 25 });
        await service.updateTemplate(workspaceId, ownerId, template.id, { categoryAllocations: [{ categoryId: otherCategoryId, amount: 100 }] });
        await service.createAllotments(workspaceId, ownerId, '2026-11-05');
        expect(await service.allotments(workspaceId, ownerId)).toEqual([expect.objectContaining({ actualAmount: 25, categoryAllocations: [] })]);
        expect(await service.entries(workspaceId, ownerId)).toEqual([expect.objectContaining({ amount: 25 })]);
        await expect(service.updateActual(workspaceId, ownerId, template.id, { cycleStart: '2026-11-05', actualAmount: 25,
            categoryPayments: [{ categoryId: null, actualAmount: 25 }] })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('explicitly converts unsplit historical snapshots while preserving totals and rejecting stale or invalid conversions', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Member', kind: 'expense' });
        const wrongKind = await service.createCategory(workspaceId, ownerId, { name: 'Salary', kind: 'income' });
        const foreign = randomUUID();
        records.get(FinanceCategory)!.push({ id: foreign, workspaceId: randomUUID(), kind: 'expense', name: 'Foreign' });
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, categoryId: category.id, defaultPaymentStatus: 'paid' });
        const cycleStart = '2026-11-05';
        await service.generate(workspaceId, ownerId, cycleStart);
        await service.createAllotments(workspaceId, ownerId, cycleStart);
        const input = { cycleStart, actualAmount: 100, categoryAllocations: [
            { categoryId: category.id, allottedAmount: 60, actualAmount: 80 },
            { categoryId: otherCategoryId, allottedAmount: 40, actualAmount: 20 },
        ] };
        membership(['recurring']);
        await expect(service.updateActual(workspaceId, memberId, template.id, input)).rejects.toBeInstanceOf(ForbiddenException);
        for (const categoryAllocations of [
            [],
            [{ categoryId: null, allottedAmount: 50, actualAmount: 50 }, { categoryId: null, allottedAmount: 50, actualAmount: 50 }],
            [{ categoryId: category.id, allottedAmount: 100, actualAmount: 99.99 }],
            [{ categoryId: wrongKind.id, allottedAmount: 100, actualAmount: 100 }],
            [{ categoryId: foreign, allottedAmount: 100, actualAmount: 100 }],
        ]) await expect(service.updateActual(workspaceId, ownerId, template.id, { ...input, categoryAllocations })).rejects.toThrow();
        await expect(service.updateActual(workspaceId, ownerId, template.id, { ...input, categoryPayments: [] })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateActual(workspaceId, ownerId, template.id, { ...input, actualAmount: 99.99 })).rejects.toBeInstanceOf(ConflictException);
        await service.updateActual(workspaceId, ownerId, template.id, { cycleStart, actualAmount: 120 });
        await expect(service.updateActual(workspaceId, ownerId, template.id, input)).rejects.toBeInstanceOf(ConflictException);
        expect(await service.allotments(workspaceId, ownerId)).toEqual([expect.objectContaining({ actualAmount: 120, categoryAllocations: [] })]);
        membership(['recurring'], ['edit']);
        const converted = await service.updateActual(workspaceId, memberId, template.id, { ...input, actualAmount: 120,
            categoryAllocations: [{ ...input.categoryAllocations[0], actualAmount: 100 }, input.categoryAllocations[1]] });
        expect(converted).toEqual([expect.objectContaining({
            name: expense.name, kind: expense.kind, budgetGroup: expense.budgetGroup, cycleStart,
            allottedAmount: 100, actualAmount: 120,
            categoryAllocations: [expect.objectContaining({ categoryName: 'Member', actualAmount: 100 }), expect.objectContaining({ actualAmount: 20 })],
        })]);
        await expect(service.updateActual(workspaceId, ownerId, template.id, input)).rejects.toBeInstanceOf(ConflictException);
        expect(await service.entries(workspaceId, ownerId)).toHaveLength(2);
        expect((await service.entries(workspaceId, ownerId)).reduce((sum, row) => sum + row.amount, 0)).toBe(120);
        expect(records.get(FinanceEntry)).toHaveLength(1);
        expect(await service.balance(workspaceId, ownerId, '2026-12-05', '2027-01-04')).toMatchObject({ openingBalance: -120 });
        expect(await service.recurringHistory(workspaceId, ownerId, '2026-12-05')).toEqual([expect.objectContaining({ totalActual: 120, priorOutstanding: 20 })]);
        expect(await service.applyAllotments(workspaceId, ownerId, cycleStart)).toMatchObject({ count: 0 });
    });

    it.each([0, 150])('converts zero and excess actuals %s without changing money', async actualAmount => {
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, categoryId: otherCategoryId });
        const cycleStart = '2026-12-05';
        await service.createAllotments(workspaceId, ownerId, cycleStart);
        await service.updateActual(workspaceId, ownerId, template.id, { cycleStart, actualAmount });
        await service.updateActual(workspaceId, ownerId, template.id, { cycleStart, actualAmount,
            categoryAllocations: [{ categoryId: otherCategoryId, allottedAmount: 100, actualAmount }] });
        expect(await service.allotments(workspaceId, ownerId)).toEqual([expect.objectContaining({ actualAmount, allottedAmount: 100 })]);
        expect((await service.entries(workspaceId, ownerId)).reduce((sum, row) => sum + row.amount, 0)).toBe(actualAmount);
    });

    it('derives split template totals even when omitted or mismatched and allows per-member partial overpayment', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Member', kind: 'expense' });
        const { amount: _amount, ...fields } = expense;
        const categoryAllocations = [{ categoryId: category.id, amount: 20.15, defaultPartialAmount: 30.15 },
            { categoryId: otherCategoryId, amount: 79.85, defaultPartialAmount: 0 }];
        const template = await service.createTemplate(workspaceId, ownerId, { ...fields, categoryAllocations,
            defaultPaymentStatus: 'partial', defaultPartialAmount: 30.15 });
        expect(template).toMatchObject({ amount: 100, defaultPartialAmount: 30.15 });
        await service.createAllotments(workspaceId, ownerId, '2026-11-05');
        expect((await service.allotments(workspaceId, ownerId))[0].categoryAllocations[0]).toMatchObject({ allottedAmount: 20.15, actualAmount: 30.15 });
        expect(await service.applyAllotments(workspaceId, ownerId, '2026-11-05')).toMatchObject({ count: 0 });
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { amount: 999, categoryAllocations: [
            { ...categoryAllocations[0], amount: 40.15 }, categoryAllocations[1],
        ] })).resolves.toMatchObject({ amount: 120 });
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { categoryAllocations: [
            { ...categoryAllocations[0], amount: 10.15 }, { ...categoryAllocations[1], amount: 29.85 },
        ] })).resolves.toMatchObject({ amount: 40 });
        expect((await service.allotments(workspaceId, ownerId))[0]).toMatchObject({ allottedAmount: 100, actualAmount: 30.15 });
        await expect(service.createTemplate(workspaceId, ownerId, { ...fields, amount: 999, defaultPaymentStatus: 'partial',
            defaultPartialAmount: 30.15, categoryAllocations: [{ categoryId: null, amount: 20, defaultPartialAmount: 30.15 }] })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('edits split category allotments up and down without changing actual money or existing snapshot names', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Original', kind: 'expense' });
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, defaultPaymentStatus: 'paid',
            categoryAllocations: [{ categoryId: category.id, amount: 60 }, { categoryId: otherCategoryId, amount: 40 }] });
        const cycleStart = '2026-11-05';
        await service.generate(workspaceId, ownerId, cycleStart);
        await service.createAllotments(workspaceId, ownerId, cycleStart);
        await service.applyAllotments(workspaceId, ownerId, cycleStart);
        await service.updateCategory(workspaceId, ownerId, category.id, { name: 'Renamed' });
        await service.deleteCategory(workspaceId, ownerId, category.id);
        const edit = { cycleStart, actualAmount: 100, categoryAllocations: [
            { categoryId: category.id, allottedAmount: 70, actualAmount: 60 },
            { categoryId: otherCategoryId, allottedAmount: 50, actualAmount: 40 },
        ] };
        expect(await service.updateActual(workspaceId, ownerId, template.id, edit)).toEqual([expect.objectContaining({
            allottedAmount: 120, actualAmount: 100, appliedAmount: undefined,
            categoryAllocations: [expect.objectContaining({ categoryId: category.id, categoryName: 'Original' }),
                expect.objectContaining({ categoryId: otherCategoryId })],
        })]);
        expect(await service.recurringHistory(workspaceId, ownerId, '2026-12-05')).toEqual([expect.objectContaining({ totalAllotted: 120, totalActual: 100, priorOutstanding: 20 })]);
        expect(await service.applyAllotments(workspaceId, ownerId, cycleStart)).toMatchObject({ count: 0 });
        const reduced = { ...edit, categoryAllocations: [{ ...edit.categoryAllocations[0], allottedAmount: 30 },
            { ...edit.categoryAllocations[1], allottedAmount: 40 }] };
        expect(await service.updateActual(workspaceId, ownerId, template.id, reduced)).toEqual([expect.objectContaining({ allottedAmount: 70, actualAmount: 100 })]);
        expect(await service.applyAllotments(workspaceId, ownerId, cycleStart)).toMatchObject({ count: 1 });
        await service.updateActual(workspaceId, ownerId, template.id, { ...reduced, categoryAllocations: [...reduced.categoryAllocations].reverse() });
        expect(await service.applyAllotments(workspaceId, ownerId, cycleStart)).toMatchObject({ count: 0 });
        await expect(service.updateActual(workspaceId, ownerId, template.id, { ...edit, actualAmount: 99 })).rejects.toBeInstanceOf(ConflictException);
        await expect(service.updateActual(workspaceId, ownerId, template.id, { ...edit, categoryPayments: [] })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateActual(workspaceId, ownerId, template.id, { ...edit, categoryAllocations: [
            { categoryId: randomUUID(), allottedAmount: 100, actualAmount: 100 },
        ] })).rejects.toBeInstanceOf(BadRequestException);
        const newCategory = await service.createCategory(workspaceId, ownerId, { name: 'New', kind: 'expense' });
        await service.updateActual(workspaceId, ownerId, template.id, { ...edit, categoryAllocations: [
            { categoryId: newCategory.id, allottedAmount: 99.99, actualAmount: 100 },
        ] });
        expect((await service.allotments(workspaceId, ownerId))[0]).toMatchObject({ allottedAmount: 99.99,
            categoryAllocations: [{ categoryId: newCategory.id, categoryName: 'New', actualAmount: 100 }] });
        expect((await service.entries(workspaceId, ownerId)).reduce((sum, row) => sum + row.amount, 0)).toBe(100);
        expect(records.get(FinanceEntry)).toHaveLength(2);
        expect(await service.balance(workspaceId, ownerId, '2026-12-05', '2027-01-04')).toMatchObject({ openingBalance: -100 });
    });

    it.each([300, 350])('allows split partial defaults totaling %s when another member is underpaid', async actual => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Member', kind: 'expense' });
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, defaultPaymentStatus: 'partial',
            defaultPartialAmount: actual, categoryAllocations: [
                { categoryId: category.id, amount: 100, defaultPartialAmount: actual },
                { categoryId: otherCategoryId, amount: 200, defaultPartialAmount: 0 },
            ] });
        expect(template).toMatchObject({ amount: 300, defaultPartialAmount: actual });
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { categoryAllocations: [
            { categoryId: category.id, amount: 50, defaultPartialAmount: actual },
            { categoryId: otherCategoryId, amount: 100, defaultPartialAmount: 0 },
        ] })).resolves.toMatchObject({ amount: 150, defaultPartialAmount: actual });
        await service.createAllotments(workspaceId, ownerId, '2026-11-05');
        expect(await service.applyAllotments(workspaceId, ownerId, '2026-11-05')).toMatchObject({ count: 0 });
        expect(await service.recurringHistory(workspaceId, ownerId, '2026-12-05')).toEqual([
            expect.objectContaining({ totalAllotted: 150, totalActual: actual, priorOutstanding: 100 }),
        ]);
        expect((await service.entries(workspaceId, ownerId)).reduce((sum, row) => sum + row.amount, 0)).toBe(actual);
    });

    it('rejects all-zero, fully paid, unsupported, negative, and sub-cent split partial defaults', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Member', kind: 'expense' });
        for (const [first, second, total] of [
            [0, 0, 0], [100, 200, 300], [350, 200, 550],
            [-1, 0, 1], [0.001, 0, 0.01], [Infinity, 0, 1],
            [Number.MAX_SAFE_INTEGER, 0, 1], [350, 0, Number.MAX_SAFE_INTEGER],
        ]) {
            await expect(service.createTemplate(workspaceId, ownerId, { ...expense, defaultPaymentStatus: 'partial',
                defaultPartialAmount: total, categoryAllocations: [
                    { categoryId: category.id, amount: 100, defaultPartialAmount: first },
                    { categoryId: null, amount: 200, defaultPartialAmount: second },
                ] })).rejects.toBeInstanceOf(BadRequestException);
        }
        await expect(service.createTemplate(workspaceId, ownerId, { ...expense, defaultPaymentStatus: 'partial',
            defaultPartialAmount: 100 })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('normalizes names, rejects duplicates within a kind, and allows the same name in another kind', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: ' Food ', kind: 'expense' });
        expect(category).toEqual({ id: expect.any(String), name: 'Food', kind: 'expense', isTravel: false });
        await expect(service.createCategory(workspaceId, ownerId, { name: 'food', kind: 'expense' })).rejects.toBeInstanceOf(ConflictException);
        await expect(service.createCategory(workspaceId, ownerId, { name: 'Food', kind: 'income' })).resolves.toMatchObject({ kind: 'income' });
        const other = await service.createCategory(workspaceId, ownerId, { name: 'Travel', kind: 'expense' });
        await expect(service.updateCategory(workspaceId, ownerId, other.id, { name: 'food' })).rejects.toBeInstanceOf(ConflictException);
        await expect(service.updateCategory(workspaceId, ownerId, category.id, { name: ' FOOD ' })).resolves.toMatchObject({ name: 'FOOD', kind: 'expense' });
        await expect(service.createCategory(workspaceId, ownerId, { name: ' ', kind: 'expense' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('creates travel categories, preserves omitted flags, and allows flag-only patches and clearing', async () => {
        records.set(FinanceCategory, []);
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Holiday', kind: 'expense', isTravel: true });
        expect(category.isTravel).toBe(true);
        expect(await service.categories(workspaceId, ownerId)).toEqual([category]);
        expect(records.get(FinanceCategory)).toEqual([expect.objectContaining({ id: category.id, isTravel: true })]);
        await expect(service.updateCategory(workspaceId, ownerId, category.id, { name: 'Vacation' }))
            .resolves.toMatchObject({ name: 'Vacation', isTravel: true });
        await expect(service.updateCategory(workspaceId, ownerId, category.id, { isTravel: false }))
            .resolves.toMatchObject({ name: 'Vacation', isTravel: false });
        await expect(service.updateCategory(workspaceId, ownerId, category.id, { isTravel: true }))
            .resolves.toMatchObject({ name: 'Vacation', isTravel: true });
        expect(records.get(FinanceCategory)).toEqual([expect.objectContaining({ id: category.id, isTravel: true })]);
    });

    it.each(['income', 'savings'] as const)('rejects travel flags on %s category creates and patches without changing stored data', async kind => {
        records.set(FinanceCategory, []);
        const message = 'Only expense categories can be travel categories';
        await expect(service.createCategory(workspaceId, ownerId, { name: 'Invalid', kind, isTravel: true }))
            .rejects.toThrow(new BadRequestException(message));
        expect(records.get(FinanceCategory) ?? []).toEqual([]);
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Valid', kind });
        expect(category.isTravel).toBe(false);
        await expect(service.updateCategory(workspaceId, ownerId, category.id, { name: 'Invalid', isTravel: true }))
            .rejects.toThrow(new BadRequestException(message));
        expect(await service.categories(workspaceId, ownerId)).toEqual([category]);
        await expect(service.updateCategory(workspaceId, ownerId, category.id, { isTravel: false }))
            .resolves.toMatchObject({ name: 'Valid', isTravel: false });
    });

    it('changes travel classification without requiring trips or modifying entries and snapshots', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Food', kind: 'expense' });
        await service.createEntry(workspaceId, ownerId, { ...expense, categoryId: category.id });
        const trip = await service.createTrip(workspaceId, ownerId, { name: 'Holiday', destination: 'Goa' });
        const travelSplit = { paidByUserId: ownerId, shares: [{ userId: ownerId, amount: expense.amount }] };
        await service.createEntry(workspaceId, ownerId, { ...expense, categoryId: category.id, tripId: trip.id, travelSplit });
        await service.createTemplate(workspaceId, ownerId, { ...expense, categoryId: category.id });
        await service.createAllotments(workspaceId, ownerId, '2026-12-05');
        const existing = structuredClone([records.get(FinanceEntry), records.get(RecurringTemplate), records.get(RecurringAllotment)]);
        await service.updateCategory(workspaceId, ownerId, category.id, { isTravel: true });
        expect([records.get(FinanceEntry), records.get(RecurringTemplate), records.get(RecurringAllotment)]).toEqual(existing);
        const entry = await service.createEntry(workspaceId, ownerId, { ...expense, categoryId: category.id });
        expect(entry).toMatchObject({ tripId: null, travelSplit: null, categoryId: category.id });
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { notes: 'No trip needed' }))
            .resolves.toMatchObject({ tripId: null, notes: 'No trip needed' });
        const beforeClear = structuredClone(records.get(FinanceEntry));
        await service.updateCategory(workspaceId, ownerId, category.id, { isTravel: false });
        expect(records.get(FinanceEntry)).toEqual(beforeClear);
        expect(records.get(FinanceEntry)).toContainEqual(expect.objectContaining({ tripId: trip.id, travelSplit }));
    });

    it('lists only permitted kinds, with recurring view permitting all selection categories', async () => {
        records.set(FinanceCategory, []);
        for (const kind of ['income', 'expense', 'savings'] as const) await service.createCategory(workspaceId, ownerId, { name: kind, kind });
        membership(['expense']);
        expect(await service.categories(workspaceId, memberId)).toEqual([expect.objectContaining({ kind: 'expense' })]);
        membership(['recurring']);
        expect(await service.categories(workspaceId, memberId)).toHaveLength(3);
        membership(['workspace']);
        expect(await service.categories(workspaceId, memberId)).toEqual([]);
        await expect(service.categories(randomUUID(), ownerId)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('requires the category kind mutation permissions rather than recurring permissions', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Food', kind: 'expense' });
        membership(['recurring'], ['add', 'edit', 'delete']);
        await expect(service.createCategory(workspaceId, memberId, { name: 'Meals', kind: 'expense' })).rejects.toBeInstanceOf(ForbiddenException);
        await expect(service.updateCategory(workspaceId, memberId, category.id, { name: 'Meals' })).rejects.toBeInstanceOf(ForbiddenException);
        await expect(service.deleteCategory(workspaceId, memberId, category.id)).rejects.toBeInstanceOf(ForbiddenException);
        membership(['expense']);
        await expect(service.updateCategory(workspaceId, memberId, category.id, { name: 'Meals' })).rejects.toBeInstanceOf(ForbiddenException);
        membership(['expense'], ['add', 'edit', 'delete']);
        await expect(service.updateCategory(workspaceId, memberId, category.id, { name: 'Meals' })).resolves.toMatchObject({ name: 'Meals' });
        await expect(service.deleteCategory(workspaceId, memberId, category.id)).resolves.toEqual({ id: category.id });
        expect(deleteRecord).toHaveBeenCalledExactlyOnceWith(FinanceCategory, { id: category.id, workspaceId });
    });

    it('rejects foreign-tenant and wrong-kind categories on entries and templates, including updates', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Food', kind: 'expense' });
        const foreignId = randomUUID();
        records.get(FinanceCategory)!.push({ id: foreignId, name: 'Other', kind: 'expense', workspaceId: randomUUID() });
        for (const categoryId of [foreignId, randomUUID()]) {
            await expect(service.createEntry(workspaceId, ownerId, { ...expense, categoryId })).rejects.toBeInstanceOf(BadRequestException);
            await expect(service.createTemplate(workspaceId, ownerId, { ...expense, categoryId })).rejects.toBeInstanceOf(BadRequestException);
        }
        await expect(service.createEntry(workspaceId, ownerId, { ...expense, kind: 'income', categoryId: category.id })).rejects.toBeInstanceOf(BadRequestException);
        const entry = await service.createEntry(workspaceId, ownerId, { ...expense, categoryId: category.id });
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, categoryId: category.id });
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { kind: 'income' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { kind: 'income' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { categoryId: foreignId })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { categoryId: foreignId })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.updateCategory(workspaceId, ownerId, foreignId, { name: 'Other' })).rejects.toBeInstanceOf(NotFoundException);
        await expect(service.deleteCategory(workspaceId, ownerId, foreignId)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('preserves omitted categories, supports clearing and legacy requests, and resolves live display names', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Food', kind: 'expense' });
        const entry = await service.createEntry(workspaceId, ownerId, { ...expense, categoryId: category.id });
        expect(entry).toMatchObject({ categoryId: category.id, categoryName: 'Food' });
        expect(entry).not.toHaveProperty('category');
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { name: 'Meals' })).resolves.toMatchObject({ categoryId: category.id });
        await service.updateCategory(workspaceId, ownerId, category.id, { name: 'Dining' });
        expect(await service.entries(workspaceId, ownerId)).toEqual([expect.objectContaining({ categoryName: 'Dining' })]);
        await expect(service.updateEntry(workspaceId, ownerId, entry.id, { kind: 'income', categoryId: null })).resolves.toMatchObject({ categoryId: null, categoryName: null });
        await expect(service.createEntry(workspaceId, ownerId, expense)).resolves.toMatchObject({ categoryId: null, categoryName: null });
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, categoryId: category.id });
        await expect(service.updateTemplate(workspaceId, ownerId, template.id, { categoryId: null })).rejects.toThrow('category for this allotment');
    });

    it('snapshots categories across renames, template changes, generated entries and canonical actual projection', async () => {
        const category = await service.createCategory(workspaceId, ownerId, { name: 'Food', kind: 'expense' });
        const template = await service.createTemplate(workspaceId, ownerId, { ...expense, categoryId: category.id, defaultPaymentStatus: 'paid' });
        await service.generate(workspaceId, ownerId, '2026-12-05');
        expect(records.get(FinanceEntry)).toEqual([expect.objectContaining({ categoryId: category.id })]);
        await service.createAllotments(workspaceId, ownerId, '2026-12-05');
        await service.updateCategory(workspaceId, ownerId, category.id, { name: 'Meals' });
        await service.updateTemplate(workspaceId, ownerId, template.id, { categoryId: otherCategoryId, amount: 200 });
        await service.createAllotments(workspaceId, ownerId, '2026-12-05');
        await service.deleteCategory(workspaceId, ownerId, category.id);
        expect(await service.allotments(workspaceId, ownerId)).toEqual([expect.objectContaining({ categoryId: category.id, categoryName: 'Food', allottedAmount: 100 })]);
        const entries = await service.entries(workspaceId, ownerId);
        expect(entries).toEqual([expect.objectContaining({ categoryId: category.id, categoryName: 'Food', amount: 100, isRecurringAllotment: true })]);
        expect(await service.recurringHistory(workspaceId, ownerId, '2026-12-05')).toEqual([expect.objectContaining({ categoryId: category.id, categoryName: 'Food' })]);
        expect(records.get(RecurringApplication)).toHaveLength(1);
    });
});
