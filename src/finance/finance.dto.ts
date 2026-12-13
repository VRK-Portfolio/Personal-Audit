import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNotEmpty, IsNumber, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';
import { budgetGroups, financeKinds, recurringPaymentStatuses } from './finance.entity.js';
import type { BudgetGroup, FinanceKind, RecurringPaymentStatus } from './finance.entity.js';

export class FinanceFieldsDto {
    @IsString()
    @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
    @IsNotEmpty()
    name!: string;

    @IsIn(financeKinds)
    kind!: FinanceKind;

    @Transform(({ value }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    amount!: number;

    @IsIn(budgetGroups)
    budgetGroup!: BudgetGroup;

    @ValidateIf((_object, value) => value !== undefined)
    @IsString()
    @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
    notes?: string;
}

export class CreateFinanceEntryDto extends FinanceFieldsDto {
    @Matches(/^\d{4}-\d{2}-\d{2}$/)
    @IsDateString({ strict: true })
    date!: string;
}

export class UpdateFinanceEntryDto extends PartialType(CreateFinanceEntryDto, { skipNullProperties: false }) {}

export class CreateRecurringTemplateDto extends FinanceFieldsDto {
    @ValidateIf((_object, value) => value !== undefined)
    @IsBoolean()
    isActive?: boolean;

    @ValidateIf((_object, value) => value !== undefined)
    @IsIn(recurringPaymentStatuses)
    defaultPaymentStatus?: RecurringPaymentStatus;

    @ValidateIf((_object, value) => value !== undefined)
    @Transform(({ value }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    defaultPartialAmount?: number;
}

export class UpdateRecurringTemplateDto extends PartialType(CreateRecurringTemplateDto, { skipNullProperties: false }) {}

export class RecurringCycleDto {
    @Matches(/^\d{4}-\d{2}-\d{2}$/)
    @IsDateString({ strict: true })
    cycleStart!: string;
}

export class GenerateRecurringDto extends RecurringCycleDto {}

export class RecurringAllotmentsQueryDto extends PartialType(RecurringCycleDto, { skipNullProperties: false }) {}

export class FinanceBalanceQueryDto {
    @Matches(/^\d{4}-\d{2}-\d{2}$/)
    @IsDateString({ strict: true })
    start!: string;

    @Matches(/^\d{4}-\d{2}-\d{2}$/)
    @IsDateString({ strict: true })
    end!: string;
}

export class UpdateRecurringActualDto extends RecurringCycleDto {
    @Transform(({ value }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    actualAmount!: number;
}
