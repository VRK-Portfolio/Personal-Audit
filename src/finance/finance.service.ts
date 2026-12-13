import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, LessThanOrEqual } from 'typeorm';
import { Workspace } from '../workspace/entities/workspace.entity.js';
import { workspaceBudgetGroups } from '../workspace/enum/budget-groups.js';
import { FinanceEntry, financeKinds, RecurringAllotment, RecurringApplication, RecurringTemplate } from './finance.entity.js';
import type { FinanceKind } from './finance.entity.js';
import { canAccess, requireAccess, workspaceAccess } from '../workspace/workspace-access.js';
import type { CreateFinanceEntryDto, CreateRecurringTemplateDto, FinanceFieldsDto, UpdateFinanceEntryDto, UpdateRecurringActualDto, UpdateRecurringTemplateDto } from './finance.dto.js';

@Injectable()
export class FinanceService {
    constructor(private readonly dataSource: DataSource) {}

    private async workspace(manager: EntityManager, workspaceId: string, ownerId: string, lock = false) {
        return workspaceAccess(manager, workspaceId, ownerId, lock);
    }

    private validateGroup(workspace: Workspace, data: Pick<FinanceFieldsDto, 'kind' | 'budgetGroup'>) {
        if (data.kind === 'income') return;
        const allowed = workspaceBudgetGroups(workspace.budgetRule, workspace.customBudgetPercentages);
        if (!allowed.includes(data.budgetGroup) ||
            (data.kind === 'savings' ? data.budgetGroup !== 'savings' : data.budgetGroup === 'savings')) {
            throw new BadRequestException('Choose a budget group included in the workspace rule; Financial Goals must be recorded as savings');
        }
    }

    async entries(workspaceId: string, ownerId: string) {
        const manager = this.dataSource.manager;
        const { access } = await this.workspace(manager, workspaceId, ownerId);
        const kinds = financeKinds.filter((kind) => canAccess(access, kind, 'view'));
        if (!kinds.length) return [];
        return this.financeRecords(manager, workspaceId, kinds);
    }

    private async financeRecords(manager: EntityManager, workspaceId: string, kinds: FinanceKind[]) {
        const [entries, allotments] = await Promise.all([
            manager.find(FinanceEntry, { where: { workspaceId, kind: In(kinds) } }),
            manager.find(RecurringAllotment, { where: { workspaceId } }),
        ]);
        const overridden = new Set(allotments.map(row => `${row.templateId}:${row.cycleStart}`));
        return [
            ...entries.filter(entry => !overridden.has(`${entry.recurringTemplateId}:${entry.recurringCycleStart}`)),
            ...allotments.filter(row => kinds.includes(row.kind) && row.actualAmount > 0).map(row => ({
                id: row.id, workspaceId, name: row.name, kind: row.kind, amount: row.actualAmount,
                budgetGroup: row.budgetGroup, notes: row.notes, date: row.cycleStart,
                recurringTemplateId: row.templateId, recurringCycleStart: row.cycleStart,
                isRecurringAllotment: true as const,
                recurringStatus: row.actualAmount >= row.amount ? 'paid' as const : 'partial' as const,
                recurringAllottedAmount: row.amount,
            })),
        ].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    }

