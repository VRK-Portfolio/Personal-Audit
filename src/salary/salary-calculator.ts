export interface SalaryInput {
  gross: number;
  bonus: number;
  bonusMode: 'amount' | 'percentage';
  incentiveFrequency: 'annual' | 'quarterly';
  monthlyTaxMode: 'estimated' | 'actual';
  monthlyTds: number;
  esppPercent: number;
  basicMonthly: number;
  pfMode: 'basic' | 'capped' | 'actual' | 'none';
  pfMonthly: number;
  professionalTaxMode: 'karnataka' | 'actual';
  professionalTax: number;
  insuranceMonthly: number;
  otherMonthly: number;
  hraExemption: number;
  other80C: number;
  otherExemptions: number;
  regime: 'new' | 'old';
  age: 'under60' | '60to79' | '80plus';
}

type TaxRegime = SalaryInput['regime'];
const money = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export function variablePay(values: SalaryInput) {
  return values.bonusMode === 'percentage'
    ? money((values.gross * values.bonus) / 100)
    : values.bonus;
}

function incomeTaxSlabs(
  income: number,
  regime: TaxRegime,
  age: SalaryInput['age'],
) {
  const bands =
    regime === 'new'
      ? [
          [400000, 0],
          [800000, 0.05],
          [1200000, 0.1],
          [1600000, 0.15],
          [2000000, 0.2],
          [2400000, 0.25],
          [Infinity, 0.3],
        ]
      : [
          [age === '80plus' ? 500000 : age === '60to79' ? 300000 : 250000, 0],
          [500000, 0.05],
          [1000000, 0.2],
          [Infinity, 0.3],
        ];
  let lower = 0;
  const slabs = [];
  for (const [upper, rate] of bands) {
    if (upper <= lower) continue;
    const amount = Math.max(0, Math.min(income, upper) - lower);
    const tax = amount * rate;
    slabs.push({
      lowerBound: lower,
      upperBound: Number.isFinite(upper) ? upper : null,
      rate: rate * 100,
      amount: money(amount),
      tax: money(tax),
      afterTax: money(amount - tax),
    });
    lower = upper;
  }
  return slabs;
}

function slabTax(income: number, regime: TaxRegime, age: SalaryInput['age']) {
  return incomeTaxSlabs(income, regime, age).reduce(
    (total, slab) => total + slab.tax,
    0,
  );
}

function surchargeRate(income: number, regime: TaxRegime) {
  if (income > 50000000) return regime === 'old' ? 0.37 : 0.25;
  if (income > 20000000) return 0.25;
  if (income > 10000000) return 0.15;
  if (income > 5000000) return 0.1;
  return 0;
}

