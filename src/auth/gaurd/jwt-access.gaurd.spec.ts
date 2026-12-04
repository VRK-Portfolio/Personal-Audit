import { ConfigService } from '@nestjs/config';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { JwtService } from '@nestjs/jwt';
import { JwtAccessGuard, type AuthenticatedUser } from './jwt-access.gaurd';

describe('JwtAccessGuard', () => {
    const secret = 'guard-test-secret';
    const jwtService = new JwtService({ secret });
    const guard = new JwtAccessGuard(
        jwtService,
        new ConfigService({ JWT_ACCESS_SECRET: secret }),
    );

    function createRequest(authorization?: string) {
        const request: {
            headers: { authorization?: string };
            user?: AuthenticatedUser;
        } = { headers: { authorization } };
        return { request, context: new ExecutionContextHost([request]) };
    }

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('returns a custom 401 error when no token is provided', async () => {
        const { context } = createRequest();

        await expect(guard.canActivate(context)).rejects.toMatchObject({
            status: 401,
            message: 'No token provided',
        });
    });

    it.each(['Bearer invalid-token', 'Basic invalid-token', 'Bearer'])(
        'returns a custom 401 error for %s',
        async (authorization) => {
            const { context } = createRequest(authorization);

            await expect(guard.canActivate(context)).rejects.toMatchObject({
                status: 401,
                message: 'Invalid or expired token',
            });
        },
    );

    it('returns a custom 401 error for an expired token', async () => {
        const token = await jwtService.signAsync(
            { sub: 'user-123', email: 'user@example.com' },
            { expiresIn: -1 },
        );
        const { context } = createRequest(`Bearer ${token}`);

        await expect(guard.canActivate(context)).rejects.toMatchObject({
            status: 401,
            message: 'Invalid or expired token',
        });
    });

    it.each(['Bearer ', 'bearer ', ''])(
        'authenticates a valid token with prefix "%s"',
        async (prefix) => {
            const token = await jwtService.signAsync({
                sub: 'user-123',
                email: 'user@example.com',
            });
            const { request, context } = createRequest(`${prefix}${token}`);

            await expect(guard.canActivate(context)).resolves.toBe(true);
            expect(request.user).toEqual({
                id: 'user-123',
                email: 'user@example.com',
            });
        },
    );

    it('does not disguise unexpected verification errors as authentication failures', async () => {
        const error = new Error('Unexpected verification failure');
        vi.spyOn(jwtService, 'verifyAsync').mockRejectedValueOnce(error);
        const { context } = createRequest('Bearer token');

        await expect(guard.canActivate(context)).rejects.toBe(error);
    });
});
