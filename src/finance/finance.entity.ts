import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { Relation } from 'typeorm';
import { Workspace } from '../workspace/entities/workspace.entity.js';

export const financeKinds = ['income', 'expense', 'savings'] as const;
export const budgetGroups = ['needs', 'wants', 'savings', 'debt'] as const;
export type FinanceKind = typeof financeKinds[number];
export type BudgetGroup = typeof budgetGroups[number];

abstract class WorkspaceRecord {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Index()
    @Column({ type: 'uuid' })
    workspaceId!: string;

    @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'workspaceId' })
    workspace!: Relation<Workspace>;
}

abstract class FinanceFields extends WorkspaceRecord {
    @Column({ type: 'text' })
    name!: string;

    @Column({ type: 'varchar', length: 10 })
    kind!: FinanceKind;

    @Column({
        type: 'numeric', precision: 16, scale: 2,
        transformer: { to: (value: number) => value, from: (value: string) => Number(value) },
    })
    amount!: number;

    @Column({ type: 'varchar', length: 10 })
    budgetGroup!: BudgetGroup;

    @Column({ type: 'text', default: '' })
    notes!: string;
}

@Entity('finance_entries')
export class FinanceEntry extends FinanceFields {
    @Column({ type: 'date' })
    date!: string;

    @Column({ type: 'uuid', nullable: true })
    recurringTemplateId?: string | null;

    @Column({ type: 'date', nullable: true })
    recurringCycleStart?: string | null;
}

@Entity('recurring_templates')
export class RecurringTemplate extends FinanceFields {
    @Column({ type: 'boolean', default: true })
    isActive!: boolean;
}

@Entity('recurring_applications')
@Index(['workspaceId', 'templateId', 'cycleStart'], { unique: true })
export class RecurringApplication extends WorkspaceRecord {
    // Kept independently of templates and entries so deletion cannot reapply a cycle.
    @Column({ type: 'uuid' })
    templateId!: string;

    @Column({ type: 'date' })
    cycleStart!: string;
}
