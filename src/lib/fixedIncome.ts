import type { FixedIncomeData, FixedIncomeInvestment, FixedIncomeMetrics, FixedIncomeModel, FixedIncomeYear } from "../types";

const MONTHS = [
  ["Janeiro", "Jan"], ["Fevereiro", "Fev"], ["Março", "Mar"], ["Abril", "Abr"],
  ["Maio", "Mai"], ["Junho", "Jun"], ["Julho", "Jul"], ["Agosto", "Ago"],
  ["Setembro", "Set"], ["Outubro", "Out"], ["Novembro", "Nov"], ["Dezembro", "Dez"],
] as const;
const MILLISECONDS_PER_DAY = 86_400_000;
const MATURITY_SCHEDULE_YEARS = [2027, 2028, 2029, 2030];

export function calculateFixedIncomeTermDays(purchaseDate: string, maturityDate: string) {
  const purchaseTime = Date.parse(`${purchaseDate}T00:00:00Z`);
  const maturityTime = Date.parse(`${maturityDate}T00:00:00Z`);
  return Math.max(0, Math.round((maturityTime - purchaseTime) / MILLISECONDS_PER_DAY));
}

export function calculateFixedIncome(data: FixedIncomeData): FixedIncomeModel {
  const referenceDate = data.generatedAt.slice(0, 10);
  const referenceYear = Number(referenceDate.slice(0, 4));
  const expiredInvestments = data.investments.filter((investment) => investment.maturityDate < referenceDate);
  const investments = data.investments
    .filter((investment) => investment.maturityDate >= referenceDate)
    .sort((a, b) => a.maturityDate.localeCompare(b.maturityDate));
  const maturityYears = new Set([referenceYear, referenceYear + 1, referenceYear + 2]);
  for (const investment of investments) maturityYears.add(Number(investment.maturityDate.slice(0, 4)));
  const years = [...maturityYears].sort((a, b) => a - b).map((year) =>
    calculateFixedIncomeYear(year, investments.filter((investment) => Number(investment.maturityDate.slice(0, 4)) === year)),
  );
  const metrics = calculateMetrics(investments, years[0].metrics.coveredMonths);

  return {
    referenceYear,
    investments,
    years,
    metrics,
    warnings: [
      ...data.integrity.warnings,
      ...(expiredInvestments.length > 0 ? [`${expiredInvestments.length} ${expiredInvestments.length === 1 ? "aplicação vencida foi excluída" : "aplicações vencidas foram excluídas"} dos totais atuais.`] : []),
    ],
  };
}

export function getFixedIncomeMaturitySchedule(years: FixedIncomeYear[]): FixedIncomeYear[] {
  return MATURITY_SCHEDULE_YEARS.map((year) =>
    years.find((entry) => entry.year === year) ?? calculateFixedIncomeYear(year, []),
  );
}

function calculateFixedIncomeYear(year: number, investments: FixedIncomeInvestment[]): FixedIncomeYear {
  const months = MONTHS.map(([label, shortLabel], month) => {
    const monthInvestments = investments.filter((investment) => Number(investment.maturityDate.slice(5, 7)) === month + 1);
    return {
      month,
      label,
      shortLabel,
      investments: monthInvestments,
      projectedNetAmount: monthInvestments.reduce((sum, investment) => sum + investment.netAmount, 0),
      projectedProfit: monthInvestments.reduce((sum, investment) => sum + investment.profit, 0),
      covered: monthInvestments.length > 0,
    };
  });
  return { year, investments, months, metrics: calculateMetrics(investments, months.filter((month) => month.covered).length) };
}

function calculateMetrics(investments: FixedIncomeInvestment[], coveredMonths: number): FixedIncomeMetrics {
  const currentPrincipal = investments.reduce((sum, investment) => sum + investment.investedAmount, 0);
  const projectedGrossAmount = investments.reduce((sum, investment) => sum + (investment.grossAmount ?? investment.netAmount), 0);
  const projectedTaxAmount = investments.reduce((sum, investment) => sum + (investment.taxAmount ?? 0), 0);
  const projectedNetAmount = investments.reduce((sum, investment) => sum + investment.netAmount, 0);
  const projectedProfit = investments.reduce((sum, investment) => sum + investment.profit, 0);
  return {
    currentPrincipal,
    projectedGrossAmount,
    projectedTaxAmount,
    projectedNetAmount,
    projectedProfit,
    projectedReturnRate: currentPrincipal > 0 ? projectedProfit / currentPrincipal : 0,
    assetCount: investments.length,
    coveredMonths,
    missingMonths: 12 - coveredMonths,
  };
}
