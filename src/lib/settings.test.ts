import { afterEach, describe, expect, it, vi } from "vitest";
import { areBuyThresholdsValid, BUY_STRATEGY_VERSION, DEFAULT_STRATEGY_SETTINGS, floorStrategyMoney, getAssetStrategySettings, getPositionSizePercent, getStrategyLevelValues, loadStrategySettings, normalizeStrategySettings, saveStrategySettings } from "./settings";

const key = "controle-acoes:strategy-settings";
afterEach(() => vi.unstubAllGlobals());

function storage() {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (name: string) => stored.get(name) ?? null, setItem: (name: string, value: string) => stored.set(name, value) });
  return stored;
}

const targets = (settings = DEFAULT_STRATEGY_SETTINGS) => getStrategyLevelValues(settings).buyLevels.map((level) => level.targetPositionValue);

describe("normalizeStrategySettings", () => {
  it("limita valores financeiros e restaura gatilhos inválidos sem criar faixas vazias", () => {
    const settings = normalizeStrategySettings({ ...DEFAULT_STRATEGY_SETTINGS, sellDistanceFromHighPercent: 50, initialSellPercent: 120, minimumSaleAmount: -5, buyZoneMiddlePercent: 50, minimumPositionValue: 65, maximumPositionValue: 50 });
    expect(settings).toMatchObject({ sellDistanceFromHighPercent: 25, initialSellPercent: 100, minimumSaleAmount: 0, minimumPositionValue: 65, maximumPositionValue: 65, buyZoneUpperPercent: 30, buyZoneMiddlePercent: 20, buyZoneLowerPercent: 10, buyZoneNearLowPercent: 5 });
  });

  it.each([0, -1, 10, 30, NaN, Infinity])("rejeita entrada 2 inválida de %s", (value) => {
    expect(areBuyThresholdsValid({ ...DEFAULT_STRATEGY_SETTINGS, buyZoneMiddlePercent: value })).toBe(false);
  });

  it("preserva quatro limites personalizados válidos", () => {
    const custom = { ...DEFAULT_STRATEGY_SETTINGS, buyZoneUpperPercent: 40, buyZoneMiddlePercent: 25, buyZoneLowerPercent: 15, buyZoneNearLowPercent: 7 };
    expect(areBuyThresholdsValid(custom)).toBe(true);
    expect(normalizeStrategySettings(custom)).toEqual(custom);
  });
});

describe("cinco parcelas e posição por ação", () => {
  it("divide o orçamento padrão e chega exatamente ao teto", () => {
    const values = getStrategyLevelValues(DEFAULT_STRATEGY_SETTINGS);
    expect(targets()).toEqual([75, 85, 95, 105, 115]);
    expect(values.buyLevels.map((level) => level.amount)).toEqual([10, 10, 10, 10, 10]);
    expect(values.buyLevels.map((level) => [level.upperPercent, level.lowerPercent])).toEqual([[30, 20], [20, 10], [10, 5], [5, 0], [0, null]]);
    expect(values).toMatchObject({ positionRange: 50, initialSellAmount: 40, breakoutSellAmount: 10 });
  });

  it("divide limites personalizados, preservando os cálculos de venda", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, minimumPositionValue: 100, maximumPositionValue: 180, initialSellPercent: 75, breakoutSellPercent: 25 };
    expect(targets(settings)).toEqual([116, 132, 148, 164, 180]);
    expect(getStrategyLevelValues(settings)).toMatchObject({ positionRange: 80, initialSellAmount: 60, breakoutSellAmount: 20 });
  });

  it("distribui centavos indivisíveis sem acumular erro ou ultrapassar o teto", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, maximumPositionValue: 115.03 };
    const levels = getStrategyLevelValues(settings).buyLevels;
    expect(targets(settings)).toEqual([75.01, 85.01, 95.02, 105.02, 115.03]);
    expect(levels.reduce((cents, level) => cents + Math.round(level.amount * 100), 0)).toBe(5003);
    expect(Math.max(...levels.map((level) => level.amount)) - Math.min(...levels.map((level) => level.amount))).toBeCloseTo(0.01);
    expect(targets({ ...settings, maximumPositionValue: 65 })).toEqual([65, 65, 65, 65, 65]);
  });

  it("dimensiona os cinco alvos e mantém vendas, gatilhos e outras ações", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: 200, BBB: 50 } };
    const large = getAssetStrategySettings(settings, "AAA");
    expect(large).toMatchObject({ minimumPositionValue: 130, maximumPositionValue: 230, minimumSaleAmount: 20 });
    expect(targets(large)).toEqual([150, 170, 190, 210, 230]);
    expect(targets(getAssetStrategySettings(settings, "BBB"))).toEqual([37.5, 42.5, 47.5, 52.5, 57.5]);
    expect(getStrategyLevelValues(large)).toMatchObject({ initialSellAmount: 80, breakoutSellAmount: 20 });
    expect(getAssetStrategySettings(large, "AAA")).toEqual(large);
    expect(getAssetStrategySettings(settings, "CCC")).toEqual(DEFAULT_STRATEGY_SETTINGS);
    expect(getPositionSizePercent(settings, " aaa ")).toBe(200);
    expect(settings.positionSizeByTicker).toEqual({ AAA: 200, BBB: 50 });
  });

  it("descarta pesos inválidos e limita os demais", () => {
    expect(normalizeStrategySettings({ ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { " aaa ": 1000, BBB: -1, CCC: 100, DDD: NaN, EEE: Infinity, "bad ticker": 200 } }).positionSizeByTicker).toEqual({ AAA: 500, BBB: 10 });
    for (const value of [null, [], "invalid", { AAA: "200" }]) {
      expect(normalizeStrategySettings({ ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: value as unknown as Record<string, number> }).positionSizeByTicker).toEqual({});
    }
  });

  it("preserva cinco parcelas iguais para todos os pesos de 10% a 500%", () => {
    for (let weight = 10; weight <= 500; weight++) {
      const settings = getAssetStrategySettings({ ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: weight } }, "AAA");
      const levels = getStrategyLevelValues(settings).buyLevels;
      expect(levels.map((level) => Math.round(level.targetPositionValue * 100)), `peso ${weight}`).toEqual([75, 85, 95, 105, 115].map((target) => target * weight));
      expect(levels.map((level) => Math.round(level.amount * 100))).toEqual(Array(5).fill(10 * weight));
    }
  });

  it.each([0.009, 0.00001, NaN])("não arredonda o resíduo %s para uma compra de um centavo", (value) => expect(floorStrategyMoney(value)).toBe(0));
  it("distingue erro binário de uma fração real de centavo", () => {
    expect(floorStrategyMoney(19.989999999999998)).toBe(19.99);
    expect(floorStrategyMoney(19.9899)).toBe(19.98);
  });
});

