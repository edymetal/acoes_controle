import type { BuyStrategyLevel, StrategySettings } from "../types";

const STORAGE_KEY = "controle-acoes:strategy-settings";
export const BUY_STRATEGY_VERSION = 2;

export const DEFAULT_STRATEGY_SETTINGS: StrategySettings = {
  buyStrategyVersion: BUY_STRATEGY_VERSION,
  positionSizeByTicker: {},
  sellDistanceFromHighPercent: 5,
  initialSellPercent: 80,
  breakoutSellPercent: 20,
  minimumSaleAmount: 10,
  buyZoneUpperPercent: 30,
  buyZoneMiddlePercent: 20,
  buyZoneLowerPercent: 10,
  buyZoneNearLowPercent: 5,
  minimumPositionValue: 65,
  maximumPositionValue: 115,
};

/** A referência preserva a precisão dos operandos quando o valor resulta de uma subtração. */
export function floorStrategyMoney(value: number, precisionReference = value): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const cents = value * 100;
  const referenceCents = Number.isFinite(precisionReference) ? Math.abs(precisionReference) * 100 : cents;
  // Corrige apenas ruído binário; uma fração contábil real continua arredondada para baixo.
  return Math.floor(cents + Number.EPSILON * Math.max(1, cents, referenceCents) * 4) / 100;
}

export function areBuyThresholdsValid(settings: Pick<StrategySettings, "buyZoneUpperPercent" | "buyZoneMiddlePercent" | "buyZoneLowerPercent" | "buyZoneNearLowPercent">): boolean {
  const thresholds = [settings.buyZoneUpperPercent, settings.buyZoneMiddlePercent, settings.buyZoneLowerPercent, settings.buyZoneNearLowPercent];
  return thresholds.every((value, index) => Number.isFinite(value) && value > 0 && value <= 100 && (index === 0 || value < thresholds[index - 1]));
}

export function getStrategyLevelValues(settings: StrategySettings) {
  const positionRange = Math.max(0, settings.maximumPositionValue - settings.minimumPositionValue);
  const minimumCents = Math.round(floorStrategyMoney(settings.minimumPositionValue) * 100);
  const maximumCents = Math.max(minimumCents, Math.round(floorStrategyMoney(settings.maximumPositionValue) * 100));
  const budgetCents = maximumCents - minimumCents;
  const thresholds = [settings.buyZoneUpperPercent, settings.buyZoneMiddlePercent, settings.buyZoneLowerPercent, settings.buyZoneNearLowPercent, 0];
  const buyLevels: BuyStrategyLevel[] = thresholds.map((upperPercent, index) => {
    const accumulatedCents = Math.round(budgetCents * (index + 1) / 5);
    const previousCents = Math.round(budgetCents * index / 5);
    return {
      entry: index + 1,
      upperPercent,
      lowerPercent: thresholds[index + 1] ?? null,
      amount: (accumulatedCents - previousCents) / 100,
      targetPositionValue: (minimumCents + accumulatedCents) / 100,
    };
  });
  return {
    positionRange,
    buyLevels,
    initialSellAmount: positionRange * (settings.initialSellPercent / 100),
    breakoutSellAmount: positionRange * (settings.breakoutSellPercent / 100),
  };
}

export function findBuyStrategyLevel(levels: BuyStrategyLevel[], rangePositionPercent: number): BuyStrategyLevel | undefined {
  if (!Number.isFinite(rangePositionPercent)) return undefined;
  if (rangePositionPercent < 0) return levels.find((level) => level.lowerPercent === null);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(rangePositionPercent)) * 8;
  return levels.find((level) => level.lowerPercent !== null
    && rangePositionPercent <= level.upperPercent + tolerance
    && (rangePositionPercent > level.lowerPercent + tolerance || (level.lowerPercent === 0 && rangePositionPercent >= 0)));
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const numberOr = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value) ? value : fallback;

function normalizePositionSizes(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, percent]) => {
    const ticker = key.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.^-]{0,19}$/.test(ticker) || typeof percent !== "number" || !Number.isFinite(percent)) return [];
    const normalized = clamp(Math.round(percent), 10, 500);
    return normalized === 100 ? [] : [[ticker, normalized]];
  }));
}

export function getPositionSizePercent(settings: StrategySettings, ticker: string): number {
  const key = ticker.trim().toUpperCase();
  const sizes = settings.positionSizeByTicker;
  const value = sizes && Object.hasOwn(sizes, key) ? sizes[key] : 100;
  return typeof value === "number" && Number.isFinite(value) ? clamp(Math.round(value), 10, 500) : 100;
}

