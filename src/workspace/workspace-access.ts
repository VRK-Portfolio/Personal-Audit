import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Workspace } from './entities/workspace.entity.js';
import { WorkspaceMember } from './entities/workspace-member.entity.js';

export const accessModules = ['income', 'expense', 'savings', 'recurring', 'workspace'] as const;
export type AccessModule = typeof accessModules[number];
export type AccessAction = 'view' | 'add' | 'edit' | 'delete';
export type ModulePermissions = Record<AccessAction, boolean>;
export type WorkspacePermissions = Record<Exclude<AccessModule, 'workspace'>, ModulePermissions> & {
    workspace: Pick<ModulePermissions, 'view' | 'edit'>;
};
export type WorkspaceAccess = { isOwner: boolean; permissions: WorkspacePermissions };

export function ownerAccess(): WorkspaceAccess {
    const full = () => ({ view: true, add: true, edit: true, delete: true });
    return { isOwner: true, permissions: { income: full(), expense: full(), savings: full(), recurring: full(), workspace: { view: true, edit: true } } };
}

export function canAccess(access: WorkspaceAccess, module: AccessModule, action: AccessAction): boolean {
    const permissions = access.permissions[module];
    return access.isOwner || (permissions.view === true && action in permissions && Reflect.get(permissions, action) === true);
}

export function validatePermissions(permissions: WorkspacePermissions) {
    if (!accessModules.some((module) => permissions[module].view)) {
        throw new BadRequestException('Grant View access to at least one module');
    }
    for (const module of accessModules) {
        if (!permissions[module].view && Object.values(permissions[module]).some(Boolean)) {
            throw new BadRequestException('View access is required before granting other actions');
        }
    }
}

export async function workspaceAccess(manager: EntityManager, workspaceId: string, userId: string, lock = false) {
    const workspace = await manager.findOne(Workspace, {
        where: { id: workspaceId },
        ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!workspace) throw new NotFoundException('Workspace not found');
    if (workspace.ownerId === userId) return { workspace, access: ownerAccess() };
    const membership = await manager.findOneBy(WorkspaceMember, { workspaceId, userId });
    if (!membership) throw new NotFoundException('Workspace not found');
    return { workspace, access: { isOwner: false, permissions: membership.permissions } };
}

export function requireAccess(access: WorkspaceAccess, module: AccessModule, action: AccessAction) {
    if (!canAccess(access, module, action)) throw new ForbiddenException(`You do not have ${action} access to ${module}`);
}
