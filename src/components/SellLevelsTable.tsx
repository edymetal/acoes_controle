import type { SellStrategyLevel, StrategySettings } from "../types";
import { formatCurrency, formatPercent } from "../lib/format";
import { translate, type AppLanguage, type TranslationKey } from "../lib/i18n";
import { getStrategyLevelValues } from "../lib/settings";

export function formatSellLevelRange(level: SellStrategyLevel, language: AppLanguage = "pt-BR") {
  if (level.exit === 3) return translate(language, "settings.sell.aboveHigh");
  return translate(language, level.exit === 1 ? "settings.sell.firstRange" : "settings.sell.secondRange")
    .replace("{start}", formatPercent(level.startDistancePercent / 100))
    .replace("{end}", formatPercent(level.endDistancePercent / 100));
}

export function SellLevelsTable({ settings, language = "pt-BR" }: { settings: StrategySettings; language?: AppLanguage }) {
  const t = (key: TranslationKey) => translate(language, key);
  const { sellLevels } = getStrategyLevelValues(settings);
  return <div className="table-wrap sell-levels-table" role="region" aria-label={t("settings.sell.preview")} tabIndex={0}>
    <table>
      <caption>{t("settings.sell.preview")}</caption>
      <thead><tr><th scope="col">{t("settings.sell.exit")}</th><th scope="col">{t("settings.sell.range")}</th><th scope="col">{t("settings.sell.installment")}</th><th scope="col">{t("settings.sell.target")}</th></tr></thead>
      <tbody>{sellLevels.map((level) => <tr key={level.exit}>
        <th scope="row">{level.exit} {t("settings.sell.of")} 3</th>
        <td>{formatSellLevelRange(level, language)}</td>
        <td><span className="privacy-value">{formatCurrency(level.amount)}</span> · {formatPercent(level.sharePercent / 100)}</td>
        <td><strong className="privacy-value">{formatCurrency(level.targetPositionValue)}</strong></td>
      </tr>)}</tbody>
    </table>
    <p className="strategy-levels-section__note">{t("settings.sell.note")}</p>
  </div>;
}
