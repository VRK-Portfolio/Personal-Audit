import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { UserEntity } from '../users/entity/users.entity.js';
import { WorkspaceMember } from './entities/workspace-member.entity.js';
import type { AddWorkspaceMemberDto, MemberPermissionsDto } from './dto/workspace-member.dto.js';
import { validatePermissions, workspaceAccess } from './workspace-access.js';

@Injectable()
export class WorkspaceMembersService {
    constructor(private readonly dataSource: DataSource) {}

    private async owner(manager: EntityManager, workspaceId: string, userId: string, lock = false) {
        const result = await workspaceAccess(manager, workspaceId, userId, lock);
        if (!result.access.isOwner) throw new ForbiddenException('Only the workspace owner can manage members');
        return result.workspace;
    }

    async list(workspaceId: string, userId: string) {
        const workspace = await this.owner(this.dataSource.manager, workspaceId, userId);
        const owner = await this.dataSource.manager.findOneOrFail(UserEntity, {
            where: { id: workspace.ownerId }, select: { id: true, fullName: true, email: true },
        });
        const members = await this.dataSource.manager.find(WorkspaceMember, {
            where: { workspaceId }, relations: { user: true },
            select: { id: true, userId: true, permissions: true, createdAt: true, user: { id: true, fullName: true, email: true } },
            order: { createdAt: 'ASC', id: 'ASC' },
        });
        return { owner, members };
    }

    async search(workspaceId: string, userId: string, email: string) {
        await this.owner(this.dataSource.manager, workspaceId, userId);
        const user = await this.dataSource.getRepository(UserEntity).createQueryBuilder('user')
            .select(['user.id', 'user.fullName', 'user.email'])
            .where('LOWER(user.email) = LOWER(:email)', { email: email.trim() })
            .getOne();
        if (!user || user.id === userId) return null;
        const membership = await this.dataSource.manager.findOneBy(WorkspaceMember, { workspaceId, userId: user.id });
        return { id: user.id, fullName: user.fullName, email: user.email, isMember: !!membership };
    }

    async add(workspaceId: string, ownerId: string, dto: AddWorkspaceMemberDto) {
        validatePermissions(dto.permissions);
        return this.dataSource.transaction(async (manager) => {
            await this.owner(manager, workspaceId, ownerId, true);
            if (dto.userId === ownerId) throw new BadRequestException('The owner already has full access');
            if (!await manager.existsBy(UserEntity, { id: dto.userId })) throw new NotFoundException('Registered user not found');
            if (await manager.existsBy(WorkspaceMember, { workspaceId, userId: dto.userId })) throw new ConflictException('This user is already a member');
            return manager.save(WorkspaceMember, manager.create(WorkspaceMember, { workspaceId, userId: dto.userId, permissions: dto.permissions }));
        });
    }

    async update(workspaceId: string, ownerId: string, memberId: string, dto: MemberPermissionsDto) {
        validatePermissions(dto.permissions);
        return this.dataSource.transaction(async (manager) => {
            await this.owner(manager, workspaceId, ownerId, true);
            const member = await manager.findOneBy(WorkspaceMember, { id: memberId, workspaceId });
            if (!member) throw new NotFoundException('Member not found');
            member.permissions = dto.permissions;
            return manager.save(WorkspaceMember, member);
        });
    }

    async remove(workspaceId: string, ownerId: string, memberId: string) {
        return this.dataSource.transaction(async (manager) => {
            await this.owner(manager, workspaceId, ownerId, true);
            const result = await manager.delete(WorkspaceMember, { id: memberId, workspaceId });
            if (!result.affected) throw new NotFoundException('Member not found');
            return { id: memberId };
        });
    }
}
