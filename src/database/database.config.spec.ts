import { ConfigService } from '@nestjs/config';
import { databaseOptions } from './database.config.js';

describe('Database environment configuration', () => {
    const config = (values: Record<string, unknown>) => new ConfigService(values, { skipProcessEnv: true });
    const pooledUrl = 'postgres://test_user:test_password@pooler.example.test:6543/postgres?sslmode=require&pgbouncer=true';
    const directUrl = 'postgres://test_user:test_password@pooler.example.test:5432/postgres?sslmode=require';

    it('prefers the pooled Vercel URL and verifies TLS without synchronizing hosted data', () => {
        const options = databaseOptions(config({
            POSTGRES_URL: pooledUrl, POSTGRES_URL_NON_POOLING: directUrl, NODE_ENV: 'production',
        }));
        expect(options).toMatchObject({
            url: 'postgres://test_user:test_password@pooler.example.test:6543/postgres?pgbouncer=true',
            ssl: { rejectUnauthorized: true }, synchronize: false, extra: { max: 5 },
        });
    });

    it('uses the non-pooling URL when no pooled URL is available', () => {
        expect(databaseOptions(config({ POSTGRES_URL_NON_POOLING: directUrl, NODE_ENV: 'production' }))).toMatchObject({
            url: 'postgres://test_user:test_password@pooler.example.test:5432/postgres',
            ssl: { rejectUnauthorized: true }, synchronize: false,
        });
    });

    it('does not let URL options disable certificate verification', () => {
        expect(databaseOptions(config({
            POSTGRES_URL: `${directUrl}&sslcert=untrusted&sslkey=untrusted&sslrootcert=untrusted`,
            NODE_ENV: 'production',
        }))).toMatchObject({
            url: 'postgres://test_user:test_password@pooler.example.test:5432/postgres',
            ssl: { rejectUnauthorized: true },
        });
    });

    it.each(['not-a-url', 'https://example.test/database'])('rejects an invalid URL without echoing it: %s', (url) => {
        expect(() => databaseOptions(config({ POSTGRES_URL: url, POSTGRES_URL_NON_POOLING: directUrl, NODE_ENV: 'production' }))).toThrow(/PostgreSQL URL|postgres:\/\//);
    });

    it('preserves local DB settings and converts the environment port to a number', () => {
        expect(databaseOptions(config({
            DB_HOST: 'localhost', DB_PORT: '5433', DB_USERNAME: 'test',
            DB_PASSWORD: 'test-only', DB_NAME: 'test_database',
        }))).toMatchObject({
            host: 'localhost', port: 5433, username: 'test', database: 'test_database', synchronize: true,
        });
    });

    it('fails production startup rather than falling back to the local database', () => {
        expect(() => databaseOptions(config({
            DB_HOST: 'localhost', DB_USERNAME: 'test', DB_PASSWORD: 'test-only',
            DB_NAME: 'test_database', NODE_ENV: 'production',
        }))).toThrow('Production requires POSTGRES_URL or POSTGRES_URL_NON_POOLING');
    });

    it.each(['development', 'test', undefined])('ignores hosted URLs outside production: %s', (environment) => {
        const options = databaseOptions(config({
            NODE_ENV: environment, POSTGRES_URL: pooledUrl, POSTGRES_URL_NON_POOLING: directUrl,
            DB_HOST: 'localhost', DB_USERNAME: 'test', DB_PASSWORD: 'test-only', DB_NAME: 'test_database',
        }));
        expect(options).toMatchObject({ host: 'localhost', port: 5432, synchronize: true });
        expect(options).not.toHaveProperty('url');
        expect(options).not.toHaveProperty('ssl');
    });

    it('does not use hosted URLs when local settings are missing', () => {
        expect(() => databaseOptions(config({ NODE_ENV: 'development', POSTGRES_URL: pooledUrl }))).toThrow('DB_HOST');
    });

    it.each(['invalid', '0', '65536', '5432.5'])('rejects invalid local ports: %s', (port) => {
        expect(() => databaseOptions(config({ DB_PORT: port }))).toThrow('DB_PORT');
    });

    it('fails rather than silently connecting to an unintended local database', () => {
        expect(() => databaseOptions(config({}))).toThrow('DB_HOST');
    });
});
