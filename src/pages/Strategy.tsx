import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, ArrowUpRight, Search, SlidersHorizontal, Sparkles, Target, TrendingDown, TrendingUp, WalletCards, X } from "lucide-react";
import { EmptyState, MetricCard, SignalBadge, StockLogo } from "../components/Ui";
import { formatCurrency, formatDateTime, formatPercent } from "../lib/format";
import { getStrategySignal } from "../lib/portfolio";
import { findBuyStrategyLevel, getAssetStrategySettings, getPositionSizePercent, getStrategyLevelValues } from "../lib/settings";
import type { Asset, PortfolioData, PortfolioModel, StrategySettings, StrategySignal } from "../types";
import { StockAssetModal } from "../components/StockAssetModal";
import { BuyLevelsTable, formatBuyLevelRange } from "../components/BuyLevelsTable";

type FilterKind = "all" | "buy" | "sell" | "breakout";
const HIDE_COMPLETED_BUYS_KEY = "controle-acoes:strategy-hide-completed-buys";

function loadHideCompletedBuys() {
  try { return localStorage.getItem(HIDE_COMPLETED_BUYS_KEY) !== "false"; }
  catch { return true; }
}

// A faixa de preço pode ser consultada mesmo quando o cálculo da operação está suspenso.
function getPriceRangePosition(asset: Asset): number | null {
  const annual = asset.annual;
  if (!Number.isFinite(asset.currentPrice) || asset.currentPrice <= 0 || !annual
    || ![annual.min, annual.average, annual.max].every(Number.isFinite)
    || annual.min <= 0 || annual.average <= 0 || annual.max <= annual.min) return null;
  const percent = ((asset.currentPrice - annual.min) / (annual.max - annual.min)) * 100;
  return Number.isFinite(percent) ? percent : null;
}

function getRangeDetails(asset: Asset, signal: StrategySignal, settings: StrategySettings, currentPercent: number | null) {
  const annual = asset.annual;
  if (!annual || currentPercent === null) return null;

  const annualRange = annual.max - annual.min;
  const priceAt = (percent: number) => annual.min + annualRange * (percent / 100);
  const sellStartPrice = annual.max * (1 - settings.sellDistanceFromHighPercent / 100);
  const sellStartPercent = ((sellStartPrice - annual.min) / annualRange) * 100;

  if (asset.currentPrice < annual.min) {
    return { label: "Abaixo da mínima", currentPercent, priceLabel: `Abaixo de ${formatCurrency(annual.min)}` };
  }
  if (asset.currentPrice > annual.max) {
    return { label: "Acima da máxima", currentPercent, priceLabel: `Acima de ${formatCurrency(annual.max)}` };
  }
  if (signal.kind === "sell") {
    return { label: `${sellStartPercent.toFixed(1)}%–100%`, currentPercent, priceLabel: `${formatCurrency(sellStartPrice)}–${formatCurrency(annual.max)}` };
  }

  const level = findBuyStrategyLevel(getStrategyLevelValues(settings).buyLevels, currentPercent);
  if (!level || level.lowerPercent === null) return null;
  return {
    label: formatBuyLevelRange(level),
    currentPercent,
    priceLabel: `${formatCurrency(priceAt(level.lowerPercent))}–${formatCurrency(priceAt(level.upperPercent))}`,
  };
}

