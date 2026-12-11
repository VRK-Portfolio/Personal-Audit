import { Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsEmail, IsObject, IsUUID, ValidateNested } from 'class-validator';
import type { WorkspacePermissions } from '../workspace-access.js';

class SettingsPermissionsDto {
    @IsBoolean()
    view!: boolean;

    @IsBoolean()
    edit!: boolean;
}

class ModulePermissionsDto extends SettingsPermissionsDto {
    @IsBoolean()
    add!: boolean;

    @IsBoolean()
    delete!: boolean;
}

class WorkspacePermissionsDto implements WorkspacePermissions {
    @IsDefined()
    @IsObject()
    @ValidateNested()
    @Type(() => ModulePermissionsDto)
    income!: ModulePermissionsDto;

    @IsDefined()
    @IsObject()
    @ValidateNested()
    @Type(() => ModulePermissionsDto)
    expense!: ModulePermissionsDto;

    @IsDefined()
    @IsObject()
    @ValidateNested()
    @Type(() => ModulePermissionsDto)
    savings!: ModulePermissionsDto;

    @IsDefined()
    @IsObject()
    @ValidateNested()
    @Type(() => ModulePermissionsDto)
    recurring!: ModulePermissionsDto;

    @IsDefined()
    @IsObject()
    @ValidateNested()
    @Type(() => SettingsPermissionsDto)
    workspace!: SettingsPermissionsDto;
}

export class MemberPermissionsDto {
    @IsDefined()
    @IsObject()
    @ValidateNested()
    @Type(() => WorkspacePermissionsDto)
    permissions!: WorkspacePermissionsDto;
}

export class AddWorkspaceMemberDto extends MemberPermissionsDto {
    @IsUUID()
    userId!: string;
}

export class SearchMemberDto {
    @IsEmail()
    email!: string;
}
