import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { UserEntity } from '../users/entity/users.entity.js';
import type { SalaryInput } from './salary-calculator.js';

@Entity('salary_preferences')
export class SalaryPreferences {
  @PrimaryColumn({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: Relation<UserEntity>;

  @Column({ type: 'varchar', length: 7 })
  financialYear!: string;

  @Column({ type: 'jsonb' })
  inputs!: SalaryInput;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
