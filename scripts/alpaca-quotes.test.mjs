import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

const code = readFileSync(new URL("./alpaca-quotes.gs", import.meta.url), "utf8");

function simulate(now, responses) {
  const fetch = vi.fn(() => {
    const response = responses.shift();
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify(response) };
  });
  const stockQuotes = runInNewContext(code + "\nstockQuotes", {
    Date: class extends Date { static now() { return Date.parse(now); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => "test" }) },
    Utilities: {
      formatDate: (date, timeZone) => date.toLocaleDateString("en-CA", { timeZone }),
      parseDate: value => new Date(value.replace(" ", "T") + ":00-05:00"),
    },
    UrlFetchApp: { fetch },
  });
  return { stockQuotes, fetch };
}

const session = { date: "2026-11-27", open: "09:30", close: "13:00" };
it("usa o pregão reduzido anterior no fim de semana e ignora after-hours", () => {
  const { stockQuotes, fetch } = simulate("2026-11-29T16:00Z", [[session], {
    bars: { AAA: [{ c: 15, t: "2026-11-27T17:59Z" }, { c: 30, t: "2026-11-27T18:00Z" }] },
    next_page_token: "next",
  }, { bars: { BBB: [{ c: 0, t: "2026-11-27T17:59Z" }] } }]);
  expect(stockQuotes(["AAA", "BBB"])).toEqual([{ symbol: "AAA", price: 15, at: Date.parse("2026-11-27T17:59Z") }]);
  const params = new URL(fetch.mock.calls[1][0]).searchParams;
  expect(params.get("end")).toBe("2026-11-27T17:59:00.000Z");
  expect(params.get("symbols")).toBe("AAA,BBB");
  expect(fetch.mock.calls[2][0]).toContain("page_token=next");
});

it("busca 38 ativos em uma requisição SIP com minuto completo e atraso mínimo", () => {
  const { stockQuotes, fetch } = simulate("2026-11-27T14:47:20Z", [[session], { bars: {} }]);
  stockQuotes(Array.from({ length: 38 }, (_, i) => "A" + i));
  expect(fetch).toHaveBeenCalledTimes(2);
  const params = new URL(fetch.mock.calls[1][0]).searchParams;
  expect(params.get("feed")).toBe("sip");
  expect(params.get("symbols").split(",")).toHaveLength(38);
  expect(params.get("start")).toBe("2026-11-27T14:30:00.000Z");
  expect(params.get("end")).toBe("2026-11-27T14:31:00.000Z");
});
