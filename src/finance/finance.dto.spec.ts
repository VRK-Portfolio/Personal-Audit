import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateFinanceEntryDto, CreateRecurringTemplateDto, GenerateRecurringDto, UpdateFinanceEntryDto, UpdateRecurringTemplateDto } from './finance.dto.js';

describe('Finance request contracts', () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const entry = { name: ' Groceries ', kind: 'expense', amount: '123.45', budgetGroup: 'needs', date: '2026-12-11', notes: '' };
    const validate = (value: object, metatype = CreateFinanceEntryDto) => pipe.transform(value, { type: 'body', metatype });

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
});
