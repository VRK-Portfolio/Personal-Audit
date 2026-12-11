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
import { FinanceEntry, RecurringApplication, RecurringTemplate } from './finance.entity.js';
import { FinanceService } from './finance.service.js';
import { FinanceController } from './finance.controller.js';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';
import { RevokedToken } from '../auth/revocation/revoked-token.entity.js';
import { TokenRevocationService } from '../auth/revocation/token-revocation.service.js';
import { WorkspaceMember } from '../workspace/entities/workspace-member.entity.js';
import { WorkspaceMembersService } from '../workspace/workspace-members.service.js';
import { WorkspaceMembersController } from '../workspace/workspace-members.controller.js';
import { ownerAccess } from '../workspace/workspace-access.js';

describe.runIf(!!process.env.FINANCE_TEST_DATABASE_URL)('Finance PostgreSQL persistence', () => {
    const schema = `finance_test_${randomUUID().replaceAll('-', '')}`;
    const db = new DataSource({
        type: 'postgres',
        url: process.env.FINANCE_TEST_DATABASE_URL,
        schema,
        entities: [UserEntity, Workspace, WorkspaceMember, FinanceEntry, RecurringTemplate, RecurringApplication, RevokedToken],
    });
    const ownerId = randomUUID();
    const otherOwnerId = randomUUID();
    let workspace: Workspace;
    let otherWorkspace: Workspace;
    let finance: FinanceService;
    let app: INestApplication;
    const jwt = new JwtService({ secret: 'finance-test-only', signOptions: { expiresIn: '5m' } });
    const cookie = (userId = ownerId) => `accessToken=${jwt.sign({ sub: userId, email: 'owner@example.test' })}`;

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
            const membersSql = await readFile(new URL('../database/workspace-members.sql', import.meta.url), 'utf8');
            await runner.query(membersSql);
            await runner.query(membersSql);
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

    const viewPermissions = () => {
        const permissions = ownerAccess().permissions;
        for (const module of Object.values(permissions)) {
            for (const action of Object.keys(module)) Reflect.set(module, action, action === 'view');
        }
        return permissions;
    };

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
        const template = await finance.createTemplate(workspace.id, ownerId, expense);
        await finance.createTemplate(workspace.id, ownerId, { ...expense, kind: 'income' });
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
        await request(app.getHttpServer()).post(`${url}/recurring`).set('Cookie', cookie()).send({
            name: 'SIP', kind: 'savings', amount: 500, budgetGroup: 'savings', notes: '',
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

    it('keeps savings separate and permits expenses over budget but not groups outside the rule', async () => {
        await finance.createEntry(workspace.id, ownerId, { ...expense, amount: 99999 });
        await finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'savings', budgetGroup: 'savings' });
        await expect(finance.createEntry(workspace.id, ownerId, { ...expense, budgetGroup: 'savings' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(finance.createEntry(workspace.id, ownerId, { ...expense, kind: 'savings' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(finance.createEntry(otherWorkspace.id, otherOwnerId, { ...expense, budgetGroup: 'debt' })).rejects.toBeInstanceOf(BadRequestException);
        expect((await finance.entries(workspace.id, ownerId)).map((item) => item.kind).sort()).toEqual(['expense', 'savings']);
    });

    it('generates once under concurrent requests, retaining application history after edits and deletes', async () => {
        const template = await finance.createTemplate(workspace.id, ownerId, { ...expense, kind: 'savings', budgetGroup: 'savings' });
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
        await finance.createTemplate(workspace.id, ownerId, expense);
        const debt = await finance.createTemplate(workspace.id, ownerId, { ...expense, budgetGroup: 'debt' });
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
        const template = await finance.createTemplate(workspace.id, ownerId, expense);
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
