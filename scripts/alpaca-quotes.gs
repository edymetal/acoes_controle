// Projeto Apps Script independente, executável da API restrito ao proprietário.
// Apenas esta função é pública. Nunca retornar cabeçalhos ou corpos de erro.
function stockQuotes(symbols) {
  if (!Array.isArray(symbols) || symbols.length > 100) return [];
  const tickers = [...new Set(symbols.filter(s => typeof s === "string" && /^[A-Z][A-Z0-9.-]{0,11}$/.test(s)))];
  const props = PropertiesService.getScriptProperties();
  const headers = {
    "APCA-API-KEY-ID": props.getProperty("APCA_API_KEY_ID"),
    "APCA-API-SECRET-KEY": props.getProperty("APCA_API_SECRET_KEY"),
  };
  if (!tickers.length || !Object.values(headers).every(Boolean)) return [];

  const minute = 60000;
  // O timestamp da barra marca o início. Usar apenas minutos completos.
  const cutoff = Math.floor(Date.now() / minute) * minute - 16 * minute;
  const ny = "America/New_York";
  const day = ms => Utilities.formatDate(new Date(ms), ny, "yyyy-MM-dd");
  const sessions = getJson_("https://paper-api.alpaca.markets/v2/calendar?start=" +
    day(cutoff - 10 * 86400000) + "&end=" + day(cutoff), headers);
  const sessionsAvailable = sessions.map(session => {
    const local = time => Utilities.parseDate(session.date + " " + time, ny, "yyyy-MM-dd HH:mm").getTime();
    return { open: local(session.open), close: local(session.close) };
  }).filter(s => s.open <= cutoff && s.close > s.open).sort((a, b) => b.open - a.open);
  if (!sessionsAvailable.length) return [];
  const { open, close } = sessionsAvailable[0];
  const end = Math.min(cutoff, close - minute);
  const start = Math.max(open, end - 14 * minute);
  const url = "https://data.alpaca.markets/v2/stocks/bars?feed=sip&timeframe=1Min&adjustment=raw&limit=10000" +
    "&symbols=" + encodeURIComponent(tickers.join(",")) +
    "&start=" + encodeURIComponent(new Date(start).toISOString()) +
    "&end=" + encodeURIComponent(new Date(end).toISOString());

  const quotes = new Map();
  let token = "";
  for (let page = 0; page < 5; page++) {
    const result = getJson_(url + (token ? "&page_token=" + encodeURIComponent(token) : ""), headers);
    for (const symbol of tickers) {
      const bars = result.bars && result.bars[symbol];
      if (!Array.isArray(bars)) continue;
      for (const bar of bars) {
        const at = Date.parse(bar?.t);
        if (!(at >= start && at <= end) || at % minute || at <= (quotes.get(symbol)?.at || 0)) continue;
        quotes.set(symbol, { symbol, at, price: bar.c });
      }
    }
    token = result.next_page_token;
    if (!token) return [...quotes.values()].filter(q => Number.isFinite(q.price) && q.price > 0);
  }
  return [];
}

function getJson_(url, headers) {
  const response = UrlFetchApp.fetch(url, { headers, muteHttpExceptions: true, followRedirects: false });
  if (response.getResponseCode() !== 200) throw new Error("Consulta de mercado indisponível.");
  return JSON.parse(response.getContentText());
}
