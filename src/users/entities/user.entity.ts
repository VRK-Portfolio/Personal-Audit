import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";

@Entity()
export class User {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ unique: true })
    email: string;

    @Column({ name: 'password_hash', select: false })
    passwordHash: string;

    @Column({ name: 'full_name'})
    fullName: string
    
    @CreateDateColumn({ name: 'created_at', type: 'timestamptz', select: false })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', select: false })
    updatedAt: Date;
}
