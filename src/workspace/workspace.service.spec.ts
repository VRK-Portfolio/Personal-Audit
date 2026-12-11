import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Workspace } from './entities/workspace.entity.js';
import { WorkspaceService } from './workspace.service.js';
import { BudgetRule } from './enum/workspace.enum.js';

describe('Custom workspace rules', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    const percentages = { needs: 55, wants: 15, savings: 25, debt: 5 };
    let existing: Workspace;
    let service: WorkspaceService;
    const repository = {
        create: vi.fn((values: Partial<Workspace>) => Object.assign(new Workspace(), values)),
        save: vi.fn(async (workspace: Workspace) => workspace),
        findOne: vi.fn(async () => existing),
        merge: vi.fn((workspace: Workspace, changes: Partial<Workspace>) => Object.assign(workspace, changes)),
    };

    beforeEach(async () => {
        vi.clearAllMocks();
        existing = Object.assign(new Workspace(), {
            id, ownerId: 'owner', name: 'Custom workspace', budgetRule: BudgetRule.CUSTOM,
            customBudgetPercentages: { ...percentages }, incomePerMonth: 10000,
        });
        const module = await Test.createTestingModule({
            providers: [
                WorkspaceService,
                {
                    provide: getRepositoryToken(Workspace),
                    useValue: {
                        ...repository,
                        manager: {
                            transaction: (work: (manager: { getRepository: () => typeof repository; findOne: typeof repository.findOne }) => Promise<unknown>) =>
                                work({ getRepository: () => repository, findOne: repository.findOne }),
                        },
                    },
                },
            ],
        }).compile();
        service = module.get(WorkspaceService);
    });

    it('saves a custom rule and preserves it on unrelated partial updates', async () => {
        await service.create({
            name: 'Custom workspace', budgetRule: BudgetRule.CUSTOM,
            customBudgetPercentages: percentages,
        }, 'owner');
        expect(repository.save).toHaveBeenLastCalledWith(expect.objectContaining({ customBudgetPercentages: percentages }));
        await service.update(id, { id, name: 'Renamed workspace' }, 'owner');
        expect(repository.save).toHaveBeenLastCalledWith(expect.objectContaining({
            budgetRule: BudgetRule.CUSTOM, customBudgetPercentages: percentages, name: 'Renamed workspace',
        }));
    });

    it('rejects incomplete or non-totaling custom rules without saving', async () => {
        await expect(service.create({ name: 'Custom workspace', budgetRule: BudgetRule.CUSTOM }, 'owner')).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.update(id, {
            id, customBudgetPercentages: { needs: 50, wants: 20, savings: 20 },
        }, 'owner')).rejects.toBeInstanceOf(BadRequestException);
        expect(repository.save).not.toHaveBeenCalled();
    });

    it('clears custom percentages when switching to a preset', async () => {
        await service.update(id, { id, budgetRule: BudgetRule.RULE_50_30_20 }, 'owner');
        expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({
            budgetRule: BudgetRule.RULE_50_30_20, customBudgetPercentages: null,
        }));
    });

    it('counts debt allocations against income when custom Debt is enabled', async () => {
        await expect(service.create({
            name: 'Custom workspace', budgetRule: BudgetRule.CUSTOM, customBudgetPercentages: percentages,
            incomePerMonth: 100, essentialExpenseTargetPerMonth: 100, debtPartialPayment: 1,
        }, 'owner')).rejects.toBeInstanceOf(BadRequestException);
        expect(repository.save).not.toHaveBeenCalled();
    });
});
