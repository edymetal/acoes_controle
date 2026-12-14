import type { StrategySettings } from "../types";
import { normalizePositionSizes } from "./settings";

type Sizes = StrategySettings["positionSizeByTicker"];

// Firebase proíbe pontos nas chaves e interpreta sequências numéricas como arrays.
// O marcador permanece mesmo quando o último peso é removido.
export function encodePositions(sizes: Sizes) {
  const weights = Object.fromEntries(Object.entries(normalizePositionSizes(sizes))
    .map(([symbol, value]) => ["w_" + symbol.replaceAll(".", "_"), value]));
  return { version: 1, weights };
}

export function migratePositions(current: unknown, local: Sizes) {
  if (current !== null || !Object.keys(local).length) return undefined;
  return encodePositions(local);
}

export function decodePositions(value: unknown): Sizes {
  if (!value || typeof value !== "object" || !("version" in value) || value.version !== 1) {
    throw new Error("Formato de posições desconhecido");
  }
  if (!("weights" in value)) return {};
  if (!value.weights || typeof value.weights !== "object") throw new Error("Pesos inválidos");
  const entries = Object.entries(value.weights);
  const sizes = normalizePositionSizes(Object.fromEntries(entries.map(([key, weight]) =>
    [key.slice(2).replaceAll("_", "."), weight])));
  const encoded = encodePositions(sizes);
  if (entries.some(([key, weight]) => encoded.weights[key] !== weight)) throw new Error("Peso inválido");
  return sizes;
}

// Aplica somente os símbolos editados sobre a versão mais recente.
export function mergePositions(base: Sizes, draft: Sizes, latest: Sizes): Sizes {
  const merged = { ...latest };
  for (const ticker of new Set([...Object.keys(base), ...Object.keys(draft)])) {
    if (base[ticker] === draft[ticker]) continue;
    if (draft[ticker] === undefined) delete merged[ticker];
    else merged[ticker] = draft[ticker];
  }
  return merged;
}
