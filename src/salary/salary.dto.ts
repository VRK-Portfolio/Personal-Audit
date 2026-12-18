import { IsIn, IsNumber, Max, Min } from 'class-validator';
import type { SalaryInput } from './salary-calculator.js';

export class SalaryInputDto implements SalaryInput {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000_000)
  gross!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  bonus!: number;

  @IsIn(['amount', 'percentage'])
  bonusMode!: SalaryInput['bonusMode'];

  @IsIn(['annual', 'quarterly'])
  incentiveFrequency!: SalaryInput['incentiveFrequency'];

  @IsIn(['estimated', 'actual'])
  monthlyTaxMode: SalaryInput['monthlyTaxMode'] = 'estimated';

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  monthlyTds = 0;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  esppPercent!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  basicMonthly!: number;

  @IsIn(['basic', 'capped', 'actual', 'none'])
  pfMode!: SalaryInput['pfMode'];

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  pfMonthly!: number;

  @IsIn(['karnataka', 'actual'])
  professionalTaxMode!: SalaryInput['professionalTaxMode'];

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(2500)
  professionalTax!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  insuranceMonthly!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  otherMonthly!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  hraExemption!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  other80C!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  otherExemptions!: number;

  @IsIn(['new', 'old'])
  regime!: SalaryInput['regime'];

  @IsIn(['under60', '60to79', '80plus'])
  age!: SalaryInput['age'];
}
