import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { Relation } from 'typeorm';
import { Workspace } from '../workspace/entities/workspace.entity.js';

export const financeKinds = ['income', 'expense', 'savings'] as const;
export const budgetGroups = ['needs', 'wants', 'savings', 'debt'] as const;
export type FinanceKind = typeof financeKinds[number];
export type BudgetGroup = typeof budgetGroups[number];
export const recurringPaymentStatuses = ['unpaid', 'partial', 'paid'] as const;
export type RecurringPaymentStatus = typeof recurringPaymentStatuses[number];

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
@Check('recurring_template_payment_defaults_check', `("defaultPaymentStatus" = 'partial' AND "defaultPartialAmount" > 0 AND "defaultPartialAmount" < amount) OR ("defaultPaymentStatus" IN ('unpaid', 'paid') AND "defaultPartialAmount" = 0)`)
export class RecurringTemplate extends FinanceFields {
    @Column({ type: 'boolean', default: true })
    isActive!: boolean;

    @Column({ type: 'varchar', length: 10, default: 'unpaid' })
    defaultPaymentStatus!: RecurringPaymentStatus;

    @Column({
        type: 'numeric', precision: 16, scale: 2, default: 0,
        transformer: { to: (value: number) => value, from: (value: string) => Number(value) },
    })
    defaultPartialAmount!: number;
}

@Entity('recurring_allotments')
@Index(['workspaceId', 'templateId', 'cycleStart'], { unique: true })
export class RecurringAllotment extends FinanceFields {
    @Column({ type: 'uuid' })
    templateId!: string;

    @Column({ type: 'date' })
    cycleStart!: string;

    @Column({
        type: 'numeric', precision: 16, scale: 2, default: 0,
        transformer: { to: (value: number) => value, from: (value: string) => Number(value) },
    })
    actualAmount!: number;

    @Column({
        type: 'numeric', precision: 16, scale: 2, nullable: true,
        transformer: { to: (value: number | null) => value, from: (value: string | null) => value === null ? null : Number(value) },
    })
    appliedAmount!: number | null;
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
