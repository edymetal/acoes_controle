const FIRST_ROW = 6;
export const FIXED_INCOME_RANGES = {
  investments: `'Fixa Hist'!B${FIRST_ROW}:Q`,
  usdRate: "'Dólar'!G5",
};

function numeric(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function sheetDate(value) {
  const serial = numeric(value);
  if (serial === null) return null;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86_400) * 1_000);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

export function mapFixedIncomeInvestments(rows, warnings) {
  let periodInMonths = true;
  const investments = [];

  for (const [index, row] of rows.entries()) {
    if (!row?.length) continue;
    if (text(row[0]).toUpperCase() === "RISCO" && text(row[1]).toUpperCase() === "TIPO") {
      periodInMonths = /\bmeses\b/i.test(text(row[8]));
      continue;
    }

    const type = text(row[1]);
    const name = text(row[2]);
    const maturityDate = sheetDate(row[6]);
    const investedAmount = numeric(row[9]);
    if (!type && !name && investedAmount === null && !maturityDate) continue;

    const sheetRow = index + FIRST_ROW;
    const purchaseDate = sheetDate(row[10]);
    const netAmount = numeric(row[14]);
    const profit = numeric(row[15]);
    if (!type || !name || !maturityDate || !purchaseDate || investedAmount === null || investedAmount <= 0
      || netAmount === null || netAmount < 0 || profit === null) {
      warnings.push(`Ativo de renda fixa inválido na linha ${sheetRow} da aba Fixa Hist.`);
      continue;
    }

    investments.push({
      id: `fixed-income-${sheetRow}`,
      risk: numeric(row[0]),
      type,
      name,
      fgcGuarantee: /^sim$/i.test(text(row[4])),
      yield: numeric(row[5]) ?? text(row[5]),
      maturityDate,
      lockupDate: sheetDate(row[7]),
      periodMonths: periodInMonths ? numeric(row[8]) : null,
      investedAmount,
      purchaseDate,
      grossAmount: numeric(row[11]),
      taxAmount: numeric(row[12]),
      taxRate: numeric(row[13]),
      netAmount,
      profit,
    });
  }

  return investments;
}