export function Strategy({ data, model, settings, dataRefreshFailed = false }: { data: PortfolioData; model: PortfolioModel; settings: StrategySettings; dataRefreshFailed?: boolean }) {
  const [filter, setFilter] = useState<FilterKind>("all");
  const [search, setSearch] = useState("");
  const [hideCompletedBuys, setHideCompletedBuys] = useState(loadHideCompletedBuys);
  const [showLevels, setShowLevels] = useState(false);
  const [levelsTicker, setLevelsTicker] = useState("");
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const levelSettings = useMemo(() => getAssetStrategySettings(settings, levelsTicker), [settings, levelsTicker]);
  const levelValues = useMemo(() => getStrategyLevelValues(levelSettings), [levelSettings]);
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
  const analysisIncomplete = unavailablePositions.length > 0 || model.warnings.length > 0 || dataRefreshFailed;
  const analysisBlocked = analysisIncomplete && unavailablePositions.length === evaluatedPositions.length;
  const unavailableGroups = new Map<string, string[]>();
  for (const { asset, holding, signal } of unavailablePositions) {
    const reason = signal?.label ?? (asset ? "Falha ao calcular sinal" : "Cotação indisponível");
    unavailableGroups.set(reason, [...(unavailableGroups.get(reason) ?? []), holding.ticker]);
  }
  const staleAsOf = unavailablePositions.flatMap(({ asset }) => asset?.annual?.isFallback && asset.annual.asOf ? [asset.annual.asOf] : []).sort()[0];
  const signals = useMemo(() => {
    const buyLevels = getStrategyLevelValues(settings).buyLevels;
    return evaluatedPositions.flatMap(({ asset, holding, signal }) => {
      if (!asset || !signal || holding.marketValue <= 0) return [];
      // Compras incluem parcelas pequenas e complementos; vendas preservam o filtro atual.
      const cents = Math.round(signal.actionAmount * 100);
      const rangePositionPercent = getPriceRangePosition(asset);
      const inBuyRange = rangePositionPercent !== null && asset.annual !== null
        // Preserva a prioridade das faixas de venda se os limites configurados se sobrepuserem.
        && asset.currentPrice < asset.annual.max * (1 - settings.sellDistanceFromHighPercent / 100)
        && Boolean(findBuyStrategyLevel(buyLevels, rangePositionPercent));
      const hasPendingOperation = signal.kind === "buy" ? cents >= 1 : cents > 1_000;
      if (!hasPendingOperation && (hideCompletedBuys || !inBuyRange)) return [];
      return [{ asset, holding, signal, inBuyRange, hasPendingOperation, rangePositionPercent }];
    });
  }, [evaluatedPositions, hideCompletedBuys, settings]);
  const selectedAsset = signals.find(({ asset }) => asset.ticker === selectedTicker)?.asset;
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return signals
      .filter(({ asset, signal, inBuyRange }) => {
        const matchesFilter = filter === "all" || (filter === "buy" ? inBuyRange : signal.kind === filter);
        const matchesSearch = !query || asset.ticker.toLowerCase().includes(query) || asset.name.toLowerCase().includes(query);
        return matchesFilter && matchesSearch;
      })
      .sort((a, b) => Number(b.hasPendingOperation) - Number(a.hasPendingOperation) || b.signal.strength - a.signal.strength || a.asset.ticker.localeCompare(b.asset.ticker));
  }, [signals, filter, search]);
  const buyCount = signals.filter(({ signal }) => signal.kind === "buy").length;
  const sellCount = signals.filter(({ signal }) => (signal.kind === "sell" || signal.kind === "breakout") && signal.actionAmount > 0).length;
  const breakoutCount = signals.filter(({ signal }) => signal.kind === "breakout").length;
  const buyTotal = signals.reduce((total, { signal }) => total + (signal.kind === "buy" ? signal.actionAmount : 0), 0);
  const sellTotal = signals.reduce((total, { signal }) => total + (signal.kind === "sell" || signal.kind === "breakout" ? signal.actionAmount : 0), 0);

  const toggleCompletedBuys = () => {
    const next = !hideCompletedBuys;
    setHideCompletedBuys(next);
    try { localStorage.setItem(HIDE_COMPLETED_BUYS_KEY, String(next)); } catch { /* Mantém o filtro aplicado nesta sessão. */ }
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
            {model.warnings.length > 0 && <ul>{model.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
            <p>Para históricos desatualizados, execute a atualização do histórico anual e depois use “Sincronizar planilha agora”. Para dados ausentes ou inválidos, confira a cotação e o histórico na planilha. Para ordem ambígua, revise a sequência das compras e vendas. Em caso de falha no carregamento ou no cálculo, sincronize novamente ou recarregue a página.</p>
          </details>
        </div>
      </section>}
      <section className="strategy-intro">
        <div><span className="eyebrow"><Sparkles size={14} /> LEITURA DE 12 MESES</span><h2>Radar de compras e vendas</h2><p>Acompanhe as faixas de compra e as vendas pendentes na cotação atual.</p></div>
        <button className="strategy-levels-button" type="button" aria-haspopup="dialog" onClick={() => setShowLevels(true)}><SlidersHorizontal size={18} /> Ver níveis e valores</button>
      </section>

      <section className="metrics-grid metrics-grid--three">
        <MetricCard label="Comprar agora" value={analysisBlocked ? "—" : String(buyCount)} secondaryValue={analysisBlocked ? "Total indisponível" : `Total agora ${formatCurrency(buyTotal)}`} icon={<TrendingDown size={19} />} helper={analysisIncomplete ? "Análise parcial: confira o aviso acima" : "Valor pendente no alvo da faixa atual"} accent="green" />
        <MetricCard label="Vender agora" value={analysisBlocked ? "—" : String(sellCount)} secondaryValue={analysisBlocked ? "Total indisponível" : `Total agora ${formatCurrency(sellTotal)}`} icon={<Target size={19} />} helper={analysisIncomplete ? "Análise parcial: confira o aviso acima" : "Somente vendas pendentes na faixa atual"} accent="amber" />
        <MetricCard label="Em rompimento" value={analysisBlocked ? "—" : String(breakoutCount)} icon={<ArrowUpRight size={19} />} helper={analysisIncomplete ? "Análise parcial: confira o aviso acima" : "Acima da máxima anual"} accent="violet" />
      </section>

      <section className="panel">
        <div className="strategy-toolbar">
          <label className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar ativo" /></label>
          <div className="segmented-control" role="group" aria-label="Filtrar sinais">
            {([['all', 'Todos'], ['buy', 'Compra'], ['sell', 'Venda'], ['breakout', 'Rompimento']] as Array<[FilterKind, string]>).map(([id, label]) => <button type="button" className={filter === id ? "active" : ""} aria-pressed={filter === id} onClick={() => setFilter(id)} key={id}>{label}</button>)}
          </div>
        </div>

        <div className="strategy-visibility-control">
          <label className="strategy-visibility-toggle">
            <input type="checkbox" role="switch" checked={hideCompletedBuys} onChange={toggleCompletedBuys} aria-describedby="strategy-completed-filter-help" />
            <span className="strategy-visibility-toggle__track" aria-hidden="true"><span /></span>
            <span>Ocultar compras sem sugestão</span>
          </label>
          <span id="strategy-completed-filter-help" role="status">{hideCompletedBuys ? "Alvos completos e sinais de compra suspensos ficam ocultos." : "Exibindo todos os ativos na faixa de compra, inclusive com sinais suspensos."}</span>
        </div>

        {filtered.length ? <div className="strategy-grid">
          {filtered.map(({ asset, holding, signal, rangePositionPercent }) => {
            const annual = rangePositionPercent === null ? null : asset.annual;
            const accountingReliable = !model.health.ambiguousTransactionTickers.includes(asset.ticker);
            const range = annual ? annual.max - annual.min : 0;
            const rangePosition = annual && range > 0 ? Math.max(0, Math.min(100, ((asset.currentPrice - annual.min) / range) * 100)) : 0;
            const profit = holding?.unrealized ?? 0;
            const rangeDetails = getRangeDetails(asset, signal, settings, rangePositionPercent);
            const assetSettings = getAssetStrategySettings(settings, asset.ticker);
            const style = { "--signal-strength": signal.strength } as CSSProperties;
            return (
              <article className={`strategy-card strategy-card--${signal.kind}`} style={style} key={asset.ticker}>
                <header><StockLogo ticker={asset.ticker} /><span><button className="ticker-link strategy-asset-link" type="button" aria-haspopup="dialog" aria-label={`Abrir gráfico e movimentações de ${asset.ticker}`} onClick={() => setSelectedTicker(asset.ticker)}>{asset.ticker}</button><small>{asset.name}</small></span><SignalBadge signal={signal} /></header>
                <div className="strategy-card__price"><span><small>Cotação atual</small><strong>{formatCurrency(asset.currentPrice)}</strong></span>{rangePositionPercent !== null && <span><small>No intervalo anual</small><strong>{formatPercent(rangePositionPercent / 100)}</strong></span>}</div>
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
                {annual ? <>
                  <div className="range-track"><i style={{ left: `${rangePosition}%` }} /><span className="range-track__fill" style={{ width: `${rangePosition}%` }} /></div>
                  <div className="range-labels"><span><small>Mínima</small>{formatCurrency(annual.min)}</span><span><small>Média</small>{formatCurrency(annual.average)}</span><span><small>Máxima</small>{formatCurrency(annual.max)}</span></div>
                </> : <div className="range-unavailable">{signal.description}</div>}
                {annual && signal.kind === "unavailable" && <p className="strategy-card__notice">{signal.description}{annual.isFallback && annual.asOf ? ` Referência anual de ${formatDateTime(annual.asOf)}.` : ""}</p>}
                <footer>
                  {rangeDetails ? <span className="strategy-card__range-info"><small>Faixa atual {rangeDetails.label}</small><strong>{formatPercent(rangeDetails.currentPercent / 100)} no intervalo anual</strong><em>Valores do grupo: {rangeDetails.priceLabel}</em></span> : <span>{signal.description}</span>}
                </footer>
              </article>
            );
          })}
        </div> : <EmptyState title={analysisIncomplete ? "Não foi possível concluir a análise" : hideCompletedBuys ? "Nenhuma operação pendente" : "Nenhum ativo encontrado"} description={analysisIncomplete ? "Há ativos sem sinal calculado por problemas nos dados. A lista vazia não confirma ausência de compras ou vendas. Consulte os ativos afetados no aviso acima." : hideCompletedBuys ? "Compras a partir de US$ 0,01 e vendas acima de US$ 10 aparecem aqui. Desative o filtro para consultar todos os ativos nas faixas de compra, mesmo sem sugestão de operação." : "Nenhum ativo nas faixas de compra ou com venda pendente corresponde aos filtros. Confira também a busca."} />}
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
              <header><TrendingDown size={19} /><span><h3>Níveis de compra</h3><p>A mínima anual representa 0% e a máxima anual representa 100%. O alvo acumulado aumenta nas faixas de menor cotação.</p></span></header>
              <BuyLevelsTable settings={levelSettings} />
              <p className="strategy-levels-section__note">Os cinco alvos partem do piso de {formatCurrency(levelSettings.minimumPositionValue)} e chegam ao teto de custo de {formatCurrency(levelSettings.maximumPositionValue)}. Acima de {formatPercent(levelSettings.buyZoneUpperPercent / 100)}, a estratégia aguarda uma faixa de compra ou um sinal de venda.</p>
            </section>

            <section className="strategy-levels-section">
              <header><TrendingUp size={19} /><span><h3>Níveis de venda</h3><p>As porcentagens de venda são aplicadas sobre a faixa negociável de {formatCurrency(levelValues.positionRange)}.</p></span></header>
              <div className="strategy-levels-list strategy-levels-list--sell">
                <article>
                  <span><small>Nível</small><strong>Próxima da máxima</strong></span>
                  <span><small>Gatilho</small><strong>Até {formatPercent(levelSettings.sellDistanceFromHighPercent / 100)} abaixo da máxima</strong></span>
                  <span className="strategy-levels-list__money"><small>Vender {formatPercent(levelSettings.initialSellPercent / 100)} da faixa</small><strong>{formatCurrency(levelValues.initialSellAmount)}</strong></span>
                </article>
                <article>
                  <span><small>Nível</small><strong>Acima da máxima</strong></span>
                  <span><small>Gatilho</small><strong>Rompimento acima de 100%</strong></span>
                  <span className="strategy-levels-list__money"><small>Vender {formatPercent(levelSettings.breakoutSellPercent / 100)} da faixa</small><strong>{formatCurrency(levelValues.breakoutSellAmount)}</strong></span>
                </article>
              </div>
              <p className="strategy-levels-section__note">Os valores acima são as parcelas de cada nível. O cartão mostra somente o valor que falta vender para atingir o saldo do nível atual: teto menos a primeira parcela próximo da máxima; teto menos as duas parcelas no rompimento. A operação preserva o piso de {formatCurrency(levelSettings.minimumPositionValue)} e só aparece quando alcança a venda mínima de {formatCurrency(levelSettings.minimumSaleAmount)}.</p>
            </section>

            <p className="asset-modal__note strategy-levels-note">Todos os valores desta tela são calculados com as configurações salvas no navegador. Ao alterar piso, teto, gatilhos ou peso da ação em Configurações, as cinco parcelas e os alvos são atualizados automaticamente.</p>
          </section>
        </div>
      )}
    </div>
  );
}
