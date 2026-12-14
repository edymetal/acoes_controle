import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { calculatePortfolio } from "../lib/portfolio";
import { DEFAULT_STRATEGY_SETTINGS, getStrategyLevelValues, getStrategyPriceRange } from "../lib/settings";
import { formatCurrency, formatDate } from "../lib/format";
import type { Asset, PortfolioData, StrategySettings } from "../types";
import { matchesStrategyFilter, Strategy } from "./Strategy";
import { Dashboard } from "./Dashboard";
import { Portfolio } from "./Portfolio";
import { StockAssetModal } from "../components/StockAssetModal";
import { BuyLevelsTable } from "../components/BuyLevelsTable";
import { SellLevelsTable } from "../components/SellLevelsTable";
import { Settings } from "./Settings";
import * as portfolio from "../lib/portfolio";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setPendingOnly(enabled: boolean) {
  vi.stubGlobal("localStorage", { getItem: (key: string) => key === "controle-acoes:strategy-hide-completed-buys" ? String(enabled) : null });
}

function makeStrategyData(currentPrice = 130, positionValue = 50, positionCost = 65, annual: Asset["annual"] = { min: 100, average: 150, max: 200, observations: 250, currency: "USD" }): PortfolioData {
  const quantity = positionValue / currentPrice;
  return {
    schemaVersion: 1,
    generatedAt: "2026-11-02T12:00:00.000Z",
    source: { spreadsheetId: "test", ranges: {}, currentQuotes: "test", annualHistory: "test" },
    purchases: [{ id: "buy", type: "buy", ticker: "AAA", date: "2026-01-01", quantity, unitPrice: positionCost / quantity, total: positionCost }],
    sales: [],
    assets: [{ ticker: "AAA", name: "A", sector: "Tech", exchange: "NYSE", currentPrice, annual }],
    integrity: { purchaseRows: 1, saleRows: 0, assetRows: 1, annualRows: annual ? 1 : 0, warnings: [] },
  };
}

function renderStrategy(currentPrice: number, positionValue: number, positionCost = positionValue, annual: Asset["annual"] = { min: 100, average: 150, max: 200, observations: 250, currency: "USD" }, settings: StrategySettings = DEFAULT_STRATEGY_SETTINGS, accountingReliable = true) {
  const data = makeStrategyData(currentPrice, positionValue, positionCost, annual);
  const model = calculatePortfolio(data);
  if (!accountingReliable) model.health.ambiguousTransactionTickers = ["AAA"];
  return renderToStaticMarkup(<Strategy data={data} model={model} settings={settings} />);
}

