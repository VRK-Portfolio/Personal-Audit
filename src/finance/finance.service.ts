import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { Workspace } from '../workspace/entities/workspace.entity.js';
import { workspaceBudgetGroups } from '../workspace/enum/budget-groups.js';
import { FinanceEntry, financeKinds, RecurringApplication, RecurringTemplate } from './finance.entity.js';
import { canAccess, requireAccess, workspaceAccess } from '../workspace/workspace-access.js';
import type { CreateFinanceEntryDto, CreateRecurringTemplateDto, FinanceFieldsDto, UpdateFinanceEntryDto, UpdateRecurringTemplateDto } from './finance.dto.js';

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
        return manager.find(FinanceEntry, { where: { workspaceId, kind: In(kinds) }, order: { date: 'DESC', id: 'ASC' } });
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