function calculateIncomeTax(
  gross: number,
  values: SalaryInput,
  regime: TaxRegime,
  pf: number,
  professionalTax: number,
) {
  const standardDeduction = Math.min(gross, regime === 'new' ? 75000 : 50000);
  const deduction80C =
    regime === 'old' ? Math.min(150000, pf + values.other80C) : 0;
  const exemptions =
    regime === 'old'
      ? values.hraExemption + values.otherExemptions + professionalTax
      : 0;
  const taxableIncome =
    Math.round(
      Math.max(0, gross - standardDeduction - deduction80C - exemptions) / 10,
    ) * 10;
  const slabs = incomeTaxSlabs(taxableIncome, regime, values.age);
  const baseTax = slabs.reduce((total, slab) => total + slab.tax, 0);
  const rebate =
    taxableIncome <= (regime === 'new' ? 1200000 : 500000)
      ? Math.min(baseTax, regime === 'new' ? 60000 : 12500)
      : 0;
  const rebateRelief =
    regime === 'new' && taxableIncome > 1200000
      ? Math.max(0, baseTax - (taxableIncome - 1200000))
      : 0;
  const taxAfterRebate = baseTax - rebate - rebateRelief;
  const surcharge = taxAfterRebate * surchargeRate(taxableIncome, regime);
  let surchargeRelief = 0;
  const thresholds =
    regime === 'old'
      ? [5000000, 10000000, 20000000, 50000000]
      : [5000000, 10000000, 20000000];
  const threshold = thresholds.filter((limit) => taxableIncome > limit).at(-1);
  if (threshold !== undefined) {
    const thresholdTax =
      slabTax(threshold, regime, values.age) *
      (1 + surchargeRate(threshold, regime));
    surchargeRelief = Math.max(
      0,
      taxAfterRebate + surcharge - thresholdTax - (taxableIncome - threshold),
    );
  }
  const taxBeforeCess = taxAfterRebate + surcharge - surchargeRelief;
  const cess = taxBeforeCess * 0.04;
  const incomeTax = Math.round((taxBeforeCess + cess) / 10) * 10;
  return {
    standardDeduction,
    deduction80C,
    exemptions,
    taxableIncome,
    slabs,
    baseTax: money(baseTax),
    rebate: money(rebate),
    rebateRelief: money(rebateRelief),
    surcharge: money(surcharge),
    surchargeRelief: money(surchargeRelief),
    cess: money(cess),
    incomeTax,
  };
}

export function calculateSalary(
  values: SalaryInput,
  regime: TaxRegime = values.regime,
) {
  const bonus = variablePay(values);
  const gross = values.gross + bonus;
  const pfMonthly =
    values.pfMode === 'none'
      ? 0
      : values.pfMode === 'actual'
        ? values.pfMonthly
        : Math.round(
            (values.pfMode === 'capped'
              ? Math.min(values.basicMonthly, 15000)
              : values.basicMonthly) * 0.12,
          );
  const pf = pfMonthly * 12;
  const professionalTax =
    values.professionalTaxMode === 'actual'
      ? values.professionalTax
      : values.age === 'under60' && values.gross / 12 >= 25000
        ? 2500
        : 0;
  const tax = calculateIncomeTax(gross, values, regime, pf, professionalTax);
  const fixedIncomeTax =
    bonus > 0
      ? calculateIncomeTax(values.gross, values, regime, pf, professionalTax)
          .incomeTax
      : tax.incomeTax;
  const incentiveIncomeTax = money(tax.incomeTax - fixedIncomeTax);
  const annualNetIncentive = money(bonus - incentiveIncomeTax);
  const payoutCount = values.incentiveFrequency === 'quarterly' ? 4 : 1;
  const espp = money((values.gross * values.esppPercent) / 100);
  const insurance = values.insuranceMonthly * 12;
  const other = values.otherMonthly * 12;
  const deductions = money(
    tax.incomeTax + pf + professionalTax + espp + insurance + other,
  );
  const annualTakeHome = money(gross - deductions);
  const monthlyTds =
    values.monthlyTaxMode === 'actual'
      ? values.monthlyTds
      : money(fixedIncomeTax / 12);
  const monthlyTakeHome =
    values.monthlyTaxMode === 'actual'
      ? money(
          (values.gross - pf - professionalTax - espp - insurance - other) /
            12 -
            monthlyTds,
        )
      : money((annualTakeHome - annualNetIncentive) / 12);
  return {
    ...tax,
    gross,
    bonus,
    pfMonthly,
    professionalTax,
    fixedIncomeTax,
    incentiveIncomeTax,
    annualNetIncentive,
    incentiveGrossPerPayout: money(bonus / payoutCount),
    incentiveTaxPerPayout: money(incentiveIncomeTax / payoutCount),
    incentiveNetPerPayout: money(annualNetIncentive / payoutCount),
    espp,
    pf,
    insurance,
    other,
    deductions,
    annualTakeHome,
    monthlyTds,
    monthlyTakeHome,
    averageMonthlyTakeHome: money(annualTakeHome / 12),
  };
}
