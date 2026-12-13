import { afterEach, expect, it, vi } from "vitest";
import { buildSpreadsheetData } from "./sheetSync";
import { openingQuotes, quoteLabel } from "./stockQuotes";

const ranges = Array.from({ length: 11 }, () => ({ values: [] as (string | number)[][] }));
ranges[2].values = ["AAA", "BBB", "CCC"].map(symbol => [symbol, symbol, "", "", "", 11, 9, 10, 12, "NYSE"]);
const data = buildSpreadsheetData(ranges, null, new Date().toISOString(), []).portfolio;
const at = Math.floor(Date.now() / 60000) * 60000 - 20 * 60000;
afterEach(() => vi.unstubAllGlobals());

it("aplica somente preços válidos do lote e preserva histórico e dados originais", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ response: { result: [
    { symbol: "AAA", price: 15, at }, { symbol: "BBB", price: -1, at },
    { symbol: "CCC", price: 88, at: at + 20 * 60000 },
  ] } }));
  vi.stubGlobal("fetch", fetch);
  const result = await openingQuotes(data, "token", undefined, "deployment");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetch.mock.calls[0][1].body).parameters).toEqual([["AAA", "BBB", "CCC"]]);
  expect(result.assets.map(a => a.currentPrice)).toEqual([15, 11, 11]);
  expect(result.assets[0].annual).toBe(data.assets[0].annual);
  expect(data.assets[0].currentPrice).toBe(11);
  expect(quoteLabel(result.assets[0].alpacaAt)).toContain("NY");
  expect(quoteLabel(result.assets[1].alpacaAt)).toBe("Ações Base");
});

it("preserva toda a base sem configuração, em falhas HTTP, de rede ou do executável", async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ error: {} })).mockResolvedValueOnce(Response.json({ response: { result: [] } }));
  vi.stubGlobal("fetch", fetch);
  expect(await openingQuotes(data, "token", undefined, "")).toBe(data);
  expect(fetch).not.toHaveBeenCalled();
  for (let i = 0; i < 4; i++) expect(await openingQuotes(data, "token", undefined, "id")).toBe(data);
});

it("consulta só na abertura, mesmo com sincronização manual posterior", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_ALPACA_DEPLOYMENT_ID", "test");
  try {
    const { syncSpreadsheetData: sync } = await import("./sheetSync");
    const fetch = vi.fn(async (url: string) => Response.json(url.includes("script.googleapis.com")
      ? { response: { result: [{ symbol: "AAA", price: 17, at }] } } : { valueRanges: ranges }));
    vi.stubGlobal("fetch", fetch);
    const initial = await sync("token");
    expect(initial.portfolio.assets[0].currentPrice).toBe(17);
    await sync("token", initial.portfolio);
    expect(fetch.mock.calls.filter(([url]) => url.includes("script.googleapis.com"))).toHaveLength(1);
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
