import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';
import { SalaryController } from './salary.controller.js';
import { SalaryPreferences } from './salary.entity.js';
import { SalaryService } from './salary.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([SalaryPreferences])],
  controllers: [SalaryController],
  providers: [SalaryService, JwtGaurd],
})
export class SalaryModule {}
