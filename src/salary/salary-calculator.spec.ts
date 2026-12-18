import { calculateSalary } from './salary-calculator.js';
import type { SalaryInput } from './salary-calculator.js';

const fixture: SalaryInput = {
  gross: 1800000,
  bonus: 0,
  bonusMode: 'amount',
  incentiveFrequency: 'annual',
  monthlyTaxMode: 'estimated',
  monthlyTds: 0,
  esppPercent: 0,
  basicMonthly: 0,
  pfMode: 'actual',
  pfMonthly: 0,
  professionalTaxMode: 'actual',
  professionalTax: 0,
  insuranceMonthly: 0,
  otherMonthly: 0,
  hraExemption: 0,
  other80C: 0,
  otherExemptions: 0,
  regime: 'new',
  age: 'under60',
};
const calculate = (overrides: Partial<SalaryInput> = {}) =>
  calculateSalary({ ...fixture, ...overrides });

describe('salary calculation', () => {
  it('uses actual monthly TDS for cash pay without changing annual tax or incentive estimates', () => {
    for (const regime of ['new', 'old'] as const) {
      const inputs: Partial<SalaryInput> = {
        regime,
        gross: 2400000,
        bonus: 200000,
        pfMonthly: 10000,
        professionalTax: 2400,
      };
      const estimated = calculate(inputs);
      const actual = calculate({
        ...inputs,
        monthlyTaxMode: 'actual',
        monthlyTds: 25000,
      });
      expect(actual.monthlyTds).toBe(25000);
      expect(actual.monthlyTakeHome).toBe(164800);
      expect(estimated.monthlyTds).toBe(
        Math.round((estimated.fixedIncomeTax / 12) * 100) / 100,
      );
      expect(actual.incomeTax).toBe(estimated.incomeTax);
      expect(actual.cess).toBe(estimated.cess);
      expect(actual.annualTakeHome).toBe(estimated.annualTakeHome);
      expect(actual.averageMonthlyTakeHome).toBe(
        estimated.averageMonthlyTakeHome,
      );
      expect(actual.incentiveNetPerPayout).toBe(
        estimated.incentiveNetPerPayout,
      );
      expect(actual.slabs).toEqual(estimated.slabs);
    }
  });

  it('accepts zero actual TDS and retains negative cash pay for large withholding', () => {
    expect(
      calculate({ monthlyTaxMode: 'actual', monthlyTds: 0 }).monthlyTakeHome,
    ).toBe(150000);
    expect(
      calculate({ monthlyTaxMode: 'actual', monthlyTds: 160000 })
        .monthlyTakeHome,
    ).toBe(-10000);
    expect(calculate({ monthlyTds: 160000 }).monthlyTakeHome).toBe(
      calculate().monthlyTakeHome,
    );
  });

  it('splits rounded taxable income into progressive slabs before cess', () => {
    const result = calculate({ gross: 2375000.18 });
    expect(result.taxableIncome).toBe(2300000);
    expect(
      result.slabs.map(({ rate, amount, tax, afterTax }) => ({
        rate,
        amount,
        tax,
        afterTax,
      })),
    ).toEqual([
      { rate: 0, amount: 400000, tax: 0, afterTax: 400000 },
      { rate: 5, amount: 400000, tax: 20000, afterTax: 380000 },
      { rate: 10, amount: 400000, tax: 40000, afterTax: 360000 },
      { rate: 15, amount: 400000, tax: 60000, afterTax: 340000 },
      { rate: 20, amount: 400000, tax: 80000, afterTax: 320000 },
      { rate: 25, amount: 300000, tax: 75000, afterTax: 225000 },
      { rate: 30, amount: 0, tax: 0, afterTax: 0 },
    ]);
    expect(result.baseTax).toBe(275000);
    expect(result.cess).toBe(11000);
    expect(result.incomeTax).toBe(286000);
    expect(result.annualTakeHome).toBe(2089000.18);
  });

  it('allocates only income above the exact boundary to the next slab', () => {
    const at = calculate({ gross: 2475000 });
    const above = calculate({ gross: 2475010 });
    expect(at.slabs.at(-1)).toMatchObject({
      lowerBound: 2400000,
      upperBound: null,
      rate: 30,
      amount: 0,
      tax: 0,
    });
    expect(above.slabs.at(-1)).toMatchObject({
      amount: 10,
      tax: 3,
      afterTax: 7,
    });
    expect(above.baseTax - at.baseTax).toBe(3);
  });

  it('reconciles slab totals for both regimes, all age bands and exempt income', () => {
    for (const regime of ['new', 'old'] as const) {
      for (const age of ['under60', '60to79', '80plus'] as const) {
        for (const gross of [40000, 550000, 1800000, 60075000]) {
          const result = calculate({ regime, age, gross });
          expect(result.slabs.reduce((sum, slab) => sum + slab.amount, 0)).toBe(
            result.taxableIncome,
          );
          expect(result.slabs.reduce((sum, slab) => sum + slab.tax, 0)).toBe(
            result.baseTax,
          );
          for (const slab of result.slabs) {
            expect(
              slab.upperBound === null || slab.upperBound > slab.lowerBound,
            ).toBe(true);
            expect(slab.afterTax).toBe(slab.amount - slab.tax);
          }
        }
      }
    }
  });

  it('applies the new-regime rebate and standard deduction at the exact boundary', () => {
    const result = calculate({ gross: 1275000 });
    expect(result.taxableIncome).toBe(1200000);
    expect(result.baseTax).toBe(60000);
    expect(result.rebate).toBe(60000);
    expect(result.incomeTax).toBe(0);
    expect(result.monthlyTakeHome).toBe(106250);
    expect(calculate({ gross: 40000 }).standardDeduction).toBe(40000);
  });

  it('applies rebate marginal relief before 4% cess', () => {
    const result = calculate({ gross: 1300000 });
    expect(result.baseTax).toBe(63750);
    expect(result.rebateRelief).toBe(38750);
    expect(result.cess).toBe(1000);
    expect(result.incomeTax).toBe(26000);
    expect(calculate({ gross: 1375000 }).incomeTax).toBe(78000);
  });

  it('deducts ESPP and insurance from cash, not taxable income', () => {
    const result = calculate({
      esppPercent: 10,
      pfMonthly: 1800,
      professionalTax: 2400,
      insuranceMonthly: 500,
      otherMonthly: 1000,
    });
    expect(result.incomeTax).toBe(calculate().incomeTax);
    expect(result.incomeTax).toBe(150800);
    expect(result.espp).toBe(180000);
    expect(result.pf).toBe(21600);
    expect(result.deductions).toBe(372800);
    expect(result.annualTakeHome).toBe(1427200);
    expect(result.monthlyTakeHome).toBe(118933.33);
  });

  it('caps combined PF and 80C without double-deducting investments', () => {
    const result = calculate({
      regime: 'old',
      pfMonthly: 10000,
      other80C: 100000,
      hraExemption: 200000,
      otherExemptions: 25000,
      professionalTax: 2400,
    });
    expect(result.standardDeduction).toBe(50000);
    expect(result.deduction80C).toBe(150000);
    expect(result.taxableIncome).toBe(1372600);
    expect(result.incomeTax).toBe(233250);
    expect(result.deductions).toBe(result.incomeTax + 120000 + 2400);
  });

  it('handles old-regime rebates and resident age exemptions', () => {
    expect(calculate({ gross: 550000, regime: 'old' }).incomeTax).toBe(0);
    expect(calculate({ gross: 550010, regime: 'old' }).incomeTax).toBe(13000);
    expect(
      calculate({ gross: 650000, regime: 'old', age: 'under60' }).incomeTax,
    ).toBe(33800);
    expect(
      calculate({ gross: 650000, regime: 'old', age: '60to79' }).incomeTax,
    ).toBe(31200);
    expect(
      calculate({ gross: 650000, regime: 'old', age: '80plus' }).incomeTax,
    ).toBe(20800);
  });

  it('does not create artificial tax jumps at surcharge thresholds', () => {
    for (const regime of ['new', 'old'] as const) {
      for (const threshold of [
        5000000,
        10000000,
        20000000,
        ...(regime === 'old' ? [50000000] : []),
      ]) {
        const deduction = regime === 'new' ? 75000 : 50000;
        const at = calculate({ gross: threshold + deduction, regime });
        const above = calculate({ gross: threshold + deduction + 100, regime });
        expect(above.surchargeRelief).toBeGreaterThan(0);
        expect(above.incomeTax - at.incomeTax).toBe(100);
      }
    }
    expect(calculate({ gross: 60075000 }).surcharge).toBe(4395000);
    expect(calculate({ gross: 60050000, regime: 'old' }).surcharge).toBe(
      6590625,
    );
  });

  it('retains negative take-home when deductions exceed salary', () => {
    const result = calculate({
      gross: 120000,
      esppPercent: 100,
      pfMonthly: 1800,
    });
    expect(result.monthlyTakeHome).toBe(-1800);
    expect(result.annualTakeHome).toBe(-21600);
  });

  it('produces identical amount and percentage incentive estimates', () => {
    for (const regime of ['new', 'old'] as const) {
      const amount = calculate({
        regime,
        gross: 1200000,
        bonus: 300000,
        esppPercent: 10,
      });
      const percentage = calculate({
        regime,
        gross: 1200000,
        bonus: 25,
        bonusMode: 'percentage',
        esppPercent: 10,
      });
      expect(percentage).toEqual(amount);
      expect(percentage.gross).toBe(1500000);
      expect(percentage.espp).toBe(120000);
    }
    expect(
      calculate({ gross: 1234567, bonus: 12.34, bonusMode: 'percentage' })
        .bonus,
    ).toBe(152345.57);
  });

  it('calculates full-wage PF, capped PF, actual PF and non-member PF', () => {
    expect(calculate({ pfMode: 'basic', basicMonthly: 40000 }).pfMonthly).toBe(
      4800,
    );
    expect(calculate({ pfMode: 'capped', basicMonthly: 40000 }).pfMonthly).toBe(
      1800,
    );
    expect(calculate({ pfMode: 'capped', basicMonthly: 10000 }).pfMonthly).toBe(
      1200,
    );
    expect(
      calculate({ pfMode: 'basic', basicMonthly: 12345.67 }).pfMonthly,
    ).toBe(1481);
    expect(calculate({ pfMode: 'actual', pfMonthly: 2500 }).pfMonthly).toBe(
      2500,
    );
    expect(
      calculate({ pfMode: 'none', basicMonthly: 40000, pfMonthly: 2500 }).pf,
    ).toBe(0);
    expect(
      calculate({ regime: 'old', pfMode: 'basic', basicMonthly: 40000 })
        .deduction80C,
    ).toBe(57600);
  });

  it('respects Karnataka threshold, age exemptions and actual professional tax', () => {
    const result = calculate({
      gross: 300000,
      basicMonthly: 15000,
      pfMode: 'basic',
      professionalTaxMode: 'karnataka',
    });
    expect(result.professionalTax).toBe(2500);
    expect(result.annualTakeHome).toBe(275900);
    expect(
      calculate({ gross: 299999.99, professionalTaxMode: 'karnataka' })
        .professionalTax,
    ).toBe(0);
    for (const age of ['60to79', '80plus'] as const) {
      expect(
        calculate({ professionalTaxMode: 'karnataka', age }).professionalTax,
      ).toBe(0);
    }
    expect(
      calculate({ professionalTaxMode: 'actual', professionalTax: 1300 })
        .professionalTax,
    ).toBe(1300);
    expect(
      calculate({ regime: 'old', professionalTaxMode: 'karnataka' }).exemptions,
    ).toBe(2500);
    expect(calculate({ professionalTaxMode: 'karnataka' }).exemptions).toBe(0);
  });

  it('allocates incremental tax to annual and quarterly incentives', () => {
    for (const [regime, fixedTax, incentiveTax, netAnnual, netQuarter] of [
      ['new', 0, 97500, 202500, 50625],
      ['old', 163800, 93600, 206400, 51600],
    ] as const) {
      const annual = calculate({ regime, gross: 1200000, bonus: 300000 });
      const quarterly = calculate({
        regime,
        gross: 1200000,
        bonus: 300000,
        incentiveFrequency: 'quarterly',
      });
      expect(annual.fixedIncomeTax).toBe(fixedTax);
      expect(annual.incentiveIncomeTax).toBe(incentiveTax);
      expect(annual.incentiveNetPerPayout).toBe(netAnnual);
      expect(quarterly.incentiveGrossPerPayout).toBe(75000);
      expect(quarterly.incentiveTaxPerPayout).toBe(incentiveTax / 4);
      expect(quarterly.incentiveNetPerPayout).toBe(netQuarter);
      expect(quarterly.annualTakeHome).toBe(annual.annualTakeHome);
      expect(quarterly.monthlyTakeHome).toBe(annual.monthlyTakeHome);
    }
  });

  it('reconciles regular salary and net incentive without counting tax twice', () => {
    for (const regime of ['new', 'old'] as const) {
      const inputs: Partial<SalaryInput> = {
        regime,
        gross: 1200000,
        pfMode: 'basic',
        basicMonthly: 40000,
        professionalTaxMode: 'karnataka',
        esppPercent: 10,
        insuranceMonthly: 500,
        otherMonthly: 1000,
      };
      const fixed = calculate(inputs);
      const withIncentive = calculate({ ...inputs, bonus: 300000 });
      expect(withIncentive.monthlyTakeHome).toBe(fixed.monthlyTakeHome);
      expect(withIncentive.incomeTax).toBe(
        withIncentive.fixedIncomeTax + withIncentive.incentiveIncomeTax,
      );
      expect(withIncentive.annualTakeHome - fixed.annualTakeHome).toBe(
        withIncentive.annualNetIncentive,
      );
      expect(
        Math.abs(
          withIncentive.monthlyTakeHome * 12 +
            withIncentive.annualNetIncentive -
            withIncentive.annualTakeHome,
        ),
      ).toBeLessThanOrEqual(0.06);
    }
  });

  it('keeps negative incentive impacts from marginal relief and rebate loss visible', () => {
    const relief = calculate({ gross: 1275000, bonus: 25000 });
    expect(relief.incentiveIncomeTax).toBe(26000);
    expect(relief.annualNetIncentive).toBe(-1000);
    const loss = calculate({ regime: 'old', gross: 550000, bonus: 10 });
    expect(loss.incentiveIncomeTax).toBe(13000);
    expect(loss.annualNetIncentive).toBe(-12990);
    expect(calculate().incentiveNetPerPayout).toBe(0);
    expect(calculate().fixedIncomeTax).toBe(calculate().incomeTax);
  });
});
