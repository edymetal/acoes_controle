import { describe, expect, it } from "vitest";
import { calculatePortfolio, getAnnualRealizedProfit, getStrategySignal } from "./portfolio";
import type { Asset, PortfolioData } from "../types";
import { DEFAULT_STRATEGY_SETTINGS } from "./settings";

const data: PortfolioData = {
  schemaVersion: 1,
  generatedAt: "2026-01-01T12:00:00.000Z",
  source: {
    spreadsheetId: "test",
    ranges: {},
    currentQuotes: "test",
    annualHistory: "test",
  },
  purchases: [
    { id: "buy-1", type: "buy", date: "2025-01-01", ticker: "AAA", quantity: 10, total: 100, unitPrice: 10 },
    { id: "buy-2", type: "buy", date: "2025-02-01", ticker: "AAA", quantity: 10, total: 200, unitPrice: 20 },
  ],
  sales: [
    { id: "sell-1", type: "sell", date: "2025-03-01", ticker: "AAA", quantity: 5, total: 100, unitPrice: 20 },
  ],
  assets: [
    { ticker: "AAA", name: "A", sector: "Tech", exchange: "NYSE", currentPrice: 25, annual: { min: 8, average: 18, max: 30, observations: 250, currency: "USD" } },
  ],
  integrity: { purchaseRows: 2, saleRows: 1, assetRows: 1, annualRows: 1, warnings: [] },
};