export function getAssetStrategySettings(settings: StrategySettings, ticker: string): StrategySettings {
  const multiplier = getPositionSizePercent(settings, ticker) / 100;
  return {
    ...settings,
    // Os valores já estão dimensionados; evita reaplicar o peso ao reutilizá-los.
    positionSizeByTicker: {},
    minimumPositionValue: settings.minimumPositionValue * multiplier,
    maximumPositionValue: settings.maximumPositionValue * multiplier,
    minimumSaleAmount: settings.minimumSaleAmount * multiplier,
  };
}

export function normalizeStrategySettings(settings: Partial<StrategySettings>): StrategySettings {
  const minimumPositionValue = clamp(numberOr(settings.minimumPositionValue, DEFAULT_STRATEGY_SETTINGS.minimumPositionValue), 1, 10_000);
  const maximumPositionValue = clamp(numberOr(settings.maximumPositionValue, DEFAULT_STRATEGY_SETTINGS.maximumPositionValue), minimumPositionValue, 20_000);
  const thresholds = {
    buyZoneUpperPercent: numberOr(settings.buyZoneUpperPercent, DEFAULT_STRATEGY_SETTINGS.buyZoneUpperPercent),
    buyZoneMiddlePercent: numberOr(settings.buyZoneMiddlePercent, DEFAULT_STRATEGY_SETTINGS.buyZoneMiddlePercent),
    buyZoneLowerPercent: numberOr(settings.buyZoneLowerPercent, DEFAULT_STRATEGY_SETTINGS.buyZoneLowerPercent),
    buyZoneNearLowPercent: numberOr(settings.buyZoneNearLowPercent, DEFAULT_STRATEGY_SETTINGS.buyZoneNearLowPercent),
  };
  const validThresholds = areBuyThresholdsValid(thresholds) ? thresholds : DEFAULT_STRATEGY_SETTINGS;

  return {
    buyStrategyVersion: BUY_STRATEGY_VERSION,
    positionSizeByTicker: normalizePositionSizes(settings.positionSizeByTicker),
    sellDistanceFromHighPercent: clamp(numberOr(settings.sellDistanceFromHighPercent, DEFAULT_STRATEGY_SETTINGS.sellDistanceFromHighPercent), 0.5, 25),
    initialSellPercent: clamp(numberOr(settings.initialSellPercent, DEFAULT_STRATEGY_SETTINGS.initialSellPercent), 0, 100),
    breakoutSellPercent: clamp(numberOr(settings.breakoutSellPercent, DEFAULT_STRATEGY_SETTINGS.breakoutSellPercent), 0, 100),
    minimumSaleAmount: clamp(numberOr(settings.minimumSaleAmount, DEFAULT_STRATEGY_SETTINGS.minimumSaleAmount), 0, 10_000),
    buyZoneUpperPercent: validThresholds.buyZoneUpperPercent,
    buyZoneMiddlePercent: validThresholds.buyZoneMiddlePercent,
    buyZoneLowerPercent: validThresholds.buyZoneLowerPercent,
    buyZoneNearLowPercent: validThresholds.buyZoneNearLowPercent,
    minimumPositionValue,
    maximumPositionValue,
  };
}

export function loadStrategySettings(): StrategySettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_STRATEGY_SETTINGS;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_STRATEGY_SETTINGS;
    const settings = parsed as Partial<StrategySettings>;
    const legacy = settings.buyStrategyVersion !== BUY_STRATEGY_VERSION;
    const normalized = normalizeStrategySettings(legacy ? {
      ...settings,
      buyZoneUpperPercent: DEFAULT_STRATEGY_SETTINGS.buyZoneUpperPercent,
      buyZoneMiddlePercent: DEFAULT_STRATEGY_SETTINGS.buyZoneMiddlePercent,
      buyZoneLowerPercent: DEFAULT_STRATEGY_SETTINGS.buyZoneLowerPercent,
      buyZoneNearLowPercent: DEFAULT_STRATEGY_SETTINGS.buyZoneNearLowPercent,
    } : settings);
    if (legacy) {
      // A indisponibilidade de escrita não deve apagar as preferências já lidas.
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized)); } catch { /* Usa a configuração migrada em memória. */ }
    }
    return normalized;
  } catch {
    return DEFAULT_STRATEGY_SETTINGS;
  }
}

export function saveStrategySettings(settings: StrategySettings): StrategySettings {
  const normalized = normalizeStrategySettings(settings);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}
