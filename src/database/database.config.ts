import type { ConfigService } from '@nestjs/config';
import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { X509Certificate } from 'node:crypto';

export function databaseOptions(config: ConfigService): TypeOrmModuleOptions {
    const production = config.get<string>('NODE_ENV') === 'production';
    const base = { type: 'postgres' as const, autoLoadEntities: true };

    if (production) {
        const url = config.get<string>('POSTGRES_URL') || config.get<string>('POSTGRES_URL_NON_POOLING');
        if (!url) {
            throw new Error('Production requires POSTGRES_URL or POSTGRES_URL_NON_POOLING');
        }
        let connection: URL;
        try {
            connection = new URL(url);
        } catch {
            throw new Error('POSTGRES_URL or POSTGRES_URL_NON_POOLING must be a valid PostgreSQL URL');
        }
        if (!['postgres:', 'postgresql:'].includes(connection.protocol) || !connection.hostname) {
            throw new Error('Database connection URL must use postgres:// or postgresql:// with a host');
        }
        // pg URL SSL parameters override explicit TLS options; always verify the server.
        for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) {
            connection.searchParams.delete(key);
        }
        const configuredCa = config.get<string>('POSTGRES_SSL_CA');
        const ca = configuredCa?.replace(/\\n/g, '\n').trim();
        if (configuredCa !== undefined) {
            try {
                new X509Certificate(ca ?? '');
            } catch {
                throw new Error('POSTGRES_SSL_CA must contain a valid PEM CA certificate');
            }
        }
        return {
            ...base,
            url: connection.toString(),
            ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
            synchronize: false,
            connectTimeoutMS: 10_000,
            retryAttempts: 3,
            retryDelay: 1_000,
            extra: { max: 5 },
        };
    }

    const port = Number(config.get<string | number>('DB_PORT') ?? 5432);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('DB_PORT must be an integer from 1 through 65535');
    }
    return {
        ...base,
        host: config.getOrThrow<string>('DB_HOST'),
        port,
        username: config.getOrThrow<string>('DB_USERNAME'),
        password: config.getOrThrow<string>('DB_PASSWORD'),
        database: config.getOrThrow<string>('DB_NAME'),
        synchronize: true,
    };
}
