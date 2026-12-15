import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../@types/authenticated-user.js';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';
import { successResponse } from '../common/response/api-response.js';
import { SalaryInputDto } from './salary.dto.js';
import { SalaryService } from './salary.service.js';

@Controller('salary')
@UseGuards(JwtGaurd)
export class SalaryController {
  constructor(@Inject(SalaryService) private readonly salary: SalaryService) {}

  @Post('calculate')
  @Header('Cache-Control', 'no-store')
  calculate(@Body() inputs: SalaryInputDto) {
    return successResponse(
      this.salary.calculate(inputs),
      'Salary estimate calculated successfully',
    );
  }

  @Get('preferences')
  @Header('Cache-Control', 'no-store')
  async preferences(@Req() req: AuthenticatedUser) {
    return successResponse(
      await this.salary.getPreferences(req.userId),
      'Salary settings retrieved successfully',
    );
  }

  @Put('preferences')
  @Header('Cache-Control', 'no-store')
  async savePreferences(
    @Req() req: AuthenticatedUser,
    @Body() inputs: SalaryInputDto,
  ) {
    return successResponse(
      await this.salary.savePreferences(req.userId, inputs),
      'Salary settings saved successfully',
    );
  }
}
