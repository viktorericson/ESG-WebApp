import { describe, expect, it } from "vitest";
import { componentSchema, isActive, parseTarget, siteSchema, sourceAssignmentSchema, supplierSchema } from "./masterdata";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("PCF-stamdata", () => {
  it("kræver navn eller ESG-lokation på en lokation", () => {
    expect(siteSchema.safeParse({ validFrom: "2025-01-01" }).success).toBe(false);
    expect(siteSchema.safeParse({ validFrom: "2025-01-01", locationId: "loc1" }).success).toBe(true);
    const ok = siteSchema.parse({ name: " Produktion & Lager ", validFrom: "2025-01-01", address: "" });
    expect(ok).toMatchObject({ name: "Produktion & Lager", address: null, validFrom: d("2025-01-01"), validTo: null });
  });

  it("kræver startdato og slutdato efter start", () => {
    expect(supplierSchema.safeParse({ name: "A" }).success).toBe(false);
    const bad = supplierSchema.safeParse({ name: "A", validFrom: "2025-06-01", validTo: "2025-01-01" });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0].path).toEqual(["validTo"]);
    expect(supplierSchema.safeParse({ name: "A", validFrom: "2025-01-01", validTo: "2025-01-01" }).success).toBe(true);
  });

  it("validerer e-mail, men tillader tom", () => {
    expect(supplierSchema.safeParse({ name: "A", validFrom: "2025-01-01", email: "nej" }).success).toBe(false);
    expect(supplierSchema.parse({ name: "A", validFrom: "2025-01-01", email: " X@Y.dk " }).email).toBe("x@y.dk");
    expect(supplierSchema.parse({ name: "A", validFrom: "2025-01-01", email: "" }).email).toBeNull();
  });

  it("fortolker målet for en kilde", () => {
    expect(parseTarget("site:abc")).toEqual({ siteId: "abc", inventoryId: null });
    expect(parseTarget("inventory:xyz")).toEqual({ siteId: null, inventoryId: "xyz" });
    expect(parseTarget("andet:1")).toEqual({ siteId: null, inventoryId: null });
    expect(parseTarget("")).toEqual({ siteId: null, inventoryId: null });
  });

  it("opretter én kilde pr. valgt kilde og fjerner dubletter", () => {
    const r = sourceAssignmentSchema.parse({ target: "inventory:i1", sources: ["WATER", "ELECTRICITY", "WATER"], validFrom: "2025-01-01" });
    expect(r).toMatchObject({ siteId: null, inventoryId: "i1", sources: ["WATER", "ELECTRICITY"] });
    expect(sourceAssignmentSchema.safeParse({ target: "inventory:i1", sources: [], validFrom: "2025-01-01" }).success).toBe(false);
    expect(sourceAssignmentSchema.safeParse({ target: "x", sources: ["WATER"], validFrom: "2025-01-01" }).success).toBe(false);
    expect(sourceAssignmentSchema.safeParse({ target: "site:s1", sources: ["NOPE"], validFrom: "2025-01-01" }).success).toBe(false);
  });

  it("validerer komponenter", () => {
    const base = { kind: "COMPONENT", supplierId: "s1", inventoryId: "i1", name: "Trihydrat", validFrom: "2025-01-01" };
    expect(componentSchema.safeParse({ ...base, sources: ["MATERIAL", "TRANSPORT_EXTERNAL"] }).success).toBe(true);
    expect(componentSchema.safeParse({ ...base, sources: [] }).success).toBe(false);
    expect(componentSchema.safeParse({ ...base, kind: "ANDET", sources: ["MATERIAL"] }).success).toBe(false);
  });

  it("afgør om en række er aktiv på en dato", () => {
    const v = { validFrom: d("2025-01-01"), validTo: d("2025-12-31") };
    expect(isActive(v, d("2025-06-01"))).toBe(true);
    expect(isActive(v, d("2025-12-31"))).toBe(true);
    expect(isActive(v, d("2026-01-01"))).toBe(false);
    expect(isActive({ validFrom: d("2025-01-01"), validTo: null }, d("2030-01-01"))).toBe(true);
    expect(isActive({ validFrom: d("2026-01-01"), validTo: null }, d("2025-06-01"))).toBe(false);
  });
});
