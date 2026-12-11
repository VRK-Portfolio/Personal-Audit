import { Column, Entity, Index, PrimaryColumn } from "typeorm";

@Entity('revoked_tokens')
export class RevokedToken {
    @PrimaryColumn({ name: 'token_hash', type: 'varchar', length: 64 })
    tokenHash!: string;

    @Index()
    @Column({ name: 'expires_at', type: 'timestamptz' })
    expiresAt!: Date;
}
