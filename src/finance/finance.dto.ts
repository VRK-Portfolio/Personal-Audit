import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsIn, IsNotEmpty, IsNumber, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { budgetGroups, financeKinds, recurringPaymentStatuses } from './finance.entity.js';
import type { BudgetGroup, FinanceKind, RecurringPaymentStatus } from './finance.entity.js';

export class FinanceFieldsDto {
    @ValidateIf((_object, value) => value !== undefined && value !== null)
    @IsUUID()
    categoryId?: string | null;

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

export class UpdateFinanceCategoryDto {
    @IsString()
    @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
    @IsNotEmpty()
    @MaxLength(100)
    name!: string;
}

export class CreateFinanceCategoryDto extends UpdateFinanceCategoryDto {
    @IsIn(financeKinds)
    kind!: FinanceKind;
}

export class CreateFinanceEntryDto extends FinanceFieldsDto {
    @Matches(/^\d{4}-\d{2}-\d{2}$/)
    @IsDateString({ strict: true })
    date!: string;
}

export class UpdateFinanceEntryDto extends PartialType(CreateFinanceEntryDto, { skipNullProperties: false }) {}

export class CategoryAllocationDto {
    @ValidateIf((_object, value) => value !== null)
    @IsUUID()
    categoryId!: string | null;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    amount!: number;

    @ValidateIf((_object, value) => value !== undefined)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    defaultPartialAmount?: number;
}

export class CategoryPaymentDto {
    @ValidateIf((_object, value) => value !== null)
    @IsUUID()
    categoryId!: string | null;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    actualAmount!: number;
}

export class CategoryAllotmentConversionDto extends CategoryPaymentDto {
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    allottedAmount!: number;
}

export class CreateRecurringTemplateDto extends OmitType(FinanceFieldsDto, ['amount'] as const) {
    @ValidateIf(object => !Array.isArray(object.categoryAllocations) || object.categoryAllocations.length === 0)
    @Transform(({ value }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    amount?: number;

    @ValidateIf((_object, value) => value !== undefined)
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CategoryAllocationDto)
    categoryAllocations?: CategoryAllocationDto[];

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
    @ValidateIf((_object, value) => value !== undefined)
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CategoryAllotmentConversionDto)
    categoryAllocations?: CategoryAllotmentConversionDto[];

    @ValidateIf((_object, value) => value !== undefined)
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CategoryPaymentDto)
    categoryPayments?: CategoryPaymentDto[];

    @Transform(({ value }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(Number.MAX_SAFE_INTEGER / 100)
    actualAmount!: number;
}
