import type { AnnualStats, StockClose } from "../types";
export const ANNUAL_MARKET_HISTORY_SHEET: string;
export const ANNUAL_MARKET_HISTORY_RANGE: string;
export function mapAnnualMarketHistory(rows: ReadonlyArray<ReadonlyArray<unknown>>, generatedAt: string, warnings: string[]): Map<string, AnnualStats & { lastClose?: StockClose }>;
