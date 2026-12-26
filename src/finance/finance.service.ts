import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, LessThanOrEqual } from 'typeorm';
import { Workspace } from '../workspace/entities/workspace.entity.js';
import { workspaceBudgetGroups } from '../workspace/enum/budget-groups.js';
import { FinanceCategory, FinanceEntry, financeKinds, RecurringAllotment, RecurringApplication, RecurringTemplate, TravelTrip } from './finance.entity.js';
import type { FinanceKind } from './finance.entity.js';
import { canAccess, requireAccess, workspaceAccess } from '../workspace/workspace-access.js';
import type { CreateFinanceCategoryDto, UpdateFinanceCategoryDto, CreateFinanceEntryDto, CreateRecurringTemplateDto, FinanceFieldsDto, UpdateFinanceEntryDto, UpdateRecurringActualDto, UpdateRecurringTemplateDto } from './finance.dto.js';
import type { CreateTravelTripDto, UpdateTravelTripDto } from './finance.dto.js';
import { WorkspaceMember } from '../workspace/entities/workspace-member.entity.js';
import { UserEntity } from '../users/entity/users.entity.js';

@Injectable()
export class FinanceService {
    constructor(private readonly dataSource: DataSource) {}

    private tripView(trip: TravelTrip) {
        return { id: trip.id, name: trip.name, destination: trip.destination,
            startDate: trip.startDate ?? null, endDate: trip.endDate ?? null, budget: trip.budget ?? null };
    }

    private async travelerIds(manager: EntityManager, workspace: Workspace) {
        const members = await manager.find(WorkspaceMember, { where: { workspaceId: workspace.id } });
        return new Set([workspace.ownerId, ...members.map(member => member.userId)]);
    }

    async travelers(workspaceId: string, userId: string) {
        const manager = this.dataSource.manager;
        const { workspace, access } = await this.workspace(manager, workspaceId, userId);
        requireAccess(access, 'expense', 'view');
        const ids = await this.travelerIds(manager, workspace);
        const users = await manager.find(UserEntity, {
            where: { id: In([...ids]) }, select: { id: true, fullName: true, email: true },
            order: { fullName: 'ASC', id: 'ASC' },
        });
        return users.map(user => ({ id: user.id, name: user.fullName, email: user.email }));
    }

    async trips(workspaceId: string, userId: string) {
        const manager = this.dataSource.manager;
        const { access } = await this.workspace(manager, workspaceId, userId);
        requireAccess(access, 'expense', 'view');
        return (await manager.find(TravelTrip, { where: { workspaceId }, order: { name: 'ASC', id: 'ASC' } }))
            .map(trip => this.tripView(trip));
    }

    async trip(workspaceId: string, userId: string, id: string) {
        const manager = this.dataSource.manager;
        const { access } = await this.workspace(manager, workspaceId, userId);
        requireAccess(access, 'expense', 'view');
        const trip = await manager.findOneBy(TravelTrip, { workspaceId, id });
        if (!trip) throw new NotFoundException('Trip not found');
        return this.tripView(trip);
    }

    private validateTrip(trip: TravelTrip) {
        trip.name = typeof trip.name === 'string' ? trip.name.trim() : '';
        trip.destination = typeof trip.destination === 'string' ? trip.destination.trim() : '';
        if (!trip.name || trip.name.length > 100 || !trip.destination || trip.destination.length > 200) {
            throw new BadRequestException('Trip name and destination are required (maximum 100 and 200 characters)');
        }
        if (trip.startDate && trip.endDate && trip.startDate > trip.endDate) {
            throw new BadRequestException('Trip start date must be on or before end date');
        }
        if (trip.budget != null) this.cents(trip.budget);
    }

