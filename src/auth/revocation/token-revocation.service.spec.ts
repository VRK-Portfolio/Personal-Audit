import 'reflect-metadata';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Module, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createHash, randomUUID } from 'node:crypto';
import { RevokedToken } from './revoked-token.entity.js';
import { TokenRevocationService } from './token-revocation.service.js';
import { JwtGaurd } from '../gaurd/jwt.gaurd.js';
import { AuthService } from '../auth.service.js';
import { UserEntity } from '../../users/entity/users.entity.js';
import { TokenRevocationModule } from './token-revocation.module.js';

@Module({
    providers: [{
        provide: JwtGaurd,
        inject: [JwtService, TokenRevocationService],
        useFactory: (jwt: JwtService, revocations: TokenRevocationService) =>
            new JwtGaurd(jwt, revocations),
    }],
})
class ProtectedFeatureModule {}

@Module({ imports: [TokenRevocationModule] })
class AuthOwnerModule {}

describe('Current-token logout', () => {
    const dataSource = new DataSource({ type: 'postgres' });
    const repository = dataSource.getRepository(RevokedToken);
    const jwt = new JwtService({ secret: 'logout-test-secret', signOptions: { expiresIn: '1h' } });
    const revokedHashes = new Set<string>();
    let revocations: TokenRevocationService;
    let guard: JwtGaurd;

    beforeEach(() => {
        revokedHashes.clear();
        vi.spyOn(repository, 'upsert').mockImplementation(async (entity) => {
            if (Array.isArray(entity) || typeof entity.tokenHash !== 'string') {
                throw new Error('Expected a token fingerprint');
            }
            revokedHashes.add(entity.tokenHash);
            return { identifiers: [], generatedMaps: [], raw: [] };
        });
        vi.spyOn(repository, 'existsBy').mockImplementation(async (where) =>
            typeof where.tokenHash === 'string' && revokedHashes.has(where.tokenHash),
        );
        revocations = new TokenRevocationService(repository, jwt);
        guard = new JwtGaurd(jwt, revocations);
    });

    afterEach(() => vi.restoreAllMocks());

    function token() {
        return jwt.sign({ sub: 'user-1', email: 'user@example.com', jti: randomUUID() });
    }

    function authorize(accessToken: string) {
        return guard.canActivate(new ExecutionContextHost([{ cookies: { accessToken } }]));
    }

    it('resolves revocation for a protected feature that does not import the revocation module', async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [
                JwtModule.register({ global: true, secret: 'logout-test-secret' }),
                AuthOwnerModule,
                ProtectedFeatureModule,
            ],
        })
            .overrideProvider(getRepositoryToken(RevokedToken))
            .useValue(repository)
            .overrideProvider(TokenRevocationService)
            .useValue(revocations)
            .compile();

        try {
            const protectedGuard = moduleRef.get(JwtGaurd);
            const currentToken = token();
            await revocations.revoke(currentToken);
            await expect(protectedGuard.canActivate(
                new ExecutionContextHost([{ cookies: { accessToken: currentToken } }]),
            )).rejects.toBeInstanceOf(UnauthorizedException);
        } finally {
            await moduleRef.close();
        }
    });

    it('rejects a logged-out token but keeps another session valid, including with a fresh service instance', async () => {
        const currentToken = token();
        const otherToken = token();
        expect(await authorize(currentToken)).toBe(true);

        const auth = new AuthService(dataSource.getRepository(UserEntity), jwt, revocations);
        await expect(auth.logout(currentToken)).resolves.toEqual({ message: 'User logged out successfully' });

        const restartedGuard = new JwtGaurd(jwt, new TokenRevocationService(repository, jwt));
        await expect(restartedGuard.canActivate(
            new ExecutionContextHost([{ cookies: { accessToken: currentToken } }]),
        )).rejects.toBeInstanceOf(UnauthorizedException);
        expect(await authorize(otherToken)).toBe(true);

        expect(repository.upsert).toHaveBeenCalledWith({
            tokenHash: createHash('sha256').update(currentToken).digest('hex'),
            expiresAt: new Date(jwt.verify(currentToken).exp * 1000),
        }, ['tokenHash']);
        await revocations.revoke(currentToken);
        expect(revokedHashes.size).toBe(1);
    });

    it('rejects expired or tampered tokens without storing revocations', async () => {
        const expired = jwt.sign({ sub: 'user-1', email: 'user@example.com' }, { expiresIn: -1 });
        await expect(authorize(expired)).rejects.toBeInstanceOf(UnauthorizedException);
        await expect(revocations.revoke(`${token()}invalid`)).rejects.toBeInstanceOf(UnauthorizedException);
        expect(repository.upsert).not.toHaveBeenCalled();
    });

    it('does not report logout success or authorize requests when PostgreSQL operations fail', async () => {
        const failure = new Error('Database unavailable');
        vi.mocked(repository.upsert).mockRejectedValue(failure);
        await expect(revocations.revoke(token())).rejects.toBe(failure);

        vi.mocked(repository.existsBy).mockRejectedValue(failure);
        await expect(authorize(token())).rejects.toBe(failure);
    });

    it('issues distinct login tokens for the same user', async () => {
        const users = dataSource.getRepository(UserEntity);
        vi.spyOn(users, 'findOne').mockResolvedValue(Object.assign(new UserEntity(), {
            id: 'user-1', email: 'user@example.com',
        }));
        const auth = new AuthService(users, jwt, revocations);
        const first = await auth.login({ email: 'user@example.com', password: 'test-password' });
        const second = await auth.login({ email: 'user@example.com', password: 'test-password' });
        expect(first.accessToken).not.toBe(second.accessToken);
        expect(jwt.verify(first.accessToken).jti).toEqual(expect.any(String));
    });
});