describe("Strategy", () => {
  it("ordena pela distância percentual absoluta da referência, inclusive em espera e rompimento", () => {
    setPendingOnly(false);
    const data = makeStrategyData(105);
    for (const [ticker, price] of [["BBB", 206], ["CCC", 99], ["DDD", 196], ["EEE", 101], ["FFF", 200]] as const) {
      const item = makeStrategyData(price);
      data.assets.push({ ...item.assets[0], ticker });
      data.purchases.push({ ...item.purchases[0], id: ticker, ticker });
    }
    const html = renderToStaticMarkup(<Strategy data={data} model={calculatePortfolio(data)} settings={DEFAULT_STRATEGY_SETTINGS} />);
    const tickers = Array.from(html.matchAll(/Abrir gráfico e movimentações de ([A-Z]+)/g), match => match[1]);
    expect(tickers).toEqual(["FFF", "CCC", "EEE", "DDD", "BBB", "AAA"]);
  });

  it.each([
    { price: 130, cost: 65, amount: 10 },
    { price: 120, cost: 75, amount: 10 },
    { price: 110, cost: 85, amount: 10 },
    { price: 105, cost: 95, amount: 10 },
    { price: 99, cost: 105, amount: 10 },
    { price: 105, cost: 100, amount: 5 },
    { price: 130, cost: 74.99, amount: 0.01 },
    { price: 130, cost: 68.04, amount: 6.96 },
    { price: 130, cost: 74.99000000000001, amount: 0.01 },
    { price: 99, cost: 111.2222, amount: 3.77 },
  ])("exibe compra pendente de $amount para cotação $price e custo $cost", ({ price, cost, amount }) => {
    const html = renderStrategy(price, 50, cost);
    const action = html.match(/<div class="strategy-action [^"]*">(.*?)<\/div>/)?.[1];
    expect(action).toContain("COMPRAR AGORA");
    expect(action).toContain(`<b>${formatCurrency(amount)}</b>`);
    expect(action?.match(/<b>/g)).toHaveLength(1);
    expect(html).toContain(`Total agora ${formatCurrency(amount)}`);
  });

  it("mostra uma parcela completa com peso de 50%", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: 50 } };
    const html = renderStrategy(130, 30, 32.5, undefined, settings);
    expect(html).toContain("COMPRAR AGORA");
    expect(html).toContain(`Total agora ${formatCurrency(5)}`);
  });

  it("usa a mesma entrada no radar e no Dashboard quando a cotação coincide com o limite decimal", () => {
    const annual = { min: 50.03, average: 80, max: 123.76, observations: 250, currency: "USD" };
    const data = makeStrategyData(65.039, 50, 65, annual);
    const model = calculatePortfolio(data);
    const radar = renderToStaticMarkup(<Strategy data={data} model={model} settings={DEFAULT_STRATEGY_SETTINGS} />);
    const dashboard = renderToStaticMarkup(<Dashboard data={data} model={model} settings={DEFAULT_STRATEGY_SETTINGS} onNavigate={() => {}} />);
    expect(radar).toContain("Entrada 1 de 5");
    expect(radar).toContain(`Total agora ${formatCurrency(10)}`);
    expect(dashboard).toContain("1 sinal de compra");
    expect(dashboard).toContain(`Comprar ${formatCurrency(10)}`);
    expect(renderStrategy(65.039, 50, 75, annual)).toContain("AGUARDAR");
    expect(renderStrategy(65.039, 50, 65, { ...annual, isFallback: true })).toContain("INDISPONÍVEL");
  });

  it("mostra as frações de centavo dos gatilhos de compra sem arredondar a faixa para centavos", () => {
    const annual = { min: 50.03, average: 80, max: 123.76, observations: 250, currency: "USD" };
    const radar = renderStrategy(65.03, 50, 65, annual);
    expect(radar).toContain(`Valores do grupo: ${formatCurrency(60.036, false, "USD", 4)}–${formatCurrency(65.039, false, "USD", 4)}`);
  });

  it.each([
    { price: 180, value: 115, amount: 10, exit: 1, target: 105 },
    { price: 190, value: 105, amount: 20, exit: 2, target: 85 },
    { price: 200, value: 95, amount: 10, exit: 2, target: 85 },
    { price: 205, value: 85, amount: 20, exit: 3, target: 65 },
  ])("exibe venda pendente de $amount e saldo alvo $target na saída $exit", ({ price, value, amount, exit, target }) => {
    const html = renderStrategy(price, value);
    expect(html).toContain("VENDER AGORA");
    expect(html).toContain(`Total agora ${formatCurrency(amount)}`);
    expect(html).toContain(`Saída ${exit} de 3`);
    expect(html).toContain(`Saldo alvo ${formatCurrency(target)}`);
    if (exit === 1) expect(html).toContain(`Valores do grupo: ${formatCurrency(180)}–${formatCurrency(190)}`);
  });

  it("exibe uma venda de US$ 5 quando o peso da ação também reduz a venda mínima", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, positionSizeByTicker: { AAA: 50 } };
    const html = renderStrategy(180, 57.5, 65, undefined, settings);
    expect(html).toContain("VENDER AGORA");
    expect(html).toContain(`Total agora ${formatCurrency(5)}`);
    expect(html).toContain(`Saldo alvo ${formatCurrency(52.5)}`);
  });

  it("filtra pela faixa de preço mesmo quando a operação está suspensa", () => {
    const levels = getStrategyLevelValues(DEFAULT_STRATEGY_SETTINGS);
    const filtered = (filter: "all" | "buy" | "sell" | "breakout") => [130, 150, 180, 190, 200, 205].filter((price) => {
      const { assets } = makeStrategyData(price);
      assets[0].annual!.isFallback = true;
      return matchesStrategyFilter(filter, getStrategyPriceRange(assets[0], levels)!);
    });
    expect(filtered("all")).toEqual([130, 180, 190, 200, 205]);
    expect(filtered("buy")).toEqual([130]);
    expect(filtered("sell")).toEqual([180, 190, 200, 205]);
    expect(filtered("breakout")).toEqual([205]);
  });

  it("o Dashboard destaca a venda mínima e não conta só por estar na faixa", () => {
    const data = makeStrategyData(180, 115);
    data.assets.push({ ...data.assets[0], ticker: "BBB" });
    data.purchases.push({ ...data.purchases[0], id: "buy-bbb", ticker: "BBB", quantity: 105 / 180 });
    const html = renderToStaticMarkup(<Dashboard data={data} model={calculatePortfolio(data)} settings={DEFAULT_STRATEGY_SETTINGS} onNavigate={() => {}} />);
    expect(html).toContain("1 venda pendente");
    expect(html).toContain("Saída 1 de 3");
    expect(html).toContain(`Vender ${formatCurrency(10)}`);
  });

  it("usa a máxima no radar e no Dashboard e informa a prioridade em faixas sobrepostas", () => {
    const annual = { min: 80, average: 90, max: 100, observations: 250, currency: "USD" };
    const data = makeStrategyData(92, 125, 140, annual);
    const model = calculatePortfolio(data);
    const radar = renderToStaticMarkup(<Strategy data={data} model={model} settings={DEFAULT_STRATEGY_SETTINGS} />);
    const dashboard = renderToStaticMarkup(<Dashboard data={data} model={model} settings={DEFAULT_STRATEGY_SETTINGS} onNavigate={() => {}} />);
    expect(radar).toContain("VENDER AGORA");
    expect(radar).toContain("92,00%");
    expect(radar).toContain("15,00% acima da mínima");
    expect(radar).toContain("A venda tem prioridade");
    expect(dashboard).toContain("1 venda pendente");
    expect(dashboard).toContain(`Vender ${formatCurrency(20)}`);
  });

  it("mostra a segunda saída a 97,73% da máxima sem venda abaixo do saldo alvo", () => {
    const annual = { min: 138.04, average: 150, max: 177.08, observations: 250, currency: "USD" };
    const html = renderStrategy(173.06, 70, 50, annual);
    expect(html).toContain("Da máxima anual");
    expect(html).toContain("97,73%");
    expect(html).toContain("25,37% acima da mínima");
    expect(html).toContain("Saída 2 de 3");
    expect(html).toContain(`Valores do grupo: ${formatCurrency(168.226, false, "USD", 4)}–${formatCurrency(177.08)}`);
    expect(html).toContain("AGUARDAR");
    expect(html).not.toContain("VENDER AGORA");
  });

  it("indica a distância da mínima nas compras, inclusive quando a cotação cai abaixo dela", () => {
    const annual = { min: 80, average: 100, max: 150, observations: 250, currency: "USD" };
    expect(renderStrategy(88, 65, 65, annual)).toContain("<small>Acima da mínima</small><strong>10,00%</strong>");
    expect(renderStrategy(80, 65, 65, annual)).toContain("<small>Na mínima</small><strong>0,00%</strong>");
    expect(renderStrategy(76, 65, 65, annual)).toContain("<small>Abaixo da mínima</small><strong>5,00%</strong>");
  });

  it.each([
    { price: 130, value: 50, cost: 75 },
    { price: 130, value: 50, cost: 74.991 },
    { price: 150, value: 65, cost: 65 },
    { price: 99, value: 50, cost: 115 },
    { price: 195, value: 85, cost: 85 },
    { price: 180, value: 114.99, cost: 115 },
    { price: 205, value: 65, cost: 65 },
    { price: 205, value: 74.99, cost: 74.99 },
  ])("oculta operações sem excedente executável: $price / $value", ({ price, value, cost }) => {
    setPendingOnly(true);
    const html = renderStrategy(price, value, cost);
    expect(html).not.toContain('class="strategy-card ');
    expect(html).toContain("Nenhuma operação pendente");
    expect(html).not.toContain("COMPRAR AGORA");
    expect(html).not.toContain("VENDER AGORA");
  });

  it("oculta histórico ausente ou de contingência e posições encerradas", () => {
    setPendingOnly(true);
    expect(renderStrategy(130, 65, 65, null)).not.toContain('class="strategy-card ');
    expect(renderStrategy(130, 65, 65, { min: 100, average: 150, max: 200, observations: 250, currency: "USD", isFallback: true })).not.toContain('class="strategy-card ');
    expect(renderStrategy(130, 0, 0)).not.toContain('class="strategy-card ');
  });
});