describe("calculatePortfolio", () => {
  it("calcula custo médio móvel, lucro realizado e posição em aberto", () => {
    const model = calculatePortfolio(data);
    const position = model.positions[0];
    expect(position.quantity).toBe(15);
    expect(position.averageCost).toBeCloseTo(15);
    expect(position.costBasis).toBeCloseTo(225);
    expect(position.marketValue).toBeCloseTo(375);
    expect(model.metrics.realizedProfit).toBeCloseTo(25);
    expect(model.metrics.unrealizedProfit).toBeCloseTo(150);
    expect(model.metrics.totalProfit).toBeCloseTo(175);
    const sale = model.transactions.find((transaction) => transaction.id === "sell-1");
    expect(sale?.costBasis).toBeCloseTo(75);
    expect(sale?.realizedProfit).toBeCloseTo(25);
  });

  it("considera a data suficiente quando há compra e venda no mesmo dia sem horário", () => {
    const sameDayData: PortfolioData = {
      ...data,
      sales: [{ id: "sell-same-day", type: "sell", date: "2025-02-01", ticker: "AAA", quantity: 1, total: 20, unitPrice: 20 }],
      integrity: { ...data.integrity, saleRows: 1 },
    };
    const model = calculatePortfolio(sameDayData);
    expect(model.health.accounting).toBe("complete");
    expect(model.health.ambiguousTransactionTickers).toEqual([]);
    expect(model.positions[0].accountingReliable).toBe(true);
    expect(model.positions[0].quantity).toBe(19);
    expect(model.positions[0].averageCost).toBeCloseTo(15);
    expect(model.metrics.marketValue).toBeCloseTo(475);
    expect(model.transactions.find((transaction) => transaction.type === "sell")?.realizedProfit).toBeCloseTo(5);
    expect(model.warnings).not.toContain(expect.stringContaining("horários ou sequências"));
  });

  it("preserva o horário e processa venda antes da compra no mesmo dia", () => {
    const timedData: PortfolioData = {
      ...data,
      purchases: data.purchases.map((transaction) =>
        transaction.id === "buy-2" ? { ...transaction, time: "10:00:00" } : transaction,
      ),
      sales: [{
        id: "sell-same-day",
        type: "sell",
        date: "2025-02-01",
        time: "09:00:00",
        ticker: "AAA",
        quantity: 1,
        total: 20,
        unitPrice: 20,
      }],
      integrity: { ...data.integrity, saleRows: 1 },
    };
    const model = calculatePortfolio(timedData);

    expect(model.health.accounting).toBe("complete");
    expect(model.transactions.map((transaction) => transaction.id)).toEqual([
      "buy-2",
      "sell-same-day",
      "buy-1",
    ]);
    expect(model.transactions.find((transaction) => transaction.id === "sell-same-day")?.realizedProfit).toBeCloseTo(10);
    expect(model.positions[0].averageCost).toBeCloseTo(290 / 19);
  });

  it("usa a sequência da fonte quando compra e venda pertencem ao mesmo registro cronológico", () => {
    const sequencedData: PortfolioData = {
      ...data,
      purchases: data.purchases.map((transaction) =>
        transaction.id === "buy-2" ? { ...transaction, sourceOrder: 3 } : transaction,
      ),
      sales: [{
        id: "sell-same-day",
        type: "sell",
        date: "2025-02-01",
        sourceOrder: 2,
        ticker: "AAA",
        quantity: 1,
        total: 20,
        unitPrice: 20,
      }],
      integrity: { ...data.integrity, saleRows: 1 },
    };
    const model = calculatePortfolio(sequencedData);

    expect(model.health.accounting).toBe("complete");
    expect(model.transactions.find((transaction) => transaction.id === "sell-same-day")?.realizedProfit).toBeCloseTo(10);
  });

  it("mantém a venda sem posição sem inventar custo ou lucro", () => {
    const model = calculatePortfolio({
      ...data,
      purchases: [],
      sales: [{ id: "sell-only", type: "sell", date: "2025-03-01", ticker: "AAA", quantity: 2, total: 40, unitPrice: 20 }],
      integrity: { ...data.integrity, purchaseRows: 0, saleRows: 1 },
    });

    expect(model.metrics.realizedProfit).toBe(0);
    expect(model.transactions[0]).toMatchObject({ costBasis: null, realizedProfit: null });
    expect(model.warnings).toContain("Venda de AAA em 2025-03-01 excede a posição disponível.");
  });

  it("calcula somente a parcela coberta quando a venda excede a posição", () => {
    const model = calculatePortfolio({
      ...data,
      purchases: [{ id: "buy-small", type: "buy", date: "2025-01-01", ticker: "AAA", quantity: 2, total: 20, unitPrice: 10 }],
      sales: [{ id: "sell-large", type: "sell", date: "2025-03-01", ticker: "AAA", quantity: 3, total: 60, unitPrice: 20 }],
      integrity: { ...data.integrity, purchaseRows: 1, saleRows: 1 },
    });

    expect(model.metrics.realizedProfit).toBeCloseTo(20);
    expect(model.transactions[0]).toMatchObject({ costBasis: 20, realizedProfit: 20 });
    expect(model.warnings).toContain("Venda de AAA em 2025-03-01 excede a posição disponível.");
  });

  it("marca a avaliação como parcial sem transformar cotação ausente em prejuízo", () => {
    const model = calculatePortfolio({ ...data, assets: [] });
    const position = model.positions[0];

    expect(model.health.valuation).toBe("partial");
    expect(model.health.missingQuoteTickers).toEqual(["AAA"]);
    expect(position.quoteAvailable).toBe(false);
    expect(position.marketValue).toBe(0);
    expect(position.unrealized).toBe(0);
    expect(model.metrics.unrealizedProfit).toBe(0);
  });

  it("expõe a data de origem das estatísticas anuais reaproveitadas", () => {
    const model = calculatePortfolio({
      ...data,
      assets: data.assets.map((asset) => ({
        ...asset,
        annual: {
          ...asset.annual!,
          asOf: "2026-01-01T00:00:00.000Z",
          isFallback: true,
        },
      })),
    });

    expect(model.health.staleAnnualTickers).toEqual(["AAA"]);
    expect(model.health.staleAnnualAsOf).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("getAnnualRealizedProfit", () => {
  it("usa o mesmo custo atual das posições em todos os anos, inclusive os sem vendas", () => {
    const model = calculatePortfolio(data);
    const sale = model.transactions.find((transaction) => transaction.id === "sell-1")!;
    const purchase = model.transactions.find((transaction) => transaction.id === "buy-1")!;

    expect(getAnnualRealizedProfit([
      ...model.transactions,
      { ...sale, id: "sell-2024", date: "2024-03-01", realizedProfit: -5 },
      { ...purchase, id: "buy-2023", date: "2023-01-01" },
      { ...sale, id: "sell-2", date: "2025-05-01", costBasis: 25, realizedProfit: -5 },
    ], model.metrics.openCost)).toEqual([
      { year: "2023", value: 0, shareOfInvestment: 0 },
      { year: "2024", value: -5, shareOfInvestment: -5 / 225 },
      { year: "2025", value: 20, shareOfInvestment: 20 / 225 },
    ]);
  });

  it("preserva o resultado conhecido e omite o percentual quando falta o lucro de uma venda", () => {
    const model = calculatePortfolio(data);
    const sale = model.transactions.find((transaction) => transaction.id === "sell-1")!;

    expect(getAnnualRealizedProfit([
      ...model.transactions,
      { ...sale, id: "unknown-sale", costBasis: null, realizedProfit: null },
    ], model.metrics.openCost)).toEqual([{ year: "2025", value: 25, shareOfInvestment: null }]);
  });

  it("preserva o lucro em dinheiro quando não há custo de posições em aberto", () => {
    const model = calculatePortfolio({
      ...data,
      sales: [{ ...data.sales[0], quantity: 20, total: 400 }],
    });

    expect(getAnnualRealizedProfit(model.transactions, model.metrics.openCost))
      .toEqual([{ year: "2025", value: 100, shareOfInvestment: null }]);
  });
});

describe("getStrategySignal", () => {
  const base: Asset = {
    ticker: "AAA",
    name: "A",
    sector: "Tech",
    exchange: "NYSE",
    currentPrice: 10,
    annual: { min: 8, average: 18, max: 30, observations: 250, currency: "USD" },
  };

  const buyBase: Asset = { ...base, annual: { min: 100, average: 150, max: 200, observations: 250, currency: "USD" } };

  it.each([
    [130.001, null], [130, 75], [120.001, 75], [120, 85],
    [110.001, 85], [110, 95], [105.001, 95], [105, 105], [100, 105], [99.999, 115],
  ])("seleciona o alvo %s / %s nas fronteiras dos cinco degraus", (price, target) => {
    const signal = getStrategySignal({ ...buyBase, currentPrice: price! }, DEFAULT_STRATEGY_SETTINGS, 65, 65);
    expect(signal.targetPositionValue).toBe(target);
    expect(signal.kind).toBe(target === null ? "neutral" : "buy");
  });

  it("libera cinco parcelas de dez dólares e encerra no teto", () => {
    let positionCost = 65;
    for (const [index, price] of [130, 120, 110, 105, 99].entries()) {
      const signal = getStrategySignal({ ...buyBase, currentPrice: price }, DEFAULT_STRATEGY_SETTINGS, 50, positionCost);
      expect(signal).toMatchObject({ kind: "buy", targetPositionValue: 75 + index * 10, actionAmount: 10, label: `Entrada ${index + 1} de 5` });
      positionCost += signal.actionAmount;
      expect(getStrategySignal({ ...buyBase, currentPrice: price }, DEFAULT_STRATEGY_SETTINGS, 40, positionCost)).toMatchObject({ kind: "neutral", actionAmount: 0 });
    }
    expect(positionCost).toBe(115);
    expect(getStrategySignal({ ...buyBase, currentPrice: 80 }, DEFAULT_STRATEGY_SETTINGS, 20, positionCost).actionAmount).toBe(0);
  });

  it("usa o custo aberto e completa o alvo de faixas puladas", () => {
    expect(getStrategySignal({ ...buyBase, currentPrice: 105 }, DEFAULT_STRATEGY_SETTINGS, 30, 65)).toMatchObject({ targetPositionValue: 105, actionAmount: 40 });
    expect(getStrategySignal({ ...buyBase, currentPrice: 99 }, DEFAULT_STRATEGY_SETTINGS, 50, 65)).toMatchObject({ targetPositionValue: 115, actionAmount: 50 });
    expect(getStrategySignal({ ...buyBase, currentPrice: 110 }, DEFAULT_STRATEGY_SETTINGS, 30, 100)).toMatchObject({ kind: "neutral", actionAmount: 0 });
    expect(getStrategySignal({ ...buyBase, currentPrice: 105 }, DEFAULT_STRATEGY_SETTINGS, 30, 100)).toMatchObject({ actionAmount: 5 });
  });

  it("não recompra na recuperação após completar um alvo inferior de preço", () => {
    expect(getStrategySignal({ ...buyBase, currentPrice: 130 }, DEFAULT_STRATEGY_SETTINGS, 110, 105)).toMatchObject({ kind: "neutral", targetPositionValue: 75, actionAmount: 0 });
  });

  it.each([[65.01, 9.99], [65.01001, 9.98], [74.991, 0]])("respeita centavos e teto para custo %s", (cost, amount) => {
    const signal = getStrategySignal({ ...buyBase, currentPrice: 130 }, DEFAULT_STRATEGY_SETTINGS, 50, cost);
    expect(signal.actionAmount).toBe(amount);
    expect(cost + signal.actionAmount).toBeLessThanOrEqual(75 + Number.EPSILON * 100);
  });

  it("arredonda para baixo as frações contábeis de centavo no último alvo", () => {
    const signal = getStrategySignal({ ...buyBase, currentPrice: 99 }, DEFAULT_STRATEGY_SETTINGS, 97.17, 111.2222);
    expect(signal.actionAmount).toBe(3.77);
    expect(111.2222 + signal.actionAmount).toBeLessThanOrEqual(115);
  });

  it.each([[130, 7500], [120, 8500], [110, 9500], [105, 10500], [99, 11500]])("completa exatamente os centavos disponíveis para preço %s e alvo %s", (price, targetCents) => {
    for (let costCents = 0; costCents <= targetCents; costCents++) {
      const signal = getStrategySignal({ ...buyBase, currentPrice: price }, DEFAULT_STRATEGY_SETTINGS, 50, costCents / 100);
      expect(Math.round(signal.actionAmount * 100), `alvo ${targetCents}, custo ${costCents}`).toBe(targetCents - costCents);
    }
  });

  it.each([[68.04, 6.96], [70.01, 4.99], [74.99000000000001, 0.01], [74.99001, 0]])("distingue erro de subtração e resíduo contábil para custo %s", (cost, amount) => {
    const signal = getStrategySignal({ ...buyBase, currentPrice: 130 }, DEFAULT_STRATEGY_SETTINGS, 50, cost);
    expect(signal.actionAmount).toBe(amount);
    expect(signal.kind).toBe(amount > 0 ? "buy" : "neutral");
  });

  it("ajusta os cinco níveis ao peso e preserva as demais ações", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: 200, BBB: 50 } };
    expect(getStrategySignal({ ...buyBase, currentPrice: 130 }, settings, 100, 130)).toMatchObject({ targetPositionValue: 150, actionAmount: 20 });
    expect(getStrategySignal({ ...buyBase, ticker: "BBB", currentPrice: 130 }, settings, 30, 32.5)).toMatchObject({ targetPositionValue: 37.5, actionAmount: 5 });
    expect(getStrategySignal({ ...buyBase, ticker: "CCC", currentPrice: 130 }, settings, 60, 65)).toMatchObject({ targetPositionValue: 75, actionAmount: 10 });
    expect(getStrategySignal({ ...buyBase, ticker: "BBB", currentPrice: 99 }, settings, 40, 65)).toMatchObject({ kind: "neutral", actionAmount: 0 });
  });

  it("preserva as duas últimas entradas na mínima e abaixo dela em um ano estreito", () => {
    const asset = { ...buyBase, currentPrice: 100.3, annual: { ...buyBase.annual!, min: 100, average: 100.5, max: 101 } };
    expect(getStrategySignal(asset, DEFAULT_STRATEGY_SETTINGS, 115, 65)).toMatchObject({ kind: "sell", actionAmount: 30 });
    expect(getStrategySignal({ ...asset, currentPrice: 100 }, DEFAULT_STRATEGY_SETTINGS, 115, 65)).toMatchObject({ kind: "buy", actionAmount: 40 });
    expect(getStrategySignal({ ...asset, currentPrice: 99.99 }, DEFAULT_STRATEGY_SETTINGS, 115, 65)).toMatchObject({ kind: "buy", actionAmount: 50 });
  });

  it.each<[number, number, number | null]>([
    [65.039, 75, null], [60.036, 85, 75], [55.033, 95, 85], [52.5315, 105, 95],
  ])("inclui o preço exato %s na entrada e distingue uma cotação logo acima", (price, target, previousTarget) => {
    const annual = { ...buyBase.annual!, min: 50.03, average: 80, max: 123.76 };
    const signalAt = (currentPrice: number) => getStrategySignal({ ...buyBase, annual, currentPrice }, DEFAULT_STRATEGY_SETTINGS, 50, 65);
    expect(signalAt(price).targetPositionValue).toBe(target);
    expect(signalAt(price + 0.000001).targetPositionValue).toBe(previousTarget);
  });

  it("aplica o mesmo critério ao limite personalizado e preserva a mínima estrita", () => {
    const annual = { ...buyBase.annual!, min: 100, average: 120, max: 170 };
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, buyZoneUpperPercent: 33.5 };
    const signalAt = (currentPrice: number) => getStrategySignal({ ...buyBase, annual, currentPrice }, settings, 50, 65);
    expect(signalAt(133.5).targetPositionValue).toBe(75);
    expect(signalAt(133.500001).targetPositionValue).toBeNull();
    expect(signalAt(100).targetPositionValue).toBe(105);
    expect(signalAt(99.999999).targetPositionValue).toBe(115);
  });

  it("prioriza a venda quando a cotação fica 15% acima da mínima e em 92% da máxima", () => {
    const asset = { ...buyBase, currentPrice: 92, annual: { ...buyBase.annual!, min: 80, average: 90, max: 100 } };
    expect(getStrategySignal(asset, DEFAULT_STRATEGY_SETTINGS, 115)).toMatchObject({
      kind: "sell", aboveLowPercent: 15, percentOfHigh: 92, targetPositionValue: 105, actionAmount: 10,
    });
  });

  it("só muda para a segunda venda ao alcançar um limite com fração de centavo", () => {
    const asset = { ...base, annual: { ...base.annual!, min: 50.03, average: 80, max: 123.76 } };
    expect(getStrategySignal({ ...asset, currentPrice: 117.57 }, DEFAULT_STRATEGY_SETTINGS, 115)).toMatchObject({ label: "Saída 1 de 3", actionAmount: 10 });
    expect(getStrategySignal({ ...asset, currentPrice: 117.572 }, DEFAULT_STRATEGY_SETTINGS, 115)).toMatchObject({ label: "Saída 2 de 3", actionAmount: 30 });
  });

  it("mantém as vendas independentes da mínima e as compras independentes da máxima fora das sobreposições", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, firstSellDistancePercent: 12, secondSellDistancePercent: 3 };
    for (const min of [20, 50, 70]) {
      const annual = { ...base.annual!, min, average: 75, max: 100 };
      const at = (currentPrice: number) => getStrategySignal({ ...base, annual, currentPrice }, settings, 115);
      expect(at(88).targetPositionValue).toBe(105);
      expect(at(96.9999).targetPositionValue).toBe(105);
      expect(at(97).targetPositionValue).toBe(85);
    }
    for (const max of [120, 150, 300]) {
      const annual = { ...base.annual!, min: 80, average: 90, max };
      const signal = getStrategySignal({ ...base, annual, currentPrice: 88 }, settings, 65);
      expect(signal).toMatchObject({ aboveLowPercent: 10, label: "Entrada 3 de 5", actionAmount: 30 });
    }
  });

  it.each([0, NaN, -10])("suspende o sinal sem cotação atual válida: %s", (price) => {
    expect(getStrategySignal({ ...buyBase, currentPrice: price }).kind).toBe("unavailable");
  });

  it("suspende o sinal com histórico anual não finito", () => {
    expect(getStrategySignal({ ...buyBase, annual: { ...buyBase.annual!, max: NaN } }).kind).toBe("unavailable");
  });

  it.each([99, 201])("suspende o sinal se a média %s estiver fora dos limites anuais", (average) => {
    const asset = { ...buyBase, currentPrice: 110, annual: { ...buyBase.annual!, average } };
    expect(getStrategySignal(asset)).toMatchObject({ kind: "unavailable", actionAmount: 0 });
  });

  it("dimensiona as três vendas, o piso e a venda mínima pelo peso da ação", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: 200 } };
    expect(getStrategySignal({ ...base, currentPrice: 28 }, settings, 230)).toMatchObject({ targetPositionValue: 210, actionAmount: 20 });
    expect(getStrategySignal({ ...base, currentPrice: 29 }, settings, 210)).toMatchObject({ targetPositionValue: 170, actionAmount: 40 });
    expect(getStrategySignal({ ...base, currentPrice: 31 }, settings, 170)).toMatchObject({ targetPositionValue: 130, actionAmount: 40 });
    expect(getStrategySignal({ ...base, currentPrice: 28 }, settings, 229.99).actionAmount).toBe(0);
  });

  it("indica a primeira venda de 20% da faixa negociável", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 28 }, DEFAULT_STRATEGY_SETTINGS, 115);
    expect(signal.kind).toBe("sell");
    expect(signal.actionAmount).toBe(10);
    expect(signal.actionPercent).toBe(20);
  });

  it("indica a parcela final de US$ 20 no rompimento", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, 85);
    expect(signal.kind).toBe("breakout");
    expect(signal.actionAmount).toBe(20);
    expect(signal.actionPercent).toBe(40);
  });

  it("aguarda no saldo alvo até mudar de faixa ou haver excedente suficiente", () => {
    let remainingValue = 115;
    for (const [price, amount, target] of [[28, 10, 105], [29, 20, 85], [31, 20, 65]]) {
      const asset = { ...base, currentPrice: price };
      const signal = getStrategySignal(asset, DEFAULT_STRATEGY_SETTINGS, remainingValue);
      expect(signal).toMatchObject({ targetPositionValue: target, actionAmount: amount });
      remainingValue -= signal.actionAmount;
      expect(getStrategySignal(asset, DEFAULT_STRATEGY_SETTINGS, remainingValue).actionAmount).toBe(0);
    }
  });

  it("desconta vendas parciais e exige a venda mínima apenas sobre o que ainda falta", () => {
    expect(getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 98).actionAmount).toBe(13);
    expect(getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 95).actionAmount).toBe(10);
    expect(getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 94.99).actionAmount).toBe(0);
    expect(getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, 74.999).actionAmount).toBe(0);
    expect(getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, 65).actionAmount).toBe(0);
  });

  it("completa o saldo alvo atual quando a posição pula níveis de venda", () => {
    expect(getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 115)).toMatchObject({ kind: "sell", targetPositionValue: 85, actionAmount: 30 });
    expect(getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, 115)).toMatchObject({ kind: "breakout", targetPositionValue: 65, actionAmount: 50 });
  });

  it("respeita os percentuais de venda salvos e limita os saldos alvo ao piso", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, initialSellPercent: 30, secondSellPercent: 45 };
    expect(getStrategySignal({ ...base, currentPrice: 28 }, settings, 115)).toMatchObject({ targetPositionValue: 100, actionAmount: 15 });
    expect(getStrategySignal({ ...base, currentPrice: 29 }, settings, 100)).toMatchObject({ targetPositionValue: 77.5, actionAmount: 22.5 });
    expect(getStrategySignal({ ...base, currentPrice: 31 }, settings, 77.5)).toMatchObject({ targetPositionValue: 65, actionAmount: 12.5, actionPercent: 25 });
  });

  it("arredonda a venda para baixo e preserva um piso com fração de centavo", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, minimumSaleAmount: 0, minimumPositionValue: 65.003 };
    const asset = { ...base, currentPrice: 31 };
    expect(getStrategySignal(asset, settings, 75).actionAmount).toBe(9.99);
    expect(getStrategySignal(asset, settings, 65.012).actionAmount).toBe(0);
    expect(getStrategySignal(asset, settings, 65.013).actionAmount).toBe(0.01);
  });

  it.each([
    { price: 26.99, kind: "neutral", amount: 0, target: null },
    { price: 27, kind: "sell", amount: 10, target: 105 },
    { price: 28.49, kind: "sell", amount: 10, target: 105 },
    { price: 28.5, kind: "sell", amount: 30, target: 85 },
    { price: 30, kind: "sell", amount: 30, target: 85 },
    { price: 30.01, kind: "breakout", amount: 50, target: 65 },
  ])("mostra somente a operação da faixa da cotação $price", ({ price, kind, amount, target }) => {
    expect(getStrategySignal({ ...base, currentPrice: price }, DEFAULT_STRATEGY_SETTINGS, 115)).toMatchObject({ kind, targetPositionValue: target, actionAmount: amount });
  });

  it("preserva o piso de US$ 65 e exige venda mínima de US$ 10", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 70);
    expect(signal.kind).toBe("sell");
    expect(signal.actionAmount).toBe(0);
  });

  it("vende somente a nova valorização após concluir o alvo de rompimento", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 33 }, DEFAULT_STRATEGY_SETTINGS, 85);
    expect(signal.kind).toBe("breakout");
    expect(signal.actionAmount).toBe(20);
  });

  it("suspende o sinal quando as estatísticas anuais são de contingência", () => {
    const signal = getStrategySignal({
      ...base,
      annual: {
        ...base.annual!,
        asOf: "2026-01-01T00:00:00.000Z",
        isFallback: true,
      },
    });

    expect(signal.kind).toBe("unavailable");
    expect(signal.label).toBe("Dados desatualizados");
    expect(signal.actionAmount).toBe(0);
  });

  it("suspende o sinal quando o custo da posição depende de uma ordem ambígua", () => {
    const signal = getStrategySignal(base, DEFAULT_STRATEGY_SETTINGS, 90, 80, false);

    expect(signal.kind).toBe("unavailable");
    expect(signal.label).toBe("Ordem ambígua");
    expect(signal.actionAmount).toBe(0);
  });
});
