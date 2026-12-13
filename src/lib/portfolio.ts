import type {
  Asset,
  CryptoData,
  FiiData,
  PortfolioData,
  PortfolioModel,
  Position,
  ProcessedTransaction,
  StrategySettings,
  StrategySignal,
  Transaction,
} from "../types";
import { DEFAULT_STRATEGY_SETTINGS, floorStrategyMoney, getAssetStrategySettings, getStrategyLevelValues, getStrategyPriceRange } from "./settings";

const EPSILON = 0.0000001;

interface TickerState {
  quantity: number;
  cost: number;
  realized: number;
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function compareExplicitTransactionOrder(a: Transaction, b: Transaction) {
  if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
  if (
    a.sourceOrder !== undefined
    && b.sourceOrder !== undefined
    && a.sourceOrder !== b.sourceOrder
  ) {
    return a.sourceOrder - b.sourceOrder;
  }
  return null;
}

export function getAnnualRealizedProfit(transactions: ProcessedTransaction[], invested: number) {
  const totals = new Map<string, { value: number; complete: boolean }>();

  for (const transaction of transactions) {
    const year = transaction.date.slice(0, 4);
    if (!/^\d{4}$/.test(year)) continue;
    const total = totals.get(year) ?? { value: 0, complete: true };
    if (transaction.type === "sell") {
      total.value += transaction.realizedProfit ?? 0;
      total.complete &&= transaction.realizedProfit !== null;
    }
    totals.set(year, total);
  }

  return [...totals.entries()]
    .sort(([yearA], [yearB]) => yearA.localeCompare(yearB))
    .map(([year, { value, complete }]) => ({
      year,
      value,
      shareOfInvestment: complete && invested > 0 ? value / invested : null,
    }));
}

export function calculatePortfolio(data: PortfolioData | FiiData | CryptoData): PortfolioModel {
  const states = new Map<string, TickerState>();
  const warnings = [...data.integrity.warnings];
  const transactions = [...data.purchases, ...data.sales].sort((a, b) => {
    const dateOrder = a.date.localeCompare(b.date);
    if (dateOrder !== 0) return dateOrder;
    const explicitOrder = compareExplicitTransactionOrder(a, b);
    if (explicitOrder !== null) return explicitOrder;
    if (a.type !== b.type) return a.type === "buy" ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
  const processedTransactions: ProcessedTransaction[] = [];

  for (const transaction of transactions) {
    const state = states.get(transaction.ticker) ?? { quantity: 0, cost: 0, realized: 0 };

    if (transaction.type === "buy") {
      state.quantity += transaction.quantity;
      state.cost += transaction.total;
      states.set(transaction.ticker, state);
      processedTransactions.push({
        ...transaction,
        costBasis: transaction.total,
        realizedProfit: null,
      });
      continue;
    }

    const matchedQuantity = Math.min(state.quantity, transaction.quantity);
    if (matchedQuantity + EPSILON < transaction.quantity) {
      warnings.push(
        `Venda de ${transaction.ticker} em ${transaction.date} excede a posição disponível.`,
      );
    }
    if (matchedQuantity <= EPSILON || state.quantity <= EPSILON) {
      states.set(transaction.ticker, state);
      processedTransactions.push({ ...transaction, costBasis: null, realizedProfit: null });
      continue;
    }

    const averageCost = state.cost / state.quantity;
    const disposedCost = averageCost * matchedQuantity;
    const matchedRevenue = transaction.total * (matchedQuantity / transaction.quantity);
    state.realized += matchedRevenue - disposedCost;
    processedTransactions.push({
      ...transaction,
      costBasis: disposedCost,
      realizedProfit: matchedRevenue - disposedCost,
    });
    state.quantity -= matchedQuantity;
    state.cost -= disposedCost;

    if (state.quantity <= EPSILON) {
      state.quantity = 0;
      state.cost = 0;
    }
    states.set(transaction.ticker, state);
  }

  const assetByTicker = new Map(data.assets.map((asset) => [asset.ticker, asset]));
  const provisionalPositions: Position[] = [];
  const missingQuoteTickers: string[] = [];

  for (const [symbol, state] of states) {
    if (state.quantity <= EPSILON) continue;
    const asset = assetByTicker.get(symbol);
    const quoteAvailable = Boolean(asset && asset.currentPrice > 0);
    if (!quoteAvailable) {
      missingQuoteTickers.push(symbol);
      warnings.push(`Cotação não encontrada para a posição ${symbol}.`);
    }
    const currentPrice = quoteAvailable ? asset!.currentPrice : 0;
    const marketValue = quoteAvailable ? state.quantity * currentPrice : 0;
    const unrealized = quoteAvailable ? marketValue - state.cost : 0;

    provisionalPositions.push({
      ticker: symbol,
      name: asset?.name ?? symbol,
      sector: asset?.sector ?? "Não informado",
      exchange: asset?.exchange ?? "Não informada",
      quantity: state.quantity,
      averageCost: state.cost / state.quantity,
      costBasis: state.cost,
      currentPrice,
      ...(asset?.alpacaAt && { alpacaAt: asset.alpacaAt }),
      ...(asset?.lastClose && { lastClose: asset.lastClose }),
      quoteAvailable,
      accountingReliable: true,
      marketValue,
      unrealized,
      unrealizedPercent: state.cost > EPSILON ? unrealized / state.cost : 0,
      realized: state.realized,
      allocation: 0,
      annual: asset?.annual ?? null,
    });
  }

  const marketValue = provisionalPositions.reduce((sum, position) => sum + position.marketValue, 0);
  const positions = provisionalPositions
    .map((position) => ({
      ...position,
      allocation: marketValue > EPSILON ? position.marketValue / marketValue : 0,
    }))
    .sort((a, b) => b.marketValue - a.marketValue);
  const openCost = positions.reduce((sum, position) => sum + position.costBasis, 0);
  const unrealizedProfit = positions.reduce((sum, position) => sum + position.unrealized, 0);
  const realizedProfit = [...states.values()].reduce((sum, state) => sum + state.realized, 0);
  const historicalPurchases = data.purchases.reduce((sum, item) => sum + item.total, 0);
  const historicalSales = data.sales.reduce((sum, item) => sum + item.total, 0);
  const staleAnnualTickers = data.assets
    .filter((asset) => asset.annual?.isFallback)
    .map((asset) => asset.ticker);
  const staleAnnualAsOf = data.assets
    .flatMap((asset) => asset.annual?.isFallback && asset.annual.asOf ? [asset.annual.asOf] : [])
    .sort()[0] ?? null;

  return {
    positions,
    transactions: [...processedTransactions].reverse(),
    metrics: {
      historicalPurchases,
      historicalSales,
      openCost,
      marketValue,
      realizedProfit,
      unrealizedProfit,
      totalProfit: realizedProfit + unrealizedProfit,
      openReturn: openCost > EPSILON ? unrealizedProfit / openCost : 0,
      totalReturnOnPurchases:
        historicalPurchases > EPSILON ? (realizedProfit + unrealizedProfit) / historicalPurchases : 0,
      openPositions: positions.length,
      assetCount: data.assets.length,
    },
    health: {
      valuation: missingQuoteTickers.length > 0 ? "partial" : "complete",
      accounting: "complete",
      ambiguousTransactionKeys: [],
      ambiguousTransactionTickers: [],
      missingQuoteTickers: [...new Set(missingQuoteTickers)].sort(),
      staleAnnualTickers: [...new Set(staleAnnualTickers)].sort(),
      staleAnnualAsOf,
    },
    warnings: [...new Set(warnings)],
  };
}

export function getStrategySignal(
  asset: Asset,
  settings: StrategySettings = DEFAULT_STRATEGY_SETTINGS,
  positionValue = 0,
  positionCost = positionValue,
  accountingReliable = true,
): StrategySignal {
  settings = getAssetStrategySettings(settings, asset.ticker);
  const annual = asset.annual;
  const remainingToMaximum = Math.max(0, settings.maximumPositionValue - positionCost);
  if (!accountingReliable) {
    return {
      kind: "unavailable",
      label: "Ordem ambígua",
      description: "Existe compra e venda no mesmo dia sem horário ou sequência confiável; o sinal fica suspenso até a ordem ser informada.",
      strength: 0,
      distanceToAverage: null,
      distanceToHigh: null,
      aboveLowPercent: null,
      percentOfHigh: null,
      positionValue,
      positionCost,
      targetPositionValue: null,
      actionAmount: 0,
      remainingToTarget: 0,
      remainingToMaximum,
      actionPercent: null,
    };
  }
  if (annual?.isFallback) {
    return {
      kind: "unavailable",
      label: "Dados desatualizados",
      description: "As estatísticas anuais foram reaproveitadas de uma atualização anterior; o sinal fica suspenso até a próxima leitura válida.",
      strength: 0,
      distanceToAverage: null,
      distanceToHigh: null,
      aboveLowPercent: null,
      percentOfHigh: null,
      positionValue,
      positionCost,
      targetPositionValue: null,
      actionAmount: 0,
      remainingToTarget: 0,
      remainingToMaximum,
      actionPercent: null,
    };
  }
  const levelValues = getStrategyLevelValues(settings);
  const priceRange = getStrategyPriceRange(asset, levelValues);
  if (!annual || !priceRange) {
    const quoteAvailable = Number.isFinite(asset.currentPrice) && asset.currentPrice > 0;
    return {
      kind: "unavailable",
      label: quoteAvailable ? "Dados insuficientes" : "Cotação indisponível",
      description: quoteAvailable ? "Não há histórico anual válido para calcular o sinal." : "Não há cotação atual válida para calcular o sinal.",
      strength: 0,
      distanceToAverage: null,
      distanceToHigh: null,
      aboveLowPercent: null,
      percentOfHigh: null,
      positionValue,
      positionCost,
      targetPositionValue: null,
      actionAmount: 0,
      remainingToTarget: 0,
      remainingToMaximum,
      actionPercent: null,
    };
  }

  const price = asset.currentPrice;
  const distanceToAverage = (price - annual.average) / annual.average;
  const distanceToHigh = (price - annual.max) / annual.max;
  const { aboveLowPercent, percentOfHigh, sellLevel, buyLevel } = priceRange;
  const base = {
    distanceToAverage,
    distanceToHigh,
    aboveLowPercent,
    percentOfHigh,
    positionValue,
    positionCost,
    targetPositionValue: null,
    remainingToTarget: 0,
    remainingToMaximum,
  };

  if (sellLevel) {
    const { exit, targetPositionValue, sharePercent } = sellLevel;
    const breakout = exit === 3;
    const actionAmount = floorStrategyMoney(
      positionValue - targetPositionValue,
      Math.max(positionValue, targetPositionValue),
    );
    const canSell = actionAmount >= 0.01 && actionAmount + EPSILON >= settings.minimumSaleAmount;
    const saleStart = levelValues.sellLevels[0].startPercent;
    return {
      kind: breakout ? "breakout" : "sell",
      label: `Saída ${exit} de 3`,
      description: canSell
        ? `Venda do excedente para deixar ${formatStrategyMoney(targetPositionValue)} na posição.`
        : positionValue <= targetPositionValue + EPSILON
          ? "O valor atual da posição não supera o saldo alvo desta faixa."
          : actionAmount < 0.01
            ? "O excedente é inferior a um centavo."
            : "O excedente disponível não atinge a venda mínima.",
      strength: breakout ? 0.75 + clamp(distanceToHigh / 0.1) * 0.25 : 0.45 + clamp((percentOfHigh - saleStart) / (100 - saleStart)) * 0.25,
      ...base,
      targetPositionValue,
      actionAmount: canSell ? actionAmount : 0,
      actionPercent: sharePercent,
    };
  }

  const buySignal = (targetPositionValue: number, label: string, description: string, strength: number): StrategySignal => {
    const remainingToTarget = Math.max(0, targetPositionValue - positionCost);
    const actionAmount = floorStrategyMoney(
      Math.min(remainingToTarget, remainingToMaximum),
      Math.max(targetPositionValue, settings.maximumPositionValue, positionCost),
    );
    const canBuy = actionAmount >= 0.01;
    return {
      kind: canBuy ? "buy" : "neutral",
      label: canBuy ? label : "Nível completo",
      description: canBuy
        ? `${description} Objetivo acumulado: ${formatStrategyMoney(targetPositionValue)}.`
        : remainingToTarget > EPSILON
          ? "O valor restante para completar este nível é inferior a um centavo."
          : `O valor comprado já atingiu o objetivo de ${formatStrategyMoney(targetPositionValue)} deste nível.`,
      strength,
      ...base,
      targetPositionValue,
      remainingToTarget,
      actionAmount: canBuy ? actionAmount : 0,
      actionPercent: null,
    };
  };

  if (buyLevel) {
    const { entry, lowerPercent, upperPercent, targetPositionValue } = buyLevel;
    const description = lowerPercent === null ? "Cotação abaixo da mínima anual."
      : lowerPercent === 0 ? `Cotação entre a mínima anual e ${upperPercent}% acima dela.`
        : `Cotação mais de ${lowerPercent}% e até ${upperPercent}% acima da mínima anual.`;
    return buySignal(targetPositionValue, `Entrada ${entry} de 5`, description, 0.4 + entry * 0.12);
  }

  return {
    kind: "neutral",
    label: "Faixa neutra",
    description: "Cotação fora das faixas configuradas para compra e venda.",
    strength: 0.2,
    ...base,
    actionAmount: 0,
    actionPercent: null,
  };
}

function formatStrategyMoney(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" }).format(value);
}

export function getTransactionsByTicker(transactions: Transaction[], ticker: string) {
  return ticker ? transactions.filter((transaction) => transaction.ticker === ticker) : transactions;
}