describe("visibilidade das faixas de compra e venda", () => {
  it("mostra todas as faixas por padrão e respeita a preferência salva de exibir só sugestões", () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    expect(renderStrategy(130, 50, 75)).toContain("AGUARDAR");
    expect(renderStrategy(195, 70, 50)).toContain("AGUARDAR");
    setPendingOnly(true);
    const html = renderStrategy(130, 50, 75);
    expect(html).toMatch(/role="switch"[^>]*checked=""/);
    expect(html).toContain("Somente com sugestão");
    expect(html).not.toContain('class="strategy-card ');
    expect(renderStrategy(195, 70, 50)).not.toContain('class="strategy-card ');
    expect(renderStrategy(195, 95, 50)).toContain("VENDER AGORA");
    expect(renderStrategy(130, 50, 65)).toContain("COMPRAR AGORA");
  });

  it.each([
    [180, 105, 1, "não supera o saldo alvo"],
    [196, 70, 2, "não supera o saldo alvo"],
    [200, 85.005, 2, "inferior a um centavo"],
    [205, 74.99, 3, "não atinge a venda mínima"],
  ] as const)("mostra a faixa de venda sem somar uma sugestão para preço %s e posição %s", (price, value, exit, reason) => {
    setPendingOnly(false);
    const html = renderStrategy(price, value);
    expect(html).toContain(`Saída ${exit} de 3`);
    expect(html).toContain("AGUARDAR");
    expect(html).toContain(reason);
    expect(html).not.toContain("VENDER AGORA");
    expect(html.match(/Total agora US\$\u00a00,00/g)).toHaveLength(2);
    expect(html.match(/class="metric-card__value"><strong>0<\/strong>/g)).toHaveLength(3);
  });

  it("mantém o saldo alvo ajustado pelo peso e prioriza a faixa de venda na sobreposição", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, buyZoneUpperPercent: 95, positionSizeByTicker: { AAA: 200 } };
    const html = renderStrategy(195, 120, 65, undefined, settings);
    expect(html).toContain("Saída 2 de 3");
    expect(html).toContain(`Saldo alvo ${formatCurrency(170)}`);
    expect(html).toContain("AGUARDAR");
    expect(html).not.toContain("COMPRAR AGORA");
  });

  it.each([[130, 75], [120, 85], [110, 95], [105, 105], [100, 105], [99, 115], [110, 115]])("exibe alvo completo sem sugerir compra: preço %s, custo %s", (price, cost) => {
    setPendingOnly(false);
    const html = renderStrategy(price, 50, cost);
    expect(html).not.toMatch(/role="switch"[^>]*checked=""/);
    expect(html).toContain('class="strategy-card strategy-card--neutral"');
    expect(html).toContain("Nível completo");
    expect(html).toContain("AGUARDAR");
    expect(html).not.toContain("COMPRAR AGORA");
    expect(html.match(/Total agora US\$\u00a00,00/g)).toHaveLength(2);
  });

  it("preserva compras pendentes e seus totais com o filtro desativado", () => {
    setPendingOnly(false);
    const html = renderStrategy(130, 50, 65);
    expect(html).toContain("COMPRAR AGORA");
    expect(html).toContain(`Total agora ${formatCurrency(10)}`);
  });

  it("mantém fora da lista ativos neutros, sem faixa válida ou encerrados", () => {
    setPendingOnly(false);
    for (const html of [renderStrategy(150, 65, 65), renderStrategy(130, 0, 0), renderStrategy(130, 65, 65, null), renderStrategy(195, 0, 0), renderStrategy(205, 65, 65, null)]) {
      expect(html).not.toContain('class="strategy-card ');
    }
  });

  it("mostra as duas faixas se não puder ler a preferência", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("denied"); } });
    expect(renderStrategy(130, 50, 75)).toContain("AGUARDAR");
    expect(renderStrategy(195, 70, 50)).toContain("AGUARDAR");
  });

  it.each([[130, 65], [120, 85], [110, 115], [105, 105], [100, 105], [99, 115], [180, 115], [190, 115], [205, 115]])("exibe a faixa para consulta mesmo com histórico desatualizado: preço %s, custo %s", (price, cost) => {
    setPendingOnly(false);
    const annual = { min: 100, average: 150, max: 200, observations: 250, currency: "USD", isFallback: true, asOf: "2026-11-01T12:00:00.000Z" };
    const html = renderStrategy(price, 50, cost, annual);
    expect(html).toContain('class="strategy-card strategy-card--unavailable"');
    expect(html).toContain("Dados desatualizados");
    expect(html).toContain("INDISPONÍVEL");
    expect(html).toContain("Faixa atual");
    expect(html).toContain(price >= 180 ? "Da máxima anual" : "da máxima");
    expect(html).toContain("Referência anual de");
    expect(html).not.toContain("COMPRAR AGORA");
    expect(html).not.toContain("VENDER AGORA");
    expect(html.match(/Total indisponível/g)).toHaveLength(2);
  });

  it("mostra a faixa com ordem ambígua sem liberar compra ou apresentar custo como confiável", () => {
    setPendingOnly(false);
    const html = renderStrategy(110, 50, 65, undefined, undefined, false);
    expect(html).toContain('class="strategy-card strategy-card--unavailable"');
    expect(html).toContain("Ordem ambígua");
    expect(html).toContain("INDISPONÍVEL");
    expect(html).toContain("Faixa atual");
    expect(html).toContain("<small>Comprado</small><strong>Indisponível</strong>");
    expect(html).not.toContain("COMPRAR AGORA");
  });

  it("não inventa uma faixa para histórico inválido nem inclui preços neutros com o sinal suspenso", () => {
    setPendingOnly(false);
    for (const annual of [
      { min: 100, average: 100, max: 100, observations: 250, currency: "USD" },
      { min: 0, average: 150, max: 200, observations: 250, currency: "USD" },
      { min: 100, average: NaN, max: 200, observations: 250, currency: "USD" },
    ]) {
      for (const price of [150, 195, 205, 0]) {
        expect(renderStrategy(price, 50, 65, annual)).not.toContain('class="strategy-card ');
      }
    }
    const overlapping = { ...DEFAULT_STRATEGY_SETTINGS, firstSellDistancePercent: 25, buyZoneUpperPercent: 90 };
    const stale = { min: 100, average: 150, max: 200, observations: 250, currency: "USD", isFallback: true };
    expect(renderStrategy(150, 50, 65, stale)).not.toContain('class="strategy-card ');
    expect(renderStrategy(180, 50, 65, stale, overlapping)).toContain("INDISPONÍVEL");
    for (const annual of [
      null,
      { min: 100, average: 100, max: 100, observations: 250, currency: "USD", isFallback: true },
      { min: 0, average: 150, max: 200, observations: 250, currency: "USD", isFallback: true },
      { min: 100, average: NaN, max: 200, observations: 250, currency: "USD", isFallback: true },
      { min: 100, average: 201, max: 200, observations: 250, currency: "USD" },
    ]) expect(renderStrategy(105, 50, 65, annual)).not.toContain('class="strategy-card ');
  });
});

