import type { CSSProperties } from "react";
import { ArrowRight, BadgeDollarSign, CircleDollarSign, Landmark, Layers3, TrendingUp, WalletCards } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type LabelProps } from "recharts";
import type { PageId } from "../components/Shell";
import { chartTooltipStyles } from "../components/chartTheme";
import { MonthlyActivityIndicator } from "../components/MonthlyActivityIndicator";
import { DataHealthNotice, EmptyState, MetricCard, Section, SignalBadge, StockLogo, Value } from "../components/Ui";
import { formatCurrency, formatNumber, formatPercent, formatTransactionDate, toneForValue } from "../lib/format";
import { getAnnualRealizedProfit, getStrategySignal } from "../lib/portfolio";
import type { PortfolioData, PortfolioModel, StrategySettings } from "../types";

const CHART_COLORS = ["#56d8ff", "#7c8cff", "#37dda2", "#b584ff", "#ffb86b", "#f8799b", "#4eb6a5", "#8ca5c7"];

const annualPercentageWidth = (label: string) => Math.max(50, label.length * 8 + 16);

function renderAnnualPercentage({ value, viewBox }: LabelProps) {
  if (typeof value !== "number" || !viewBox || !("width" in viewBox)) return <></>;

  const { x = 0, y = 0, width = 0, height = 0 } = viewBox;
  const label = formatPercent(value);
  const badgeWidth = annualPercentageWidth(label);
  const centerY = y + (height < 0 ? 17 : -17);

  return (
    <g className={`annual-profit-percentage dashboard-percentage--${toneForValue(value)}`} transform={`translate(${x + width / 2}, ${centerY})`} pointerEvents="none">
      <rect x={-badgeWidth / 2} y={-10} width={badgeWidth} height={20} rx={10} />
      <text textAnchor="middle" dominantBaseline="central">{label}</text>
    </g>
  );
}

interface DashboardProps {
  data: PortfolioData;
  model: PortfolioModel;
  settings: StrategySettings;
  onNavigate: (page: PageId) => void;
}

