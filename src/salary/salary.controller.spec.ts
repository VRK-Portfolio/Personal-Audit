import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { JwtGaurd } from '../auth/gaurd/jwt.gaurd.js';
import { TokenRevocationService } from '../auth/revocation/token-revocation.service.js';
import { ApiExceptionFilter } from '../common/filters/http-exception.filter.js';
import { SalaryController } from './salary.controller.js';
import { SalaryInputDto } from './salary.dto.js';
import { SalaryPreferences } from './salary.entity.js';
import { SalaryService } from './salary.service.js';
import type { SalaryInput } from './salary-calculator.js';

const inputs: SalaryInput = {
  gross: 1200000,
  bonus: 25,
  bonusMode: 'percentage',
  incentiveFrequency: 'quarterly',
  monthlyTaxMode: 'estimated',
  monthlyTds: 0,
  esppPercent: 0,
  basicMonthly: 40000,
  pfMode: 'basic',
  pfMonthly: 0,
  professionalTaxMode: 'karnataka',
  professionalTax: 0,
  insuranceMonthly: 0,
  otherMonthly: 0,
  hraExemption: 0,
  other80C: 0,
  otherExemptions: 0,
  regime: 'new',
  age: 'under60',
};
const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';

describe('salary API', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let rows: Map<string, SalaryPreferences>;
  let repository: {
    findOneBy: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
  };
  let isRevoked: ReturnType<typeof vi.fn>;
  const cookie = (id: string) =>
    `accessToken=${jwt.sign({ sub: id, email: 'fixture@example.test' })}`;

  beforeEach(async () => {
    rows = new Map();
    jwt = new JwtService({
      secret: 'salary-api-test-fixture-only',
      signOptions: { expiresIn: '1h' },
    });
    repository = {
      findOneBy: vi.fn(
        async ({ userId }: { userId: string }) => rows.get(userId) ?? null,
      ),
      upsert: vi.fn(
        async (
          row: Pick<SalaryPreferences, 'userId' | 'financialYear' | 'inputs'>,
        ) => {
          rows.set(
            row.userId,
            Object.assign(new SalaryPreferences(), structuredClone(row), {
              updatedAt: new Date(),
            }),
          );
        },
      ),
    };
    isRevoked = vi.fn(async () => false);
    // The Vite test transform does not emit decorator parameter type metadata.
    Reflect.defineMetadata(
      'design:paramtypes',
      [JwtService, TokenRevocationService],
      JwtGaurd,
    );
    Reflect.defineMetadata(
      'design:paramtypes',
      [SalaryInputDto],
      SalaryController.prototype,
      'calculate',
    );
    Reflect.defineMetadata(
      'design:paramtypes',
      [Object, SalaryInputDto],
      SalaryController.prototype,
      'savePreferences',
    );
    const module = await Test.createTestingModule({
      controllers: [SalaryController],
      providers: [
        SalaryService,
        JwtGaurd,
        {
          provide: getRepositoryToken(SalaryPreferences),
          useValue: repository,
        },
        { provide: JwtService, useValue: jwt },
        { provide: TokenRevocationService, useValue: { isRevoked } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('requires authentication for calculation, loading and saving', async () => {
    await request(app.getHttpServer())
      .post('/salary/calculate')
      .send(inputs)
      .expect(401);
    await request(app.getHttpServer()).get('/salary/preferences').expect(401);
    await request(app.getHttpServer())
      .put('/salary/preferences')
      .send(inputs)
      .expect(401);
  });

  it('rejects expired and revoked tokens', async () => {
    const expired = jwt.sign(
      { sub: alice, email: 'fixture@example.test' },
      { expiresIn: -1 },
    );
    await request(app.getHttpServer())
      .get('/salary/preferences')
      .set('Cookie', `accessToken=${expired}`)
      .expect(401);
    isRevoked.mockResolvedValueOnce(true);
    await request(app.getHttpServer())
      .get('/salary/preferences')
      .set('Cookie', cookie(alice))
      .expect(401);
  });

  it('returns validated server calculations and comparison without saving or caching inputs', async () => {
    const response = await request(app.getHttpServer())
      .post('/salary/calculate')
      .set('Cookie', cookie(alice))
      .send(inputs)
      .expect(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({
      success: true,
      data: {
        currency: 'INR',
        financialYear: '2026-27',
        result: {
          bonus: 300000,
          gross: 1500000,
          taxableIncome: 1425000,
          baseTax: 93750,
          cess: 3750,
          incomeTax: 97500,
          professionalTax: 2500,
          incentiveNetPerPayout: 50625,
          monthlyTakeHome: 94991.67,
          annualTakeHome: 1342400,
          slabs: [
            {
              lowerBound: 0,
              upperBound: 400000,
              rate: 0,
              amount: 400000,
              tax: 0,
              afterTax: 400000,
            },
            {
              lowerBound: 400000,
              upperBound: 800000,
              rate: 5,
              amount: 400000,
              tax: 20000,
              afterTax: 380000,
            },
            {
              lowerBound: 800000,
              upperBound: 1200000,
              rate: 10,
              amount: 400000,
              tax: 40000,
              afterTax: 360000,
            },
            {
              lowerBound: 1200000,
              upperBound: 1600000,
              rate: 15,
              amount: 225000,
              tax: 33750,
              afterTax: 191250,
            },
            {
              lowerBound: 1600000,
              upperBound: 2000000,
              rate: 20,
              amount: 0,
              tax: 0,
              afterTax: 0,
            },
            {
              lowerBound: 2000000,
              upperBound: 2400000,
              rate: 25,
              amount: 0,
              tax: 0,
              afterTax: 0,
            },
            {
              lowerBound: 2400000,
              upperBound: null,
              rate: 30,
              amount: 0,
              tax: 0,
              afterTax: 0,
            },
          ],
        },
        comparison: {
          gross: 1500000,
          taxableIncome: 1389900,
          baseTax: 229470,
          cess: 9178.8,
          incomeTax: 238650,
          slabs: [
            {
              lowerBound: 0,
              upperBound: 250000,
              rate: 0,
              amount: 250000,
              tax: 0,
              afterTax: 250000,
            },
            {
              lowerBound: 250000,
              upperBound: 500000,
              rate: 5,
              amount: 250000,
              tax: 12500,
              afterTax: 237500,
            },
            {
              lowerBound: 500000,
              upperBound: 1000000,
              rate: 20,
              amount: 500000,
              tax: 100000,
              afterTax: 400000,
            },
            {
              lowerBound: 1000000,
              upperBound: null,
              rate: 30,
              amount: 389900,
              tax: 116970,
              afterTax: 272930,
            },
          ],
        },
      },
    });
    expect(repository.upsert).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it('calculates and persists actual monthly TDS separately from annual tax', async () => {
    const actualInputs = {
      ...inputs,
      gross: 2400000,
      bonus: 0,
      pfMode: 'actual',
      pfMonthly: 10000,
      professionalTaxMode: 'actual',
      professionalTax: 2400,
      monthlyTaxMode: 'actual',
      monthlyTds: 25000,
    };
    const calculated = await request(app.getHttpServer())
      .post('/salary/calculate')
      .set('Cookie', cookie(alice))
      .send(actualInputs)
      .expect(201);
    expect(calculated.body.data.result).toMatchObject({
      monthlyTds: 25000,
      monthlyTakeHome: 164800,
      incomeTax: 292500,
      annualTakeHome: 1985100,
    });
    await request(app.getHttpServer())
      .put('/salary/preferences')
      .set('Cookie', cookie(alice))
      .send(actualInputs)
      .expect(200);
    const loaded = await request(app.getHttpServer())
      .get('/salary/preferences')
      .set('Cookie', cookie(alice))
      .expect(200);
    expect(loaded.body.data.inputs).toEqual(actualInputs);
  });

  it('keeps legacy requests and saved settings on estimated monthly TDS', async () => {
    const legacyInputs = Object.fromEntries(
      Object.entries(inputs).filter(
        ([key]) => !['monthlyTaxMode', 'monthlyTds'].includes(key),
      ),
    );
    const calculated = await request(app.getHttpServer())
      .post('/salary/calculate')
      .set('Cookie', cookie(alice))
      .send(legacyInputs)
      .expect(201);
    expect(calculated.body.data.result).toMatchObject({
      monthlyTakeHome: 94991.67,
      monthlyTds: 0,
    });
    rows.set(
      alice,
      Object.assign(new SalaryPreferences(), {
        userId: alice,
        financialYear: '2026-27',
        inputs: legacyInputs,
        updatedAt: new Date(),
      }),
    );
    const loaded = await request(app.getHttpServer())
      .get('/salary/preferences')
      .set('Cookie', cookie(alice))
      .expect(200);
    expect(loaded.body.data.inputs).toEqual(inputs);
  });

  it('saves and reloads only the signed-in user settings and replaces rather than duplicating them', async () => {
    const empty = await request(app.getHttpServer())
      .get('/salary/preferences')
      .set('Cookie', cookie(alice))
      .expect(200);
    expect(empty.body.data).toBeNull();
    const saved = await request(app.getHttpServer())
      .put('/salary/preferences')
      .set('Cookie', cookie(alice))
      .send(inputs)
      .expect(200);
    expect(saved.headers['cache-control']).toBe('no-store');
    expect(saved.body.data.inputs).toEqual(inputs);
    const aliceRead = await request(app.getHttpServer())
      .get('/salary/preferences')
      .set('Cookie', cookie(alice))
      .expect(200);
    expect(aliceRead.headers['cache-control']).toBe('no-store');
    expect(aliceRead.body.data.inputs).toEqual(inputs);
    const bobRead = await request(app.getHttpServer())
      .get('/salary/preferences')
      .set('Cookie', cookie(bob))
      .expect(200);
    expect(bobRead.body.data).toBeNull();
    const updated = {
      ...inputs,
      esppPercent: 10,
      pfMode: 'actual',
      pfMonthly: 1800,
    };
    await request(app.getHttpServer())
      .put('/salary/preferences')
      .set('Cookie', cookie(alice))
      .send(updated)
      .expect(200);
    expect(rows.size).toBe(1);
    expect(rows.get(alice)?.inputs).toEqual(updated);
    await request(app.getHttpServer())
      .put('/salary/preferences')
      .set('Cookie', cookie(bob))
      .send({ ...inputs, bonus: 0 })
      .expect(200);
    expect(rows.get(alice)?.inputs).toEqual(updated);
    expect(rows.get(bob)?.inputs.bonus).toBe(0);
  });

  it('rejects supplied ownership fields and invalid input before saving', async () => {
    await request(app.getHttpServer())
      .put('/salary/preferences')
      .set('Cookie', cookie(alice))
      .send({ ...inputs, userId: bob })
      .expect(400);
    for (const overrides of [
      { gross: -1 },
      { gross: 0 },
      { gross: undefined },
      { gross: '1200000' },
      { gross: 1000000001 },
      { gross: 1200000.001 },
      { bonus: 100.01 },
      { esppPercent: 101 },
      { professionalTax: 2501 },
      { pfMonthly: -1 },
      { basicMonthly: 100000.01 },
      { hraExemption: 1200001 },
      { hraExemption: 1000000, otherExemptions: 600000 },
      { incentiveFrequency: 'monthly' },
      { monthlyTaxMode: 'invalid' },
      { monthlyTds: -1 },
      { monthlyTds: 0.001 },
      { regime: 'invalid' },
    ]) {
      await request(app.getHttpServer())
        .post('/salary/calculate')
        .set('Cookie', cookie(alice))
        .send({ ...inputs, ...overrides })
        .expect(400);
    }
    await request(app.getHttpServer())
      .put('/salary/preferences')
      .set('Cookie', cookie(alice))
      .send({ ...inputs, bonus: 101 })
      .expect(400);
    expect(repository.upsert).not.toHaveBeenCalled();
  });

  it('uses resolved percentage bonus when validating total exemptions', async () => {
    await request(app.getHttpServer())
      .post('/salary/calculate')
      .set('Cookie', cookie(alice))
      .send({ ...inputs, hraExemption: 1000000, otherExemptions: 400000 })
      .expect(201);
  });

  it('reports storage failure instead of confirming an unsaved setting', async () => {
    repository.upsert.mockRejectedValueOnce(
      new Error('Fixture storage unavailable'),
    );
    const response = await request(app.getHttpServer())
      .put('/salary/preferences')
      .set('Cookie', cookie(alice))
      .send(inputs)
      .expect(500);
    expect(response.body.success).toBe(false);
    expect(response.body.message).toBe('Internal server error');
    expect(rows.size).toBe(0);
  });

  it('fails explicitly on corrupted saved settings instead of returning defaults', async () => {
    rows.set(
      alice,
      Object.assign(new SalaryPreferences(), {
        userId: alice,
        financialYear: '2026-27',
        inputs: { ...inputs, gross: -1 },
        updatedAt: new Date(),
      }),
    );
    const response = await request(app.getHttpServer())
      .get('/salary/preferences')
      .set('Cookie', cookie(alice))
      .expect(500);
    expect(response.body.success).toBe(false);
  });
});
