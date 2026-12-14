import { describe, expect, it } from "vitest";
import { decodePositions, encodePositions, mergePositions, migratePositions } from "./positionSync";

describe("posição por ação na nuvem", () => {
  it("preserva códigos com ponto, hífen e números", () => {
    const sizes = { "BRK.B": 150, "ABC-D": 10, "123": 500 };
    expect(decodePositions(encodePositions(sizes))).toEqual(sizes);
  });

  it("importa uma única vez e não ressuscita pesos removidos", () => {
    const local = { ABC: 80 };
    expect(migratePositions(null, {})).toBeUndefined();
    expect(migratePositions(null, local)).toEqual(encodePositions(local));
    expect(migratePositions(encodePositions({ ABC: 90 }), local)).toBeUndefined();
    // O Realtime Database omite mapas vazios.
    const reset = { version: 1 };
    expect(decodePositions(reset)).toEqual({});
    expect(migratePositions(reset, local)).toBeUndefined();
  });

  it("mantém alterações simultâneas de outros ativos e permite remover um peso", () => {
    const base = { A: 70, B: 80, C: 90 };
    expect(mergePositions(base, { A: 120, C: 90 }, { ...base, C: 150, D: 50 }))
      .toEqual({ A: 120, C: 150, D: 50 });
  });

  it("recusa dados inválidos em vez de apagar os pesos", () => {
    expect(() => decodePositions({ version: 2 })).toThrow();
    expect(() => decodePositions({ version: 1, weights: { w_A: 700 } })).toThrow();
  });
});
