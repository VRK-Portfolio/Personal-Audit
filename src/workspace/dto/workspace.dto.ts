import { Transform, Type } from "class-transformer";
import { IsBoolean, IsEnum, IsInt, IsISO4217CurrencyCode, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested } from "class-validator";
import { BudgetRule } from "../enum/workspace.enum.js";
import { PartialType } from "@nestjs/mapped-types";

export class CustomBudgetPercentagesDto {
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(100)
    needs!: number;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(100)
    wants!: number;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(100)
    savings!: number;

    @ValidateIf((_object, value) => value !== undefined)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(100)
    debt?: number;
}

export class CreateWorkspaceDto {
    @IsString()
    @IsNotEmpty()
    @Transform(({value}) => typeof value === 'string' ? value.trim() : value)
    @Length(3, 100, { message: 'Workspace name must be between 3 and 100 characters' })
    name!: string;

    @IsString()
    @ValidateIf((_object, value) => value !== undefined)
    @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
    @IsISO4217CurrencyCode({ message: 'Use a valid 3-letter ISO currency code'})
    currency?: string;

    @ValidateIf((_object, value) => value !== undefined)
    @IsEnum(BudgetRule)
    budgetRule?: BudgetRule;

    @IsOptional()
    @IsObject()
    @ValidateNested()
    @Type(() => CustomBudgetPercentagesDto)
    customBudgetPercentages?: CustomBudgetPercentagesDto | null;

    @ValidateIf((_object, value) => value !== undefined)
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(28)
    cycleStartDate?: number;

    @IsOptional()
    @Type(() => Number)
    @IsNumber({ maxDecimalPlaces: 2})
    @Min(0)
    incomePerMonth?: number | null;

    @IsOptional()
    @Type(() => Number)
    @IsNumber({ maxDecimalPlaces: 2})
    @Min(0)
    essentialExpenseTargetPerMonth?: number | null;

    @IsOptional()
    @Type(() => Number)
    @IsNumber({ maxDecimalPlaces: 2})
    @Min(0)
    savingsContributionPerMonth?: number | null;

    @ValidateIf((_object, value) => value !== undefined)
    @IsBoolean()
    havingLiabilities?: boolean;

    @IsOptional()
    @Type(() => Number)
    @IsNumber({ maxDecimalPlaces: 2})
    @Min(0)
    discretionaryExpenseTargetPerMonth?: number | null;


    @IsOptional()
    @Type(() => Number)
    @IsNumber({ maxDecimalPlaces: 2})
    @Min(0)
    totalLiabilities?: number | null;

    @IsOptional()
    @Type(() => Number)
    @IsNumber({ maxDecimalPlaces: 2})
    @Min(0)
    debtPartialPayment?: number | null;

}


export class UpdateWorkspaceDto extends PartialType(CreateWorkspaceDto, { skipNullProperties: false }) {
    @IsUUID()
    @IsNotEmpty()
    @Transform(({value}) => typeof value === 'string' ? value.trim() : value)
    id!: string;
}


export class DeleteWorkspaceDto {
    @IsUUID()
    @IsNotEmpty()
    @Transform(({value}) => typeof value === 'string' ? value.trim() : value)
    id!: string;
}