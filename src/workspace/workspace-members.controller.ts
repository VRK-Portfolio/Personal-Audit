import { Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedUser } from '../@types/authenticated-user.js';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';
import { successResponse } from '../common/response/api-response.js';
import { AddWorkspaceMemberDto, MemberPermissionsDto, SearchMemberDto } from './dto/workspace-member.dto.js';
import { WorkspaceMembersService } from './workspace-members.service.js';

@Controller('workspace/:workspaceId/members')
@UseGuards(JwtGaurd)
export class WorkspaceMembersController {
    constructor(@Inject(WorkspaceMembersService) private readonly members: WorkspaceMembersService) {}

    @Get()
    async list(@Param('workspaceId', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.members.list(id, req.userId), 'Members retrieved successfully');
    }

    @Get('search')
    async search(@Param('workspaceId', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser, @Query() query: SearchMemberDto) {
        return successResponse(await this.members.search(id, req.userId, query.email), 'Search completed');
    }

    @Post()
    async add(@Param('workspaceId', ParseUUIDPipe) id: string, @Req() req: AuthenticatedUser, @Body() dto: AddWorkspaceMemberDto) {
        return successResponse(await this.members.add(id, req.userId, dto), 'Member added successfully');
    }

    @Patch(':memberId')
    async update(@Param('workspaceId', ParseUUIDPipe) id: string, @Param('memberId', ParseUUIDPipe) memberId: string, @Req() req: AuthenticatedUser, @Body() dto: MemberPermissionsDto) {
        return successResponse(await this.members.update(id, req.userId, memberId, dto), 'Member permissions updated');
    }

    @Delete(':memberId')
    async remove(@Param('workspaceId', ParseUUIDPipe) id: string, @Param('memberId', ParseUUIDPipe) memberId: string, @Req() req: AuthenticatedUser) {
        return successResponse(await this.members.remove(id, req.userId, memberId), 'Member removed');
    }
}
