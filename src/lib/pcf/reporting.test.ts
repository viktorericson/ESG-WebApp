import { describe, expect, it } from "vitest";
import { keySchema, outputSchema, valueSchema } from "./reporting";

describe("valueSchema", () => {
  it("accepterer en direkte mængde uden de øvrige felter (som formularen sender dem)", () => {
    const r = valueSchema.safeParse({ method: "DIRECT", quantity: "0,5", note: "" });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ method: "DIRECT", quantity: 0.5, total: null, percent: null, keyId: null, totalFromEsg: false, note: null });
  });

  it("procent af en total med tusindtalspunktum", () => {
    const r = valueSchema.parse({ method: "PERCENT", total: "152.405", percent: "11,66", quantity: "99" });
    expect(r).toMatchObject({ total: 152405, percent: 11.66, quantity: null });
  });

  it("nøgle kræver en nøgle; ESG-total gemmer ingen manuel total", () => {
    expect(valueSchema.safeParse({ method: "KEY", total: "20000" }).success).toBe(false);
    expect(valueSchema.parse({ method: "KEY", total: "20000", keyId: "k1", totalFromEsg: "on" })).toMatchObject({ total: null, totalFromEsg: true, keyId: "k1" });
  });

  it("afviser negative tal, procent over 100 og tekst", () => {
    expect(valueSchema.safeParse({ method: "DIRECT", quantity: "-1" }).success).toBe(false);
    expect(valueSchema.safeParse({ method: "PERCENT", total: "1", percent: "101" }).success).toBe(false);
    expect(valueSchema.safeParse({ method: "DIRECT", quantity: "abc" }).success).toBe(false);
  });
});

describe("keySchema og outputSchema", () => {
  it("validerer nøgler", () => {
    expect(keySchema.parse({ name: "Masseandel", productValue: "1.416,1", totalValue: "12.142" })).toMatchObject({ productValue: 1416.1, totalValue: 12142 });
    expect(keySchema.safeParse({ name: "x", productValue: "2", totalValue: "1" }).success).toBe(false);
    expect(keySchema.safeParse({ name: "x", productValue: "0", totalValue: "0" }).success).toBe(false);
  });

  it("produceret mængde", () => {
    expect(outputSchema.parse({ outputQuantity: "1416,10", outputUnit: "ton", kgPerUnit: "1000" })).toMatchObject({ outputQuantity: 1416.1, outputUnit: "ton", kgPerUnit: 1000, outputNote: null });
  });
});
