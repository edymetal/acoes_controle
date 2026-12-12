import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, ArrowUpRight, Search, SlidersHorizontal, Sparkles, Target, TrendingDown, TrendingUp, WalletCards, X } from "lucide-react";
import { EmptyState, MetricCard, SignalBadge, StockLogo } from "../components/Ui";
import { formatCurrency, formatDate, formatDateTime, formatPercent } from "../lib/format";
import { getStrategySignal } from "../lib/portfolio";
import { getAssetStrategySettings, getBuyTriggerPrice, getPositionSizePercent, getSellTriggerPrice, getStrategyLevelValues, getStrategyPriceRange } from "../lib/settings";
import type { PortfolioData, PortfolioModel, StrategySettings, StrategySignal } from "../types";
import { StockAssetModal } from "../components/StockAssetModal";
import { BuyLevelsTable, formatBuyLevelRange } from "../components/BuyLevelsTable";
import { SellLevelsTable, formatSellLevelRange } from "../components/SellLevelsTable";

type FilterKind = "all" | "buy" | "sell" | "breakout";
type PriceRange = NonNullable<ReturnType<typeof getStrategyPriceRange>>;
// Mantém a escolha já salva quando o filtro abrangia apenas compras.
const PENDING_ONLY_KEY = "controle-acoes:strategy-hide-completed-buys";

function loadPendingOnly() {
  try { return localStorage.getItem(PENDING_ONLY_KEY) === "true"; }
  catch { return false; }
}

function isPendingSale(signal: StrategySignal) {
  return (signal.kind === "sell" || signal.kind === "breakout") && signal.actionAmount > 0;
}

export function matchesStrategyFilter(filter: FilterKind, { buyLevel, sellLevel }: PriceRange) {
  if (filter === "buy") return Boolean(buyLevel);
  if (filter === "sell") return Boolean(sellLevel);
  if (filter === "breakout") return sellLevel?.exit === 3;
  return Boolean(buyLevel || sellLevel);
}

function getRangeDetails({ annual, buyLevel, sellLevel }: PriceRange) {
  if (sellLevel) {
    const priceAt = (percent: number) => formatCurrency(getSellTriggerPrice(annual.max, percent), false, "USD", 4);
    const priceLabel = sellLevel.exit === 3 ? `Acima de ${priceAt(100)}`
      : `${priceAt(sellLevel.startPercent)}–${priceAt(sellLevel.endPercent)}`;
    return { label: formatSellLevelRange(sellLevel), priceLabel };
  }
  if (!buyLevel) return null;
  const priceAt = (percent: number) => formatCurrency(getBuyTriggerPrice(annual.min, percent), false, "USD", 4);
  return {
    label: formatBuyLevelRange(buyLevel) + (buyLevel.lowerPercent === null ? "" : " acima da mínima"),
    priceLabel: buyLevel.lowerPercent === null ? `Abaixo de ${priceAt(0)}`
      : `${priceAt(buyLevel.lowerPercent)}–${priceAt(buyLevel.upperPercent)}`,
  };
}

