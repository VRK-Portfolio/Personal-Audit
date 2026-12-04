import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JsonWebTokenError, JwtService } from "@nestjs/jwt";
import type { Request } from "express";

export interface AuthenticatedUser {
    email: string;
    id: string;
}
@Injectable()
export class JwtAccessGuard implements CanActivate {
    
    constructor(private readonly jwtService: JwtService, private readonly configService: ConfigService) {}
    
    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest<Request & {user ?: AuthenticatedUser}>();
        
        const token = this.extractAuthToken(request);
        if(token === null) throw new UnauthorizedException('No token provided');

        const secret = this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
        try {
            const payload = await this.jwtService.verifyAsync<{
                sub: string;
                email: string;
            }>(token, { secret });
            request.user = { email: payload.email, id: payload.sub };
            return true;
        } catch (error) {
            if (error instanceof JsonWebTokenError) {
                throw new UnauthorizedException('Invalid or expired token');
            }
            throw error;
        }
    }
    private extractAuthToken(request: Request): string | null {
        const authHeader = request.headers.authorization?.trim();
        if (!authHeader) return null;

        const bearerToken = /^Bearer\s+(\S+)$/i.exec(authHeader);
        if (bearerToken) return bearerToken[1];

        // Preserve support for clients that send the token without a scheme.
        if (!/\s/.test(authHeader) && !/^Bearer$/i.test(authHeader)) {
            return authHeader;
        }

        throw new UnauthorizedException('Invalid or expired token');
    }
}