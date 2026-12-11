import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";
import type {Relation} from "typeorm";
import { Workspace } from "../../workspace/entities/workspace.entity.js";

@Entity('users')
export class UserEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar', length: 100, nullable: false })
    fullName: string;

    @Column({ type: 'varchar', length: 100, nullable: false, unique: true })
    email: string;

    @Column({ type: 'varchar', length: 10, nullable: true, unique: true })
    phoneNumber?: string;

    @Column({ type: 'varchar', name: 'password_hash', length: 100, nullable: false, select: false })
    password: string;

    @OneToMany(()=> Workspace, workspace => workspace.owner)
    workspaces: Relation<Workspace[]>;

    @CreateDateColumn({type: 'timestamptz', name: 'created_at', select: false})
    createdAt: Date;

    @UpdateDateColumn({type: 'timestamptz', name: 'updated_at', select: false})
    updatedAt: Date;
}