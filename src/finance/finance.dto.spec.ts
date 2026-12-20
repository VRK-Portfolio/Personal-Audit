import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateFinanceCategoryDto, UpdateFinanceCategoryDto, CreateFinanceEntryDto, CreateRecurringTemplateDto, GenerateRecurringDto, RecurringAllotmentsQueryDto, UpdateFinanceEntryDto, UpdateRecurringActualDto, UpdateRecurringTemplateDto } from './finance.dto.js';

describe('Finance request contracts', () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const entry = { name: ' Groceries ', kind: 'expense', amount: '123.45', budgetGroup: 'needs', date: '2026-12-11', notes: '' };
    const validate = (value: object, metatype = CreateFinanceEntryDto) => pipe.transform(value, { type: 'body', metatype });

    it('allows omitted or ignored parent amounts only when nonempty template allocations are supplied', async () => {
        const input = { name: 'Members', kind: 'expense', budgetGroup: 'needs', categoryAllocations: [{ categoryId: null, amount: 10.15 }] };
        for (const amount of [undefined, 0, 999]) {
            await expect(pipe.transform({ ...input, amount }, { type: 'body', metatype: CreateRecurringTemplateDto })).resolves.toMatchObject({ categoryAllocations: input.categoryAllocations });
        }
        for (const categoryAllocations of [undefined, []]) {
            await expect(pipe.transform({ ...input, categoryAllocations }, { type: 'body', metatype: CreateRecurringTemplateDto })).rejects.toBeInstanceOf(BadRequestException);
        }
    });

    it('validates nested split amounts and manual payments, rejecting missing IDs and server names', async () => {
        await expect(pipe.transform({ categoryAllocations: [{ categoryId: null, amount: 10.15, defaultPartialAmount: 0 }] },
            { type: 'body', metatype: UpdateRecurringTemplateDto })).resolves.toMatchObject({ categoryAllocations: [{ categoryId: null, amount: 10.15 }] });
        for (const allocation of [
            { categoryId: null, amount: 0 }, { categoryId: null, amount: 1.001 },
            { amount: 1 }, { categoryId: 'bad', amount: 1 },
            { categoryId: null, amount: 1, defaultPartialAmount: -1 },
            { categoryId: null, amount: 1, categoryName: 'Spoof' },
        ]) {
            await expect(pipe.transform({ categoryAllocations: [allocation] },
                { type: 'body', metatype: UpdateRecurringTemplateDto })).rejects.toBeInstanceOf(BadRequestException);
        }
        for (const categoryAllocations of [null, {}, 'split']) {
            await expect(pipe.transform({ categoryAllocations }, { type: 'body', metatype: UpdateRecurringTemplateDto })).rejects.toBeInstanceOf(BadRequestException);
        }
        const payment = { cycleStart: '2026-12-05', actualAmount: 0, categoryPayments: [{ categoryId: null, actualAmount: 0 }] };
        await expect(pipe.transform(payment, { type: 'body', metatype: UpdateRecurringActualDto })).resolves.toMatchObject(payment);
        for (const categoryPayments of [null, [{ actualAmount: 1 }], [{ categoryId: null, actualAmount: -1 }], [{ categoryId: null, actualAmount: 0.001 }]]) {
            await expect(pipe.transform({ ...payment, categoryPayments }, { type: 'body', metatype: UpdateRecurringActualDto })).rejects.toBeInstanceOf(BadRequestException);
        }
        const conversion = { cycleStart: payment.cycleStart, actualAmount: 0,
            categoryAllocations: [{ categoryId: null, allottedAmount: 100, actualAmount: 0 }] };
        await expect(pipe.transform(conversion, { type: 'body', metatype: UpdateRecurringActualDto })).resolves.toMatchObject(conversion);
        for (const allocation of [
            { categoryId: null, allottedAmount: 0, actualAmount: 0 },
            { categoryId: null, allottedAmount: 0.001, actualAmount: 0 },
            { categoryId: null, allottedAmount: 100, actualAmount: -1 },
            { categoryId: null, allottedAmount: 100, actualAmount: 0, categoryName: 'Spoof' },
        ]) {
            await expect(pipe.transform({ ...conversion, categoryAllocations: [allocation] },
                { type: 'body', metatype: UpdateRecurringActualDto })).rejects.toBeInstanceOf(BadRequestException);
        }
    });

    it('validates trimmed category names and disallows changing category kind', async () => {
        await expect(pipe.transform({ name: ' Food ', kind: 'expense' }, { type: 'body', metatype: CreateFinanceCategoryDto })).resolves.toMatchObject({ name: 'Food', kind: 'expense' });
        for (const name of ['', '   ', null, 123, 'a'.repeat(101)]) {
            await expect(pipe.transform({ name, kind: 'expense' }, { type: 'body', metatype: CreateFinanceCategoryDto })).rejects.toBeInstanceOf(BadRequestException);
        }
        await expect(pipe.transform({ name: 'Meals', kind: 'income' }, { type: 'body', metatype: UpdateFinanceCategoryDto })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts nullable or omitted categories but validates category identifiers and rejects client display names', async () => {
        for (const metatype of [CreateFinanceEntryDto, CreateRecurringTemplateDto, UpdateFinanceEntryDto, UpdateRecurringTemplateDto]) {
            const data = metatype === CreateFinanceEntryDto ? entry : metatype === CreateRecurringTemplateDto ? { name: 'Food', kind: 'expense', amount: 100, budgetGroup: 'needs' } : {};
            await expect(pipe.transform({ ...data, categoryId: null }, { type: 'body', metatype })).resolves.toMatchObject({ categoryId: null });
            await expect(pipe.transform({ ...data, categoryId: 'not-a-uuid' }, { type: 'body', metatype })).rejects.toBeInstanceOf(BadRequestException);
            await expect(pipe.transform({ ...data, categoryName: 'Food' }, { type: 'body', metatype })).rejects.toBeInstanceOf(BadRequestException);
        }
    });

    it('accepts the form payload, normalizing amount and name', async () => {
        await expect(validate(entry)).resolves.toMatchObject({ name: 'Groceries', amount: 123.45, date: '2026-12-11' });
    });

    it.each([0, -1, 1.234, '', true, null, 'NaN', Number.MAX_SAFE_INTEGER])('rejects invalid amounts %s', async (amount) => {
        await expect(validate({ ...entry, amount })).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['2026-02-30', '2026-13-01', '2026-12-11T00:00:00Z'])('requires a valid date-only value %s', async (date) => {
        await expect(validate({ ...entry, date })).rejects.toBeInstanceOf(BadRequestException);
        await expect(pipe.transform({ cycleStart: date }, { type: 'body', metatype: GenerateRecurringDto })).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([{ workspaceId: 'other' }, { recurringTemplateId: 'other' }, { kind: 'transfer' }, { budgetGroup: 'custom' }, { notes: null }])(
        'rejects invalid or server-owned fields %j', async (values) => {
            await expect(validate({ ...entry, ...values })).rejects.toBeInstanceOf(BadRequestException);
        },
    );

    it('supports partial updates without resetting fields and forbids null values', async () => {
        await expect(validate({ amount: 12.50 }, UpdateFinanceEntryDto)).resolves.toMatchObject({ amount: 12.50 });
        await expect(validate({ kind: null }, UpdateFinanceEntryDto)).rejects.toBeInstanceOf(BadRequestException);
        await expect(pipe.transform({ isActive: false }, { type: 'body', metatype: UpdateRecurringTemplateDto })).resolves.toMatchObject({ isActive: false });
        await expect(pipe.transform({ isActive: null }, { type: 'body', metatype: UpdateRecurringTemplateDto })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts recurring templates without an entry date', async () => {
        await expect(pipe.transform({
            name: 'SIP', kind: 'savings', amount: 1000, budgetGroup: 'savings',
        }, { type: 'body', metatype: CreateRecurringTemplateDto })).resolves.toMatchObject({ name: 'SIP', kind: 'savings' });
    });

    it('validates actual status amounts and forbids client-owned snapshots or applied amounts', async () => {
        const input = { cycleStart: '2026-12-05', actualAmount: '500.55' };
        await expect(pipe.transform(input, { type: 'body', metatype: UpdateRecurringActualDto })).resolves.toMatchObject({ actualAmount: 500.55 });
        await expect(pipe.transform({ ...input, actualAmount: 0 }, { type: 'body', metatype: UpdateRecurringActualDto })).resolves.toMatchObject({ actualAmount: 0 });
        for (const actualAmount of [-1, 0.001, null, true, '', 'NaN']) {
            await expect(pipe.transform({ ...input, actualAmount }, { type: 'body', metatype: UpdateRecurringActualDto })).rejects.toBeInstanceOf(BadRequestException);
        }
        for (const extra of [{ appliedAmount: 500 }, { allottedAmount: 500 }, { workspaceId: 'other' }, { kind: 'income' }]) {
            await expect(pipe.transform({ ...input, ...extra }, { type: 'body', metatype: UpdateRecurringActualDto })).rejects.toBeInstanceOf(BadRequestException);
        }
        await expect(pipe.transform({}, { type: 'query', metatype: RecurringAllotmentsQueryDto })).resolves.toBeInstanceOf(RecurringAllotmentsQueryDto);
        await expect(pipe.transform({ cycleStart: '2026-02-30' }, { type: 'query', metatype: RecurringAllotmentsQueryDto })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('validates recurring default status and precise partial amounts without resetting omitted update fields', async () => {
        await expect(pipe.transform({
            name: 'Recharge', kind: 'expense', amount: 2000, budgetGroup: 'needs',
            defaultPaymentStatus: 'partial', defaultPartialAmount: '500.55',
        }, { type: 'body', metatype: CreateRecurringTemplateDto })).resolves.toMatchObject({ defaultPaymentStatus: 'partial', defaultPartialAmount: 500.55 });
        await expect(pipe.transform({ amount: 2500 }, { type: 'body', metatype: UpdateRecurringTemplateDto })).resolves.not.toHaveProperty('defaultPaymentStatus');
        for (const fields of [
            { defaultPaymentStatus: null }, { defaultPaymentStatus: 'unknown' },
            { defaultPartialAmount: null }, { defaultPartialAmount: -1 },
            { defaultPartialAmount: true }, { defaultPartialAmount: '' },
            { defaultPartialAmount: 0.001 },
        ]) {
            await expect(pipe.transform(fields, { type: 'body', metatype: UpdateRecurringTemplateDto })).rejects.toBeInstanceOf(BadRequestException);
        }
    });
});
