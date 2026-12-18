import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { errorResponse } from '../common/response/api-response.js';
import { calculateSalary, variablePay } from './salary-calculator.js';
import { SalaryInputDto } from './salary.dto.js';
import { SalaryPreferences } from './salary.entity.js';

@Injectable()
export class SalaryService {
  constructor(
    @InjectRepository(SalaryPreferences)
    private readonly preferences: Repository<SalaryPreferences>,
  ) {}

  private validate(inputs: SalaryInputDto) {
    const errors: { field: string; message: string }[] = [];
    if (inputs.bonusMode === 'percentage' && inputs.bonus > 100) {
      errors.push({
        field: 'bonus',
        message: 'Variable pay percentage cannot exceed 100%.',
      });
    }
    if (
      (inputs.pfMode === 'basic' || inputs.pfMode === 'capped') &&
      inputs.basicMonthly * 12 > inputs.gross
    ) {
      errors.push({
        field: 'basicMonthly',
        message:
          'Monthly basic salary + DA cannot exceed monthly gross salary.',
      });
    }
    if (inputs.hraExemption > inputs.gross) {
      errors.push({
        field: 'hraExemption',
        message: 'HRA exemption cannot exceed annual gross salary.',
      });
    }
    if (
      inputs.hraExemption + inputs.otherExemptions >
      inputs.gross + variablePay(inputs)
    ) {
      errors.push({
        field: 'otherExemptions',
        message: 'Salary exemptions cannot exceed total gross pay.',
      });
    }
    if (errors.length)
      throw new BadRequestException(
        errorResponse('Invalid salary settings', errors),
      );
  }

  calculate(inputs: SalaryInputDto) {
    this.validate(inputs);
    return {
      financialYear: '2026-27' as const,
      currency: 'INR' as const,
      result: calculateSalary(inputs),
      comparison: calculateSalary(
        inputs,
        inputs.regime === 'new' ? 'old' : 'new',
      ),
    };
  }

  async getPreferences(userId: string) {
    const saved = await this.preferences.findOneBy({ userId });
    if (!saved) return null;
    if (saved.financialYear !== '2026-27') {
      throw new InternalServerErrorException(
        'Saved salary settings use an unsupported financial year.',
      );
    }
    const inputs = plainToInstance(SalaryInputDto, saved.inputs);
    if (
      validateSync(inputs, {
        whitelist: true,
        forbidNonWhitelisted: true,
      }).length
    ) {
      throw new InternalServerErrorException(
        'Saved salary settings are invalid.',
      );
    }
    this.validate(inputs);
    return {
      financialYear: saved.financialYear,
      inputs,
      updatedAt: saved.updatedAt,
    };
  }

  async savePreferences(userId: string, inputs: SalaryInputDto) {
    this.validate(inputs);
    await this.preferences.upsert(
      { userId, financialYear: '2026-27', inputs },
      ['userId'],
    );
    const saved = await this.getPreferences(userId);
    if (!saved)
      throw new InternalServerErrorException(
        'Salary settings could not be retrieved after saving.',
      );
    return saved;
  }
}