describe("prévia das três saídas", () => {
  it.each([
    { minimumPositionValue: 0 },
    { minimumPositionValue: 120, maximumPositionValue: 115 },
    { maximumPositionValue: 20_001 },
    { minimumSaleAmount: -1 },
    { minimumSaleAmount: 10_001 },
  ])("impede salvar valores que seriam corrigidos silenciosamente: %j", (values) => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, ...values };
    const html = renderToStaticMarkup(<Settings assets={[]} settings={settings} available onSave={async () => {}} language="pt-BR" onLanguageChange={() => {}} />);
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/disabled=""[^>]*>.*?Salvar configurações/);
  });

  it.each(["pt-BR", "it-IT"] as const)("mostra três linhas, gatilhos e alvos em %s", (language) => {
    const html = renderToStaticMarkup(<SellLevelsTable settings={DEFAULT_STRATEGY_SETTINGS} language={language} />);
    const body = html.match(/<tbody>(.*?)<\/tbody>/)?.[1];
    expect(body?.match(/<tr>/g)).toHaveLength(3);
    for (const target of [105, 85, 65]) expect(body).toContain(formatCurrency(target));
    expect(body).toContain(language === "pt-BR" ? "Acima da máxima" : "Sopra il massimo");
  });

  it("bloqueia o salvamento quando os limites de venda são iguais", () => {
    const settings = { ...DEFAULT_STRATEGY_SETTINGS, firstSellDistancePercent: 5 };
    const html = renderToStaticMarkup(<Settings assets={[]} settings={settings} available onSave={async () => {}} language="pt-BR" onLanguageChange={() => {}} />);
    expect(html).toContain("A primeira faixa deve começar antes da segunda");
    expect(html).toMatch(/disabled=""[^>]*>.*?Salvar configurações/);
  });
});

