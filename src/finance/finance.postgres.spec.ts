import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { BadRequestException, NotFoundException, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { UserEntity } from '../users/entity/users.entity.js';
import { Workspace } from '../workspace/entities/workspace.entity.js';
import { WorkspaceService } from '../workspace/workspace.service.js';
import { WorkspaceController } from '../workspace/workspace.controller.js';
import { BudgetRule } from '../workspace/enum/workspace.enum.js';
import { FinanceCategory, FinanceEntry, financeKinds, RecurringAllotment, RecurringApplication, RecurringTemplate, TravelTrip } from './finance.entity.js';
import { FinanceService } from './finance.service.js';
import { FinanceController } from './finance.controller.js';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';
import { RevokedToken } from '../auth/revocation/revoked-token.entity.js';
import { TokenRevocationService } from '../auth/revocation/token-revocation.service.js';
import { WorkspaceMember } from '../workspace/entities/workspace-member.entity.js';
import { WorkspaceMembersService } from '../workspace/workspace-members.service.js';
import { WorkspaceMembersController } from '../workspace/workspace-members.controller.js';
import { ownerAccess } from '../workspace/workspace-access.js';
import type { CreateRecurringTemplateDto } from './finance.dto.js';

describe.runIf(!!process.env.FINANCE_TEST_DATABASE_URL)('Finance PostgreSQL persistence', () => {
    const schema = `finance_test_${randomUUID().replaceAll('-', '')}`;
    const db = new DataSource({
        type: 'postgres',
        url: process.env.FINANCE_TEST_DATABASE_URL,
        schema,
        entities: [UserEntity, Workspace, WorkspaceMember, FinanceCategory, FinanceEntry, RecurringTemplate, RecurringApplication, RecurringAllotment, TravelTrip, RevokedToken],
    });
    const ownerId = randomUUID();
    const otherOwnerId = randomUUID();
    let workspace: Workspace;
    let otherWorkspace: Workspace;
    let finance: FinanceService;
    let app: INestApplication;
    const jwt = new JwtService({ secret: 'finance-test-only', signOptions: { expiresIn: '5m' } });
    const cookie = (userId = ownerId) => `accessToken=${jwt.sign({ sub: userId, email: 'owner@example.test' })}`;

    const createTemplate = async (workspaceId: string, userId: string, dto: CreateRecurringTemplateDto) => {
        if (dto.categoryId !== undefined || dto.categoryAllocations?.length) return finance.createTemplate(workspaceId, userId, dto);
        const categories = await finance.categories(workspaceId, userId);
        const category = categories.find(item => item.kind === dto.kind)
            ?? await finance.createCategory(workspaceId, userId, { name: `Test ${dto.kind}`, kind: dto.kind });
        return finance.createTemplate(workspaceId, userId, Object.assign({}, dto, { categoryId: category.id }));
    };

    beforeAll(async () => {
        await db.initialize();
        await db.query(`CREATE SCHEMA "${schema}"`);
        const base = new DataSource({
            type: 'postgres', url: process.env.FINANCE_TEST_DATABASE_URL, schema,
            entities: [UserEntity, Workspace, RevokedToken],
        });
        await base.initialize();
        try {
            await base.synchronize();
        } finally {
            await base.destroy();
        }
        const runner = db.createQueryRunner();
        try {
            await runner.connect();
            await runner.query(`SET search_path TO "${schema}", public`);
            await runner.query(await readFile(new URL('../database/finance.sql', import.meta.url), 'utf8'));
            const allotmentsSql = await readFile(new URL('../database/recurring-allotments.sql', import.meta.url), 'utf8');
            await runner.query(allotmentsSql);
            await runner.query(`ALTER TABLE recurring_allotments
                DROP CONSTRAINT "recurring_allotments_actualAmount_check",
                DROP CONSTRAINT "recurring_allotments_appliedAmount_check",
                ADD CHECK ("actualAmount" >= 0 AND "actualAmount" <= amount),
                ADD CHECK ("appliedAmount" >= 0 AND "appliedAmount" <= amount)`);
            const legacyChecks: { conname: string }[] = await runner.query(`SELECT conname FROM pg_constraint
                WHERE conrelid = 'recurring_allotments'::regclass AND conname IN ('recurring_allotments_check', 'recurring_allotments_check1')`);
            expect(legacyChecks.map(row => row.conname).sort()).toEqual(['recurring_allotments_check', 'recurring_allotments_check1']);
            await runner.query(allotmentsSql);
            await runner.query(allotmentsSql);
            const defaultsSql = await readFile(new URL('../database/recurring-template-defaults.sql', import.meta.url), 'utf8');
            await runner.query(defaultsSql);
            await runner.query(defaultsSql);
            const membersSql = await readFile(new URL('../database/workspace-members.sql', import.meta.url), 'utf8');
            await runner.query(membersSql);
            await runner.query(membersSql);
            const categoriesSql = await readFile(new URL('../database/finance-categories.sql', import.meta.url), 'utf8');
            await runner.query(categoriesSql);
            await runner.query(categoriesSql);
            const categoryTravelSql = await readFile(new URL('../database/finance-category-travel.sql', import.meta.url), 'utf8');
            await runner.query(categoryTravelSql);
            await runner.query(categoryTravelSql);
            const allocationsSql = await readFile(new URL('../database/recurring-category-allocations.sql', import.meta.url), 'utf8');
            await runner.query(allocationsSql);
            await runner.query(allocationsSql);
            const travelSql = await readFile(new URL('../database/travel-trips.sql', import.meta.url), 'utf8');
            await runner.query(travelSql);
            await runner.query(travelSql);
        } finally {
            await runner.release();
        }
        await db.getRepository(UserEntity).save([
            { id: ownerId, fullName: 'Test owner', email: 'owner@example.test', password: 'test-only' },
            { id: otherOwnerId, fullName: 'Other owner', email: 'other@example.test', password: 'test-only' },
        ]);
        finance = new FinanceService(db);
        const moduleRef = await Test.createTestingModule({
            controllers: [FinanceController, WorkspaceController, WorkspaceMembersController],
            providers: [
                { provide: FinanceService, useValue: finance },
                { provide: WorkspaceService, useValue: new WorkspaceService(db.getRepository(Workspace)) },
                { provide: WorkspaceMembersService, useValue: new WorkspaceMembersService(db) },
            ],
        })
            .overrideGuard(JwtGaurd)
            .useValue(new JwtGaurd(jwt, new TokenRevocationService(db.getRepository(RevokedToken), jwt)))
            .compile();
        app = moduleRef.createNestApplication();
        app.use(cookieParser());
        app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
        await app.init();
    });

    beforeEach(async () => {
        await db.getRepository(Workspace).deleteAll();
        workspace = await db.getRepository(Workspace).save({
            name: 'Test workspace', ownerId, cycleStartDate: 5, incomePerMonth: 10000,
            budgetRule: BudgetRule.RULE_50_20_20_10,
        });
        otherWorkspace = await db.getRepository(Workspace).save({ name: 'Other workspace', ownerId: otherOwnerId });
    });

    afterAll(async () => {
        await app?.close();
        if (db.isInitialized) {
            try {
                await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
            } finally {
                await db.destroy();
            }
        }
    });

    const expense = { name: 'Groceries', kind: 'expense' as const, amount: 125.50, budgetGroup: 'needs' as const, notes: '', date: '2026-12-11' };

    it('persists travel API metadata, protects tenant links, and retains expenses on service or SQL trip deletion', async () => {
        const root = `/workspace/${workspace.id}/finance`;
        const response = await request(app.getHttpServer()).post(`${root}/trips`).set('Cookie', cookie())
            .send({ name: ' Vacation ', destination: ' Goa ', budget: 200 }).expect(201);
        const trip = response.body.data;
        expect(trip).toMatchObject({ name: 'Vacation', destination: 'Goa', startDate: null, endDate: null, budget: 200 });
        await request(app.getHttpServer()).get(`${root}/trips/${trip.id}`).set('Cookie', cookie()).expect(200);
        await request(app.getHttpServer()).get(`${root}/trips`).set('Cookie', cookie()).expect(200);
        const memberId = randomUUID();
        await db.manager.save(UserEntity, { id: memberId, fullName: 'Traveler', email: `${memberId}@example.test`, password: 'test-only' });
        const permissions = ownerAccess().permissions;
        for (const [module, modulePermissions] of Object.entries(permissions)) {
            for (const action of Object.keys(modulePermissions)) Reflect.set(modulePermissions, action, module === 'expense' && action === 'view');
        }
        await db.manager.save(WorkspaceMember, { workspaceId: workspace.id, userId: memberId, permissions });
        const travelers = await request(app.getHttpServer()).get(`${root}/travelers`).set('Cookie', cookie(memberId)).expect(200);
        expect(travelers.body.data).toEqual(expect.arrayContaining([
            { id: ownerId, name: 'Test owner', email: 'owner@example.test' },
            { id: memberId, name: 'Traveler', email: `${memberId}@example.test` },
        ]));
        expect(travelers.body.data).toHaveLength(2);
        await request(app.getHttpServer()).post(`${root}/trips`).set('Cookie', cookie(memberId))
            .send({ name: 'No', destination: 'No' }).expect(403);
        const travelSplit = { paidByUserId: ownerId, shares: [{ userId: ownerId, amount: 75.15 }, { userId: memberId, amount: 50.35 }] };
        const created = await request(app.getHttpServer()).post(`${root}/entries`).set('Cookie', cookie())
            .send({ ...expense, tripId: trip.id, travelSplit }).expect(201);
        const id = created.body.data.id;
        expect((await db.manager.findOneByOrFail(FinanceEntry, { id })).travelSplit).toEqual(travelSplit);
        await request(app.getHttpServer()).patch(`${root}/entries/${id}`).set('Cookie', cookie())
            .send({ notes: 'Updated' }).expect(200);
        await request(app.getHttpServer()).patch(`${root}/entries/${id}`).set('Cookie', cookie())
            .send({ amount: 126 }).expect(400);
        const foreign = await finance.createTrip(otherWorkspace.id, otherOwnerId, { name: 'Foreign', destination: 'Delhi' });
        await request(app.getHttpServer()).patch(`${root}/entries/${id}`).set('Cookie', cookie())
            .send({ tripId: foreign.id }).expect(400);
        await expect(db.manager.update(FinanceEntry, { id }, { tripId: foreign.id })).rejects.toMatchObject({ code: '23503' });
        await expect(db.manager.update(FinanceEntry, { id }, { kind: 'income' })).rejects.toMatchObject({ code: '23514' });
        await expect(db.manager.update(FinanceEntry, { id }, { recurringTemplateId: randomUUID() })).rejects.toMatchObject({ code: '23514' });
        expect(await finance.balance(workspace.id, ownerId, expense.date, expense.date)).toMatchObject({ expenses: 125.50 });
        await db.manager.delete(WorkspaceMember, { workspaceId: workspace.id, userId: memberId });
        const preserved = await request(app.getHttpServer()).patch(`${root}/entries/${id}`).set('Cookie', cookie())
            .send({ ...expense, notes: 'Historical full payload', tripId: trip.id, travelSplit }).expect(200);
        expect(preserved.body.data.travelSplit).toEqual(travelSplit);
        await request(app.getHttpServer()).patch(`${root}/entries/${id}`).set('Cookie', cookie())
            .send({ travelSplit: { ...travelSplit, shares: [{ userId: ownerId, amount: 75 }, { userId: memberId, amount: 50.50 }] } }).expect(400);
        await request(app.getHttpServer()).delete(`${root}/trips/${trip.id}`).set('Cookie', cookie()).expect(200);
        expect(await db.manager.findOneByOrFail(FinanceEntry, { id })).toMatchObject({ tripId: null, travelSplit: null, amount: 125.50 });
        const second = await finance.createTrip(workspace.id, ownerId, { name: 'Second', destination: 'Delhi' });
        await finance.updateEntry(workspace.id, ownerId, id, { tripId: second.id,
            travelSplit: { paidByUserId: ownerId, shares: [{ userId: ownerId, amount: 125.50 }] } });
        await db.manager.delete(TravelTrip, { id: second.id });
        expect(await db.manager.findOneByOrFail(FinanceEntry, { id })).toMatchObject({ tripId: null, travelSplit: null });
        expect(await finance.entries(workspace.id, ownerId)).toHaveLength(1);
        expect(await finance.balance(workspace.id, ownerId, expense.date, expense.date)).toMatchObject({ expenses: 125.50 });
    });

    it('persists manual category snapshots, deletion merges, and stable confirmations without double counting', async () => {
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'Member', kind: 'expense' });
        const other = await finance.createCategory(workspace.id, ownerId, { name: 'Other', kind: 'expense' });
        const template = await finance.createTemplate(workspace.id, ownerId, { ...expense,
            categoryAllocations: [{ categoryId: category.id, amount: 75.15 }, { categoryId: other.id, amount: 50.35 }] });
        await finance.generate(workspace.id, ownerId, '2026-11-05');
        await finance.createAllotments(workspace.id, ownerId, '2026-11-05');
        const cycleStart = '2026-11-05';
        const endpoint = `/workspace/${workspace.id}/finance/recurring/allotments/${template.id}`;
        await request(app.getHttpServer()).patch(endpoint).set('Cookie', cookie())
            .send({ cycleStart, actualAmount: 125.50 }).expect(400);
        await expect(finance.updateActual(workspace.id, ownerId, template.id, { cycleStart, actualAmount: 125.50,
            categoryPayments: [{ categoryId: category.id, actualAmount: 100 }, { categoryId: other.id, actualAmount: 25.50 }] })).resolves.toHaveLength(1);
        expect(await finance.applyAllotments(workspace.id, ownerId, cycleStart)).toMatchObject({ count: 0 });
        expect(await finance.recurringHistory(workspace.id, ownerId, '2026-12-05')).toEqual([expect.objectContaining({ priorOutstanding: 24.85, totalActual: 125.50 })]);
        const pay = (first: number, second: number) => finance.updateActual(workspace.id, ownerId, template.id, {
            cycleStart, actualAmount: 150, categoryPayments: [{ categoryId: category.id, actualAmount: first }, { categoryId: other.id, actualAmount: second }],
        });
        await pay(90, 60);
        expect(await finance.applyAllotments(workspace.id, ownerId, cycleStart)).toMatchObject({ count: 1 });
        await pay(95, 55);
        expect(await finance.applyAllotments(workspace.id, ownerId, cycleStart)).toMatchObject({ count: 1 });
        expect(await finance.applyAllotments(workspace.id, ownerId, cycleStart)).toMatchObject({ count: 0 });
        const entries = await finance.entries(workspace.id, ownerId);
        expect(entries).toHaveLength(2);
        expect(entries.reduce((sum, row) => sum + row.amount, 0)).toBe(150);
        expect(await db.manager.count(FinanceEntry, { where: { workspaceId: workspace.id } })).toBe(2);
        expect(await finance.balance(workspace.id, ownerId, '2026-12-05', '2027-01-04')).toMatchObject({ openingBalance: -150 });
        await finance.updateCategory(workspace.id, ownerId, category.id, { name: 'Renamed' });
        await finance.deleteCategory(workspace.id, ownerId, category.id);
        await finance.deleteCategory(workspace.id, ownerId, other.id);
        expect((await finance.recurring(workspace.id, ownerId)).templates[0].categoryAllocations).toEqual([
            { categoryId: null, categoryName: null, amount: 125.50 },
        ]);
        expect((await finance.allotments(workspace.id, ownerId))[0].categoryAllocations[0]).toMatchObject({ categoryId: category.id, categoryName: 'Member', actualAmount: 95 });
        const replacement = await finance.createCategory(workspace.id, ownerId, { name: 'Replacement', kind: 'expense' });
        await finance.updateTemplate(workspace.id, ownerId, template.id, { categoryId: replacement.id, categoryAllocations: [] });
        expect((await db.manager.findOneByOrFail(RecurringTemplate, { id: template.id })).categoryAllocations).toEqual([]);
    });

    it('explicitly converts historical unsplit snapshots and rejects stale totals without altering money', async () => {
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'Member', kind: 'expense' });
        const other = await finance.createCategory(workspace.id, ownerId, { name: 'Other', kind: 'expense' });
        const template = await createTemplate(workspace.id, ownerId, expense);
        const cycleStart = '2026-11-05';
        await finance.generate(workspace.id, ownerId, cycleStart);
        await finance.createAllotments(workspace.id, ownerId, cycleStart);
        await finance.updateActual(workspace.id, ownerId, template.id, { cycleStart, actualAmount: 100 });
        const conversion = { cycleStart, actualAmount: 100, categoryAllocations: [
            { categoryId: category.id, allottedAmount: 75.15, actualAmount: 80 },
            { categoryId: other.id, allottedAmount: 50.35, actualAmount: 20 },
        ] };
        const endpoint = `/workspace/${workspace.id}/finance/recurring/allotments/${template.id}`;
        await finance.updateActual(workspace.id, ownerId, template.id, { cycleStart, actualAmount: 120 });
        await request(app.getHttpServer()).patch(endpoint).set('Cookie', cookie()).send(conversion).expect(409);
        expect((await finance.allotments(workspace.id, ownerId))[0]).toMatchObject({ actualAmount: 120, categoryAllocations: [] });
        const current = { ...conversion, actualAmount: 120, categoryAllocations: [
            { ...conversion.categoryAllocations[0], actualAmount: 100 }, conversion.categoryAllocations[1],
        ] };
        await request(app.getHttpServer()).patch(endpoint).set('Cookie', cookie()).send({ ...current, categoryPayments: [] }).expect(400);
        await request(app.getHttpServer()).patch(endpoint).set('Cookie', cookie()).send(current).expect(200);
        await request(app.getHttpServer()).patch(endpoint).set('Cookie', cookie()).send(current).expect(200);
        const persisted = await db.manager.findOneByOrFail(RecurringAllotment, { templateId: template.id, cycleStart });
        expect(persisted).toMatchObject({ amount: 125.50, actualAmount: 120, name: expense.name, kind: expense.kind, cycleStart,
            categoryAllocations: [expect.objectContaining({ categoryId: category.id, categoryName: 'Member', actualAmount: 100 }),
                expect.objectContaining({ categoryId: other.id, actualAmount: 20 })] });
        expect(await finance.entries(workspace.id, ownerId)).toHaveLength(2);
        expect(await db.manager.count(FinanceEntry, { where: { workspaceId: workspace.id } })).toBe(1);
        expect(await finance.balance(workspace.id, ownerId, '2026-12-05', '2027-01-04')).toMatchObject({ openingBalance: -120 });
        expect(await finance.recurringHistory(workspace.id, ownerId, '2026-12-05')).toEqual([expect.objectContaining({ totalActual: 120, priorOutstanding: 30.35 })]);
        await finance.deleteCategory(workspace.id, ownerId, category.id);
        const increased = { ...current, categoryAllocations: [
            { ...current.categoryAllocations[0], allottedAmount: 110 }, { ...current.categoryAllocations[1], allottedAmount: 70 },
        ] };
        await request(app.getHttpServer()).patch(endpoint).set('Cookie', cookie()).send(increased).expect(200);
        expect((await finance.allotments(workspace.id, ownerId))[0]).toMatchObject({ allottedAmount: 180, actualAmount: 120,
            categoryAllocations: [expect.objectContaining({ categoryName: 'Member' }), expect.anything()] });
        expect(await finance.recurringHistory(workspace.id, ownerId, '2026-12-05')).toEqual([expect.objectContaining({ totalAllotted: 180, totalActual: 120, priorOutstanding: 60 })]);
        const reduced = { ...current, categoryAllocations: [
            { ...current.categoryAllocations[0], allottedAmount: 50 }, { ...current.categoryAllocations[1], allottedAmount: 20 },
        ] };
        await request(app.getHttpServer()).patch(endpoint).set('Cookie', cookie()).send(reduced).expect(200);
        expect(await finance.applyAllotments(workspace.id, ownerId, cycleStart)).toMatchObject({ count: 1 });
        await request(app.getHttpServer()).patch(endpoint).set('Cookie', cookie()).send(reduced).expect(200);
        expect(await finance.applyAllotments(workspace.id, ownerId, cycleStart)).toMatchObject({ count: 0 });
        expect(await finance.balance(workspace.id, ownerId, '2026-12-05', '2027-01-04')).toMatchObject({ openingBalance: -120 });
    });

    it('persists split partial defaults above the total while retaining unsplit caps and per-member dues', async () => {
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'Member', kind: 'expense' });
        const other = await finance.createCategory(workspace.id, ownerId, { name: 'Other', kind: 'expense' });
        const template = await finance.createTemplate(workspace.id, ownerId, { ...expense, defaultPaymentStatus: 'partial',
            defaultPartialAmount: 350, categoryAllocations: [
                { categoryId: category.id, amount: 100, defaultPartialAmount: 350 },
                { categoryId: other.id, amount: 200, defaultPartialAmount: 0 },
            ] });
        expect(await db.manager.findOneByOrFail(RecurringTemplate, { id: template.id })).toMatchObject({ amount: 300, defaultPartialAmount: 350 });
        await finance.createAllotments(workspace.id, ownerId, '2026-11-05');
        expect(await finance.applyAllotments(workspace.id, ownerId, '2026-11-05')).toMatchObject({ count: 0 });
        expect(await finance.recurringHistory(workspace.id, ownerId, '2026-12-05')).toEqual([
            expect.objectContaining({ totalActual: 350, totalAllotted: 300, priorOutstanding: 200 }),
        ]);
        await expect(finance.updateTemplate(workspace.id, ownerId, template.id, { defaultPartialAmount: 300,
            categoryAllocations: [{ categoryId: category.id, amount: 100, defaultPartialAmount: 100 },
                { categoryId: other.id, amount: 200, defaultPartialAmount: 200 }] })).rejects.toBeInstanceOf(BadRequestException);
        await expect(finance.createTemplate(workspace.id, ownerId, { ...expense, defaultPaymentStatus: 'partial',
            defaultPartialAmount: 350 })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('retains finance and immutable recurring snapshots when categories are renamed or deleted', async () => {
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'Food', kind: 'expense' });
        const entry = await finance.createEntry(workspace.id, ownerId, { ...expense, categoryId: category.id });
        const template = await finance.createTemplate(workspace.id, ownerId, { ...expense, categoryId: category.id, defaultPaymentStatus: 'paid' });
        await finance.generate(workspace.id, ownerId, '2026-12-05');
        await finance.createAllotments(workspace.id, ownerId, '2026-12-05');
        await finance.updateCategory(workspace.id, ownerId, category.id, { name: 'Meals' });
        expect((await finance.entries(workspace.id, ownerId)).find(row => row.id === entry.id)).toMatchObject({ categoryName: 'Meals' });
        expect(await finance.allotments(workspace.id, ownerId)).toEqual([expect.objectContaining({ categoryId: category.id, categoryName: 'Food' })]);
        await finance.deleteCategory(workspace.id, ownerId, category.id);
        expect(await db.manager.count(FinanceEntry, { where: { workspaceId: workspace.id } })).toBe(2);
        expect(await db.manager.findOneBy(RecurringTemplate, { id: template.id })).toMatchObject({ categoryId: null });
        expect(await finance.allotments(workspace.id, ownerId)).toEqual([expect.objectContaining({ categoryId: category.id, categoryName: 'Food' })]);
        const records = await finance.entries(workspace.id, ownerId);
        expect(records).toHaveLength(2);
        expect(records.find(row => row.id === entry.id)).toMatchObject({ categoryId: null, categoryName: null });
        expect(records.find(row => row.recurringTemplateId === template.id)).toMatchObject({ categoryId: category.id, categoryName: 'Food', amount: expense.amount });
    });

    it('guards category uniqueness at the database layer and rejects tenant/kind mismatches', async () => {
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'Food', kind: 'expense' });
        await expect(db.manager.save(FinanceCategory, db.manager.create(FinanceCategory, { workspaceId: workspace.id, name: 'food', kind: 'expense' }))).rejects.toMatchObject({ driverError: { code: '23505' } });
        await expect(finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'income', categoryId: category.id })).rejects.toBeInstanceOf(BadRequestException);
        await expect(finance.createTemplate(otherWorkspace.id, otherOwnerId, { ...expense, categoryId: category.id })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('persists category travel flags through create, flag-only patch, rename and clear API requests', async () => {
        const root = `/workspace/${workspace.id}/finance/categories`;
        const created = await request(app.getHttpServer()).post(root).set('Cookie', cookie())
            .send({ name: 'Holiday', kind: 'expense' }).expect(201);
        const category = created.body.data;
        expect(category).toMatchObject({ name: 'Holiday', kind: 'expense', isTravel: false });
        const patch = (body: object) => request(app.getHttpServer()).patch(`${root}/${category.id}`)
            .set('Cookie', cookie()).send(body);
        expect((await patch({ isTravel: true }).expect(200)).body.data).toMatchObject({ name: 'Holiday', isTravel: true });
        expect((await patch({ name: 'Vacation' }).expect(200)).body.data).toMatchObject({ name: 'Vacation', isTravel: true });
        expect(await db.manager.findOneBy(FinanceCategory, { id: category.id })).toMatchObject({ isTravel: true });
        const list = await request(app.getHttpServer()).get(root).set('Cookie', cookie()).expect(200);
        expect(list.body.data).toEqual([expect.objectContaining({ id: category.id, isTravel: true })]);
        expect((await patch({ isTravel: false }).expect(200)).body.data).toMatchObject({ name: 'Vacation', isTravel: false });
        expect(await db.manager.findOneBy(FinanceCategory, { id: category.id })).toMatchObject({ isTravel: false });
        const travel = await request(app.getHttpServer()).post(root).set('Cookie', cookie())
            .send({ name: 'Travel', kind: 'expense', isTravel: true }).expect(201);
        expect(travel.body.data.isTravel).toBe(true);
        for (const kind of ['income', 'savings'] as const) {
            const rejected = await request(app.getHttpServer()).post(root).set('Cookie', cookie())
                .send({ name: 'Invalid', kind, isTravel: true }).expect(400);
            expect(rejected.body.message).toBe('Only expense categories can be travel categories');
            const nonExpense = await finance.createCategory(workspace.id, ownerId, { name: kind, kind });
            await request(app.getHttpServer()).patch(`${root}/${nonExpense.id}`).set('Cookie', cookie())
                .send({ isTravel: true }).expect(400);
            expect(await db.manager.findOneBy(FinanceCategory, { id: nonExpense.id })).toMatchObject({ isTravel: false });
            await expect(db.manager.update(FinanceCategory, { id: nonExpense.id }, { isTravel: true }))
                .rejects.toMatchObject({ driverError: { code: '23514', constraint: 'finance_category_travel_check' } });
        }
    });

    const viewPermissions = () => {
        const permissions = ownerAccess().permissions;
        for (const module of Object.values(permissions)) {
            for (const action of Object.keys(module)) Reflect.set(module, action, action === 'view');
        }
        return permissions;
    };

    it('automatically carries cumulative closing balances across cycles without creating or double-counting records', async () => {
        await finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'income', amount: 1000.10, date: '2026-11-05' });
        const previousExpense = await finance.createEntry(workspace.id, ownerId, { ...expense, amount: 200.05, date: '2026-11-10' });
        await finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'savings', budgetGroup: 'savings', amount: 100.01, date: '2026-11-20' });
        const template = await createTemplate(workspace.id, ownerId, { name: 'Recurring expense', kind: 'expense', amount: 200, budgetGroup: 'needs' });
        await finance.generate(workspace.id, ownerId, '2026-12-05');
        await finance.createAllotments(workspace.id, ownerId, '2026-12-05');
        await finance.updateActual(workspace.id, ownerId, template.id, { cycleStart: '2026-12-05', actualAmount: 50.05 });
        await finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'income', amount: 300.10, date: '2026-12-05' });
        await finance.createEntry(workspace.id, ownerId, { ...expense, amount: 100.02, date: '2027-01-04' });
        await finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'savings', budgetGroup: 'savings', amount: 50.01, date: '2026-12-31' });
        await finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'income', amount: 999, date: '2027-01-05' });
        await finance.createEntry(otherWorkspace.id, otherOwnerId, { ...expense, kind: 'income', amount: 10000 });
        const url = `/workspace/${workspace.id}/finance/balance`;
        const dates = { start: '2026-12-05', end: '2027-01-04' };
        await request(app.getHttpServer()).get(url).query(dates).expect(401);
        const result = await request(app.getHttpServer()).get(url).query(dates).set('Cookie', cookie()).expect(200);
        expect(result.body.data).toEqual({
            ...dates, openingBalance: 700.04, income: 300.10, expenses: 150.07, savings: 50.01,
            netMovement: 100.02, closingBalance: 800.06,
        });
        const recordCount = await db.getRepository(FinanceEntry).count();
        expect(await finance.balance(workspace.id, ownerId, dates.start, dates.end)).toEqual(result.body.data);
        expect(await db.getRepository(FinanceEntry).count()).toBe(recordCount);
        expect(await finance.balance(workspace.id, ownerId, '2027-01-05', '2027-02-04')).toMatchObject({ openingBalance: 800.06, closingBalance: 1799.06 });
        expect(await finance.balance(workspace.id, ownerId, '2027-02-05', '2027-03-04')).toMatchObject({ openingBalance: 1799.06, netMovement: 0, closingBalance: 1799.06 });
        await finance.updateEntry(workspace.id, ownerId, previousExpense.id, { amount: 1000.05 });
        expect(await finance.balance(workspace.id, ownerId, dates.start, dates.end)).toMatchObject({ openingBalance: -99.96, closingBalance: 0.06 });
        await finance.updateEntry(workspace.id, ownerId, previousExpense.id, { amount: 1100.05 });
        expect(await finance.balance(workspace.id, ownerId, dates.start, dates.end)).toMatchObject({ openingBalance: -199.96, closingBalance: -99.94 });
        expect(await finance.balance(workspace.id, ownerId, '2027-01-05', '2027-02-04')).toMatchObject({ openingBalance: -99.94 });
        await finance.deleteEntry(workspace.id, ownerId, previousExpense.id);
        expect(await finance.balance(workspace.id, ownerId, dates.start, dates.end)).toMatchObject({ openingBalance: 900.09, closingBalance: 1000.11 });
    });

    it('validates balance/history dates, isolates workspaces, and requires appropriate View permissions', async () => {
        const base = `/workspace/${workspace.id}/finance`;
        const dates = { start: '2026-12-05', end: '2027-01-04' };
        expect(await finance.balance(workspace.id, ownerId, dates.start, dates.end)).toMatchObject({ openingBalance: 0, netMovement: 0, closingBalance: 0 });
        for (const query of [{}, { ...dates, start: '2026-02-30' }, { ...dates, end: '2026-12-04' }, { ...dates, accountId: ownerId }]) {
            await request(app.getHttpServer()).get(`${base}/balance`).query(query).set('Cookie', cookie()).expect(400);
        }
        await request(app.getHttpServer()).get(`${base}/recurring/history`).set('Cookie', cookie()).expect(400);
        await request(app.getHttpServer()).get(`${base}/recurring/history`).query({ cycleStart: '2026-02-30' }).set('Cookie', cookie()).expect(400);
        await request(app.getHttpServer()).get(`${base}/recurring/history`).query({ cycleStart: dates.start }).expect(401);
        await request(app.getHttpServer()).get(`${base}/balance`).query(dates).set('Cookie', cookie(otherOwnerId)).expect(404);
        await request(app.getHttpServer()).get(`${base}/recurring/history`).query({ cycleStart: dates.start }).set('Cookie', cookie(otherOwnerId)).expect(404);
        const permissions = viewPermissions();
        permissions.savings.view = false;
        permissions.recurring.view = false;
        const members = new WorkspaceMembersService(db);
        const member = await members.add(workspace.id, ownerId, { userId: otherOwnerId, permissions });
        await request(app.getHttpServer()).get(`${base}/balance`).query(dates).set('Cookie', cookie(otherOwnerId)).expect(403);
        await request(app.getHttpServer()).get(`${base}/recurring/history`).query({ cycleStart: dates.start }).set('Cookie', cookie(otherOwnerId)).expect(403);
        permissions.savings.view = true;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).get(`${base}/balance`).query(dates).set('Cookie', cookie(otherOwnerId)).expect(200);
    });

    it('keeps earlier unpaid amounts separate from new allotments and tracks actuals across template history', async () => {
        const template = await createTemplate(workspace.id, ownerId, { name: 'Recharge history', kind: 'expense', amount: 200, budgetGroup: 'needs' });
        for (const [cycleStart, actualAmount] of [['2026-11-05', 50.05], ['2026-12-05', 250.55], ['2027-01-05', 400], ['2027-02-05', 999]] as const) {
            await finance.createAllotments(workspace.id, ownerId, cycleStart);
            await finance.updateActual(workspace.id, ownerId, template.id, { cycleStart, actualAmount });
        }
        const rowsBefore = await db.getRepository(RecurringAllotment).find();
        const url = `/workspace/${workspace.id}/finance/recurring/history`;
        const result = await request(app.getHttpServer()).get(url).query({ cycleStart: '2027-01-05' }).set('Cookie', cookie()).expect(200);
        expect(result.body.data).toEqual([{
            id: template.id, name: template.name, kind: 'expense', currentActual: 400,
            totalActual: 700.60, totalAllotted: 600, priorOutstanding: 149.95,
            outstandingCycles: [expect.objectContaining({ cycleStart: '2026-11-05', allottedAmount: 200, actualAmount: 50.05, remaining: 149.95 })],
        }]);
        expect(await new FinanceService(db).recurringHistory(workspace.id, ownerId, '2027-01-05')).toEqual(result.body.data);
        expect(await db.getRepository(RecurringAllotment).find()).toEqual(rowsBefore);
        await finance.createAllotments(workspace.id, ownerId, '2027-03-05');
        expect((await finance.allotments(workspace.id, ownerId, '2027-03-05'))[0]).toMatchObject({ allottedAmount: 200, actualAmount: 0 });
        await finance.updateActual(workspace.id, ownerId, template.id, { cycleStart: '2026-11-05', actualAmount: 200 });
        expect(await finance.recurringHistory(workspace.id, ownerId, '2027-01-05')).toMatchObject([{ priorOutstanding: 0, totalActual: 850.55, outstandingCycles: [] }]);
        expect(await finance.recurringHistory(otherWorkspace.id, otherOwnerId, '2027-01-05')).toEqual([]);
        await finance.deleteTemplate(workspace.id, ownerId, template.id);
        expect(await finance.recurringHistory(workspace.id, ownerId, '2027-01-05')).toMatchObject([{ id: template.id, totalActual: 850.55 }]);
    });

    it('lets only owners search exact emails and manage registered members without exposing private fields', async () => {
        const url = `/workspace/${workspace.id}/members`;
        await request(app.getHttpServer()).get(url).expect(401);
        await request(app.getHttpServer()).get(`${url}/search?email=other`).set('Cookie', cookie()).expect(400);
        const found = await request(app.getHttpServer()).get(`${url}/search?email=OTHER%40example.test`).set('Cookie', cookie()).expect(200);
        expect(found.body.data).toEqual({ id: otherOwnerId, fullName: 'Other owner', email: 'other@example.test', isMember: false });
        const missing = await request(app.getHttpServer()).get(`${url}/search?email=absent%40example.test`).set('Cookie', cookie()).expect(200);
        expect(missing.body.data).toBeNull();
        await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ userId: ownerId, permissions: viewPermissions() }).expect(400);
        await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ userId: randomUUID(), permissions: viewPermissions() }).expect(404);
        const created = await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ userId: otherOwnerId, permissions: viewPermissions() }).expect(201);
        const memberId: string = created.body.data.id;
        await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ userId: otherOwnerId, permissions: viewPermissions() }).expect(409);
        const list = await request(app.getHttpServer()).get(url).set('Cookie', cookie()).expect(200);
        expect(list.body.data.owner).toEqual({ id: ownerId, fullName: 'Test owner', email: 'owner@example.test' });
        expect(list.body.data.members[0].user).toEqual({ id: otherOwnerId, fullName: 'Other owner', email: 'other@example.test' });
        await request(app.getHttpServer()).get(url).set('Cookie', cookie(otherOwnerId)).expect(403);
        await request(app.getHttpServer()).get(`${url}/search?email=owner%40example.test`).set('Cookie', cookie(otherOwnerId)).expect(403);
        await request(app.getHttpServer()).patch(`${url}/${memberId}`).set('Cookie', cookie(otherOwnerId)).send({ permissions: ownerAccess().permissions }).expect(403);
        await request(app.getHttpServer()).post(url).set('Cookie', cookie(otherOwnerId)).send({ userId: ownerId, permissions: viewPermissions() }).expect(403);
        await request(app.getHttpServer()).delete(`${url}/${memberId}`).set('Cookie', cookie(otherOwnerId)).expect(403);
        await request(app.getHttpServer()).delete(`/workspace/${otherWorkspace.id}/members/${memberId}`).set('Cookie', cookie(otherOwnerId)).expect(404);
        const shared = await request(app.getHttpServer()).get('/workspace/get-all-workspace-by-id').set('Cookie', cookie(otherOwnerId)).expect(200);
        expect(shared.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ id: workspace.id, access: { isOwner: false, permissions: viewPermissions() } })]));
        await request(app.getHttpServer()).delete('/workspace/delete').set('Cookie', cookie(otherOwnerId)).send({ id: workspace.id }).expect(401);
        await request(app.getHttpServer()).delete(`${url}/${memberId}`).set('Cookie', cookie()).expect(200);
        await request(app.getHttpServer()).get(`/workspace/${workspace.id}/finance/entries`).set('Cookie', cookie(otherOwnerId)).expect(404);
        const after = await request(app.getHttpServer()).get('/workspace/get-all-workspace-by-id').set('Cookie', cookie(otherOwnerId)).expect(200);
        expect(after.body.data.some((item: Workspace) => item.id === workspace.id)).toBe(false);
    });

    it.each(['income', 'expense', 'savings'] as const)('enforces independent View/Add/Edit/Delete permissions for %s and filters other modules', async (kind) => {
        const permissions = viewPermissions();
        permissions.income.view = kind === 'income';
        permissions.expense.view = kind === 'expense';
        permissions.savings.view = kind === 'savings';
        const members = new WorkspaceMembersService(db);
        const member = await members.add(workspace.id, ownerId, { userId: otherOwnerId, permissions });
        const input = { ...expense, kind, budgetGroup: kind === 'savings' ? 'savings' as const : 'needs' as const };
        const entry = await finance.createEntry(workspace.id, ownerId, input);
        await finance.createEntry(workspace.id, ownerId, { ...expense, kind: kind === 'income' ? 'expense' : 'income' });
        const url = `/workspace/${workspace.id}/finance/entries`;
        const viewed = await request(app.getHttpServer()).get(url).set('Cookie', cookie(otherOwnerId)).expect(200);
        expect(viewed.body.data.map((item: FinanceEntry) => item.id)).toEqual([entry.id]);
        await request(app.getHttpServer()).post(url).set('Cookie', cookie(otherOwnerId)).send(input).expect(403);
        await request(app.getHttpServer()).patch(`${url}/${entry.id}`).set('Cookie', cookie(otherOwnerId)).send({ amount: 20 }).expect(403);
        await request(app.getHttpServer()).delete(`${url}/${entry.id}`).set('Cookie', cookie(otherOwnerId)).expect(403);
        permissions[kind].add = true;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).post(url).set('Cookie', cookie(otherOwnerId)).send(input).expect(201);
        await request(app.getHttpServer()).patch(`${url}/${entry.id}`).set('Cookie', cookie(otherOwnerId)).send({ amount: 20 }).expect(403);
        permissions[kind].edit = true;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).patch(`${url}/${entry.id}`).set('Cookie', cookie(otherOwnerId)).send({ amount: 20 }).expect(200);
        const target = kind === 'income' ? 'expense' : 'income';
        await request(app.getHttpServer()).patch(`${url}/${entry.id}`).set('Cookie', cookie(otherOwnerId)).send({ kind: target }).expect(403);
        await request(app.getHttpServer()).delete(`${url}/${entry.id}`).set('Cookie', cookie(otherOwnerId)).expect(403);
        permissions[kind].delete = true;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).delete(`${url}/${entry.id}`).set('Cookie', cookie(otherOwnerId)).expect(200);
    });

    it('enforces recurring and settings rights and atomically blocks generation without all destination Add permissions', async () => {
        const permissions = viewPermissions();
        const members = new WorkspaceMembersService(db);
        const member = await members.add(workspace.id, ownerId, { userId: otherOwnerId, permissions });
        const base = `/workspace/${workspace.id}/finance/recurring`;
        const template = await createTemplate(workspace.id, ownerId, expense);
        await createTemplate(workspace.id, ownerId, { ...expense, kind: 'income' });
        await request(app.getHttpServer()).get(base).set('Cookie', cookie(otherOwnerId)).expect(200);
        await request(app.getHttpServer()).post(base).set('Cookie', cookie(otherOwnerId)).send(expense).expect(400);
        const { date: _date, ...templateInput } = expense;
        await request(app.getHttpServer()).post(base).set('Cookie', cookie(otherOwnerId)).send(templateInput).expect(403);
        await request(app.getHttpServer()).patch(`${base}/${template.id}`).set('Cookie', cookie(otherOwnerId)).send({ isActive: false }).expect(403);
        await request(app.getHttpServer()).delete(`${base}/${template.id}`).set('Cookie', cookie(otherOwnerId)).expect(403);
        const settings = { id: workspace.id, name: 'Shared settings' };
        await request(app.getHttpServer()).patch('/workspace/update').set('Cookie', cookie(otherOwnerId)).send(settings).expect(403);
        permissions.workspace.edit = true;
        permissions.recurring.add = true;
        permissions.expense.add = true;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).patch('/workspace/update').set('Cookie', cookie(otherOwnerId)).send(settings).expect(200);
        await request(app.getHttpServer()).post(`${base}/generate`).set('Cookie', cookie(otherOwnerId)).send({ cycleStart: '2026-12-05' }).expect(403);
        expect(await db.getRepository(FinanceEntry).countBy({ workspaceId: workspace.id })).toBe(0);
        expect(await db.getRepository(RecurringApplication).countBy({ workspaceId: workspace.id })).toBe(0);
        permissions.income.add = true;
        permissions.recurring.edit = true;
        permissions.recurring.delete = true;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).post(base).set('Cookie', cookie(otherOwnerId)).send(templateInput).expect(201);
        await request(app.getHttpServer()).post(`${base}/generate`).set('Cookie', cookie(otherOwnerId)).send({ cycleStart: '2026-12-05' }).expect(201);
        await request(app.getHttpServer()).patch(`${base}/${template.id}`).set('Cookie', cookie(otherOwnerId)).send({ isActive: false }).expect(200);
        await request(app.getHttpServer()).delete(`${base}/${template.id}`).set('Cookie', cookie(otherOwnerId)).expect(200);
        permissions.recurring.view = false;
        permissions.recurring.add = permissions.recurring.edit = permissions.recurring.delete = false;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).get(base).set('Cookie', cookie(otherOwnerId)).expect(403);
    });

    it('rejects malformed, privilege-escalating and viewless permission payloads', async () => {
        const url = `/workspace/${workspace.id}/members`;
        for (const permissions of [null, {}, [], { ...viewPermissions(), income: { view: 'true', add: false, edit: false, delete: false } }, { ...viewPermissions(), workspace: { view: true, edit: true, delete: true } }]) {
            await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ userId: otherOwnerId, permissions }).expect(400);
        }
        const permissions = viewPermissions();
        for (const module of Object.values(permissions)) module.view = false;
        await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ userId: otherOwnerId, permissions }).expect(400);
        permissions.income.view = false;
        permissions.income.add = true;
        await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ userId: otherOwnerId, permissions }).expect(400);
        const members = new WorkspaceMembersService(db);
        const outcomes = await Promise.allSettled([members.add(workspace.id, ownerId, { userId: otherOwnerId, permissions: viewPermissions() }), members.add(workspace.id, ownerId, { userId: otherOwnerId, permissions: viewPermissions() })]);
        expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        expect(await db.getRepository(WorkspaceMember).countBy({ workspaceId: workspace.id })).toBe(1);
        await db.getRepository(Workspace).delete(workspace.id);
        expect(await db.getRepository(WorkspaceMember).countBy({ workspaceId: workspace.id })).toBe(0);
    });

    it('serves authenticated CRUD and recurring routes with the frontend response envelope', async () => {
        const url = `/workspace/${workspace.id}/finance`;
        await request(app.getHttpServer()).get(`${url}/entries`).expect(401);
        await request(app.getHttpServer()).post(`${url}/entries`).set('Cookie', cookie()).send({ ...expense, amount: -1 }).expect(400);
        const created = await request(app.getHttpServer()).post(`${url}/entries`).set('Cookie', cookie()).send(expense).expect(201);
        expect(created.body).toMatchObject({ success: true, data: { name: expense.name, amount: expense.amount } });
        const id: string = created.body.data.id;
        const listed = await request(app.getHttpServer()).get(`${url}/entries`).set('Cookie', cookie()).expect(200);
        expect(listed.body.data).toHaveLength(1);
        await request(app.getHttpServer()).patch(`${url}/entries/${id}`).set('Cookie', cookie()).send({ amount: 500 }).expect(200);
        await request(app.getHttpServer()).delete(`${url}/entries/${id}`).set('Cookie', cookie()).expect(200);
        await request(app.getHttpServer()).get(`${url}/entries`).set('Cookie', cookie(otherOwnerId)).expect(404);
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'SIP', kind: 'savings' });
        await request(app.getHttpServer()).post(`${url}/recurring`).set('Cookie', cookie()).send({
            name: 'SIP', kind: 'savings', categoryId: category.id, amount: 500, budgetGroup: 'savings', notes: '',
        }).expect(201);
        const generated = await request(app.getHttpServer()).post(`${url}/recurring/generate`).set('Cookie', cookie()).send({ cycleStart: '2026-12-05' }).expect(201);
        expect(generated.body).toMatchObject({ success: true, data: { count: 1 } });
        const recurring = await request(app.getHttpServer()).get(`${url}/recurring`).set('Cookie', cookie()).expect(200);
        expect(recurring.body.data.templates).toHaveLength(1);
        expect(recurring.body.data.applications).toHaveLength(1);
    });

    it('persists CRUD across service instances and isolates both owners and workspace records', async () => {
        const created = await finance.createEntry(workspace.id, ownerId, expense);
        const freshService = new FinanceService(db);
        expect(await freshService.entries(workspace.id, ownerId)).toMatchObject([{ id: created.id, amount: 125.50, date: expense.date }]);
        await expect(finance.entries(workspace.id, otherOwnerId)).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.createEntry(workspace.id, otherOwnerId, expense)).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.updateEntry(otherWorkspace.id, otherOwnerId, created.id, { amount: 1 })).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.deleteEntry(workspace.id, otherOwnerId, created.id)).rejects.toBeInstanceOf(NotFoundException);
        expect(await finance.updateEntry(workspace.id, ownerId, created.id, { amount: 200 })).toMatchObject({ amount: 200 });
        await finance.deleteEntry(workspace.id, ownerId, created.id);
        expect(await freshService.entries(workspace.id, ownerId)).toEqual([]);
    });

    it('creates immutable cycle allotments through authenticated APIs without creating actual finance records', async () => {
        const template = await createTemplate(workspace.id, ownerId, { name: 'Recharge', kind: 'expense', amount: 2000, budgetGroup: 'needs', notes: '' });
        await createTemplate(workspace.id, ownerId, { name: 'Paused', kind: 'expense', amount: 100, budgetGroup: 'needs', isActive: false });
        const url = `/workspace/${workspace.id}/finance/recurring/allotments`;
        await request(app.getHttpServer()).get(url).expect(401);
        await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ cycleStart: '2026-12-01' }).expect(400);
        await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ cycleStart: '2026-02-30' }).expect(400);
        const created = await request(app.getHttpServer()).post(url).set('Cookie', cookie()).send({ cycleStart: '2026-12-05' }).expect(201);
        expect(created.body.data).toEqual([expect.objectContaining({ id: template.id, name: 'Recharge', allottedAmount: 2000, actualAmount: 0, cycleStart: '2026-12-05' })]);
        expect(await db.getRepository(FinanceEntry).count()).toBe(0);
        const results = await Promise.all([finance.createAllotments(workspace.id, ownerId, '2026-12-05'), finance.createAllotments(workspace.id, ownerId, '2026-12-05')]);
        expect(results.every(rows => rows.length === 1)).toBe(true);
        expect(await db.getRepository(RecurringAllotment).count()).toBe(1);
        await finance.updateTemplate(workspace.id, ownerId, template.id, { name: 'Edited recharge', amount: 3000 });
        expect(await finance.createAllotments(workspace.id, ownerId, '2026-12-05')).toMatchObject([{ name: 'Recharge', allottedAmount: 2000 }]);
        expect(await finance.createAllotments(workspace.id, ownerId, '2027-01-05')).toMatchObject([{ name: 'Edited recharge', allottedAmount: 3000 }]);
        await finance.deleteTemplate(workspace.id, ownerId, template.id);
        const loaded = await request(app.getHttpServer()).get(`${url}?cycleStart=2026-12-05`).set('Cookie', cookie()).expect(200);
        expect(loaded.body.data).toMatchObject([{ id: template.id, name: 'Recharge', allottedAmount: 2000 }]);
        expect(await new FinanceService(db).allotments(workspace.id, ownerId)).toHaveLength(2);
    });

    it('persists template defaults and records future-cycle actuals without changing existing allotments or confirming them automatically', async () => {
        const base = `/workspace/${workspace.id}/finance/recurring`;
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'Recharge', kind: 'expense' });
        const input = { name: 'Recharge', kind: 'expense', categoryId: category.id, amount: 2000, budgetGroup: 'needs' };
        const templates: RecurringTemplate[] = [];
        for (const defaults of [
            { defaultPaymentStatus: 'paid', defaultPartialAmount: 0 },
            { defaultPaymentStatus: 'partial', defaultPartialAmount: 500.55 },
            { defaultPaymentStatus: 'unpaid', defaultPartialAmount: 0 },
        ]) {
            const response = await request(app.getHttpServer()).post(base).set('Cookie', cookie()).send({ ...input, ...defaults }).expect(201);
            expect(response.body.data).toMatchObject(defaults);
            templates.push(response.body.data);
        }
        const [paid, partial, unpaid] = templates;
        const december = await finance.createAllotments(workspace.id, ownerId, '2026-12-05');
        expect(december.find(row => row.id === paid.id)).toMatchObject({ actualAmount: 2000, allottedAmount: 2000 });
        expect(december.find(row => row.id === partial.id)).toMatchObject({ actualAmount: 500.55 });
        expect(december.find(row => row.id === unpaid.id)).toMatchObject({ actualAmount: 0 });
        expect(december.every(row => row.appliedAmount === undefined)).toBe(true);
        const initialRecords = await finance.entries(workspace.id, ownerId);
        expect(initialRecords).toHaveLength(2);
        expect(initialRecords.find(row => row.recurringTemplateId === partial.id)).toMatchObject({ amount: 500.55, recurringStatus: 'partial' });
        await finance.updateActual(workspace.id, ownerId, partial.id, { cycleStart: '2026-12-05', actualAmount: 100 });
        await request(app.getHttpServer()).patch(`${base}/${paid.id}`).set('Cookie', cookie()).send({ amount: 3000 }).expect(200);
        await request(app.getHttpServer()).patch(`${base}/${partial.id}`).set('Cookie', cookie()).send({ defaultPartialAmount: 600 }).expect(200);
        const repeated = await finance.createAllotments(workspace.id, ownerId, '2026-12-05');
        expect(repeated.find(row => row.id === paid.id)).toMatchObject({ actualAmount: 2000, allottedAmount: 2000 });
        expect(repeated.find(row => row.id === partial.id)).toMatchObject({ actualAmount: 100 });
        const january = await new FinanceService(db).createAllotments(workspace.id, ownerId, '2027-01-05');
        expect(january.find(row => row.id === paid.id)).toMatchObject({ actualAmount: 3000, allottedAmount: 3000 });
        expect(january.find(row => row.id === partial.id)).toMatchObject({ actualAmount: 600 });
        expect(january.find(row => row.id === unpaid.id)).toMatchObject({ actualAmount: 0 });
        expect((await finance.applyAllotments(workspace.id, ownerId, '2026-12-05')).count).toBe(1);
        expect((await finance.applyAllotments(workspace.id, ownerId, '2026-12-05')).count).toBe(0);
        expect((await finance.entries(workspace.id, ownerId)).map(row => row.amount).sort((a, b) => a - b)).toEqual([100, 600, 2000, 3000]);
        await request(app.getHttpServer()).patch(`${base}/${partial.id}`).set('Cookie', cookie()).send({ defaultPaymentStatus: 'paid' }).expect(200);
        const loaded = await new FinanceService(db).recurring(workspace.id, ownerId);
        expect(loaded.templates.find(row => row.id === partial.id)).toMatchObject({ defaultPaymentStatus: 'paid', defaultPartialAmount: 0 });
    });

    it('rejects inconsistent partial defaults and amount reductions without overwriting saved templates', async () => {
        const base = `/workspace/${workspace.id}/finance/recurring`;
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'Recharge', kind: 'expense' });
        const input = { name: 'Recharge', kind: 'expense', categoryId: category.id, amount: 2000, budgetGroup: 'needs' };
        for (const defaults of [
            { defaultPaymentStatus: 'partial' },
            { defaultPaymentStatus: 'partial', defaultPartialAmount: 0 },
            { defaultPaymentStatus: 'partial', defaultPartialAmount: 2000 },
            { defaultPaymentStatus: 'partial', defaultPartialAmount: 2001 },
            { defaultPaymentStatus: 'paid', defaultPartialAmount: 500 },
            { defaultPaymentStatus: 'unpaid', defaultPartialAmount: 500 },
        ]) {
            await request(app.getHttpServer()).post(base).set('Cookie', cookie()).send({ ...input, ...defaults }).expect(400);
        }
        expect(await db.getRepository(RecurringTemplate).count()).toBe(0);
        const template = await createTemplate(workspace.id, ownerId, { name: 'Recharge', kind: 'expense', budgetGroup: 'needs', amount: 2000, defaultPaymentStatus: 'partial', defaultPartialAmount: 500 });
        await request(app.getHttpServer()).patch(`${base}/${template.id}`).set('Cookie', cookie()).send({ amount: 500 }).expect(400);
        expect(await db.getRepository(RecurringTemplate).findOneByOrFail({ id: template.id })).toMatchObject({ amount: 2000, defaultPartialAmount: 500 });
    });

    it('records paid and partial actuals for 100 templates in one batch without doubling them on paid confirmation', async () => {
        const category = await finance.createCategory(workspace.id, ownerId, { name: 'Batch expenses', kind: 'expense' });
        await Promise.all(Array.from({ length: 100 }, (_, index) => finance.createTemplate(workspace.id, ownerId, {
            name: `Recurring ${index}`, kind: 'expense', amount: 2000, budgetGroup: 'needs',
            categoryId: category.id,
            defaultPaymentStatus: index % 3 === 0 ? 'paid' : index % 3 === 1 ? 'partial' : 'unpaid',
            defaultPartialAmount: index % 3 === 1 ? 500 : 0,
        })));
        const base = `/workspace/${workspace.id}/finance/recurring/allotments`;
        const cycleStart = '2026-12-05';
        const response = await request(app.getHttpServer()).post(base).set('Cookie', cookie()).send({ cycleStart }).expect(201);
        const rows: Awaited<ReturnType<FinanceService['allotments']>> = response.body.data;
        expect(rows).toHaveLength(100);
        expect(rows.filter(row => row.actualAmount === 2000)).toHaveLength(34);
        expect(rows.filter(row => row.actualAmount === 500)).toHaveLength(33);
        expect(rows.filter(row => row.actualAmount === 0)).toHaveLength(33);
        const recorded = await finance.entries(workspace.id, ownerId);
        expect(recorded).toHaveLength(67);
        expect(recorded.reduce((sum, row) => sum + row.amount, 0)).toBe(84500);
        const submitted = await request(app.getHttpServer()).post(`${base}/apply`).set('Cookie', cookie()).send({ cycleStart }).expect(201);
        expect(submitted.body.data.count).toBe(34);
        expect(await finance.entries(workspace.id, ownerId)).toEqual(recorded);
        expect((await finance.createAllotments(workspace.id, ownerId, cycleStart))).toHaveLength(100);
        expect((await finance.applyAllotments(workspace.id, ownerId, cycleStart)).count).toBe(0);
    });

    it('records partial statuses immediately and confirms only paid items without duplicating generated records', async () => {
        const template = await createTemplate(workspace.id, ownerId, { name: 'Recharge', kind: 'expense', amount: 2000, budgetGroup: 'needs', notes: '' });
        const unpaid = await createTemplate(workspace.id, ownerId, { name: 'Unpaid', kind: 'savings', amount: 500, budgetGroup: 'savings', notes: '' });
        await finance.generate(workspace.id, ownerId, '2026-12-05');
        await finance.createAllotments(workspace.id, ownerId, '2026-12-05');
        const base = `/workspace/${workspace.id}/finance`;
        const actualUrl = `${base}/recurring/allotments/${template.id}`;
        const cycleStart = '2026-12-05';
        await request(app.getHttpServer()).patch(actualUrl).set('Cookie', cookie()).send({ cycleStart, actualAmount: 500.55 }).expect(200);
        expect(await finance.entries(workspace.id, ownerId)).toMatchObject([{ amount: 500.55, recurringStatus: 'partial', recurringAllottedAmount: 2000 }]);
        await request(app.getHttpServer()).patch(actualUrl).set('Cookie', cookie()).send({ cycleStart, actualAmount: 2000, appliedAmount: 2000 }).expect(400);
        const zero = await request(app.getHttpServer()).post(`${base}/recurring/allotments/apply`).set('Cookie', cookie()).send({ cycleStart }).expect(201);
        expect(zero.body.data.count).toBe(0);
        await request(app.getHttpServer()).patch(actualUrl).set('Cookie', cookie()).send({ cycleStart, actualAmount: 2000 }).expect(200);
        expect(await finance.entries(workspace.id, ownerId)).toMatchObject([{ amount: 2000, recurringStatus: 'paid' }]);
        const results = await Promise.all([finance.applyAllotments(workspace.id, ownerId, cycleStart), finance.applyAllotments(workspace.id, ownerId, cycleStart)]);
        expect(results.map(result => result.count).sort((a, b) => a - b)).toEqual([0, 1]);
        expect(results[0].allotments.find(row => row.id === unpaid.id)?.appliedAmount).toBeUndefined();
        const records = await request(app.getHttpServer()).get(`${base}/entries`).set('Cookie', cookie()).expect(200);
        expect(records.body.data).toMatchObject([{ amount: 2000, kind: 'expense', isRecurringAllotment: true, recurringTemplateId: template.id, date: cycleStart }]);
        expect(records.body.data).toHaveLength(1);
        expect(await db.getRepository(FinanceEntry).count()).toBe(2);
        const row = await db.getRepository(RecurringAllotment).findOneByOrFail({ workspaceId: workspace.id, templateId: template.id });
        await request(app.getHttpServer()).patch(`${base}/entries/${row.id}`).set('Cookie', cookie()).send({ amount: 10 }).expect(404);
        await request(app.getHttpServer()).patch(actualUrl).set('Cookie', cookie()).send({ cycleStart, actualAmount: 0 }).expect(200);
        expect(await finance.entries(workspace.id, ownerId)).toEqual([]);
        expect((await finance.applyAllotments(workspace.id, ownerId, cycleStart)).count).toBe(0);
        expect((await finance.allotments(workspace.id, ownerId, cycleStart)).find(item => item.id === template.id)?.allottedAmount).toBe(2000);
    });

    it.each(financeKinds)('records %s actuals immediately across unpaid, partial, paid, excess, and unpaid transitions', async kind => {
        const template = await createTemplate(workspace.id, ownerId, {
            name: `${kind} recurring`, kind, amount: 2000, budgetGroup: kind === 'savings' ? 'savings' : 'needs',
        });
        const cycleStart = '2026-12-05';
        await finance.createAllotments(workspace.id, ownerId, cycleStart);
        const base = `/workspace/${workspace.id}/finance`;
        const statusUrl = `${base}/recurring/allotments/${template.id}`;
        expect(await finance.entries(workspace.id, ownerId)).toEqual([]);
        for (const [actualAmount, recurringStatus] of [[500.55, 'partial'], [2000, 'paid'], [2000.01, 'paid'], [2500.55, 'paid']] as const) {
            await request(app.getHttpServer()).patch(statusUrl).set('Cookie', cookie()).send({ cycleStart, actualAmount }).expect(200);
            const records = await request(app.getHttpServer()).get(`${base}/entries`).set('Cookie', cookie()).expect(200);
            expect(records.body.data).toHaveLength(1);
            expect(records.body.data[0]).toMatchObject({
                amount: actualAmount, kind, recurringStatus, recurringAllottedAmount: 2000,
                isRecurringAllotment: true, recurringTemplateId: template.id, date: cycleStart,
            });
        }
        const loaded = await new FinanceService(db).allotments(workspace.id, ownerId, cycleStart);
        expect(loaded).toMatchObject([{ actualAmount: 2500.55, allottedAmount: 2000 }]);
        const paidRecords = await finance.entries(workspace.id, ownerId);
        const confirmed = await finance.applyAllotments(workspace.id, ownerId, cycleStart);
        expect(confirmed.count).toBe(1);
        expect(confirmed.allotments).toMatchObject([{ actualAmount: 2500.55, appliedAmount: 2500.55, allottedAmount: 2000 }]);
        expect((await finance.applyAllotments(workspace.id, ownerId, cycleStart)).count).toBe(0);
        expect(await finance.entries(workspace.id, ownerId)).toEqual(paidRecords);
        await expect(db.getRepository(RecurringAllotment).update({ workspaceId: workspace.id, templateId: template.id }, { actualAmount: -1 })).rejects.toMatchObject({ driverError: { code: '23514' } });
        await expect(db.getRepository(RecurringAllotment).update({ workspaceId: workspace.id, templateId: template.id }, { appliedAmount: -1 })).rejects.toMatchObject({ driverError: { code: '23514' } });
        await request(app.getHttpServer()).patch(statusUrl).set('Cookie', cookie()).send({ cycleStart, actualAmount: 250 }).expect(200);
        expect(await finance.entries(workspace.id, ownerId)).toMatchObject([{ amount: 250, recurringStatus: 'partial' }]);
        await request(app.getHttpServer()).patch(statusUrl).set('Cookie', cookie()).send({ cycleStart, actualAmount: 0 }).expect(200);
        expect(await finance.entries(workspace.id, ownerId)).toEqual([]);
        expect((await finance.allotments(workspace.id, ownerId, cycleStart))[0].allottedAmount).toBe(2000);
    });

    it('shares recurring states by workspace, enforces recurring permissions, and exposes paid totals to finance-only viewers', async () => {
        const template = await createTemplate(workspace.id, ownerId, { name: 'Recharge', kind: 'expense', amount: 2000, budgetGroup: 'needs' });
        await finance.createAllotments(workspace.id, ownerId, '2026-12-05');
        const permissions = viewPermissions();
        const members = new WorkspaceMembersService(db);
        const member = await members.add(workspace.id, ownerId, { userId: otherOwnerId, permissions });
        const url = `/workspace/${workspace.id}/finance/recurring/allotments`;
        const cycleStart = '2026-12-05';
        await request(app.getHttpServer()).get(url).set('Cookie', cookie(otherOwnerId)).expect(200);
        await request(app.getHttpServer()).post(url).set('Cookie', cookie(otherOwnerId)).send({ cycleStart }).expect(403);
        await request(app.getHttpServer()).patch(`${url}/${template.id}`).set('Cookie', cookie(otherOwnerId)).send({ cycleStart, actualAmount: 2000 }).expect(403);
        await request(app.getHttpServer()).post(`${url}/apply`).set('Cookie', cookie(otherOwnerId)).send({ cycleStart }).expect(403);
        permissions.recurring.edit = true;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).patch(`${url}/${template.id}`).set('Cookie', cookie(otherOwnerId)).send({ cycleStart, actualAmount: 2000 }).expect(200);
        await request(app.getHttpServer()).post(`${url}/apply`).set('Cookie', cookie(otherOwnerId)).send({ cycleStart }).expect(201);
        expect(await finance.allotments(workspace.id, ownerId, cycleStart)).toMatchObject([{ actualAmount: 2000, appliedAmount: 2000 }]);
        permissions.recurring.view = false;
        permissions.recurring.edit = false;
        permissions.income.view = false;
        permissions.savings.view = false;
        await members.update(workspace.id, ownerId, member.id, { permissions });
        await request(app.getHttpServer()).get(url).set('Cookie', cookie(otherOwnerId)).expect(403);
        const records = await request(app.getHttpServer()).get(`/workspace/${workspace.id}/finance/entries`).set('Cookie', cookie(otherOwnerId)).expect(200);
        expect(records.body.data).toMatchObject([{ kind: 'expense', amount: 2000, isRecurringAllotment: true }]);
        await finance.updateActual(workspace.id, ownerId, template.id, { cycleStart, actualAmount: 500 });
        const partialRecords = await request(app.getHttpServer()).get(`/workspace/${workspace.id}/finance/entries`).set('Cookie', cookie(otherOwnerId)).expect(200);
        expect(partialRecords.body.data).toMatchObject([{ kind: 'expense', amount: 500, recurringStatus: 'partial', recurringAllottedAmount: 2000 }]);
        await request(app.getHttpServer()).delete(`/workspace/${workspace.id}/members/${member.id}`).set('Cookie', cookie()).expect(200);
        await request(app.getHttpServer()).get(url).set('Cookie', cookie(otherOwnerId)).expect(404);
    });

    it('isolates recurring allotment workspaces and atomically rejects invalid template groups', async () => {
        const template = await createTemplate(workspace.id, ownerId, { name: 'Recharge', kind: 'expense', amount: 2000, budgetGroup: 'needs' });
        await finance.createAllotments(workspace.id, ownerId, '2026-12-05');
        await expect(finance.allotments(workspace.id, otherOwnerId)).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.createAllotments(workspace.id, otherOwnerId, '2026-12-05')).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.updateActual(otherWorkspace.id, otherOwnerId, template.id, { cycleStart: '2026-12-05', actualAmount: 2000 })).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.applyAllotments(workspace.id, otherOwnerId, '2026-12-05')).rejects.toBeInstanceOf(NotFoundException);
        await createTemplate(workspace.id, ownerId, { name: 'Debt', kind: 'expense', amount: 500, budgetGroup: 'debt' });
        await db.getRepository(Workspace).update(workspace.id, { budgetRule: BudgetRule.RULE_70_20_10 });
        await expect(finance.createAllotments(workspace.id, ownerId, '2027-01-05')).rejects.toBeInstanceOf(BadRequestException);
        expect(await finance.allotments(workspace.id, ownerId, '2027-01-05')).toEqual([]);
        await db.getRepository(Workspace).delete(workspace.id);
        expect(await db.getRepository(RecurringAllotment).count()).toBe(0);
    });

    it('keeps savings separate and permits expenses over budget but not groups outside the rule', async () => {
        await finance.createEntry(workspace.id, ownerId, { ...expense, amount: 99999 });
        await finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'savings', budgetGroup: 'savings' });
        await expect(finance.createEntry(workspace.id, ownerId, { ...expense, budgetGroup: 'savings' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'savings' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(finance.createEntry(otherWorkspace.id, otherOwnerId, { ...expense, budgetGroup: 'debt' })).rejects.toBeInstanceOf(BadRequestException);
        expect((await finance.entries(workspace.id, ownerId)).map((item) => item.kind).sort()).toEqual(['expense', 'savings']);
    });

    it('generates once under concurrent requests, retaining application history after edits and deletes', async () => {
        const template = await createTemplate(workspace.id, ownerId, { ...expense, kind: 'savings', budgetGroup: 'savings' });
        const results = await Promise.all([
            finance.generate(workspace.id, ownerId, '2026-12-05'),
            finance.generate(workspace.id, ownerId, '2026-12-05'),
        ]);
        expect(results.map((result) => result.count).sort((a, b) => a - b)).toEqual([0, 1]);
        const [generated] = await finance.entries(workspace.id, ownerId);
        expect(generated).toMatchObject({ date: '2026-12-05', recurringTemplateId: template.id, kind: 'savings' });
        await finance.updateEntry(workspace.id, ownerId, generated.id, { date: '2026-12-10', amount: 300 });
        await finance.updateTemplate(workspace.id, ownerId, template.id, { amount: 500 });
        expect(await finance.generate(workspace.id, ownerId, '2026-12-05')).toEqual({ count: 0 });
        await finance.deleteEntry(workspace.id, ownerId, generated.id);
        expect(await finance.generate(workspace.id, ownerId, '2026-12-05')).toEqual({ count: 0 });
        expect(await finance.generate(workspace.id, ownerId, '2027-01-05')).toEqual({ count: 1 });
        expect(await finance.entries(workspace.id, ownerId)).toMatchObject([{ amount: 500 }]);
        await finance.deleteTemplate(workspace.id, ownerId, template.id);
        const state = await finance.recurring(workspace.id, ownerId);
        expect(state.templates).toEqual([]);
        expect(state.applications).toHaveLength(2);
        expect(await finance.entries(workspace.id, ownerId)).toHaveLength(1);
    });

    it('prevents partial generation when a rule changes and allows pausing invalid templates', async () => {
        await createTemplate(workspace.id, ownerId, expense);
        const debt = await createTemplate(workspace.id, ownerId, { ...expense, budgetGroup: 'debt' });
        await db.getRepository(Workspace).update(workspace.id, { budgetRule: BudgetRule.RULE_70_20_10 });
        await expect(finance.generate(workspace.id, ownerId, '2026-12-05')).rejects.toBeInstanceOf(BadRequestException);
        expect(await finance.entries(workspace.id, ownerId)).toEqual([]);
        expect((await finance.recurring(workspace.id, ownerId)).applications).toEqual([]);
        await finance.updateTemplate(workspace.id, ownerId, debt.id, { isActive: false });
        await expect(finance.updateTemplate(workspace.id, ownerId, debt.id, { isActive: true })).rejects.toBeInstanceOf(BadRequestException);
        expect(await finance.generate(workspace.id, ownerId, '2026-12-05')).toEqual({ count: 1 });
        await expect(finance.generate(workspace.id, ownerId, '2026-12-01')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('scopes recurring operations and cascades all financial data when a workspace is deleted', async () => {
        const template = await createTemplate(workspace.id, ownerId, expense);
        await expect(finance.recurring(workspace.id, otherOwnerId)).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.createTemplate(workspace.id, otherOwnerId, expense)).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.updateTemplate(otherWorkspace.id, otherOwnerId, template.id, { isActive: false })).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.deleteTemplate(workspace.id, otherOwnerId, template.id)).rejects.toBeInstanceOf(NotFoundException);
        await expect(finance.generate(workspace.id, otherOwnerId, '2026-12-05')).rejects.toBeInstanceOf(NotFoundException);
        await finance.generate(workspace.id, ownerId, '2026-12-05');
        await db.getRepository(Workspace).delete(workspace.id);
        expect(await db.getRepository(FinanceEntry).count()).toBe(0);
        expect(await db.getRepository(RecurringTemplate).count()).toBe(0);
        expect(await db.getRepository(RecurringApplication).count()).toBe(0);
    });

    it('checks merged workspace allocations without resetting omitted settings', async () => {
        const workspaces = new WorkspaceService(db.getRepository(Workspace));
        await workspaces.update(workspace.id, {
            id: workspace.id, essentialExpenseTargetPerMonth: 5000, savingsContributionPerMonth: 5000,
        }, ownerId);
        await expect(workspaces.update(workspace.id, {
            id: workspace.id, debtPartialPayment: 0.01,
        }, ownerId)).rejects.toBeInstanceOf(BadRequestException);
        await workspaces.update(workspace.id, { id: workspace.id, name: 'Renamed' }, ownerId);
        expect(await db.getRepository(Workspace).findOneByOrFail({ id: workspace.id })).toMatchObject({
            cycleStartDate: 5, budgetRule: BudgetRule.RULE_50_20_20_10,
        });
    });

    it('keeps entity defaults on workspace creation and checks allocation cents exactly', async () => {
        const workspaces = new WorkspaceService(db.getRepository(Workspace));
        const result = await workspaces.create({
            name: 'Fractional budget', budgetRule: BudgetRule.RULE_30_20_40_10,
            incomePerMonth: 0.30, essentialExpenseTargetPerMonth: 0.10, savingsContributionPerMonth: 0.20,
        }, ownerId);
        expect(result.data).toMatchObject({ currency: 'INR', cycleStartDate: 1, havingLiabilities: false });
        await expect(workspaces.create({
            name: 'Over budget', incomePerMonth: 0.30, essentialExpenseTargetPerMonth: 0.11, savingsContributionPerMonth: 0.20,
        }, ownerId)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('validates concurrent workspace edits against the latest committed allocations', async () => {
        const workspaces = new WorkspaceService(db.getRepository(Workspace));
        const results = await Promise.allSettled([
            workspaces.update(workspace.id, { id: workspace.id, essentialExpenseTargetPerMonth: 6000 }, ownerId),
            workspaces.update(workspace.id, { id: workspace.id, discretionaryExpenseTargetPerMonth: 6000 }, ownerId),
        ]);
        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    });

    it('persists custom splits, preserves partial updates, and uses custom Debt in finance validation', async () => {
        const workspaces = new WorkspaceService(db.getRepository(Workspace));
        const customBudgetPercentages = { needs: 55, wants: 15, savings: 25, debt: 5 };
        const created = await workspaces.create({
            name: 'Custom budget', budgetRule: BudgetRule.CUSTOM, customBudgetPercentages,
            incomePerMonth: 10000,
        }, ownerId);
        const id = created.data!.id;
        await workspaces.update(id, { id, name: 'Updated custom budget' }, ownerId);
        expect(await db.getRepository(Workspace).findOneByOrFail({ id })).toMatchObject({
            budgetRule: BudgetRule.CUSTOM, customBudgetPercentages,
        });
        await finance.createEntry(id, ownerId, { ...expense, budgetGroup: 'debt' });
        await expect(finance.createEntry(id, ownerId, { ...expense, budgetGroup: 'savings' }))
            .rejects.toBeInstanceOf(BadRequestException);
        await finance.createEntry(id, ownerId, { ...expense, kind: 'savings', budgetGroup: 'savings' });
        await workspaces.update(id, { id, customBudgetPercentages: { needs: 60, wants: 15, savings: 25, debt: 0 } }, ownerId);
        await expect(finance.createEntry(id, ownerId, { ...expense, budgetGroup: 'debt' }))
            .rejects.toBeInstanceOf(BadRequestException);
        await workspaces.update(id, { id, budgetRule: BudgetRule.RULE_50_30_20 }, ownerId);
        expect(await db.getRepository(Workspace).findOneByOrFail({ id })).toMatchObject({
            budgetRule: BudgetRule.RULE_50_30_20, customBudgetPercentages: null,
        });
    });

    it('round-trips custom percentages through authenticated workspace HTTP routes', async () => {
        const customBudgetPercentages = { needs: 55, wants: 15, savings: 25, debt: 5 };
        const created = await request(app.getHttpServer()).post('/workspace/create').set('Cookie', cookie()).send({
            name: 'Custom API budget', budgetRule: 'custom', customBudgetPercentages, incomePerMonth: 10000,
        }).expect(201);
        const id = created.body.data.id;
        const loaded = await request(app.getHttpServer()).get('/workspace/get-all-workspace-by-id').set('Cookie', cookie()).expect(200);
        expect(loaded.body.data).toEqual(expect.arrayContaining([expect.objectContaining({
            id, budgetRule: 'custom', customBudgetPercentages,
        })]));
        await request(app.getHttpServer()).patch('/workspace/update').set('Cookie', cookie()).send({
            id, customBudgetPercentages: { needs: 55, wants: 15, savings: 20, debt: 5 },
        }).expect(400);
        expect(await db.getRepository(Workspace).findOneByOrFail({ id })).toMatchObject({ customBudgetPercentages });
    });

    it('migrates a preset-only workspace schema without changing existing records', async () => {
        const legacySchema = `custom_migration_${randomUUID().replaceAll('-', '')}`;
        const runner = db.createQueryRunner();
        await runner.connect();
        try {
            await runner.query(`CREATE SCHEMA "${legacySchema}"`);
            await runner.query(`SET search_path TO "${legacySchema}"`);
            await runner.query(`CREATE TYPE budget_rule_enum AS ENUM ('50-30-20')`);
            await runner.query(`CREATE TABLE workspace (name text, "budgetRule" budget_rule_enum)`);
            await runner.query(`INSERT INTO workspace VALUES ('Existing workspace', '50-30-20')`);
            const migration = await readFile(new URL('../database/custom-budget-rules.sql', import.meta.url), 'utf8');
            await runner.query(migration);
            await runner.query(migration);
            expect(await runner.query('SELECT * FROM workspace')).toEqual([{
                name: 'Existing workspace', budgetRule: '50-30-20', custom_budget_percentages: null,
            }]);
            await runner.query(`INSERT INTO workspace VALUES ('Custom workspace', 'custom', '{"needs":55,"wants":15,"savings":25,"debt":5}')`);
        } finally {
            await runner.query(`SET search_path TO public`);
            await runner.query(`DROP SCHEMA "${legacySchema}" CASCADE`);
            await runner.release();
        }
    });
});
