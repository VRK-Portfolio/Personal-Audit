import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';
import { FinanceController } from './finance.controller.js';
import { FinanceCategory, FinanceEntry, RecurringAllotment, RecurringApplication, RecurringTemplate, TravelTrip } from './finance.entity.js';
import { FinanceService } from './finance.service.js';

@Module({
    imports: [TypeOrmModule.forFeature([FinanceCategory, FinanceEntry, RecurringTemplate, RecurringApplication, RecurringAllotment, TravelTrip])],
    controllers: [FinanceController],
    providers: [FinanceService, JwtGaurd],
})
export class FinanceModule {}