export function Strategy({ data, model, settings, dataRefreshFailed = false }: { data: PortfolioData; model: PortfolioModel; settings: StrategySettings; dataRefreshFailed?: boolean }) {
  const [filter, setFilter] = useState<FilterKind>("all");
  const [search, setSearch] = useState("");
  const [pendingOnly, setPendingOnly] = useState(loadPendingOnly);
  const [showLevels, setShowLevels] = useState(false);
  const [levelsTicker, setLevelsTicker] = useState("");
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const levelSettings = useMemo(() => getAssetStrategySettings(settings, levelsTicker), [settings, levelsTicker]);
  const levelValues = useMemo(() => getStrategyLevelValues(levelSettings), [levelSettings]);
  const strategyLevels = useMemo(() => getStrategyLevelValues(settings), [settings]);
  const evaluatedPositions = useMemo(() => {
    const assets = new Map(data.assets.map((asset) => [asset.ticker, asset]));
    return model.positions.filter((holding) => holding.quantity > 0).map((holding) => {
      const asset = assets.get(holding.ticker);
      const accountingReliable = !model.health.ambiguousTransactionTickers.includes(holding.ticker);
      let signal: StrategySignal | null = null;
      try {
        if (asset) signal = getStrategySignal(asset, settings, holding.marketValue, holding.costBasis, accountingReliable);
      } catch { /* A falha de um ativo não deve ocultar os demais nem ser confundida com ausência de sinal. */ }
      return { asset, holding, signal };
    });
  }, [data.assets, model.health.ambiguousTransactionTickers, model.positions, settings]);
  const unavailablePositions = evaluatedPositions.filter(({ signal }) => !signal || signal.kind === "unavailable");
  const missingQuotesWithClose = unavailablePositions.flatMap(({ holding }) => !holding.quoteAvailable && holding.lastClose
    ? [{ ticker: holding.ticker, close: holding.lastClose }] : []);
  const analysisIncomplete = unavailablePositions.length > 0 || model.warnings.length > 0 || dataRefreshFailed;
  const analysisBlocked = analysisIncomplete && unavailablePositions.length === evaluatedPositions.length;
  const unavailableGroups = new Map<string, string[]>();
  for (const { asset, holding, signal } of unavailablePositions) {
    const reason = signal?.label ?? (asset ? "Falha ao calcular sinal" : "Cotação indisponível");
    unavailableGroups.set(reason, [...(unavailableGroups.get(reason) ?? []), holding.ticker]);
  }
  const staleAsOf = unavailablePositions.flatMap(({ asset }) => asset?.annual?.isFallback && asset.annual.asOf ? [asset.annual.asOf] : []).sort()[0];
  const signals = useMemo(() => {
    return evaluatedPositions.flatMap(({ asset, holding, signal }) => {
      if (!asset || !signal || holding.marketValue <= 0) return [];
      const priceRange = getStrategyPriceRange(asset, strategyLevels);
      if (!priceRange || !matchesStrategyFilter("all", priceRange)) return [];
      if (pendingOnly && !(signal.actionAmount > 0)) return [];
      const reference = priceRange.sellLevel ? priceRange.annual.max : priceRange.annual.min;
      const distance = Math.abs(asset.currentPrice - reference) / reference;
      return [{ asset, holding, signal, priceRange, distance }];
    });
  }, [evaluatedPositions, pendingOnly, strategyLevels]);
  const selectedAsset = signals.find(({ asset }) => asset.ticker === selectedTicker)?.asset;
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return signals
      .filter(({ asset, priceRange }) => {
        const matchesFilter = matchesStrategyFilter(filter, priceRange);
        const matchesSearch = !query || asset.ticker.toLowerCase().includes(query) || asset.name.toLowerCase().includes(query);
        return matchesFilter && matchesSearch;
      })
      .sort((a, b) => a.distance - b.distance || a.asset.ticker.localeCompare(b.asset.ticker));
  }, [signals, filter, search]);
  const buyCount = signals.filter(({ signal }) => signal.kind === "buy").length;
  const sales = signals.filter(({ signal }) => isPendingSale(signal));
  const sellCount = sales.length;
  const breakoutCount = sales.filter(({ signal }) => signal.kind === "breakout").length;
  const buyTotal = signals.reduce((total, { signal }) => total + (signal.kind === "buy" ? signal.actionAmount : 0), 0);
  const sellTotal = sales.reduce((total, { signal }) => total + signal.actionAmount, 0);

  const togglePendingOnly = () => {
    const next = !pendingOnly;
    setPendingOnly(next);
    try { localStorage.setItem(PENDING_ONLY_KEY, String(next)); } catch { /* Mantém o filtro aplicado nesta sessão. */ }
  };

  useEffect(() => {
    if (!showLevels) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowLevels(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [showLevels]);

  return (
    <div className="page-stack">
      {analysisIncomplete && <section className="strategy-analysis-notice" role="alert" aria-labelledby="strategy-analysis-title">
        <AlertTriangle size={24} aria-hidden="true" />
        <div>
          <h3 id="strategy-analysis-title">{analysisBlocked ? "Análise de compra e venda indisponível" : "Análise de compra e venda incompleta"}</h3>
          {unavailablePositions.length > 0 && <p>Não foi possível avaliar {unavailablePositions.length} de {evaluatedPositions.length} ativos em carteira por problemas nos dados ou no cálculo.</p>}
          <p>Pode haver compras e vendas que não estão sendo apresentadas. Não foi possível confirmar a análise completa da carteira.</p>
          <p>{analysisBlocked ? "Os totais estão indisponíveis. Isso não significa ausência de oportunidades." : "As contagens e os totais são parciais: consideram apenas os ativos com dados válidos."}</p>
          {dataRefreshFailed && <p>A última atualização falhou. Os dados anteriores foram mantidos e as sugestões podem estar desatualizadas.</p>}
          {staleAsOf && <p>Referência anual mais antiga dos ativos afetados: {formatDateTime(staleAsOf)}.</p>}
          <details>
            <summary>Ver ativos afetados e como resolver</summary>
            <ul>{[...unavailableGroups].map(([reason, tickers]) => <li key={reason}><strong>{reason} ({tickers.length}):</strong> {tickers.sort().join(", ")}</li>)}</ul>
            {missingQuotesWithClose.length > 0 && <>
              <p>Último fechamento disponível como referência. O radar aguarda a cotação atual para calcular os sinais.</p>
              <ul>{missingQuotesWithClose.map(({ ticker, close }) => <li key={ticker}><strong>{ticker}</strong> · <span className="privacy-value">{formatCurrency(close.price)}</span> · {formatDate(close.date)}</li>)}</ul>
            </>}
            {model.warnings.length > 0 && <ul>{model.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
            <p>Para históricos desatualizados, execute a atualização do histórico anual e depois use “Sincronizar planilha agora”. Para dados ausentes ou inválidos, confira a cotação e o histórico na planilha. Para ordem ambígua, revise a sequência das compras e vendas. Em caso de falha no carregamento ou no cálculo, sincronize novamente ou recarregue a página.</p>
          </details>
        </div>
      </section>}
      <section className="strategy-intro">
        <div><span className="eyebrow"><Sparkles size={14} /> LEITURA DE 12 MESES</span><h2>Radar de compras e vendas</h2><p>Primeiro aparecem as posições mais próximas da mínima na compra ou da máxima na venda. Os totais incluem apenas operações pendentes.</p></div>
        <button className="strategy-levels-button" type="button" aria-haspopup="dialog" onClick={() => setShowLevels(true)}><SlidersHorizontal size={18} /> Ver níveis e valores</button>
      </section>

      <section className="metrics-grid metrics-grid--three">
        <MetricCard label="Comprar agora" value={analysisBlocked ? "—" : String(buyCount)} secondaryValue={analysisBlocked ? "Total indisponível" : `Total agora ${formatCurrency(buyTotal)}`} icon={<TrendingDown size={19} />} helper={analysisIncomplete ? "Análise parcial: confira o aviso acima" : "Valor pendente no alvo da faixa atual"} accent="green" />
        <MetricCard label="Vender agora" value={analysisBlocked ? "—" : String(sellCount)} secondaryValue={analysisBlocked ? "Total indisponível" : `Total agora ${formatCurrency(sellTotal)}`} icon={<Target size={19} />} helper={analysisIncomplete ? "Análise parcial: confira o aviso acima" : "Somente vendas pendentes na faixa atual"} accent="amber" />
        <MetricCard label="Em rompimento" value={analysisBlocked ? "—" : String(breakoutCount)} icon={<ArrowUpRight size={19} />} helper={analysisIncomplete ? "Análise parcial: confira o aviso acima" : "Vendas pendentes acima da máxima anual"} accent="violet" />
      </section>

      <section className="panel">
        <div className="strategy-toolbar">
          <label className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar ativo" /></label>
          <div className="strategy-toolbar__filters">
            <div className="segmented-control" role="group" aria-label="Filtrar sinais">
              {([['all', 'Todos'], ['buy', 'Compra'], ['sell', 'Venda'], ['breakout', 'Rompimento']] as Array<[FilterKind, string]>).map(([id, label]) => <button type="button" className={filter === id ? "active" : ""} aria-pressed={filter === id} onClick={() => setFilter(id)} key={id}>{label}</button>)}
            </div>
            <label className="strategy-visibility-toggle">
              <input type="checkbox" role="switch" checked={pendingOnly} onChange={togglePendingOnly} aria-describedby="strategy-pending-filter-help" />
              <span className="strategy-visibility-toggle__track" aria-hidden="true"><span /></span>
              <span>Somente com sugestão</span>
            </label>
            <span className="strategy-visibility-status" id="strategy-pending-filter-help" role="status">{pendingOnly ? "Exibindo apenas compras e vendas pendentes." : "Exibindo também posições em espera e sinais suspensos nas faixas de compra e venda."}</span>
          </div>
        </div>

        {filtered.length ? <div className="strategy-grid">
          {filtered.map(({ asset, holding, signal, priceRange }) => {
            const { annual, sellLevel, aboveLowPercent, percentOfHigh, overlapping } = priceRange;
            const accountingReliable = !model.health.ambiguousTransactionTickers.includes(asset.ticker);
            const lowLabel = aboveLowPercent < 0 ? "Abaixo da mínima" : aboveLowPercent === 0 ? "Na mínima" : "Acima da mínima";
            const lowValue = formatPercent(Math.abs(aboveLowPercent) / 100, 2);
            const highValue = formatPercent(percentOfHigh / 100, 2);
            const profit = holding?.unrealized ?? 0;
            const rangeDetails = getRangeDetails(priceRange);
            const assetSettings = getAssetStrategySettings(settings, asset.ticker);
            const style = { "--signal-strength": signal.strength } as CSSProperties;
            return (
              <article className={`strategy-card strategy-card--${signal.kind}`} style={style} key={asset.ticker}>
                <header><StockLogo ticker={asset.ticker} /><span><button className="ticker-link strategy-asset-link" type="button" aria-haspopup="dialog" aria-label={`Abrir gráfico e movimentações de ${asset.ticker}`} onClick={() => setSelectedTicker(asset.ticker)}>{asset.ticker}</button><small>{asset.name}</small></span><SignalBadge signal={signal} /></header>
                <div className="strategy-card__price">
                  <span><small>Cotação atual</small><strong>{formatCurrency(asset.currentPrice, false, "USD", 4)}</strong></span>
                  <span><small>{sellLevel ? "Da máxima anual" : lowLabel}</small><strong>{sellLevel ? highValue : lowValue}</strong></span>
                </div>
                <div className={`strategy-action strategy-action--${signal.actionAmount > 0 ? signal.kind : "waiting"}`}>
                  <span><small>Operação agora</small><strong>{signal.kind === "unavailable" ? "INDISPONÍVEL" : signal.actionAmount > 0 ? (signal.kind === "buy" ? "COMPRAR AGORA" : "VENDER AGORA") : "AGUARDAR"}</strong></span>
                  <b>{signal.actionAmount > 0 ? formatCurrency(signal.actionAmount) : "—"}</b>
                </div>
                <div className="strategy-position">
                  <span><small>Comprado</small><strong>{accountingReliable ? formatCurrency(holding?.costBasis ?? 0) : "Indisponível"}</strong></span>
                  <span><small>Atual</small><strong>{formatCurrency(holding?.marketValue ?? 0)}</strong></span>
                  <span className={accountingReliable ? (profit > 0 ? "value--positive" : profit < 0 ? "value--negative" : "") : ""}><small>Lucro</small><strong>{accountingReliable ? formatCurrency(profit) : "Indisponível"}</strong></span>
                </div>
                <div className="strategy-sizing"><span>Peso {getPositionSizePercent(settings, asset.ticker)}%</span><span className="privacy-value">Piso {formatCurrency(assetSettings.minimumPositionValue)} · Teto {formatCurrency(assetSettings.maximumPositionValue)}</span></div>
                <div className="range-labels"><span><small>Mínima</small>{formatCurrency(annual.min, false, "USD", 4)}</span><span><small>Média</small>{formatCurrency(annual.average)}</span><span><small>Máxima</small>{formatCurrency(annual.max, false, "USD", 4)}</span></div>
                {signal.kind === "unavailable" && <p className="strategy-card__notice">{signal.description}{annual.isFallback && annual.asOf ? ` Referência anual de ${formatDateTime(annual.asOf)}.` : ""}</p>}
                {sellLevel && signal.targetPositionValue !== null && signal.actionAmount === 0 && <p className="strategy-card__notice">{signal.description}</p>}
                {overlapping && <p className="strategy-card__notice">A cotação está nas duas faixas. A venda tem prioridade.</p>}
                <footer>
                  {rangeDetails && <span className="strategy-card__range-info">
                    <small>Faixa atual {rangeDetails.label}</small>
                    <strong>{sellLevel ? `${lowValue} acima da mínima` : `${highValue} da máxima`}</strong>
                    <em>Valores do grupo: {rangeDetails.priceLabel}</em>
                  </span>}
                  {sellLevel && signal.targetPositionValue !== null && <span className="strategy-card__target privacy-value">Saldo alvo {formatCurrency(signal.targetPositionValue)}</span>}
                </footer>
              </article>
            );
          })}
        </div> : analysisIncomplete ? (
          <EmptyState title="Não foi possível concluir a análise" description="A lista vazia não confirma ausência de compras ou vendas. Confira os filtros e consulte o aviso acima." />
        ) : signals.length > 0 ? (
          <EmptyState title="Nenhum ativo corresponde aos filtros" description={pendingOnly ? "Confira a busca ou desative “Somente com sugestão” para incluir posições sem operação pendente." : "Confira a busca e a faixa selecionada. Os totais acima consideram todas as operações pendentes do radar."} />
        ) : pendingOnly ? (
          <EmptyState title="Nenhuma operação pendente" description="O radar exibe compras a partir de US$ 0,01 e vendas que atingem a venda mínima de cada ação. Desative “Somente com sugestão” para consultar todas as posições nas faixas de compra e venda." />
        ) : (
          <EmptyState title="Nenhum ativo encontrado" description="Não há posições nas faixas de compra ou venda." />
        )}
      </section>

      {selectedAsset && <StockAssetModal key={selectedAsset.ticker} asset={selectedAsset} model={model} generatedAt={data.generatedAt} contextLabel="ESTRATÉGIA ANUAL" onClose={() => setSelectedTicker(null)} />}

      {showLevels && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowLevels(false); }}>
          <section className="asset-modal strategy-levels-modal" role="dialog" aria-modal="true" aria-labelledby="strategy-levels-title">
            <header className="asset-modal__header">
              <div>
                <span className="strategy-levels-modal__icon"><SlidersHorizontal size={22} /></span>
                <span><small>CONFIGURAÇÃO ATUAL</small><h2 id="strategy-levels-title">Níveis e valores da estratégia</h2></span>
              </div>
              <button type="button" aria-label="Fechar níveis da estratégia" onClick={() => setShowLevels(false)}><X size={21} /></button>
            </header>

            <label className="strategy-levels-scope"><span>Exibir valores para</span><select value={levelsTicker} onChange={(event) => setLevelsTicker(event.target.value)}>
              <option value="">Padrão geral</option>
              {[...data.assets].sort((a, b) => a.ticker.localeCompare(b.ticker)).map((asset) => <option key={asset.ticker} value={asset.ticker}>{asset.ticker} · Peso {getPositionSizePercent(settings, asset.ticker)}%</option>)}
            </select></label>

            <div className="strategy-levels-summary">
              <article><WalletCards size={19} /><span><small>Valor mínimo da posição</small><strong>{formatCurrency(levelSettings.minimumPositionValue)}</strong><em>Piso preservado nas vendas</em></span></article>
              <article><WalletCards size={19} /><span><small>Valor máximo da posição</small><strong>{formatCurrency(levelSettings.maximumPositionValue)}</strong><em>Teto considerado nas compras</em></span></article>
              <article><SlidersHorizontal size={19} /><span><small>Faixa negociável</small><strong>{formatCurrency(levelValues.positionRange)}</strong><em>Diferença entre máximo e mínimo</em></span></article>
              <article><Target size={19} /><span><small>Venda mínima</small><strong>{formatCurrency(levelSettings.minimumSaleAmount)}</strong><em>Menor ordem de venda exibida</em></span></article>
            </div>

            <section className="strategy-levels-section">
              <header><TrendingDown size={19} /><span><h3>Níveis de compra</h3><p>Os percentuais medem quanto a cotação está acima da mínima anual. A quinta entrada exige uma cotação abaixo da mínima.</p></span></header>
              <BuyLevelsTable settings={levelSettings} />
              <p className="strategy-levels-section__note">Os cinco alvos partem do piso de {formatCurrency(levelSettings.minimumPositionValue)} e chegam ao teto de custo de {formatCurrency(levelSettings.maximumPositionValue)}. Se a cotação acima da mínima entrar nas duas faixas, a venda tem prioridade.</p>
            </section>

            <section className="strategy-levels-section">
              <header><TrendingUp size={19} /><span><h3>Níveis de venda</h3><p>Os gatilhos usam a cotação como percentual da máxima anual. As parcelas usam a faixa negociável de {formatCurrency(levelValues.positionRange)}.</p></span></header>
              <SellLevelsTable settings={levelSettings} />
            </section>

            <p className="asset-modal__note strategy-levels-note">Os valores usam as configurações salvas no navegador e são ajustados ao peso da ação selecionada.</p>
          </section>
        </div>
      )}
    </div>
  );
}
