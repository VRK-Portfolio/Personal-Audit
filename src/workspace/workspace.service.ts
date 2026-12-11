import { Repository } from "typeorm";
import { Workspace } from "./entities/workspace.entity.js";
import { CreateWorkspaceDto, UpdateWorkspaceDto } from "./dto/workspace.dto.js";
import { BadRequestException, Injectable, UnauthorizedException } from "@nestjs/common";
import { errorResponse, successResponse } from "../common/response/api-response.js";
import { InjectRepository } from "@nestjs/typeorm";
import { BudgetRule } from "./enum/workspace.enum.js";
import { workspaceBudgetGroups } from "./enum/budget-groups.js";
import { ownerAccess, requireAccess, workspaceAccess } from "./workspace-access.js";
import { WorkspaceMember } from "./entities/workspace-member.entity.js";

@Injectable()
export class WorkspaceService {
    constructor(
        @InjectRepository(Workspace)
        private readonly workspaceRepository: Repository<Workspace>,
    ) {}

    private validateAllocation(workspace: Partial<Workspace>) {
        if (workspace.budgetRule !== BudgetRule.CUSTOM) {
            workspace.customBudgetPercentages = null;
        }
        const amounts: Record<string, number> = {
            needs: workspace.essentialExpenseTargetPerMonth ?? 0,
            wants: workspace.discretionaryExpenseTargetPerMonth ?? 0,
            savings: workspace.savingsContributionPerMonth ?? 0,
            debt: workspace.debtPartialPayment ?? 0,
        };
        const allocated = workspaceBudgetGroups(workspace.budgetRule ?? BudgetRule.RULE_50_30_20, workspace.customBudgetPercentages)
            .reduce((sum, group) => sum + Math.round(amounts[group] * 100), 0);
        if (allocated > Math.round((workspace.incomePerMonth ?? 0) * 100)) {
            throw new BadRequestException('Actual allocation exceeds monthly income. Reduce your allocations or increase your income.');
        }
    }

    async create(dto: CreateWorkspaceDto, req: string){
        if(!req) {
            throw new UnauthorizedException(errorResponse('Invalid or missing token'));
        }

        this.validateAllocation(dto);
        const workspace = this.workspaceRepository.create(dto);
        workspace.ownerId = req;
        const savedWorkspace = await this.workspaceRepository.save(workspace);
        return successResponse(savedWorkspace, 'Workspace created successfully');
    }

    async update(id: string, dto: UpdateWorkspaceDto, req: string) {
        if(!req) {
            throw new UnauthorizedException(errorResponse('Invalid or missing token'));
        }

        return this.workspaceRepository.manager.transaction(async (manager) => {
            const repository = manager.getRepository(Workspace);
            const { workspace: existingWorkspace, access } = await workspaceAccess(manager, id, req, true);
            requireAccess(access, 'workspace', 'edit');
            const { id: _id, ...changes } = dto;
            repository.merge(existingWorkspace, changes);
            this.validateAllocation(existingWorkspace);
            const resultWorkspace = await repository.save(existingWorkspace);
            return successResponse(resultWorkspace, 'Workspace updated successfully');
        });
    }

    async delete(id: string, req: string) {
        if(!req) {
            throw new UnauthorizedException(errorResponse('Invalid or missing token'));
        }

        const existingWorkspace = await this.workspaceRepository.findOne({ where: { id, ownerId: req } });
        if (!existingWorkspace) {
            throw new UnauthorizedException(errorResponse('Workspace not found or you do not have permission to delete it'));
        }

        const result = await this.workspaceRepository.delete({ id, ownerId: req });
        if(result.affected === 0) {
            throw new UnauthorizedException(errorResponse('Workspace not found or you do not have permission to delete it'));
        }
        return successResponse({ id }, 'Workspace deleted successfully');
    }

    async getAllWorkspaceByUserId(req: string) {
        if(!req) {
            throw new UnauthorizedException(errorResponse('Invalid or missing token'));
        }
        const manager = this.workspaceRepository.manager;
        const [owned, memberships] = await Promise.all([
            this.workspaceRepository.findBy({ ownerId: req }),
            manager.find(WorkspaceMember, { where: { userId: req }, relations: { workspace: true } }),
        ]);
        const workspaces = [
            ...owned.map((workspace) => Object.assign(workspace, { access: ownerAccess() })),
            ...memberships.filter((member) => member.workspace.ownerId !== req).map((member) => Object.assign(
                member.workspace, { access: { isOwner: false, permissions: member.permissions } },
            )),
        ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
        return successResponse(workspaces, 'Workspaces retrieved successfully');
    }
}