    async createTrip(workspaceId: string, userId: string, dto: CreateTravelTripDto) {
        return this.dataSource.transaction(async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId, true);
            requireAccess(access, 'expense', 'add');
            const trip = manager.create(TravelTrip, dto);
            trip.workspaceId = workspaceId;
            trip.startDate = dto.startDate ?? null;
            trip.endDate = dto.endDate ?? null;
            trip.budget = dto.budget ?? null;
            this.validateTrip(trip);
            return this.tripView(await manager.save(TravelTrip, trip));
        });
    }

    async updateTrip(workspaceId: string, userId: string, id: string, dto: UpdateTravelTripDto) {
        return this.dataSource.transaction(async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId, true);
            requireAccess(access, 'expense', 'edit');
            const trip = await manager.findOneBy(TravelTrip, { workspaceId, id });
            if (!trip) throw new NotFoundException('Trip not found');
            manager.merge(TravelTrip, trip, dto);
            this.validateTrip(trip);
            return this.tripView(await manager.save(TravelTrip, trip));
        });
    }

    async deleteTrip(workspaceId: string, userId: string, id: string) {
        return this.dataSource.transaction(async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId, true);
            requireAccess(access, 'expense', 'delete');
            const trip = await manager.findOneBy(TravelTrip, { workspaceId, id });
            if (!trip) throw new NotFoundException('Trip not found');
            await manager.update(FinanceEntry, { workspaceId, tripId: id }, { tripId: null, travelSplit: null });
            await manager.delete(TravelTrip, { workspaceId, id });
            return { id };
        });
    }

    private async validateTravel(manager: EntityManager, workspace: Workspace, entry: FinanceEntry, validateParticipants = true) {
        entry.tripId ??= null;
        entry.travelSplit ??= null;
        if (entry.tripId === null) {
            if (entry.travelSplit !== null) throw new BadRequestException('A travel split requires a trip');
            return;
        }
        if (entry.kind !== 'expense' || entry.recurringTemplateId != null || entry.recurringCycleStart != null) {
            throw new BadRequestException('Only ordinary expenses can be linked to trips');
        }
        if (!await manager.findOneBy(TravelTrip, { id: entry.tripId, workspaceId: workspace.id })) {
            throw new BadRequestException('Choose a trip from this workspace');
        }
        const split = entry.travelSplit;
        if (split === null) return;
        const ids = validateParticipants ? await this.travelerIds(manager, workspace) : null;
        if ((ids && !ids.has(split.paidByUserId)) || !Array.isArray(split.shares) || !split.shares.length) {
            throw new BadRequestException('Choose a workspace traveler as payer and supply participant shares');
        }
        const participants = new Set<string>();
        for (const share of split.shares) {
            if (!share || (ids && !ids.has(share.userId)) || participants.has(share.userId)) {
                throw new BadRequestException('Shares must contain unique workspace travelers');
            }
            participants.add(share.userId);
            this.cents(share.amount);
        }
        const total = this.cents(entry.amount);
        if (total <= 0 || this.sumCents(split.shares.map(share => share.amount)) !== total) {
            throw new BadRequestException('Travel shares must sum exactly to the positive full expense');
        }
    }

    private categoryView(category: FinanceCategory) {
        return { id: category.id, name: category.name, kind: category.kind, isTravel: category.isTravel ?? false };
    }

    private validateCategoryTravel(kind: FinanceKind, isTravel: boolean) {
        if (typeof isTravel !== 'boolean') throw new BadRequestException('Category isTravel must be a boolean');
        if (isTravel && kind !== 'expense') throw new BadRequestException('Only expense categories can be travel categories');
    }

    async categories(workspaceId: string, userId: string) {
        const manager = this.dataSource.manager;
        const { access } = await this.workspace(manager, workspaceId, userId);
        const kinds = financeKinds.filter(kind => canAccess(access, kind, 'view') || canAccess(access, 'recurring', 'view'));
        if (!kinds.length) return [];
        const categories = await manager.find(FinanceCategory, {
            where: { workspaceId, kind: In(kinds) }, order: { name: 'ASC', id: 'ASC' },
        });
        return categories.map(category => this.categoryView(category));
    }

    private async categoryName(manager: EntityManager, workspaceId: string, kind: FinanceKind, name: string, id?: string) {
        const trimmed = typeof name === 'string' ? name.trim() : '';
        if (!trimmed || trimmed.length > 100) throw new BadRequestException('Category name must contain 1 to 100 characters');
        const categories = await manager.find(FinanceCategory, { where: { workspaceId, kind } });
        if (categories.some(category => category.id !== id && category.name.toLowerCase() === trimmed.toLowerCase())) {
            throw new ConflictException('A category with this name already exists for this kind');
        }
        return trimmed;
    }

    async createCategory(workspaceId: string, userId: string, dto: CreateFinanceCategoryDto) {
        return this.dataSource.transaction(async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId, true);
            requireAccess(access, dto.kind, 'add');
            const isTravel = dto.isTravel === undefined ? false : dto.isTravel;
            this.validateCategoryTravel(dto.kind, isTravel);
            const name = await this.categoryName(manager, workspaceId, dto.kind, dto.name);
            return this.categoryView(await manager.save(FinanceCategory, manager.create(FinanceCategory, {
                workspaceId, name, kind: dto.kind, isTravel,
            })));
        });
    }

    async updateCategory(workspaceId: string, userId: string, id: string, dto: UpdateFinanceCategoryDto) {
        return this.dataSource.transaction(async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId, true);
            const category = await manager.findOneBy(FinanceCategory, { id, workspaceId });
            if (!category) throw new NotFoundException('Category not found');
            requireAccess(access, category.kind, 'edit');
            const isTravel = dto.isTravel === undefined ? (category.isTravel ?? false) : dto.isTravel;
            this.validateCategoryTravel(category.kind, isTravel);
            if (dto.name !== undefined) category.name = await this.categoryName(manager, workspaceId, category.kind, dto.name, id);
            category.isTravel = isTravel;
            return this.categoryView(await manager.save(FinanceCategory, category));
        });
    }

    async deleteCategory(workspaceId: string, userId: string, id: string) {
        return this.dataSource.transaction(async manager => {
            const { access } = await this.workspace(manager, workspaceId, userId, true);
            const category = await manager.findOneBy(FinanceCategory, { id, workspaceId });
            if (!category) throw new NotFoundException('Category not found');
            requireAccess(access, category.kind, 'delete');
            const templates = await manager.find(RecurringTemplate, { where: { workspaceId } });
            for (const template of templates) {
                const allocations = template.categoryAllocations ?? [];
                const removed = allocations.find(item => item.categoryId === id);
                if (!removed) continue;
                const kept = allocations.filter(item => item.categoryId !== id).map(item => ({ ...item }));
                const uncategorized = kept.find(item => item.categoryId === null);
                if (uncategorized) {
                    uncategorized.amount = (this.cents(uncategorized.amount) + this.cents(removed.amount)) / 100;
                    if (uncategorized.defaultPartialAmount !== undefined || removed.defaultPartialAmount !== undefined) {
                        uncategorized.defaultPartialAmount = (this.cents(uncategorized.defaultPartialAmount ?? 0) + this.cents(removed.defaultPartialAmount ?? 0)) / 100;
                    }
                } else kept.push({ ...removed, categoryId: null, categoryName: null });
                template.categoryAllocations = kept;
                await manager.save(RecurringTemplate, template);
            }
            await manager.delete(FinanceCategory, { id, workspaceId });
            return { id };
        });
    }

    private async validateCategory(manager: EntityManager, workspaceId: string, data: Pick<FinanceFieldsDto, 'kind' | 'categoryId'>, required = false) {
        if (!data.categoryId) {
            if (required) throw new BadRequestException(`Choose a category for this allotment (${data.kind}). Create a category first if none exist.`);
            return null;
        }
        const category = await manager.findOneBy(FinanceCategory, { id: data.categoryId, workspaceId, kind: data.kind });
        if (!category) throw new BadRequestException('Choose a category from this workspace matching the record kind');
        return category;
    }

    private categorizedView<T extends FinanceEntry | RecurringTemplate>(record: T) {
        const { category, ...fields } = record;
        return { ...fields, categoryId: record.categoryId ?? null, categoryName: category?.name ?? null,
            ...(record instanceof FinanceEntry || 'date' in record ? {
                tripId: (record as FinanceEntry).tripId ?? null,
                travelSplit: (record as FinanceEntry).travelSplit ?? null,
            } : {}) };
    }

    private cents(amount: number) {
        const cents = Math.round(amount * 100);
        if (!Number.isFinite(amount) || amount < 0 || amount > Number.MAX_SAFE_INTEGER / 100 ||
            !Number.isSafeInteger(cents) || amount !== cents / 100) {
            throw new BadRequestException('Amounts must be nonnegative supported numbers with at most two decimal places');
        }
        return cents;
    }

    private sumCents(amounts: number[]) {
        const sum = amounts.reduce((total, amount) => total + this.cents(amount), 0);
        if (!Number.isSafeInteger(sum)) throw new BadRequestException('Allocation total exceeds the supported amount');
        return sum;
    }

    private async templateCategories(manager: EntityManager, template: RecurringTemplate, validate = false) {
        const allocations = template.categoryAllocations ?? [];
        if (!Array.isArray(allocations)) throw new BadRequestException('Category allocations must be an array');
        if (validate && !allocations.length) {
            template.category = await this.validateCategory(manager, template.workspaceId, template, true);
        }
        const ids = new Set<string | null>();
        for (const allocation of allocations) {
            if (allocation.categoryId === undefined || ids.has(allocation.categoryId)) {
                throw new BadRequestException('Category allocations require unique category IDs including Uncategorized');
            }
            ids.add(allocation.categoryId);
            const category = await this.validateCategory(manager, template.workspaceId, { kind: template.kind, categoryId: allocation.categoryId }, validate);
            allocation.categoryName = category?.name ?? null;
            if (validate) {
                if (this.cents(allocation.amount) <= 0) throw new BadRequestException('Category allocation amounts must be positive');
                if (allocation.defaultPartialAmount !== undefined) this.cents(allocation.defaultPartialAmount);
                if (template.defaultPaymentStatus === 'partial' && allocation.defaultPartialAmount === undefined) {
                    throw new BadRequestException('Partial split templates require a default partial amount for every category');
                }
            }
        }
        if (validate && allocations.length) {
            if (template.defaultPaymentStatus === 'partial' &&
                this.sumCents(allocations.map(item => item.defaultPartialAmount!)) !== this.cents(template.defaultPartialAmount)) {
                throw new BadRequestException('Category default partial amounts must sum to the template default partial amount');
            }
            if (template.defaultPaymentStatus === 'partial' &&
                !allocations.some(item => item.defaultPartialAmount! < item.amount)) {
                throw new BadRequestException('Partial split defaults require at least one underpaid category');
            }
        }
        template.categoryAllocations = allocations;
        return this.categorizedView(template);
    }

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
            ...entries.filter(entry => !overridden.has(`${entry.recurringTemplateId}:${entry.recurringCycleStart}`)).map(entry => this.categorizedView(entry)),
            ...allotments.filter(row => kinds.includes(row.kind)).flatMap(row => {
                const allocations = row.categoryAllocations?.length ? row.categoryAllocations : [{
                    categoryId: row.categoryId ?? null, categoryName: row.categoryName ?? null,
                    allottedAmount: row.amount, actualAmount: row.actualAmount,
                }];
                return allocations.filter(item => item.actualAmount > 0).map(item => ({
                id: row.categoryAllocations?.length ? `${row.id}:${item.categoryId ?? 'uncategorized'}` : row.id,
                workspaceId, name: row.name, kind: row.kind, amount: item.actualAmount,
                budgetGroup: row.budgetGroup, notes: row.notes, date: row.cycleStart,
                categoryId: item.categoryId, categoryName: item.categoryName,
                recurringTemplateId: row.templateId, recurringCycleStart: row.cycleStart,
                tripId: null, travelSplit: null,
                isRecurringAllotment: true as const,
                recurringStatus: item.actualAmount >= item.allottedAmount ? 'paid' as const : 'partial' as const,
                recurringAllottedAmount: item.allottedAmount,
            }));
            }),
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
            const category = await this.validateCategory(manager, workspaceId, dto);
            const entry = manager.create(FinanceEntry, dto);
            entry.workspaceId = workspaceId;
            entry.categoryId = dto.categoryId ?? null;
            entry.category = category;
            await this.validateTravel(manager, workspace, entry);
            return this.categorizedView(await manager.save(FinanceEntry, entry));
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
            const splitChanged = dto.travelSplit != null && (
                dto.travelSplit.paidByUserId !== entry.travelSplit?.paidByUserId ||
                dto.travelSplit.shares.length !== entry.travelSplit?.shares.length ||
                dto.travelSplit.shares.some(share => !entry.travelSplit?.shares.some(previous =>
                    previous.userId === share.userId && previous.amount === share.amount))
            );
            const validateParticipants = splitChanged ||
                (dto.tripId !== undefined && dto.tripId !== entry.tripId) ||
                (dto.amount !== undefined && dto.amount !== entry.amount) ||
                (dto.kind !== undefined && dto.kind !== entry.kind);
            manager.merge(FinanceEntry, entry, dto);
            if (dto.tripId === null && dto.travelSplit === undefined) entry.travelSplit = null;
            this.validateGroup(workspace, entry);
            entry.category = await this.validateCategory(manager, workspaceId, entry);
            await this.validateTravel(manager, workspace, entry, validateParticipants);
            return this.categorizedView(await manager.save(FinanceEntry, entry));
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
        return { templates: await Promise.all(templates.map(template => this.templateCategories(manager, template))), applications };
    }

    async createTemplate(workspaceId: string, ownerId: string, dto: CreateRecurringTemplateDto) {
        return this.dataSource.transaction(async (manager) => {
            const { workspace, access } = await this.workspace(manager, workspaceId, ownerId, true);
            requireAccess(access, 'recurring', 'add');
            this.validateGroup(workspace, dto);
            const category = await this.validateCategory(manager, workspaceId, dto);
            const template = manager.create(RecurringTemplate, dto);
            template.workspaceId = workspaceId;
            template.categoryId = dto.categoryId ?? null;
            template.category = category;
            this.setTemplateDefaults(template, dto);
            await this.templateCategories(manager, template, true);
            return this.categorizedView(await manager.save(RecurringTemplate, template));
        });
    }

    async updateTemplate(workspaceId: string, ownerId: string, id: string, dto: UpdateRecurringTemplateDto) {
        return this.dataSource.transaction(async (manager) => {
            const { workspace, access } = await this.workspace(manager, workspaceId, ownerId, true);
            requireAccess(access, 'recurring', 'edit');
            const template = await manager.findOneBy(RecurringTemplate, { id, workspaceId });
            if (!template) throw new NotFoundException('Recurring item not found');
            manager.merge(RecurringTemplate, template, dto);
            if (dto.categoryAllocations !== undefined) {
                template.categoryAllocations = dto.categoryAllocations.map(item => ({
                    categoryId: item.categoryId, amount: item.amount,
                    ...(item.defaultPartialAmount === undefined ? {} : { defaultPartialAmount: item.defaultPartialAmount }),
                }));
            }
            template.category = await this.validateCategory(manager, workspaceId, template);
            this.setTemplateDefaults(template, dto);
            await this.templateCategories(manager, template, true);
            // Invalid old groups can still be paused after a workspace rule change.
            if (template.isActive) this.validateGroup(workspace, template);
            return this.categorizedView(await manager.save(RecurringTemplate, template));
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
        if (template.categoryAllocations?.length) {
            template.amount = this.sumCents(template.categoryAllocations.map(item => item.amount)) / 100;
        }
        const status = dto.defaultPaymentStatus ?? template.defaultPaymentStatus ?? 'unpaid';
        const partialAmount = dto.defaultPartialAmount ?? (status === 'partial' ? template.defaultPartialAmount ?? 0 : 0);
        this.cents(template.amount);
        this.cents(partialAmount);
        if (status === 'partial' && (partialAmount <= 0 || (!template.categoryAllocations?.length && partialAmount >= template.amount))) {
            throw new BadRequestException('Default partial amount must be positive; unsplit defaults must be below the allotted maximum');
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
            categoryId: row.categoryId ?? null, categoryName: row.categoryName ?? null,
            categoryAllocations: row.categoryAllocations ?? [],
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
            id: string; name: string; kind: FinanceKind; categoryId: string | null; categoryName: string | null;
            currentActual: number; totalActual: number; totalAllotted: number; priorOutstanding: number;
            outstandingCycles: (ReturnType<FinanceService['allotmentView']> & { remaining: number })[];
        }>();
        for (const row of rows) {
            let item = items.get(row.templateId);
            if (!item) {
                item = { id: row.templateId, name: row.name, kind: row.kind, categoryId: row.categoryId ?? null, categoryName: row.categoryName ?? null, currentActual: 0, totalActual: 0, totalAllotted: 0, priorOutstanding: 0, outstandingCycles: [] };
                items.set(row.templateId, item);
            }
            const actualCents = Math.round(row.actualAmount * 100);
            const allottedCents = Math.round(row.amount * 100);
            item.totalActual += actualCents;
            item.totalAllotted += allottedCents;
            if (row.cycleStart === cycleStart) item.currentActual += actualCents;
            else {
                const remaining = row.categoryAllocations?.length
                    ? this.sumCents(row.categoryAllocations.map(item => Math.max(0, (this.cents(item.allottedAmount) - this.cents(item.actualAmount)) / 100)))
                    : Math.max(0, allottedCents - actualCents);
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
            for (const template of pending) {
                this.validateGroup(workspace, template);
                await this.validateCategory(manager, workspaceId, template);
                await this.templateCategories(manager, template, true);
            }
            for (const template of pending) {
                const { name, kind, amount, budgetGroup, notes } = template;
                rows.push(await manager.save(RecurringAllotment, manager.create(RecurringAllotment, {
                    workspaceId, templateId: template.id, cycleStart, name, kind, amount, budgetGroup, notes,
                    categoryId: template.categoryId ?? null, categoryName: template.category?.name ?? null,
                    categoryAllocations: template.categoryAllocations.map(item => ({
                        categoryId: item.categoryId, categoryName: item.categoryName ?? null,
                        allottedAmount: item.amount,
                        actualAmount: template.defaultPaymentStatus === 'paid' ? item.amount
                            : template.defaultPaymentStatus === 'partial' ? item.defaultPartialAmount! : 0,
                    })),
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
            this.cents(dto.actualAmount);
            const allocations = row.categoryAllocations ?? [];
            const payments = dto.categoryPayments;
            if (dto.categoryAllocations !== undefined) {
                const conversion = dto.categoryAllocations;
                if (payments !== undefined || !Array.isArray(conversion) || !conversion.length) {
                    throw new BadRequestException('Allocation edits require a nonempty array without category payments');
                }
                if (this.cents(dto.actualAmount) !== this.cents(row.actualAmount) ||
                    this.sumCents(conversion.map(item => item.actualAmount)) !== this.cents(row.actualAmount)) {
                    throw new ConflictException('Allocation edits must preserve the current paid total; reload the allotment');
                }
                const allottedAmount = this.sumCents(conversion.map(item => item.allottedAmount)) / 100;
                const ids = new Set<string | null>();
                const converted = [];
                for (const item of conversion) {
                    if (!item.categoryId) throw new BadRequestException(`Choose a ${row.kind} category for every allotment allocation`);
                    if (item.categoryId === undefined || ids.has(item.categoryId) || this.cents(item.allottedAmount) <= 0) {
                        throw new BadRequestException('Allocation edits require unique categories and positive allotted amounts');
                    }
                    ids.add(item.categoryId);
                    const existing = allocations.find(allocation => allocation.categoryId === item.categoryId);
                    const category = existing ? null : await this.validateCategory(manager, workspaceId, { kind: row.kind, categoryId: item.categoryId });
                    converted.push({ categoryId: item.categoryId, categoryName: existing ? existing.categoryName : category?.name ?? null,
                        allottedAmount: item.allottedAmount, actualAmount: item.actualAmount });
                }
                const changed = row.amount !== allottedAmount || allocations.length !== converted.length ||
                    converted.some(item => !allocations.some(old => old.categoryId === item.categoryId &&
                        old.allottedAmount === item.allottedAmount && old.actualAmount === item.actualAmount));
                row.amount = allottedAmount;
                row.categoryAllocations = converted;
                if (changed) {
                    row.appliedAmount = null;
                    row.appliedCategoryPayments = null;
                }
            } else if (allocations.length) {
                if (!Array.isArray(payments) || payments.length !== allocations.length) {
                    throw new BadRequestException('Split allotments require exact manual category payments');
                }
                const ids = new Set<string | null>();
                for (const payment of payments) {
                    if (ids.has(payment.categoryId) || !allocations.some(item => item.categoryId === payment.categoryId)) {
                        throw new BadRequestException('Duplicate or unknown category payment');
                    }
                    ids.add(payment.categoryId);
                    this.cents(payment.actualAmount);
                }
                if (this.sumCents(payments.map(item => item.actualAmount)) !== this.cents(dto.actualAmount)) {
                    throw new BadRequestException('Category payments must sum to the actual amount');
                }
                row.categoryAllocations = allocations.map(item => ({
                    ...item, actualAmount: payments.find(payment => payment.categoryId === item.categoryId)!.actualAmount,
                }));
                if (allocations.some((item, index) => item.actualAmount !== row.categoryAllocations[index].actualAmount)) {
                    row.appliedAmount = null;
                }
            } else if (payments !== undefined && (!Array.isArray(payments) || payments.length)) {
                throw new BadRequestException('Unsplit allotments do not accept category payments');
            }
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
            const payments = (row: RecurringAllotment) => (row.categoryAllocations ?? []).map(item => ({
                categoryId: item.categoryId, actualAmount: item.actualAmount,
            })).sort((a, b) => (a.categoryId ?? '').localeCompare(b.categoryId ?? ''));
            const eligible = rows.filter(row => {
                const split = !!row.categoryAllocations?.length;
                const paid = split ? row.categoryAllocations.every(item => item.actualAmount >= item.allottedAmount) : row.actualAmount >= row.amount;
                return paid && (row.appliedAmount !== row.actualAmount ||
                    (split && JSON.stringify(row.appliedCategoryPayments) !== JSON.stringify(payments(row))));
            });
            for (const row of eligible) {
                row.appliedAmount = row.actualAmount;
                row.appliedCategoryPayments = row.categoryAllocations?.length ? payments(row) : null;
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
                await this.validateCategory(manager, workspaceId, template);
                await this.templateCategories(manager, template, true);
            }
            for (const template of pending) {
                const { name, kind, amount, budgetGroup, notes } = template;
                const allocations = template.categoryAllocations.length ? template.categoryAllocations : [{
                    categoryId: template.categoryId ?? null, amount,
                }];
                for (const allocation of allocations) await manager.save(FinanceEntry, manager.create(FinanceEntry, {
                    workspaceId, name, kind, budgetGroup, notes,
                    categoryId: allocation.categoryId, amount: allocation.amount,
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
