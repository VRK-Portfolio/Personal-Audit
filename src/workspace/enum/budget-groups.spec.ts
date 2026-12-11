import { BadRequestException } from '@nestjs/common';
import { workspaceBudgetGroups } from './budget-groups.js';
import { BudgetRule } from './workspace.enum.js';

describe('Custom workspace budget groups', () => {
    it('includes Debt only when a custom percentage is allocated to it', () => {
        expect(workspaceBudgetGroups(BudgetRule.CUSTOM, { needs: 55, wants: 15, savings: 25, debt: 5 }))
            .toEqual(['needs', 'wants', 'savings', 'debt']);
        expect(workspaceBudgetGroups(BudgetRule.CUSTOM, { needs: 60, wants: 15, savings: 25 }))
            .toEqual(['needs', 'wants', 'savings']);
    });

    it('accepts fractional percentages totaling exactly 100', () => {
        expect(workspaceBudgetGroups(BudgetRule.CUSTOM, { needs: 33.33, wants: 33.33, savings: 33.34, debt: 0 }))
            .toEqual(['needs', 'wants', 'savings']);
    });

    it.each([
        null,
        { needs: 50, wants: 20, savings: 20 },
        { needs: 70, wants: 20, savings: 20 },
        { needs: -5, wants: 25, savings: 80 },
        { needs: 100.01, wants: 0, savings: 0 },
        { needs: 33.333, wants: 33.333, savings: 33.334 },
        { needs: NaN, wants: 20, savings: 80 },
    ])('rejects invalid custom allocations %j', (percentages) => {
        expect(() => workspaceBudgetGroups(BudgetRule.CUSTOM, percentages)).toThrow(BadRequestException);
    });
});
