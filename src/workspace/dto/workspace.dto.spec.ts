import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateWorkspaceDto, UpdateWorkspaceDto } from './workspace.dto.js';

describe('Workspace request validation', () => {
    const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
    });

    const frontendPayload = {
        name: 'Personal budget',
        currency: 'INR',
        budgetRule: '70-20-10',
        cycleStartDate: 1,
        incomePerMonth: 50000,
        essentialExpenseTargetPerMonth: 35000,
        discretionaryExpenseTargetPerMonth: 10000,
        savingsContributionPerMonth: 5000,
        havingLiabilities: true,
        totalLiabilities: 100000,
        debtPartialPayment: 1250.50,
    };

    it('accepts the frontend create payload without stripping debt partial payment', async () => {
        const result = await pipe.transform(frontendPayload, {
            type: 'body',
            metatype: CreateWorkspaceDto,
        });

        expect(result).toBeInstanceOf(CreateWorkspaceDto);
        expect(result).toMatchObject(frontendPayload);
    });

    it('accepts partial updates and allows clearing debt partial payment', async () => {
        const payload = {
            id: '550e8400-e29b-41d4-a716-446655440000',
            debtPartialPayment: null,
        };
        const result = await pipe.transform(payload, {
            type: 'body',
            metatype: UpdateWorkspaceDto,
        });

        expect(result).toBeInstanceOf(UpdateWorkspaceDto);
        expect(result).toMatchObject(payload);
    });

    it('rejects a separate EMI field on create and update', async () => {
        await expect(pipe.transform({ ...frontendPayload, emiPerMonth: 2500 }, {
            type: 'body',
            metatype: CreateWorkspaceDto,
        })).rejects.toBeInstanceOf(BadRequestException);
        await expect(pipe.transform({
            id: '550e8400-e29b-41d4-a716-446655440000',
            emiPerMonth: 2500,
        }, {
            type: 'body',
            metatype: UpdateWorkspaceDto,
        })).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([null, 0, '1250.50'])('accepts a nullable or numeric debt payment: %s', async (debtPartialPayment) => {
        const result = await pipe.transform({ name: 'Personal budget', debtPartialPayment }, {
            type: 'body',
            metatype: CreateWorkspaceDto,
        });

        expect(result.debtPartialPayment).toBe(
            debtPartialPayment === null ? null : Number(debtPartialPayment),
        );
    });

    it.each([-1, 1.234, 'invalid'])('rejects invalid debt payments on create and update: %s', async (debtPartialPayment) => {
        await expect(pipe.transform({ name: 'Personal budget', debtPartialPayment }, {
            type: 'body',
            metatype: CreateWorkspaceDto,
        })).rejects.toBeInstanceOf(BadRequestException);
        await expect(pipe.transform({
            id: '550e8400-e29b-41d4-a716-446655440000',
            debtPartialPayment,
        }, {
            type: 'body',
            metatype: UpdateWorkspaceDto,
        })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('does not inject create defaults into a partial update', async () => {
        const result = await pipe.transform({
            id: '550e8400-e29b-41d4-a716-446655440000',
            name: 'Updated name',
        }, { type: 'body', metatype: UpdateWorkspaceDto });
        expect(result).not.toHaveProperty('currency');
        expect(result).not.toHaveProperty('budgetRule');
        expect(result).not.toHaveProperty('cycleStartDate');
    });

    it.each([{ cycleStartDate: 1.5 }, { cycleStartDate: null }, { havingLiabilities: 'false' }, { budgetRule: null }])(
        'rejects invalid workspace settings %j', async (values) => {
            await expect(pipe.transform({
                id: '550e8400-e29b-41d4-a716-446655440000', ...values,
            }, { type: 'body', metatype: UpdateWorkspaceDto })).rejects.toBeInstanceOf(BadRequestException);
        },
    );

    it.each(['50-30-20', '70-20-10', '50-20-20-10', '60-20-20', '30-20-40-10'])('accepts the budget rule %s', async (budgetRule) => {
        await expect(pipe.transform({ name: 'Personal budget', budgetRule }, {
            type: 'body',
            metatype: CreateWorkspaceDto,
        })).resolves.toMatchObject({ budgetRule });
    });

    it('keeps custom percentages in create and update requests', async () => {
        const values = { budgetRule: 'custom', customBudgetPercentages: { needs: 55, wants: 15, savings: 25, debt: 5 } };
        await expect(pipe.transform({ name: 'Custom workspace', ...values }, {
            type: 'body', metatype: CreateWorkspaceDto,
        })).resolves.toMatchObject(values);
        await expect(pipe.transform({ id: '550e8400-e29b-41d4-a716-446655440000', ...values }, {
            type: 'body', metatype: UpdateWorkspaceDto,
        })).resolves.toMatchObject(values);
    });

    it.each([
        [],
        { needs: 50, wants: 20 },
        { needs: '50', wants: 20, savings: 30 },
        { needs: -1, wants: 20, savings: 81 },
        { needs: 50.001, wants: 20, savings: 29.999 },
        { needs: 50, wants: 20, savings: 30, debt: null },
        { needs: 50, wants: 20, savings: 30, extra: 1 },
    ])('rejects malformed custom percentages %j', async (customBudgetPercentages) => {
        await expect(pipe.transform({
            name: 'Custom workspace', budgetRule: 'custom', customBudgetPercentages,
        }, { type: 'body', metatype: CreateWorkspaceDto })).rejects.toBeInstanceOf(BadRequestException);
    });
});