    async balance(workspaceId: string, userId: string, start: string, end: string) {
        if (start > end) throw new BadRequestException('Start date must be on or before end date');
        return this.dataSource.transaction('REPEATABLE READ', async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId);
            for (const kind of financeKinds) requireAccess(access, kind, 'view');
            const records = await this.financeRecords(manager, workspaceId, [...financeKinds]);
            let openingCents = 0;
            const movement = { income: 0, expense: 0, savings: 0 };
            for (const record of records) {
                const cents = Math.round(record.amount * 100);
                if (record.date < start) openingCents += record.kind === 'income' ? cents : -cents;
                else if (record.date <= end) movement[record.kind] += cents;
            }
            const netCents = movement.income - movement.expense - movement.savings;
            return {
                start, end, openingBalance: openingCents / 100,
                income: movement.income / 100, expenses: movement.expense / 100, savings: movement.savings / 100,
                netMovement: netCents / 100, closingBalance: (openingCents + netCents) / 100,
            };
        });
    }

    async createEntry(workspaceId: string, ownerId: string, dto: CreateFinanceEntryDto) {
        return this.dataSource.transaction(async (manager) => {
            const { workspace, access } = await this.workspace(manager, workspaceId, ownerId, true);
            requireAccess(access, dto.kind, 'add');
            this.validateGroup(workspace, dto);
            const entry = manager.create(FinanceEntry, dto);
            entry.workspaceId = workspaceId;
            return manager.save(FinanceEntry, entry);
        });
    }

    async updateEntry(workspaceId: string, ownerId: string, id: string, dto: UpdateFinanceEntryDto) {
        return this.dataSource.transaction(async (manager) => {
            const { workspace, access } = await this.workspace(manager, workspaceId, ownerId, true);
            const entry = await manager.findOneBy(FinanceEntry, { id, workspaceId });
            if (!entry) throw new NotFoundException('Record not found');
            requireAccess(access, entry.kind, 'edit');
            if (dto.kind && dto.kind !== entry.kind) {
                requireAccess(access, dto.kind, 'add');
                requireAccess(access, dto.kind, 'edit');
            }
            manager.merge(FinanceEntry, entry, dto);
            this.validateGroup(workspace, entry);
            return manager.save(FinanceEntry, entry);
        });
    }

    async deleteEntry(workspaceId: string, ownerId: string, id: string) {
        return this.dataSource.transaction(async (manager) => {
            const { access } = await this.workspace(manager, workspaceId, ownerId, true);
            const entry = await manager.findOneBy(FinanceEntry, { id, workspaceId });
            if (!entry) throw new NotFoundException('Record not found');
            requireAccess(access, entry.kind, 'delete');
            const result = await manager.delete(FinanceEntry, { id, workspaceId });
            if (!result.affected) throw new NotFoundException('Record not found');
            return { id };
        });
    }

    async recurring(workspaceId: string, ownerId: string) {
        const manager = this.dataSource.manager;
        const { access } = await this.workspace(manager, workspaceId, ownerId);
        requireAccess(access, 'recurring', 'view');
        const [templates, applications] = await Promise.all([
            manager.find(RecurringTemplate, { where: { workspaceId }, order: { name: 'ASC', id: 'ASC' } }),
            manager.find(RecurringApplication, { where: { workspaceId }, select: { templateId: true, cycleStart: true } }),
        ]);
        return { templates, applications };
    }

    async createTemplate(workspaceId: string, ownerId: string, dto: CreateRecurringTemplateDto) {
        return this.dataSource.transaction(async (manager) => {
            const { workspace, access } = await this.workspace(manager, workspaceId, ownerId, true);
            requireAccess(access, 'recurring', 'add');
            this.validateGroup(workspace, dto);
            const template = manager.create(RecurringTemplate, dto);
            template.workspaceId = workspaceId;
            this.setTemplateDefaults(template, dto);
            return manager.save(RecurringTemplate, template);
        });
    }

    async updateTemplate(workspaceId: string, ownerId: string, id: string, dto: UpdateRecurringTemplateDto) {
        return this.dataSource.transaction(async (manager) => {
            const { workspace, access } = await this.workspace(manager, workspaceId, ownerId, true);
            requireAccess(access, 'recurring', 'edit');
            const template = await manager.findOneBy(RecurringTemplate, { id, workspaceId });
            if (!template) throw new NotFoundException('Recurring item not found');
            manager.merge(RecurringTemplate, template, dto);
            this.setTemplateDefaults(template, dto);
            // Invalid old groups can still be paused after a workspace rule change.
            if (template.isActive) this.validateGroup(workspace, template);
            return manager.save(RecurringTemplate, template);
        });
    }

    async deleteTemplate(workspaceId: string, ownerId: string, id: string) {
        return this.dataSource.transaction(async (manager) => {
            const { access } = await this.workspace(manager, workspaceId, ownerId, true);
            requireAccess(access, 'recurring', 'delete');
            const result = await manager.delete(RecurringTemplate, { id, workspaceId });
            if (!result.affected) throw new NotFoundException('Recurring item not found');
            return { id };
        });
    }

    private setTemplateDefaults(template: RecurringTemplate, dto: UpdateRecurringTemplateDto) {
        const status = dto.defaultPaymentStatus ?? template.defaultPaymentStatus ?? 'unpaid';
        const partialAmount = dto.defaultPartialAmount ?? (status === 'partial' ? template.defaultPartialAmount ?? 0 : 0);
        if (status === 'partial' && (partialAmount <= 0 || partialAmount >= template.amount)) {
            throw new BadRequestException('Default partial amount must be greater than zero and below the allotted maximum');
        }
        if (status !== 'partial' && partialAmount !== 0) {
            throw new BadRequestException('A default partial amount is only allowed for partial status');
        }
        template.defaultPaymentStatus = status;
        template.defaultPartialAmount = partialAmount;
    }

    private allotmentView(row: RecurringAllotment) {
        return {
            id: row.templateId, name: row.name, kind: row.kind, budgetGroup: row.budgetGroup,
            notes: row.notes, allottedAmount: row.amount, actualAmount: row.actualAmount,
            appliedAmount: row.appliedAmount ?? undefined, cycleStart: row.cycleStart,
        };
    }

    async allotments(workspaceId: string, userId: string, cycleStart?: string) {
        const manager = this.dataSource.manager;
        const { access } = await this.workspace(manager, workspaceId, userId);
        requireAccess(access, 'recurring', 'view');
        const rows = await manager.find(RecurringAllotment, {
            where: { workspaceId, ...(cycleStart ? { cycleStart } : {}) },
            order: { cycleStart: 'DESC', name: 'ASC', id: 'ASC' },
        });
        return rows.map(row => this.allotmentView(row));
    }

    async recurringHistory(workspaceId: string, userId: string, cycleStart: string) {
        const manager = this.dataSource.manager;
        const { access } = await this.workspace(manager, workspaceId, userId);
        requireAccess(access, 'recurring', 'view');
        const rows = await manager.find(RecurringAllotment, {
            where: { workspaceId, cycleStart: LessThanOrEqual(cycleStart) },
            order: { cycleStart: 'DESC', name: 'ASC', id: 'ASC' },
        });
        const items = new Map<string, {
            id: string; name: string; kind: FinanceKind;
            currentActual: number; totalActual: number; totalAllotted: number; priorOutstanding: number;
            outstandingCycles: (ReturnType<FinanceService['allotmentView']> & { remaining: number })[];
        }>();
        for (const row of rows) {
            let item = items.get(row.templateId);
            if (!item) {
                item = { id: row.templateId, name: row.name, kind: row.kind, currentActual: 0, totalActual: 0, totalAllotted: 0, priorOutstanding: 0, outstandingCycles: [] };
                items.set(row.templateId, item);
            }
            const actualCents = Math.round(row.actualAmount * 100);
            const allottedCents = Math.round(row.amount * 100);
            item.totalActual += actualCents;
            item.totalAllotted += allottedCents;
            if (row.cycleStart === cycleStart) item.currentActual += actualCents;
            else {
                const remaining = Math.max(0, allottedCents - actualCents);
                item.priorOutstanding += remaining;
                if (remaining > 0) item.outstandingCycles.push({ ...this.allotmentView(row), remaining: remaining / 100 });
            }
        }
        return [...items.values()].map(item => ({
            ...item, currentActual: item.currentActual / 100, totalActual: item.totalActual / 100,
            totalAllotted: item.totalAllotted / 100, priorOutstanding: item.priorOutstanding / 100,
        })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    }

    async createAllotments(workspaceId: string, userId: string, cycleStart: string) {
        return this.dataSource.transaction(async manager => {
            const { workspace, access } = await this.workspace(manager, workspaceId, userId, true);
            requireAccess(access, 'recurring', 'add');
            if (Number(cycleStart.slice(8, 10)) !== workspace.cycleStartDate) {
                throw new BadRequestException('Allotment date must be the first day of a workspace cycle');
            }
            const [templates, rows] = await Promise.all([
                manager.find(RecurringTemplate, { where: { workspaceId, isActive: true }, order: { name: 'ASC', id: 'ASC' } }),
                manager.find(RecurringAllotment, { where: { workspaceId, cycleStart } }),
            ]);
            const existing = new Set(rows.map(row => row.templateId));
            const pending = templates.filter(template => !existing.has(template.id));
            for (const template of pending) this.validateGroup(workspace, template);
            for (const template of pending) {
                const { name, kind, amount, budgetGroup, notes } = template;
                rows.push(await manager.save(RecurringAllotment, manager.create(RecurringAllotment, {
                    workspaceId, templateId: template.id, cycleStart, name, kind, amount, budgetGroup, notes,
                    actualAmount: template.defaultPaymentStatus === 'paid' ? amount
                        : template.defaultPaymentStatus === 'partial' ? template.defaultPartialAmount : 0,
                    appliedAmount: null,
                })));
            }
            return rows.map(row => this.allotmentView(row));
        });
    }

    async updateActual(workspaceId: string, userId: string, templateId: string, dto: UpdateRecurringActualDto) {
        return this.dataSource.transaction(async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId, true);
            requireAccess(access, 'recurring', 'edit');
            const row = await manager.findOneBy(RecurringAllotment, { workspaceId, templateId, cycleStart: dto.cycleStart });
            if (!row) throw new NotFoundException('Recurring allotment not found');
            row.actualAmount = dto.actualAmount;
            await manager.save(RecurringAllotment, row);
            const rows = await manager.find(RecurringAllotment, { where: { workspaceId, cycleStart: dto.cycleStart } });
            return rows.map(item => this.allotmentView(item));
        });
    }

    async applyAllotments(workspaceId: string, userId: string, cycleStart: string) {
        return this.dataSource.transaction(async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId, true);
            requireAccess(access, 'recurring', 'edit');
            const rows = await manager.find(RecurringAllotment, { where: { workspaceId, cycleStart } });
            const eligible = rows.filter(row => row.actualAmount >= row.amount && row.appliedAmount !== row.actualAmount);
            for (const row of eligible) {
                row.appliedAmount = row.actualAmount;
                await manager.save(RecurringAllotment, row);
            }
            return { allotments: rows.map(row => this.allotmentView(row)), count: eligible.length };
        });
    }

    async generate(workspaceId: string, ownerId: string, cycleStart: string) {
        return this.dataSource.transaction(async (manager) => {
            // Serialize per workspace so concurrent requests cannot apply a template twice.
            const { workspace, access } = await this.workspace(manager, workspaceId, ownerId, true);
            requireAccess(access, 'recurring', 'add');
            if (Number(cycleStart.slice(8, 10)) !== workspace.cycleStartDate) {
                throw new BadRequestException('Generation date must be the first day of a workspace cycle');
            }
            const [templates, applications] = await Promise.all([
                manager.find(RecurringTemplate, { where: { workspaceId, isActive: true } }),
                manager.find(RecurringApplication, { where: { workspaceId, cycleStart } }),
            ]);
            const applied = new Set(applications.map((application) => application.templateId));
            const pending = templates.filter((template) => !applied.has(template.id));
            for (const template of pending) {
                requireAccess(access, template.kind, 'add');
                this.validateGroup(workspace, template);
            }
            for (const template of pending) {
                const { name, kind, amount, budgetGroup, notes } = template;
                await manager.save(FinanceEntry, manager.create(FinanceEntry, {
                    workspaceId, name, kind, amount, budgetGroup, notes,
                    date: cycleStart, recurringTemplateId: template.id, recurringCycleStart: cycleStart,
                }));
                await manager.save(RecurringApplication, manager.create(RecurringApplication, {
                    workspaceId, templateId: template.id, cycleStart,
                }));
            }
            return { count: pending.length };
        });
    }
}
