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

  it("completa o alvo de US$ 75 entre 20% e 35% do intervalo anual", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 14 });
    expect(signal.kind).toBe("buy");
    expect(signal.targetPositionValue).toBe(75);
    expect(signal.actionAmount).toBe(75);
  });

  it("recalcula as compras somente para a ação com peso personalizado", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: 200 } };
    const signal = getStrategySignal({ ...base, currentPrice: 14 }, settings, 70, 65);
    expect(signal).toMatchObject({ kind: "buy", targetPositionValue: 150, actionAmount: 85, remainingToMaximum: 165 });
    expect(getStrategySignal({ ...base, ticker: "BBB", currentPrice: 14 }, settings, 70, 65)).toMatchObject({ targetPositionValue: 75, actionAmount: 10 });
    expect(getStrategySignal({ ...base, currentPrice: 7 }, settings, 220, 225)).toMatchObject({ targetPositionValue: 230, actionAmount: 5 });
    expect(getStrategySignal({ ...base, currentPrice: 7 }, settings, 220, 230).actionAmount).toBe(0);
  });

  it("reduz alvos e limites sem sugerir novas compras acima do teto personalizado", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: 50 } };
    expect(getStrategySignal({ ...base, currentPrice: 11 }, settings, 40, 40)).toMatchObject({ targetPositionValue: 50, actionAmount: 10 });
    expect(getStrategySignal({ ...base, currentPrice: 7 }, settings, 70, 65)).toMatchObject({ kind: "neutral", targetPositionValue: 57.5, actionAmount: 0 });
  });

  it("dimensiona as duas vendas e preserva piso e venda mínima personalizados", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: 200 } };
    expect(getStrategySignal({ ...base, currentPrice: 29 }, settings, 230).actionAmount).toBe(80);
    expect(getStrategySignal({ ...base, currentPrice: 31 }, settings, 150).actionAmount).toBe(20);
    expect(getStrategySignal({ ...base, currentPrice: 29 }, settings, 145).actionAmount).toBe(0);
    expect(getStrategySignal({ ...base, currentPrice: 29 }, settings, 155).actionAmount).toBe(0);
    expect(getStrategySignal({ ...base, currentPrice: 29 }, settings, 175).actionAmount).toBe(25);
    expect(getStrategySignal({ ...base, currentPrice: 31 }, settings, 300).actionAmount).toBe(170);
    const smaller = { ...settings, positionSizeByTicker: { AAA: 50 } };
    expect(getStrategySignal({ ...base, currentPrice: 29 }, smaller, 57.5).actionAmount).toBe(20);
    expect(getStrategySignal({ ...base, currentPrice: 31 }, smaller, 37.5).actionAmount).toBe(5);
  });

  it("completa o alvo de US$ 100 entre 10% e 20% do intervalo anual", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 11 });
    expect(signal.kind).toBe("buy");
    expect(signal.targetPositionValue).toBe(100);
    expect(signal.actionAmount).toBe(100);
  });

  it("completa o alvo máximo de US$ 115 quando rompe a mínima", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 7 });
    expect(signal.kind).toBe("buy");
    expect(signal.targetPositionValue).toBe(115);
    expect(signal.actionAmount).toBe(115);
    expect(signal.remainingToTarget).toBe(115);
    expect(signal.remainingToMaximum).toBe(115);
  });

  it("subtrai o valor comprado do alvo acumulado do nível", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 11 }, DEFAULT_STRATEGY_SETTINGS, 41.52, 40.37);
    expect(signal.kind).toBe("buy");
    expect(signal.targetPositionValue).toBe(100);
    expect(signal.positionCost).toBeCloseTo(40.37);
    expect(signal.actionAmount).toBeCloseTo(59.63);
    expect(signal.remainingToTarget).toBeCloseTo(59.63);
  });

  it("não recomenda nova compra quando o valor comprado já atingiu o alvo do nível", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 11 }, DEFAULT_STRATEGY_SETTINGS, 82.17, 100);
    expect(signal.kind).toBe("neutral");
    expect(signal.targetPositionValue).toBe(100);
    expect(signal.actionAmount).toBe(0);
    expect(signal.remainingToTarget).toBe(0);
  });

  it("compra somente o valor exato que falta para o alvo máximo", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 7 }, DEFAULT_STRATEGY_SETTINGS, 97.17, 111.22);
    expect(signal.kind).toBe("buy");
    expect(signal.actionAmount).toBeCloseTo(3.78);
    expect(signal.remainingToTarget).toBeCloseTo(3.78);
    expect(signal.remainingToMaximum).toBeCloseTo(3.78);
  });

  it("libera novos aportes com as quedas e encerra as compras ao atingir US$ 115", () => {
    let positionCost = 65;
    for (const { price, amount, target } of [
      { price: 14, amount: 10, target: 75 },
      { price: 11, amount: 25, target: 100 },
      { price: 7, amount: 15, target: 115 },
    ]) {
      const signal = getStrategySignal({ ...base, currentPrice: price }, DEFAULT_STRATEGY_SETTINGS, 50, positionCost);
      expect(signal.kind).toBe("buy");
      expect(signal.actionAmount).toBe(amount);
      expect(signal.targetPositionValue).toBe(target);
      positionCost += signal.actionAmount;
    }

    const completed = getStrategySignal({ ...base, currentPrice: 6 }, DEFAULT_STRATEGY_SETTINGS, 40, positionCost);
    expect(completed.kind).toBe("neutral");
    expect(completed.label).toBe("Nível completo");
    expect(completed.actionAmount).toBe(0);
  });

  it("completa diretamente o alvo abaixo da mínima quando as faixas anteriores foram puladas", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 7 }, DEFAULT_STRATEGY_SETTINGS, 50, 65);
    expect(signal.kind).toBe("buy");
    expect(signal.actionAmount).toBe(50);
    expect(signal.targetPositionValue).toBe(115);
  });

  it("não acrescenta compras na recuperação após completar uma faixa mais baixa", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 14 }, DEFAULT_STRATEGY_SETTINGS, 110, 100);
    expect(signal.kind).toBe("neutral");
    expect(signal.targetPositionValue).toBe(75);
    expect(signal.actionAmount).toBe(0);
  });

  it("indica a primeira venda de 80% da faixa negociável", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 115);
    expect(signal.kind).toBe("sell");
    expect(signal.actionAmount).toBe(40);
    expect(signal.actionPercent).toBe(80);
  });

  it("indica a parcela final de US$ 10 no rompimento", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, 75);
    expect(signal.kind).toBe("breakout");
    expect(signal.actionAmount).toBe(10);
    expect(signal.actionPercent).toBe(20);
  });

  it("aguarda após concluir a venda atual sem antecipar a parcela de rompimento", () => {
    const initial = getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 115);
    const remainingValue = 115 - initial.actionAmount;
    const completed = getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, remainingValue);
    expect(completed).toMatchObject({ kind: "sell", targetPositionValue: 75, actionAmount: 0 });

    const breakout = getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, remainingValue);
    expect(breakout).toMatchObject({ kind: "breakout", targetPositionValue: 65, actionAmount: 10 });
    expect(getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, remainingValue - breakout.actionAmount).actionAmount).toBe(0);
  });

  it("desconta vendas parciais e exige a venda mínima apenas sobre o que ainda falta", () => {
    expect(getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 95).actionAmount).toBe(20);
    expect(getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 85).actionAmount).toBe(10);
    expect(getStrategySignal({ ...base, currentPrice: 29 }, DEFAULT_STRATEGY_SETTINGS, 84).actionAmount).toBe(0);
    expect(getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, 74).actionAmount).toBe(0);
    expect(getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, 65).actionAmount).toBe(0);
  });

  it("completa o alvo de venda do rompimento quando a faixa anterior foi pulada", () => {
    const signal = getStrategySignal({ ...base, currentPrice: 31 }, DEFAULT_STRATEGY_SETTINGS, 115);
    expect(signal).toMatchObject({ kind: "breakout", targetPositionValue: 65, actionAmount: 50 });
  });

  it("respeita os percentuais de venda salvos e limita os saldos alvo ao piso", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, initialSellPercent: 60, breakoutSellPercent: 25 };
    expect(getStrategySignal({ ...base, currentPrice: 29 }, settings, 115)).toMatchObject({ targetPositionValue: 85, actionAmount: 30 });
    expect(getStrategySignal({ ...base, currentPrice: 31 }, settings, 85)).toMatchObject({ targetPositionValue: 72.5, actionAmount: 12.5 });
    expect(getStrategySignal({ ...base, currentPrice: 31 }, settings, 72.5).actionAmount).toBe(0);
    expect(getStrategySignal({ ...base, currentPrice: 31 }, { ...settings, breakoutSellPercent: 80 }, 115)).toMatchObject({ targetPositionValue: 65, actionAmount: 50 });
  });

  it.each([
    { price: 28.49, kind: "neutral", amount: 0 },
    { price: 28.5, kind: "sell", amount: 40 },
    { price: 30, kind: "sell", amount: 40 },
    { price: 30.01, kind: "breakout", amount: 50 },
  ])("mostra somente a operação da faixa da cotação $price", ({ price, kind, amount }) => {
    expect(getStrategySignal({ ...base, currentPrice: price }, DEFAULT_STRATEGY_SETTINGS, 115)).toMatchObject({ kind, actionAmount: amount });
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
