import { parseDanishNumber } from "./pcf/number";

/**
 * Små regnestykker i talfelter: "=((8*0,180)*18)*4". Understøtter + - * / og parenteser, danske decimaltal
 * (komma) og fortegn. Evalueres uden eval(). Returnerer et endeligt tal eller en fejltekst.
 */
export function evaluateFormula(input: string): { value: number } | { error: string } {
  const src = input.trim().replace(/^=/, "").replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/");
  if (!src) return { error: "Regnestykket er tomt" };
  const tokens = src.match(/\d[\d.,]*|[-+*/()]|./g) ?? [];
  let i = 0;

  const fail = (msg: string): never => {
    throw new FormulaError(msg);
  };
  const expr = (): number => {
    let v = term();
    while (tokens[i] === "+" || tokens[i] === "-") v = tokens[i++] === "+" ? v + term() : v - term();
    return v;
  };
  const term = (): number => {
    let v = factor();
    while (tokens[i] === "*" || tokens[i] === "/") {
      if (tokens[i++] === "*") v *= factor();
      else {
        const d = factor();
        if (d === 0) fail("Division med 0");
        v /= d;
      }
    }
    return v;
  };
  const factor = (): number => {
    const t = tokens[i++];
    if (t === undefined) return fail("Regnestykket slutter for tidligt");
    if (t === "-") return -factor();
    if (t === "+") return factor();
    if (t === "(") {
      const v = expr();
      if (tokens[i++] !== ")") fail("Der mangler en lukkeparentes");
      return v;
    }
    if (/^\d/.test(t)) {
      const n = parseDanishNumber(t);
      if (n === null || Number.isNaN(n)) fail(`"${t}" er ikke et tal`);
      return n!;
    }
    return fail(`Ugyldigt tegn "${t}"`);
  };

  try {
    const value = expr();
    if (i < tokens.length) return { error: tokens[i] === ")" ? "For mange lukkeparenteser" : `Ugyldigt tegn "${tokens[i]}"` };
    if (!Number.isFinite(value)) return { error: "Resultatet er ikke et tal" };
    // Fjern flydende-komma-støj som 103,67999999999999
    return { value: Number(value.toPrecision(12)) };
  } catch (e) {
    if (e instanceof FormulaError) return { error: e.message };
    throw e;
  }
}

class FormulaError extends Error {}

export const isFormula = (v: unknown) => typeof v === "string" && v.trim().startsWith("=");
