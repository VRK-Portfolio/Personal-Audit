import { Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';
import type { AuthenticatedUser } from '../@types/authenticated-user.js';
import { successResponse } from '../common/response/api-response.js';
import { CreateFinanceCategoryDto, UpdateFinanceCategoryDto, CreateFinanceEntryDto, CreateRecurringTemplateDto, FinanceBalanceQueryDto, GenerateRecurringDto, RecurringAllotmentsQueryDto, RecurringCycleDto, UpdateFinanceEntryDto, UpdateRecurringActualDto, UpdateRecurringTemplateDto } from './finance.dto.js';
import { FinanceService } from './finance.service.js';
import { CreateTravelTripDto, UpdateTravelTripDto } from './finance.dto.js';

@Controller('workspace/:workspaceId/finance')
@UseGuards(JwtGaurd)
export class FinanceController {
    constructor(@Inject(FinanceService) private readonly finance: FinanceService) {}

    @Get('travelers')
    async travelers(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.travelers(workspaceId, req.userId), 'Travelers retrieved successfully');
    }

    @Get('trips')
    async trips(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.trips(workspaceId, req.userId), 'Trips retrieved successfully');
    }

    @Get('trips/:id')
    async trip(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.trip(workspaceId, req.userId, id), 'Trip retrieved successfully');
    }

    @Post('trips')
    async createTrip(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Body() dto: CreateTravelTripDto) {
        return successResponse(await this.finance.createTrip(workspaceId, req.userId, dto), 'Trip created successfully');
    }

    @Patch('trips/:id')
    async updateTrip(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser, @Body() dto: UpdateTravelTripDto) {
        return successResponse(await this.finance.updateTrip(workspaceId, req.userId, id, dto), 'Trip updated successfully');
    }

    @Delete('trips/:id')
    async deleteTrip(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.deleteTrip(workspaceId, req.userId, id), 'Trip deleted successfully');
    }

    @Get('categories')
    async categories(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.categories(workspaceId, req.userId), 'Categories retrieved successfully');
    }

    @Post('categories')
    async createCategory(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Body() dto: CreateFinanceCategoryDto) {
        return successResponse(await this.finance.createCategory(workspaceId, req.userId, dto), 'Category created successfully');
    }

    @Patch('categories/:id')
    async updateCategory(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser, @Body() dto: UpdateFinanceCategoryDto) {
        return successResponse(await this.finance.updateCategory(workspaceId, req.userId, id, dto), 'Category updated successfully');
    }

    @Delete('categories/:id')
    async deleteCategory(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.deleteCategory(workspaceId, req.userId, id), 'Category deleted successfully');
    }

    @Get('entries')
    async entries(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.entries(workspaceId, req.userId), 'Records retrieved successfully');
    }

    @Get('balance')
    async balance(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Query() query: FinanceBalanceQueryDto) {
        return successResponse(await this.finance.balance(workspaceId, req.userId, query.start, query.end), 'Carry-forward balance retrieved successfully');
    }

    @Post('entries')
    async createEntry(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Body() dto: CreateFinanceEntryDto) {
        return successResponse(await this.finance.createEntry(workspaceId, req.userId, dto), 'Record created successfully');
    }

    @Patch('entries/:id')
    async updateEntry(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser, @Body() dto: UpdateFinanceEntryDto) {
        return successResponse(await this.finance.updateEntry(workspaceId, req.userId, id, dto), 'Record updated successfully');
    }

    @Delete('entries/:id')
    async deleteEntry(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.deleteEntry(workspaceId, req.userId, id), 'Record deleted successfully');
    }

    @Get('recurring')
    async recurring(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.recurring(workspaceId, req.userId), 'Recurring items retrieved successfully');
    }

    @Post('recurring')
    async createTemplate(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Body() dto: CreateRecurringTemplateDto) {
        return successResponse(await this.finance.createTemplate(workspaceId, req.userId, dto), 'Recurring item created successfully');
    }

    @Patch('recurring/:id')
    async updateTemplate(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser, @Body() dto: UpdateRecurringTemplateDto) {
        return successResponse(await this.finance.updateTemplate(workspaceId, req.userId, id, dto), 'Recurring item updated successfully');
    }

    @Delete('recurring/:id')
    async deleteTemplate(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.finance.deleteTemplate(workspaceId, req.userId, id), 'Recurring item deleted successfully');
    }

    @Post('recurring/generate')
    async generate(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Body() dto: GenerateRecurringDto) {
        return successResponse(await this.finance.generate(workspaceId, req.userId, dto.cycleStart), 'Recurring entries generated successfully');
    }

    @Get('recurring/allotments')
    async allotments(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Query() query: RecurringAllotmentsQueryDto) {
        return successResponse(await this.finance.allotments(workspaceId, req.userId, query.cycleStart), 'Recurring allotments retrieved successfully');
    }

    @Get('recurring/history')
    async recurringHistory(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Query() query: RecurringCycleDto) {
        return successResponse(await this.finance.recurringHistory(workspaceId, req.userId, query.cycleStart), 'Recurring history retrieved successfully');
    }

    @Post('recurring/allotments')
    async createAllotments(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Body() dto: RecurringCycleDto) {
        return successResponse(await this.finance.createAllotments(workspaceId, req.userId, dto.cycleStart), 'Recurring allotments created successfully');
    }

    @Patch('recurring/allotments/:templateId')
    async updateActual(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('templateId', ParseUUIDPipe) templateId: string, @Req() req: AuthenticatedUser, @Body() dto: UpdateRecurringActualDto) {
        return successResponse(await this.finance.updateActual(workspaceId, req.userId, templateId, dto), 'Recurring status updated successfully');
    }

    @Post('recurring/allotments/apply')
    async applyAllotments(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Req() req: AuthenticatedUser, @Body() dto: RecurringCycleDto) {
        return successResponse(await this.finance.applyAllotments(workspaceId, req.userId, dto.cycleStart), 'Paid recurring amounts updated successfully');
    }
}
