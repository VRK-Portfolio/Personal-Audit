import { Body, Controller, Delete, Get, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { WorkspaceService } from "./workspace.service.js";
import { JwtGaurd } from "../auth/gaurd/jwt.gaurd.js";
import type { AuthenticatedUser } from "../@types/authenticated-user.js";
import { CreateWorkspaceDto, UpdateWorkspaceDto, DeleteWorkspaceDto } from "./dto/workspace.dto.js";

@Controller('workspace')
export class WorkspaceController {
    constructor(private readonly workspaceService: WorkspaceService) {}

    @Post('create')
    @UseGuards(JwtGaurd)
    create(@Body() createWorkspaceDto: CreateWorkspaceDto, @Req() req: AuthenticatedUser) {
        return this.workspaceService.create(createWorkspaceDto, req.userId);
    }

    @Patch('update')
    @UseGuards(JwtGaurd)
    update(@Body() updateWorkspaceDto: UpdateWorkspaceDto, @Req() req: AuthenticatedUser) {
        return this.workspaceService.update(updateWorkspaceDto.id, updateWorkspaceDto, req.userId);
    }

    @Delete('delete')
    @UseGuards(JwtGaurd)
    delete(@Body() deleteWorkspaceDto: DeleteWorkspaceDto, @Req() req: AuthenticatedUser) {
        return this.workspaceService.delete(deleteWorkspaceDto.id, req.userId);
    }

    @Get('get-all-workspace-by-id')
    @UseGuards(JwtGaurd)
    getAllWorkspaceByUserId(@Req() req: AuthenticatedUser) {
        return this.workspaceService.getAllWorkspaceByUserId(req.userId);
    }
}