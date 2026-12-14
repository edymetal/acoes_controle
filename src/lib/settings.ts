import type { Asset, BuyStrategyLevel, SellStrategyLevel, StrategySettings } from "../types";

const STORAGE_KEY = "controle-acoes:strategy-settings";
export const BUY_STRATEGY_VERSION = 2;
export const SELL_STRATEGY_VERSION = 1;

const DEFAULT_SELL_LEVELS = {
  firstSellDistancePercent: 10,
  secondSellDistancePercent: 5,
  initialSellPercent: 20,
  secondSellPercent: 40,
};

export const DEFAULT_STRATEGY_SETTINGS: StrategySettings = {
  buyStrategyVersion: BUY_STRATEGY_VERSION,
  sellStrategyVersion: SELL_STRATEGY_VERSION,
  positionSizeByTicker: {},
  ...DEFAULT_SELL_LEVELS,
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

export function areSellLevelsValid(settings: Pick<StrategySettings, keyof typeof DEFAULT_SELL_LEVELS>): boolean {
  const { firstSellDistancePercent, secondSellDistancePercent, initialSellPercent, secondSellPercent } = settings;
  return firstSellDistancePercent <= 25 && firstSellDistancePercent > secondSellDistancePercent && secondSellDistancePercent >= 0.5
    && initialSellPercent > 0 && secondSellPercent > 0 && initialSellPercent + secondSellPercent < 100;
}

export function getBuyTriggerPrice(low: number, aboveLowPercent: number) {
  return low * (1 + aboveLowPercent / 100);
}

export function getSellTriggerPrice(high: number, percentOfHigh: number) {
  return high * (percentOfHigh / 100);
}

export function findSellStrategyLevel(levels: readonly SellStrategyLevel[], price: number, high: number): SellStrategyLevel | undefined {
  if (price > high) return levels.find((level) => level.exit === 3);
  const tolerance = Number.EPSILON * high * 4;
  return levels.find((level) => level.exit !== 3
    && price + tolerance >= getSellTriggerPrice(high, level.startPercent)
    && (level.endPercent === 100 || price + tolerance < getSellTriggerPrice(high, level.endPercent)));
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
  const firstSaleCents = Math.round(budgetCents * settings.initialSellPercent / 100);
  const secondSaleTotalCents = Math.round(budgetCents * (settings.initialSellPercent + settings.secondSellPercent) / 100);
  const firstSaleStart = 100 - settings.firstSellDistancePercent;
  const secondSaleStart = 100 - settings.secondSellDistancePercent;
  const sellLevels: SellStrategyLevel[] = [
    {
      exit: 1,
      startPercent: firstSaleStart,
      endPercent: secondSaleStart,
      sharePercent: settings.initialSellPercent,
      amount: firstSaleCents / 100,
      targetPositionValue: Math.max(settings.minimumPositionValue, (maximumCents - firstSaleCents) / 100),
    },
    {
      exit: 2,
      startPercent: secondSaleStart,
      endPercent: 100,
      sharePercent: settings.secondSellPercent,
      amount: (secondSaleTotalCents - firstSaleCents) / 100,
      targetPositionValue: Math.max(settings.minimumPositionValue, (maximumCents - secondSaleTotalCents) / 100),
    },
    {
      exit: 3,
      startPercent: 100,
      endPercent: 100,
      sharePercent: 100 - settings.initialSellPercent - settings.secondSellPercent,
      amount: (budgetCents - secondSaleTotalCents) / 100,
      targetPositionValue: settings.minimumPositionValue,
    },
  ];
  return { positionRange, buyLevels, sellLevels };
}

export function findBuyStrategyLevel(levels: readonly BuyStrategyLevel[], price: number, low: number): BuyStrategyLevel | undefined {
  if (!Number.isFinite(price)) return undefined;
  if (price < low) return levels.find((level) => level.lowerPercent === null);
  const tolerance = Number.EPSILON * low * 4;
  return levels.find((level) => level.lowerPercent !== null
    && price <= getBuyTriggerPrice(low, level.upperPercent) + tolerance
    && (level.lowerPercent === 0 || price > getBuyTriggerPrice(low, level.lowerPercent) + tolerance));
}

// Uma faixa válida pode ser consultada mesmo quando a operação está suspensa.
export function getStrategyPriceRange({ currentPrice, annual }: Asset, levels: ReturnType<typeof getStrategyLevelValues>) {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0 || !annual) return null;
  const { min, average, max } = annual;
  if (![min, average, max].every(Number.isFinite) || min <= 0 || max <= min || average < min || average > max) return null;
  const aboveLowPercent = ((currentPrice - min) / min) * 100;
  const percentOfHigh = (currentPrice / max) * 100;
  if (!Number.isFinite(aboveLowPercent) || !Number.isFinite(percentOfHigh)) return null;
  // Na mínima e abaixo dela preservamos as entradas 4 e 5. Acima, a venda tem prioridade.
  const sellLevel = currentPrice > min ? findSellStrategyLevel(levels.sellLevels, currentPrice, max) : undefined;
  const entry = findBuyStrategyLevel(levels.buyLevels, currentPrice, min);
  return {
    annual, aboveLowPercent, percentOfHigh, sellLevel,
    buyLevel: sellLevel ? undefined : entry,
    overlapping: Boolean(sellLevel && entry),
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const numberOr = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value) ? value : fallback;

export function normalizePositionSizes(value: unknown): Record<string, number> {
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
  const sellLevels = {
    firstSellDistancePercent: numberOr(settings.firstSellDistancePercent, DEFAULT_SELL_LEVELS.firstSellDistancePercent),
    secondSellDistancePercent: numberOr(settings.secondSellDistancePercent, DEFAULT_SELL_LEVELS.secondSellDistancePercent),
    initialSellPercent: numberOr(settings.initialSellPercent, DEFAULT_SELL_LEVELS.initialSellPercent),
    secondSellPercent: numberOr(settings.secondSellPercent, DEFAULT_SELL_LEVELS.secondSellPercent),
  };

  return {
    buyStrategyVersion: BUY_STRATEGY_VERSION,
    sellStrategyVersion: SELL_STRATEGY_VERSION,
    positionSizeByTicker: normalizePositionSizes(settings.positionSizeByTicker),
    ...(areSellLevelsValid(sellLevels) ? sellLevels : DEFAULT_SELL_LEVELS),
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
    const legacyBuy = settings.buyStrategyVersion !== BUY_STRATEGY_VERSION;
    const legacySell = settings.sellStrategyVersion !== SELL_STRATEGY_VERSION;
    const normalized = normalizeStrategySettings({
      ...settings,
      ...(legacyBuy && {
        buyZoneUpperPercent: DEFAULT_STRATEGY_SETTINGS.buyZoneUpperPercent,
        buyZoneMiddlePercent: DEFAULT_STRATEGY_SETTINGS.buyZoneMiddlePercent,
        buyZoneLowerPercent: DEFAULT_STRATEGY_SETTINGS.buyZoneLowerPercent,
        buyZoneNearLowPercent: DEFAULT_STRATEGY_SETTINGS.buyZoneNearLowPercent,
      }),
      ...(legacySell && DEFAULT_SELL_LEVELS),
    });
    if (legacyBuy || legacySell) {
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
