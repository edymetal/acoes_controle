import type { FixedIncomeInvestment } from "../types";

export const FIXED_INCOME_RANGES: { investments: string; usdRate: string };
export function mapFixedIncomeInvestments(rows: readonly (readonly unknown[])[], warnings: string[]): FixedIncomeInvestment[];
