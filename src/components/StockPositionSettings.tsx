import { useRef, useState } from "react";
import { Check, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { formatCurrency } from "../lib/format";
import { translate, type AppLanguage, type TranslationKey } from "../lib/i18n";
import { getAssetStrategySettings, getPositionSizePercent, getStrategyLevelValues, normalizeStrategySettings } from "../lib/settings";
import type { Asset, StrategySettings } from "../types";

interface StockPositionSettingsProps {
  assets: Asset[];
  settings: StrategySettings;
  language: AppLanguage;
  onChange: (sizes: Record<string, number>) => void;
}

const normalizeSearch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function StockPositionSettings({ assets, settings, language, onChange }: StockPositionSettingsProps) {
  const [ticker, setTicker] = useState("");
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const t = (key: TranslationKey) => translate(language, key);
  const normalized = normalizeStrategySettings(settings);
  const percent = ticker ? getPositionSizePercent(normalized, ticker) : 100;
  const customized = Object.keys(normalized.positionSizeByTicker).sort();
  const tickers = [...new Set([...assets.map((asset) => asset.ticker), ...customized])].sort();
  const assetNames = new Map(assets.map((asset) => [asset.ticker, asset.name]));
  const searchTerms = normalizeSearch(search).split(/\s+/).filter(Boolean);
  const matches = tickers.filter((symbol) => {
    const text = normalizeSearch(`${symbol} ${assetNames.get(symbol) ?? ""}`);
    return searchTerms.every((term) => text.includes(term));
  });
  const adjusted = getAssetStrategySettings(normalized, ticker);
  const baseLevels = getStrategyLevelValues(normalized);
  const levels = getStrategyLevelValues(adjusted);
  const rows: Array<[string, number, number, number?, number?]> = [
    [t("settings.minimumValue"), normalized.minimumPositionValue, adjusted.minimumPositionValue],
    [t("settings.maximumValue"), normalized.maximumPositionValue, adjusted.maximumPositionValue],
    [t("settings.buy.budget"), baseLevels.positionRange, levels.positionRange],
    ...baseLevels.buyLevels.map((level, index): [string, number, number, number, number] => [
      `${t("settings.buy.entry")} ${level.entry} ${t("settings.buy.of")} 5`,
      level.targetPositionValue, levels.buyLevels[index].targetPositionValue, level.amount, levels.buyLevels[index].amount,
    ]),
    ...baseLevels.sellLevels.map((level, index): [string, number, number, number, number] => [
      `${t("settings.sell.exit")} ${level.exit} ${t("settings.sell.of")} 3`,
      level.targetPositionValue, levels.sellLevels[index].targetPositionValue, level.amount, levels.sellLevels[index].amount,
    ]),
    [t("settings.minimumSale"), normalized.minimumSaleAmount, adjusted.minimumSaleAmount],
  ];

  const update = (symbol: string, value: number) => {
    const sizes = { ...settings.positionSizeByTicker };
    if (value === 100) delete sizes[symbol];
    else sizes[symbol] = value;
    onChange(sizes);
  };

  return <section className="panel settings-panel settings-anchor stock-position-settings" id="settings-stock-position">
    <div className="panel__header"><div><h2><SlidersHorizontal size={19} /> {t("settings.sizing.title")}</h2><p>{t("settings.sizing.description")}</p></div></div>
    <label className="stock-position-settings__search-label" htmlFor="stock-position-search">{t("settings.sizing.asset")}</label>
    <div className="stock-position-settings__search">
      <Search size={18} aria-hidden="true" />
      <input ref={searchInput} id="stock-position-search" type="search" autoComplete="off" value={search}
        placeholder={t("settings.sizing.search")} aria-controls="stock-position-results" aria-describedby="stock-position-result-count"
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && matches.length === 1) {
            event.preventDefault();
            setTicker(matches[0]);
          }
        }} />
      {search && <button type="button" aria-label={t("settings.sizing.clearSearch")} onClick={() => { setSearch(""); searchInput.current?.focus(); }}><X size={16} /></button>}
    </div>
    <p className="stock-position-settings__result-count" id="stock-position-result-count" role="status">{matches.length} {t(matches.length === 1 ? "settings.sizing.result" : "settings.sizing.results")}</p>
    <ul className="stock-position-settings__results" id="stock-position-results" aria-label={t("settings.sizing.asset")}>
      {matches.length ? matches.map((symbol) => <li key={symbol}>
        <button type="button" aria-pressed={ticker === symbol} onClick={() => setTicker(symbol)}>
          <span><strong>{symbol}</strong><small>{assetNames.get(symbol) ?? t("settings.sizing.noName")}</small></span>
          <span className="stock-position-settings__result-weight">{ticker === symbol && <Check size={15} aria-hidden="true" />}{getPositionSizePercent(normalized, symbol) === 100 ? t("settings.sizing.default") : `${getPositionSizePercent(normalized, symbol)}%`}</span>
        </button>
      </li>) : <li className="stock-position-settings__no-results"><Search size={20} aria-hidden="true" /><strong>{t("settings.sizing.noResults")}</strong><span>{t("settings.sizing.tryAgain")}</span></li>}
    </ul>
    <p className="stock-position-settings__hint">{t("settings.sizing.explanation")}</p>
    {ticker && <>
      <div className="stock-position-settings__editor">
        <div className="stock-position-settings__weight"><label htmlFor="stock-position-percent">{t("settings.sizing.weight")} · {ticker}</label>
          <span><input id="stock-position-percent" type="number" min={10} max={500} step={1}
            value={settings.positionSizeByTicker?.[ticker] ?? 100}
            onChange={(event) => update(ticker, event.target.value === "" ? 100 : Number(event.target.value))}
            onBlur={() => update(ticker, percent)} /><b>%</b></span>
        </div>
        <input type="range" min={10} max={500} step={1} value={percent} aria-label={`${t("settings.sizing.weight")} ${ticker}`} onChange={(event) => update(ticker, Number(event.target.value))} />
        <div className="stock-position-settings__presets" role="group" aria-label={t("settings.sizing.weight")}>
          {[50, 100, 150, 200].map((value) => <button key={value} type="button" aria-pressed={percent === value} onClick={() => update(ticker, value)}>{value}%</button>)}
        </div>
        <p>{t("settings.sizing.scope")}</p>
      </div>
      <div className="table-wrap stock-position-settings__preview" role="region" aria-label={t("settings.sizing.preview")} tabIndex={0}>
        <table><caption>{t("settings.sizing.preview")} · {ticker} · {percent}%</caption>
          <thead><tr><th scope="col">{t("settings.sizing.rule")}</th><th scope="col">{t("settings.sizing.base")}</th><th scope="col">{t("settings.sizing.adjusted")}</th></tr></thead>
          <tbody>{rows.map(([label, base, value, baseAmount, amount]) => <tr key={label}><th scope="row">{label}</th><td><span className="privacy-value">{formatCurrency(base)}{baseAmount !== undefined && <small className="buy-level-installment">{t("settings.buy.installment")} {formatCurrency(baseAmount)}</small>}</span></td><td><strong className="privacy-value">{formatCurrency(value)}{amount !== undefined && <small className="buy-level-installment">{t("settings.buy.installment")} {formatCurrency(amount)}</small>}</strong></td></tr>)}</tbody>
        </table>
      </div>
      <button className="text-button stock-position-settings__reset" type="button" onClick={() => update(ticker, 100)}><RotateCcw size={14} />{t("settings.sizing.reset")}</button>
      <p className="stock-position-settings__hint">{t("settings.sizing.note")}</p>
    </>}
    <div className="stock-position-settings__customized">
      <h3>{t("settings.sizing.customized")}</h3>
      {customized.length ? <ul>{customized.map((symbol) => <li key={symbol}>
        <button type="button" aria-label={`${t("settings.sizing.edit")} ${symbol}`} onClick={() => setTicker(symbol)}><strong>{symbol}</strong><span>{getPositionSizePercent(normalized, symbol)}%</span></button>
        <button type="button" aria-label={`${t("settings.sizing.remove")} ${symbol}`} onClick={() => update(symbol, 100)}><RotateCcw size={15} /></button>
      </li>)}</ul> : <p>{t("settings.sizing.empty")}</p>}
    </div>
  </section>;
}