export function Dashboard({ data, model, settings, onNavigate }: DashboardProps) {
  const { metrics, positions, transactions } = model;
  const quotedPositions = positions.filter((position) => position.quoteAvailable && position.accountingReliable);
  const valuationComplete = model.health.valuation === "complete";
  const accountingComplete = model.health.accounting === "complete";
  const financialResultsComplete = valuationComplete && accountingComplete;
  const allocation = quotedPositions.slice(0, 7).map((position, index) => ({
    name: position.ticker,
    value: position.marketValue,
    color: CHART_COLORS[index],
  }));
  const allocationColors = new Map(allocation.map((entry) => [entry.name, entry.color]));
  const largest = quotedPositions.slice(0, 3);
  const smallest = quotedPositions.slice(Math.max(largest.length, quotedPositions.length - 3)).reverse();
  const allocationGroups = [
    { title: "Maiores ativos", positions: largest },
    { title: "Menores ativos", positions: smallest },
  ].filter((group) => group.positions.length > 0);
  const pnl = [...positions]
    .filter((position) => position.quoteAvailable && position.accountingReliable)
    .sort((a, b) => Math.abs(b.unrealized) - Math.abs(a.unrealized))
    .slice(0, 7)
    .map((position) => ({ ticker: position.ticker, value: position.unrealized }));
  const annualRealizedProfit = accountingComplete ? getAnnualRealizedProfit(transactions, metrics.openCost).map((item) => ({
    ...item,
    percentageLabel: item.shareOfInvestment === null ? "" : formatPercent(item.shareOfInvestment),
  })) : [];
  const annualLabelWidth = annualRealizedProfit.reduce((width, item) => Math.max(width, annualPercentageWidth(item.percentageLabel)), 50);
  const annualChartMinWidth = 72 + (annualLabelWidth + 14) * annualRealizedProfit.length;
  const positionsByTicker = new Map(positions.map((position) => [position.ticker, position]));
  const strategy = data.assets.map((asset) => {
    const position = positionsByTicker.get(asset.ticker);
    const accountingReliable = !model.health.ambiguousTransactionTickers.includes(asset.ticker);
    return { asset, signal: getStrategySignal(asset, settings, position?.marketValue ?? 0, position?.costBasis ?? 0, accountingReliable) };
  });
  const buySignals = strategy.filter((item) => item.signal.kind === "buy").sort((a, b) => b.signal.strength - a.signal.strength);
  const sellSignals = strategy.filter(({ asset, signal }) =>
    (signal.kind === "breakout" || signal.kind === "sell") && signal.actionAmount > 0 && positionsByTicker.has(asset.ticker));
  const hasUnavailableSignals = strategy.some((item) => item.signal.kind === "unavailable");

  return (
    <div className="page-stack">
      <DataHealthNotice model={model} />
      <section className="hero-card">
        <div>
          <span className="eyebrow">{financialResultsComplete ? "VALOR ATUAL DA CARTEIRA" : "VALOR CONHECIDO DA CARTEIRA (PARCIAL)"}</span>
          <strong>{formatCurrency(metrics.marketValue)}</strong>
          {financialResultsComplete ? <p>
            <Value value={metrics.unrealizedProfit}>{formatCurrency(metrics.unrealizedProfit)} ({formatPercent(metrics.openReturn)})</Value>
            <span> de resultado nas posições abertas</span>
          </p> : <p>Resultado em aberto indisponível enquanto faltam cotações.</p>}
        </div>
        <div className="hero-card__summary">
          <span><small>Custo atual</small><strong>{accountingComplete ? formatCurrency(metrics.openCost) : "Indisponível"}</strong></span>
          <span><small>Posições</small><strong>{metrics.openPositions}</strong></span>
          <span><small>Ativos monitorados</small><strong>{metrics.assetCount}</strong></span>
        </div>
      </section>

      <section className="metrics-grid">
        <MetricCard label="Total histórico comprado" value={formatCurrency(metrics.historicalPurchases)} icon={<WalletCards size={19} />} helper="Aportes acumulados" accent="blue" />
        <MetricCard label="Lucro realizado" value={accountingComplete ? formatCurrency(metrics.realizedProfit) : "Indisponível"} icon={<BadgeDollarSign size={19} />} helper={accountingComplete ? "Em operações encerradas" : "Ordem das operações ambígua"} change={accountingComplete ? metrics.realizedProfit : undefined} accent="green" />
        <MetricCard label="Resultado em aberto" value={financialResultsComplete ? formatCurrency(metrics.unrealizedProfit) : "Indisponível"} icon={<TrendingUp size={19} />} helper={financialResultsComplete ? formatPercent(metrics.openReturn) : "Base financeira incompleta"} change={financialResultsComplete ? metrics.unrealizedProfit : undefined} accent="violet" />
        <MetricCard label="Resultado total" value={financialResultsComplete ? formatCurrency(metrics.totalProfit) : "Indisponível"} icon={<CircleDollarSign size={19} />} helper={financialResultsComplete ? `${formatPercent(metrics.totalReturnOnPurchases)} sobre compras` : "Base financeira incompleta"} change={financialResultsComplete ? metrics.totalProfit : undefined} accent="amber" />
      </section>

      <MonthlyActivityIndicator model={model} />

      <section className="dashboard-grid">
        <Section title="Distribuição da carteira" subtitle="Participação por valor de mercado" className="chart-panel">
          <div className="donut-layout">
            <div className="chart-box chart-box--donut">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={allocation} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={3} stroke="none">
                    {allocation.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                  </Pie>
                  <Tooltip {...chartTooltipStyles} formatter={(value) => formatCurrency(Number(value))} />
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-center"><Layers3 size={17} /><strong>{quotedPositions.length}</strong><small>cotadas</small></div>
            </div>
            <div className="allocation-legend">
              {allocationGroups.map((group) => (
                <section key={group.title} className="allocation-legend__group">
                  <h3>{group.title}</h3>
                  <div className="chart-legend">
                    {group.positions.map((position) => (
                      <div key={position.ticker} style={{ "--allocation-color": allocationColors.get(position.ticker) } as CSSProperties}>
                        <span className="legend-dot" aria-hidden="true" />
                        <strong>{position.ticker}</strong>
                        <small className="dashboard-percentage privacy-value">{formatPercent(position.allocation)}</small>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Resultado por posição" subtitle="Maiores impactos no resultado em aberto" className="chart-panel">
          <div className="chart-box chart-box--bar">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pnl} margin={{ top: 10, right: 10, left: 4, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#203149" strokeDasharray="4 5" />
                <XAxis dataKey="ticker" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 14 }} />
                <YAxis axisLine={false} tickLine={false} width={58} tick={{ fill: "var(--muted)", fontSize: 13 }} tickFormatter={(value) => `$${Math.round(Number(value))}`} />
                <Tooltip {...chartTooltipStyles} formatter={(value) => formatCurrency(Number(value))} cursor={{ fill: "rgba(255,255,255,.025)" }} />
                <Bar dataKey="value" radius={[5, 5, 3, 3]}>
                  {pnl.map((item) => <Cell key={item.ticker} fill={item.value >= 0 ? "#37dda2" : "#f8799b"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Section>

        <Section title="Lucro realizado por ano" subtitle="Lucro em USD e percentual sobre o custo atual das posições em ações" className="chart-panel chart-panel--wide">
          {annualRealizedProfit.length ? <div className="annual-profit-chart" tabIndex={0} role="region" aria-label="Gráfico de lucro realizado por ano">
            <div className="chart-box chart-box--annual" style={{ minWidth: annualChartMinWidth }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={annualRealizedProfit} margin={{ top: 8, right: 10, left: 4, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#203149" strokeDasharray="4 5" />
                  <XAxis dataKey="year" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 14 }} />
                  <YAxis axisLine={false} tickLine={false} width={58} padding={{ top: 28, bottom: 28 }} tick={{ fill: "var(--muted)", fontSize: 13 }} tickFormatter={(value) => `$${Math.round(Number(value))}`} />
                  <Tooltip {...chartTooltipStyles} formatter={(value, _name, entry) => {
                    const profit = Number(value);
                    return <span className="annual-profit-tooltip__value">
                      {formatCurrency(profit)}
                      {entry.payload?.percentageLabel && <small className={`dashboard-percentage dashboard-percentage--${toneForValue(profit)}`}>{entry.payload.percentageLabel}</small>}
                    </span>;
                  }} cursor={{ fill: "rgba(255,255,255,.025)" }} />
                  <Bar name="Lucro realizado" dataKey="value" minPointSize={1} maxBarSize={72} radius={[5, 5, 3, 3]}>
                    {annualRealizedProfit.map((item) => <Cell key={item.year} fill={item.value >= 0 ? "#37dda2" : "#f8799b"} />)}
                    <LabelList dataKey="shareOfInvestment" content={renderAnnualPercentage} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div> : <EmptyState title={accountingComplete ? "Nenhum ano disponível" : "Resultado anual indisponível"} description={accountingComplete ? "As movimentações anuais aparecerão quando houver dados processados." : "Informe horários distintos para as compras e vendas registradas no mesmo dia."} />}
        </Section>
      </section>

      <section className="dashboard-grid dashboard-grid--lower">
        <Section
          title="Sinais em destaque"
          subtitle={`${buySignals.length} ${buySignals.length === 1 ? "sinal" : "sinais"} de compra · ${sellSignals.length} ${sellSignals.length === 1 ? "venda pendente" : "vendas pendentes"}`}
          sensitiveSubtitle
          action={<button className="text-button" type="button" onClick={() => onNavigate("strategy")}>Ver estratégia <ArrowRight size={15} /></button>}
        >
          {buySignals.length || sellSignals.length ? <div className="signal-list">
            {[...buySignals.slice(0, 3), ...sellSignals.slice(0, 2)].map(({ asset, signal }) => (
              <div className="signal-row" key={asset.ticker}>
                <StockLogo ticker={asset.ticker} />
                <span className="signal-row__name"><strong>{asset.ticker}</strong><small>{asset.name}</small></span>
                <SignalBadge signal={signal} />
                <span className="signal-row__price">
                  <strong>{signal.actionAmount > 0 ? `${signal.kind === "buy" ? "Comprar" : "Vender"} ${formatCurrency(signal.actionAmount)}` : formatCurrency(asset.currentPrice)}</strong>
                  <small>{signal.kind === "buy" ? `Alvo do nível ${formatCurrency(signal.targetPositionValue ?? 0)}` : signal.description}</small>
                </span>
              </div>
            ))}
          </div> : <EmptyState
            title="Nenhum sinal disponível"
            description={hasUnavailableSignals
              ? "Os sinais reaparecerão quando as estatísticas anuais forem atualizadas com dados válidos."
              : "Nenhum ativo está nas faixas configuradas para compra ou venda."}
          />}
        </Section>

        <Section
          title="Movimentações recentes"
          subtitle={`${transactions.length} registros processados`}
          sensitiveSubtitle
          action={<button className="text-button" type="button" onClick={() => onNavigate("history")}>Ver histórico <ArrowRight size={15} /></button>}
        >
          <div className="compact-table">
            {transactions.slice(0, 6).map((item) => (
              <div key={item.id}>
                <span className={`transaction-icon transaction-icon--${item.type}`}>{item.type === "buy" ? "+" : "−"}</span>
                <span><strong>{item.ticker}</strong><small>{formatTransactionDate(item.date, item.time)}</small></span>
                <span><strong>{formatCurrency(item.total)}</strong><small>{formatNumber(item.quantity)} ações</small></span>
              </div>
            ))}
          </div>
          <div className="source-strip"><Landmark size={15} /> Cotações atuais provenientes da planilha Google Sheets</div>
        </Section>
      </section>
    </div>
  );
}
