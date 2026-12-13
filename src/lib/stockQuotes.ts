import type { PortfolioData } from "../types";

export const quoteDeployment = import.meta.env.VITE_ALPACA_DEPLOYMENT_ID?.trim();

export function quoteLabel(at?: number) {
  if (!at) return "Ações Base";
  const stamp = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/New_York", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(at);
  return `Alpaca SIP · ${stamp} NY`;
}

export async function openingQuotes(data: PortfolioData, token: string, signal?: AbortSignal, deployment = quoteDeployment) {
  if (!deployment || !data.assets.length || signal?.aborted) return data;
  try {
    const response = await fetch(`https://script.googleapis.com/v1/scripts/${encodeURIComponent(deployment)}:run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ function: "stockQuotes", parameters: [data.assets.map(asset => asset.ticker)] }),
      signal: AbortSignal.any([AbortSignal.timeout(15000), ...(signal ? [signal] : [])]),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) return data;
    const payload = await response.json();
    const result: unknown = payload?.response?.result;
    if (payload?.error || !Array.isArray(result)) return data;
    const now = Date.now();
    const quotes = new Map<string, { price: number; at: number }>();
    for (const row of result) {
      if (typeof row?.symbol !== "string" || !Number.isFinite(row.price) || row.price <= 0
        || !Number.isSafeInteger(row.at) || row.at % 60000 || row.at > now - 15 * 60000
        || row.at < now - 11 * 86400000) continue;
      quotes.set(row.symbol, row);
    }
    let latest = 0;
    let fallback = false;
    const assets = data.assets.map(asset => {
      const quote = quotes.get(asset.ticker);
      if (!quote) {
        if (asset.currentPrice > 0) fallback = true;
        return asset;
      }
      latest = Math.max(latest, quote.at);
      return { ...asset, currentPrice: quote.price, alpacaAt: quote.at };
    });
    if (!latest) return data;
    const currentQuotes = `Última barra ${quoteLabel(latest)} · atraso ≥ 15 min${fallback ? " · também Ações Base" : ""}`;
    return { ...data, assets, source: { ...data.source, currentQuotes } };
  } catch {
    return data;
  }
}
