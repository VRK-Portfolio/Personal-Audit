import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";
import { BudgetRule } from "../enum/workspace.enum.js";
import { UserEntity } from "../../users/entity/users.entity.js";
import type {Relation} from "typeorm";
import type { CustomBudgetPercentages } from "../enum/budget-groups.js";
const decimalTransformer = {
  to: (value?: number | null): number | null => value ?? null,
  from: (value?: string | null): number | null =>
    value === null || value === undefined ? null : Number(value),
};

@Entity({ name: 'workspace' })
export class Workspace {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ type: 'varchar', length: 100 })
    name!: string;

    @Index()
    @Column({ type: 'uuid'})
    ownerId!: string;

    @ManyToOne(() => UserEntity, { onDelete: 'CASCADE'})
    @JoinColumn({ name: 'ownerId' })
    owner!: Relation<UserEntity>;


    @Column({ type: 'varchar', length: 3, default: 'INR' })
    currency!: string;

    @Column({type: 'enum', enum: BudgetRule, enumName: 'budget_rule_enum', default: BudgetRule.RULE_50_30_20})
    budgetRule!: BudgetRule;

    @Column({ type: 'jsonb', name: 'custom_budget_percentages', nullable: true })
    customBudgetPercentages?: CustomBudgetPercentages | null;

    @Column({ type: 'smallint', name: "cycle_start_date", default: 1 })
    cycleStartDate!: number;


    @Column({ type: 'decimal',
        precision: 10,
        scale: 2,
        nullable: true,
        transformer: decimalTransformer,
        name: "income_per_month"
     })
    incomePerMonth?: number | null;


    @Column({ type: 'decimal', 
        precision: 10,
        scale: 2,
        nullable: true,
        transformer: decimalTransformer,
        name: "essential_expense_target_per_month"
     })
    essentialExpenseTargetPerMonth?: number | null;

    @Column({ type: 'decimal', 
        precision: 10,
        scale: 2,
        nullable: true,
        transformer: decimalTransformer,
        name: "savings_contribution_per_month"
     })
    savingsContributionPerMonth?: number | null;

    @Column({
        type: 'boolean',
        name: 'having_liabilities',
        default: false
    })
    havingLiabilities!: boolean;

    @Column({
        name: "total_liabilities",
        type: 'decimal',
        precision: 10,
        scale: 2,
        nullable: true,
        transformer: decimalTransformer
    })
    totalLiabilities?: number | null;

    @Column({
        name: "debt_partial_payment",
        type: 'decimal',
        precision: 10,
        scale: 2,
        nullable: true,
        transformer: decimalTransformer
    })
    debtPartialPayment?: number | null;

    @Column({
        name: "life_style_expense_target_per_month",
        type: 'decimal',
        precision: 10,
        scale: 2,
        nullable: true,
        transformer: decimalTransformer
    })
    discretionaryExpenseTargetPerMonth?: number | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt!: Date;
}