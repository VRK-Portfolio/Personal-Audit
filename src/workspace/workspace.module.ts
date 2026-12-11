import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Workspace } from "./entities/workspace.entity";
import { WorkspaceController } from "./workspace.controller";
import { WorkspaceService } from "./workspace.service";
import { JwtGaurd } from "../auth/gaurd/jwt.gaurd";
import { WorkspaceMember } from "./entities/workspace-member.entity";
import { WorkspaceMembersController } from "./workspace-members.controller";
import { WorkspaceMembersService } from "./workspace-members.service";

@Module({
    imports: [TypeOrmModule.forFeature([Workspace, WorkspaceMember])],
    controllers: [WorkspaceController, WorkspaceMembersController],
    providers: [WorkspaceService, WorkspaceMembersService, JwtGaurd]
})
export class WorkspaceModule {}