describe("avisos gerais da análise", () => {
  it("mostra o fechamento com data sem sugerir operação ou usar o preço como cotação atual", () => {
    const data = makeStrategyData(201, 115);
    const asset = data.assets[0];
    asset.lastClose = { price: 201, date: "2026-10-30" };
    asset.currentPrice = 0;
    const model = calculatePortfolio(data);
    const radar = renderToStaticMarkup(<Strategy data={data} model={model} settings={DEFAULT_STRATEGY_SETTINGS} />);
    const holdings = renderToStaticMarkup(<Portfolio data={data} model={model} />);
    const details = renderToStaticMarkup(<StockAssetModal asset={asset} model={model} generatedAt={data.generatedAt} contextLabel="Carteira" onClose={() => {}} />);
    for (const html of [radar, holdings, details]) {
      expect(html).toContain("Último fechamento");
      expect(html).toContain(formatCurrency(201));
      expect(html).toContain(formatDate("2026-10-30"));
    }
    expect(radar).not.toContain("VENDER AGORA");
    expect(radar).not.toContain("COMPRAR AGORA");
    expect(radar).toContain("Total indisponível");
    expect(holdings).toContain("Valor conhecido (parcial)");

    asset.currentPrice = 199;
    const updatedHoldings = renderToStaticMarkup(<Portfolio data={data} model={calculatePortfolio(data)} />);
    expect(updatedHoldings).toContain(formatCurrency(199));
    expect(updatedHoldings).not.toContain("Último fechamento");
  });

  it.each([null, { min: 100, average: 150, max: 200, observations: 250, currency: "USD", isFallback: true }])("não apresenta uma análise indisponível como ausência de operações", (annual) => {
    setPendingOnly(true);
    const html = renderStrategy(130, 50, 65, annual);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Análise de compra e venda indisponível");
    expect(html).toContain("Não foi possível avaliar 1 de 1 ativos");
    expect(html).toContain("Pode haver compras e vendas que não estão sendo apresentadas");
    expect(html).toContain("Não foi possível concluir a análise");
    expect(html).not.toContain("Nenhuma operação pendente");
    expect(html.match(/Total indisponível/g)).toHaveLength(2);
  });

  it("preserva sinais válidos e informa que os totais são parciais quando outro ativo falha", () => {
    const data = makeStrategyData();
    data.assets.push({ ...data.assets[0], ticker: "BBB", annual: null });
    data.purchases.push({ ...data.purchases[0], id: "buy-bbb", ticker: "BBB" });
    data.integrity.assetRows = 2;
    data.integrity.purchaseRows = 2;
    const html = renderToStaticMarkup(<Strategy data={data} model={calculatePortfolio(data)} settings={DEFAULT_STRATEGY_SETTINGS} />);
    expect(html).toContain("Análise de compra e venda incompleta");
    expect(html).toContain("Não foi possível avaliar 1 de 2 ativos");
    expect(html).toContain("contagens e os totais são parciais");
    expect(html).toContain("Dados insuficientes (1):</strong> BBB");
    expect(html).toContain("COMPRAR AGORA");
    expect(html).toContain(`Total agora ${formatCurrency(10)}`);
  });

  it("informa falha de cálculo sem esconder os outros ativos", () => {
    const data = makeStrategyData();
    data.assets.push({ ...data.assets[0], ticker: "BBB" });
    data.purchases.push({ ...data.purchases[0], id: "buy-bbb", ticker: "BBB" });
    const original = portfolio.getStrategySignal;
    vi.spyOn(portfolio, "getStrategySignal").mockImplementation((asset, ...args) => {
      if (asset.ticker === "BBB") throw new Error("Erro interno simulado");
      return original(asset, ...args);
    });
    const html = renderToStaticMarkup(<Strategy data={data} model={calculatePortfolio(data)} settings={DEFAULT_STRATEGY_SETTINGS} />);
    expect(html).toContain("Falha ao calcular sinal (1):</strong> BBB");
    expect(html).toContain("COMPRAR AGORA");
    expect(html).not.toContain("Erro interno simulado");
  });

  it("avisa quando a atualização falha mesmo que os dados anteriores estejam utilizáveis", () => {
    const data = makeStrategyData(150);
    const html = renderToStaticMarkup(<Strategy data={data} model={calculatePortfolio(data)} settings={DEFAULT_STRATEGY_SETTINGS} dataRefreshFailed />);
    expect(html).toContain("A última atualização falhou");
    expect(html).toContain("sugestões podem estar desatualizadas");
    expect(html).not.toContain("Nenhuma operação pendente");
  });

  it("avisa quando registros foram descartados ou há inconsistências na base", () => {
    const data = makeStrategyData(150);
    data.integrity.warnings = ["Registro de compra inválido na planilha."];
    const html = renderToStaticMarkup(<Strategy data={data} model={calculatePortfolio(data)} settings={DEFAULT_STRATEGY_SETTINGS} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Registro de compra inválido na planilha.");
    expect(html).not.toContain("Nenhuma operação pendente");
  });

  it("inclui posições sem cotação ou sem cadastro na contagem de falhas", () => {
    for (const missingAsset of [false, true]) {
      const data = makeStrategyData();
      if (missingAsset) data.assets = [];
      else data.assets[0].currentPrice = 0;
      const html = renderToStaticMarkup(<Strategy data={data} model={calculatePortfolio(data)} settings={DEFAULT_STRATEGY_SETTINGS} />);
      expect(html).toContain("Não foi possível avaliar 1 de 1 ativos");
      expect(html).toContain("Cotação indisponível (1)");
      expect(html.match(/Total indisponível/g)).toHaveLength(2);
    }
  });

  it("não alerta por ausência legítima de operações nem por históricos de posições encerradas", () => {
    expect(renderStrategy(150, 50, 65)).not.toContain('role="alert"');
    expect(renderStrategy(130, 0, 0, { min: 100, average: 150, max: 200, observations: 250, currency: "USD", isFallback: true })).not.toContain('role="alert"');
  });
});

describe("prévia das cinco entradas", () => {
  it.each(["pt-BR", "it-IT"] as const)("mostra cinco linhas e os alvos em %s", (language) => {
    const html = renderToStaticMarkup(<BuyLevelsTable settings={DEFAULT_STRATEGY_SETTINGS} language={language} />);
    const body = html.match(/<tbody>(.*?)<\/tbody>/)?.[1];
    expect(body?.match(/<tr>/g)).toHaveLength(5);
    for (const target of [75, 85, 95, 105, 115]) expect(body).toContain(formatCurrency(target));
    expect(body).toContain(language === "pt-BR" ? "Abaixo da mínima" : "Sotto il minimo");
    expect(html).not.toContain("settings.buy.");
  });

  it("bloqueia o salvamento de gatilhos sobrepostos", () => {
    const html = renderToStaticMarkup(<Settings assets={[]} settings={{ ...DEFAULT_STRATEGY_SETTINGS, buyZoneMiddlePercent: 30 }} available onSave={async () => {}} language="pt-BR" onLanguageChange={() => {}} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("ordem decrescente");
    expect(html).toMatch(/disabled=""[^>]*>.*?Salvar configurações/);
  });
});