describe("migração das configurações de compra", () => {
  it("migra e persiste uma vez, preservando piso, teto, pesos e todas as regras de venda", () => {
    const stored = storage();
    stored.set(key, JSON.stringify({ minimumPositionValue: 80, maximumPositionValue: 140, positionSizeByTicker: { AAA: 150 }, sellDistanceFromHighPercent: 7, initialSellPercent: 60, breakoutSellPercent: 30, minimumSaleAmount: 12, buyZoneUpperPercent: 35, buyZoneMiddlePercent: 18, buyZoneLowerPercent: 8, moderateBuyAmount: 10, strongBuyAmount: 25, breakdownBuyAmount: 15 }));
    const migrated = loadStrategySettings();
    expect(migrated).toEqual({ ...DEFAULT_STRATEGY_SETTINGS, minimumPositionValue: 80, maximumPositionValue: 140, positionSizeByTicker: { AAA: 150 }, sellDistanceFromHighPercent: 7, initialSellPercent: 60, breakoutSellPercent: 30, minimumSaleAmount: 12 });
    expect(JSON.parse(stored.get(key)!)).toEqual(migrated);
    expect(stored.get(key)).not.toContain("strongBuyAmount");
    const saved = saveStrategySettings({ ...migrated, buyZoneUpperPercent: 40, buyZoneNearLowPercent: 4 });
    expect(saved.buyStrategyVersion).toBe(BUY_STRATEGY_VERSION);
    expect(loadStrategySettings()).toEqual(saved);
    expect(getAssetStrategySettings(saved, "AAA")).toMatchObject({ minimumPositionValue: 120, maximumPositionValue: 210 });
  });

  it.each(["[]", "null", "false", "not json", '"text"'])("recupera armazenamento inválido: %s", (value) => {
    storage().set(key, value);
    expect(loadStrategySettings()).toEqual(DEFAULT_STRATEGY_SETTINGS);
  });

  it("usa padrões se o armazenamento não puder ser lido", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("denied"); } });
    expect(loadStrategySettings()).toEqual(DEFAULT_STRATEGY_SETTINGS);
  });

  it("preserva a migração em memória se não puder persistir", () => {
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ minimumPositionValue: 90, maximumPositionValue: 150 }), setItem: () => { throw new Error("denied"); } });
    expect(loadStrategySettings()).toMatchObject({ minimumPositionValue: 90, maximumPositionValue: 150, buyZoneUpperPercent: 30, buyStrategyVersion: BUY_STRATEGY_VERSION });
  });
});
