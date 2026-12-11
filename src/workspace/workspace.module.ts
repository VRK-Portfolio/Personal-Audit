import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Workspace } from "./entities/workspace.entity.js";
import { WorkspaceController } from "./workspace.controller.js";
import { WorkspaceService } from "./workspace.service.js";
import { JwtGaurd } from "../auth/gaurd/jwt.gaurd.js";
import { WorkspaceMember } from "./entities/workspace-member.entity.js";
import { WorkspaceMembersController } from "./workspace-members.controller.js";
import { WorkspaceMembersService } from "./workspace-members.service.js";

@Module({
    imports: [TypeOrmModule.forFeature([Workspace, WorkspaceMember])],
    controllers: [WorkspaceController, WorkspaceMembersController],
    providers: [WorkspaceService, WorkspaceMembersService, JwtGaurd]
})
export class WorkspaceModule {}
