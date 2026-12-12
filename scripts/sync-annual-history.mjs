import { readFile } from "node:fs/promises";
import { batchGetValues, sheetsRequest } from "./google-sheets-client.mjs";
import { annualDateRange, annualStatsRow, ANNUAL_HISTORY_HEADER, createMassiveHistoryClient, marketDate } from "./annual-market-history.mjs";
import { ANNUAL_MARKET_HISTORY_RANGE, ANNUAL_MARKET_HISTORY_SHEET, mapAnnualMarketHistory } from "../src/lib/annualMarketHistoryCore.mjs";

const spreadsheetId = "1cdPXA3O0DoSfOILOpc7GZjWHI7tHnhgRH9aMXdU-_F0";
const apiKey = process.env.MASSIVE_API_KEY?.trim() || (await readFile("auth/massive-api-key.txt", "utf8")).trim();
if (!apiKey) throw new Error("Configure MASSIVE_API_KEY para atualizar os preços anuais.");
const metadata = await sheetsRequest({ spreadsheetId, resource: "?fields=sheets.properties" });
const historySheet = metadata.sheets.find((sheet) => sheet.properties.title === ANNUAL_MARKET_HISTORY_SHEET)?.properties;
const columnCount = ANNUAL_HISTORY_HEADER.length;
if (!historySheet) {
  await sheetsRequest({ spreadsheetId, resource: ":batchUpdate", method: "POST", body: { requests: [
    { addSheet: { properties: { title: ANNUAL_MARKET_HISTORY_SHEET, gridProperties: { rowCount: 1000, columnCount, frozenRowCount: 1 } } } },
  ] } });
} else if (historySheet.gridProperties.columnCount < columnCount) {
  await sheetsRequest({ spreadsheetId, resource: ":batchUpdate", method: "POST", body: { requests: [
    { updateSheetProperties: { properties: { sheetId: historySheet.sheetId, gridProperties: { columnCount } }, fields: "gridProperties.columnCount" } },
  ] } });
}
const input = await batchGetValues({ spreadsheetId, ranges: ["'Ações Base'!H13:H1000", ANNUAL_MARKET_HISTORY_RANGE], valueRenderOption: "UNFORMATTED_VALUE" });
const tickers = [...new Set((input.valueRanges[0].values ?? [])
  .map(([symbol]) => typeof symbol === "string" ? symbol.trim().toUpperCase() : "")
  .filter((symbol) => /^[A-Z0-9][A-Z0-9._-]*$/.test(symbol)))];
if (!tickers.length) throw new Error("Nenhum ativo válido encontrado; os preços anuais existentes foram preservados.");
const previous = new Map((input.valueRanges[1].values ?? []).filter((row) => row[0]).map((row) => [row[0], row]));
const validPrevious = mapAnnualMarketHistory(input.valueRanges[1].values ?? [], new Date().toISOString(), []);
const load = createMassiveHistoryClient(apiKey);
const range = annualDateRange();
let updated = 0;
let failed = 0;
const rows = [];
for (const [index, ticker] of tickers.entries()) {
  const cached = validPrevious.has(ticker) ? previous.get(ticker) : undefined;
  const cachedStats = validPrevious.get(ticker);
  if (cached && cachedStats?.lastClose && !cachedStats.isFallback && cachedStats.periodStart === range.from && marketDate(Date.parse(cachedStats.asOf)) === marketDate(Date.now())) {
    rows.push(cached);
  } else {
    try {
      rows.push(annualStatsRow(await load(ticker, range)));
      updated++;
    } catch (error) {
      if (error.message.includes("chave da Massive")) throw error;
      failed++;
      if (cached) rows.push(cached);
    }
  }
  console.log(`Histórico anual: ${index + 1}/${tickers.length} processados.`);
}
if (!rows.length) throw new Error("Nenhum histórico anual válido; a aba existente foi preservada.");
// Limpa a coluna de fechamento de linhas legadas ou removidas para não misturar cotações entre tickers.
const values = [ANNUAL_HISTORY_HEADER, ...rows.map((row) => ANNUAL_HISTORY_HEADER.map((_, index) => row[index] ?? ""))];
while (values.length < 1000) values.push(Array(columnCount).fill(""));
const writeRange = `'${ANNUAL_MARKET_HISTORY_SHEET}'!A1:K1000`;
await sheetsRequest({ spreadsheetId, resource: `/values/${encodeURIComponent(writeRange)}?valueInputOption=RAW`, method: "PUT", body: { range: writeRange, majorDimension: "ROWS", values } });
console.log(`Preços anuais gravados somente na planilha privada: ${updated} atualizados, ${failed} indisponíveis, ${rows.length} disponíveis.`);
if (failed) process.exitCode = 1;
