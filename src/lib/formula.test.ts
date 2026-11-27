import { describe, expect, it } from "vitest";
import { evaluateFormula, isFormula } from "./formula";

const value = (s: string) => {
  const r = evaluateFormula(s);
  return "value" in r ? r.value : r.error;
};

describe("evaluateFormula", () => {
  it("regner brugerens eksempel med danske decimaler", () => {
    expect(value("=((8*0,180)*18)*4")).toBe(103.68);
  });

  it("følger regnearternes hierarki og parenteser", () => {
    expect(value("=2+3*4")).toBe(14);
    expect(value("=(2+3)*4")).toBe(20);
    expect(value("=10/4-1")).toBe(1.5);
    expect(value("= -2 * -(1,5)")).toBe(3);
    expect(value("=1.000*2")).toBe(2000);
    expect(value("=0.5*2")).toBe(1);
  });

  it("giver en forståelig fejl", () => {
    expect(value("=")).toBe("Regnestykket er tomt");
    expect(value("=(2+3")).toBe("Der mangler en lukkeparentes");
    expect(value("=2+3)")).toBe("For mange lukkeparenteser");
    expect(value("=2*")).toBe("Regnestykket slutter for tidligt");
    expect(value("=2/0")).toBe("Division med 0");
    expect(value("=2a")).toBe('Ugyldigt tegn "a"');
    expect(value("=alert(1)")).toBe('Ugyldigt tegn "a"');
  });

  it("isFormula", () => {
    expect(isFormula(" =1+1")).toBe(true);
    expect(isFormula("1,5")).toBe(false);
    expect(isFormula(null)).toBe(false);
  });
});
