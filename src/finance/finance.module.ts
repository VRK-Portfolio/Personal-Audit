import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd';
import { FinanceController } from './finance.controller';
import { FinanceEntry, RecurringApplication, RecurringTemplate } from './finance.entity';
import { FinanceService } from './finance.service';

@Module({
    imports: [TypeOrmModule.forFeature([FinanceEntry, RecurringTemplate, RecurringApplication])],
    controllers: [FinanceController],
    providers: [FinanceService, JwtGaurd],
})
export class FinanceModule {}
