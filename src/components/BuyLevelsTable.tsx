import type { BuyStrategyLevel, StrategySettings } from "../types";
import { formatCurrency, formatPercent } from "../lib/format";
import { translate, type AppLanguage } from "../lib/i18n";
import { getStrategyLevelValues } from "../lib/settings";

export function formatBuyLevelRange(level: BuyStrategyLevel, language: AppLanguage = "pt-BR") {
  if (level.lowerPercent === null) return translate(language, "settings.buy.belowMinimum");
  const lower = formatPercent(level.lowerPercent / 100);
  const upper = formatPercent(level.upperPercent / 100);
  return level.lowerPercent === 0 ? `${lower} – ${upper}`
    : `${translate(language, "settings.buy.above")} ${lower} ${translate(language, "settings.buy.to")} ${upper}`;
}

export function BuyLevelsTable({ settings, language = "pt-BR" }: { settings: StrategySettings; language?: AppLanguage }) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const { buyLevels } = getStrategyLevelValues(settings);
  return <div className="table-wrap buy-levels-table" role="region" aria-label={t("settings.buy.preview")} tabIndex={0}>
    <table>
      <caption>{t("settings.buy.preview")}</caption>
      <thead><tr><th scope="col">{t("settings.buy.entry")}</th><th scope="col">{t("settings.buy.range")}</th><th scope="col">{t("settings.buy.installment")}</th><th scope="col">{t("settings.buy.target")}</th></tr></thead>
      <tbody>{buyLevels.map((level) => <tr key={level.entry}>
        <th scope="row">{level.entry} {t("settings.buy.of")} 5</th>
        <td>{formatBuyLevelRange(level, language)}</td>
        <td><span className="privacy-value">{formatCurrency(level.amount)}</span></td>
        <td><strong className="privacy-value">{formatCurrency(level.targetPositionValue)}</strong></td>
      </tr>)}</tbody>
    </table>
    <p className="strategy-levels-section__note">{t("settings.buy.note")}</p>
  </div>;
}
