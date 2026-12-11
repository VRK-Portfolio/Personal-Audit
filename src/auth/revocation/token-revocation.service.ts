import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { InjectRepository } from "@nestjs/typeorm";
import { createHash } from "node:crypto";
import { Repository } from "typeorm";
import { RevokedToken } from "./revoked-token.entity.js";

@Injectable()
export class TokenRevocationService {
    constructor(
        @InjectRepository(RevokedToken) private readonly repository: Repository<RevokedToken>,
        private readonly jwtService: JwtService,
    ) {}

    private hash(token: string): string {
        return createHash('sha256').update(token).digest('hex');
    }

    isRevoked(token: string): Promise<boolean> {
        return this.repository.existsBy({ tokenHash: this.hash(token) });
    }

    async revoke(token: string): Promise<void> {
        let payload: { exp?: unknown };
        try {
            payload = await this.jwtService.verifyAsync<{ exp?: unknown }>(token);
        } catch {
            throw new UnauthorizedException("Invalid or expired token");
        }
        if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
            throw new UnauthorizedException("Token must have an expiration");
        }
        await this.repository.upsert({
            tokenHash: this.hash(token),
            expiresAt: new Date(payload.exp * 1000),
        }, ['tokenHash']);
    }
}
