import { BudgetRule } from './workspace.enum.js';
import { BadRequestException } from '@nestjs/common';

export type CustomBudgetPercentages = {
    needs: number;
    wants: number;
    savings: number;
    debt?: number;
};

export function workspaceBudgetGroups(rule: BudgetRule, percentages?: CustomBudgetPercentages | null): readonly string[] {
    if (rule === BudgetRule.CUSTOM) {
        const values = [percentages?.needs, percentages?.wants, percentages?.savings, percentages?.debt ?? 0];
        if (!percentages || values.some((value) => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100 ||
            Math.abs(value * 100 - Math.round(value * 100)) > 1e-8) ||
            values.reduce<number>((sum, value) => sum + Math.round((value ?? 0) * 100), 0) !== 10000) {
            throw new BadRequestException('Custom budget percentages must be numbers from 0 to 100, with up to two decimal places, totaling exactly 100%.');
        }
        return (percentages.debt ?? 0) > 0
            ? ['needs', 'wants', 'savings', 'debt']
            : ['needs', 'wants', 'savings'];
    }
    return rule === BudgetRule.RULE_50_20_20_10 || rule === BudgetRule.RULE_30_20_40_10
        ? ['needs', 'wants', 'savings', 'debt']
        : ['needs', 'wants', 'savings'];
}
