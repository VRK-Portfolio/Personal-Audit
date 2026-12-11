import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { TokenRevocationService } from "../revocation/token-revocation.service.js";

import type { AuthenticatedUser } from "../../@types/authenticated-user.js";

@Injectable()
export class JwtGaurd implements CanActivate {
    constructor(
        private readonly jwtService: JwtService,
        private readonly tokenRevocationService: TokenRevocationService,
    ) {}

    async canActivate(context: ExecutionContext):Promise<boolean> {
        const request = context.switchToHttp().getRequest<AuthenticatedUser>();
        const token: unknown = request.cookies?.accessToken;
        if (typeof token !== 'string' || !token) {
            throw new UnauthorizedException("No token found");
        }
        let payload: { sub?: unknown; email?: unknown; exp?: unknown };
        try {
            payload = await this.jwtService.verifyAsync<{ sub?: unknown; email?: unknown; exp?: unknown }>(token);
        } catch {
            throw new UnauthorizedException("Invalid or expired token");
        }
        if (
            typeof payload.sub !== 'string' ||
            typeof payload.email !== 'string' ||
            typeof payload.exp !== 'number' ||
            !Number.isFinite(payload.exp)
        ) {
            throw new UnauthorizedException("Invalid token");
        }
        if (await this.tokenRevocationService.isRevoked(token)) {
            throw new UnauthorizedException("Token has been revoked");
        }
        request.userId = payload.sub;
        request.email = payload.email;
        return true;
    }
}