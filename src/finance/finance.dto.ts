import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNotEmpty, IsNumber, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';
import { budgetGroups, financeKinds } from './finance.entity.js';
import type { BudgetGroup, FinanceKind } from './finance.entity.js';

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
}

export class UpdateRecurringTemplateDto extends PartialType(CreateRecurringTemplateDto, { skipNullProperties: false }) {}

export class GenerateRecurringDto {
    @Matches(/^\d{4}-\d{2}-\d{2}$/)
    @IsDateString({ strict: true })
    cycleStart!: string;
}
