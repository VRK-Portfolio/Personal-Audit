import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { Relation } from 'typeorm';
import { Workspace } from '../workspace/entities/workspace.entity.js';

export const financeKinds = ['income', 'expense', 'savings'] as const;
export const budgetGroups = ['needs', 'wants', 'savings', 'debt'] as const;
export type FinanceKind = typeof financeKinds[number];
export type BudgetGroup = typeof budgetGroups[number];
export const recurringPaymentStatuses = ['unpaid', 'partial', 'paid'] as const;
export type RecurringPaymentStatus = typeof recurringPaymentStatuses[number];

export interface CategoryAllocation {
    categoryId: string | null;
    categoryName?: string | null;
    amount: number;
    defaultPartialAmount?: number;
}

export interface CategoryAllotment {
    categoryId: string | null;
    categoryName: string | null;
    allottedAmount: number;
    actualAmount: number;
}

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

@Entity('finance_categories')
@Index('finance_categories_name_kind_idx', { synchronize: false })
@Check('finance_category_kind_check', `"kind" IN ('income', 'expense', 'savings')`)
@Check('finance_category_name_check', `char_length(name) BETWEEN 1 AND 100 AND name = btrim(name)`)
export class FinanceCategory extends WorkspaceRecord {
    @Column({ type: 'varchar', length: 100 })
    name!: string;

    @Column({ type: 'varchar', length: 10 })
    kind!: FinanceKind;
}

abstract class FinanceFields extends WorkspaceRecord {
    @Column({ type: 'uuid', nullable: true })
    categoryId!: string | null;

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

abstract class LiveFinanceFields extends FinanceFields {
    @ManyToOne(() => FinanceCategory, { nullable: true, onDelete: 'SET NULL', eager: true })
    @JoinColumn({ name: 'categoryId' })
    category?: Relation<FinanceCategory> | null;
}

@Entity('finance_entries')
export class FinanceEntry extends LiveFinanceFields {
    @Column({ type: 'date' })
    date!: string;

    @Column({ type: 'uuid', nullable: true })
    recurringTemplateId?: string | null;

    @Column({ type: 'date', nullable: true })
    recurringCycleStart?: string | null;
}

@Entity('recurring_templates')
@Check('recurring_template_payment_defaults_check', `("defaultPaymentStatus" = 'partial' AND "defaultPartialAmount" > 0 AND (jsonb_array_length("categoryAllocations") > 0 OR "defaultPartialAmount" < amount)) OR ("defaultPaymentStatus" IN ('unpaid', 'paid') AND "defaultPartialAmount" = 0)`)
export class RecurringTemplate extends LiveFinanceFields {
    @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
    categoryAllocations!: CategoryAllocation[];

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
    @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
    categoryAllocations!: CategoryAllotment[];

    @Column({ type: 'jsonb', nullable: true })
    appliedCategoryPayments!: { categoryId: string | null; actualAmount: number }[] | null;

    @Column({ type: 'varchar', length: 100, nullable: true })
    categoryName!: string | null;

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
