/**
 * PCF-stamdata: labels og validering (rene funktioner, ingen I/O). Svarer til fanerne i Qlik's "PCF Master data".
 */
import { z } from "zod";
import type { PcfComponentKind, PcfSource } from "@/generated/prisma/enums";

export const PCF_SOURCES = [
  "ELECTRICITY",
  "HEATING",
  "MATERIAL",
  "PROCESS_EMISSION",
  "SOLD_PRODUCTS",
  "TRANSPORT_EXTERNAL",
  "TRANSPORT_INTERNAL",
  "WASTE",
  "WASTE_WATER",
  "WATER",
] as const satisfies readonly PcfSource[];

export const PCF_SOURCE_LABELS: Record<PcfSource, string> = {
  ELECTRICITY: "El",
  HEATING: "Varme",
  MATERIAL: "Materiale",
  PROCESS_EMISSION: "Procesudledning",
  SOLD_PRODUCTS: "Solgte produkter",
  TRANSPORT_EXTERNAL: "Transport, ekstern",
  TRANSPORT_INTERNAL: "Transport, intern",
  WASTE: "Affald",
  WASTE_WATER: "Spildevand",
  WATER: "Vand",
};

/** Kilder på en lokation/underlokation (forbrug), og kilder på en komponent (indkøb og transport) */
export const LOCATION_SOURCES: PcfSource[] = ["ELECTRICITY", "HEATING", "PROCESS_EMISSION", "WASTE", "WASTE_WATER", "WATER"];
export const COMPONENT_SOURCES: PcfSource[] = ["MATERIAL", "TRANSPORT_EXTERNAL", "TRANSPORT_INTERNAL", "SOLD_PRODUCTS", "WASTE"];
export const DEFAULT_COMPONENT_SOURCES: PcfSource[] = ["MATERIAL", "TRANSPORT_EXTERNAL"];

export const PCF_COMPONENT_KIND_LABELS: Record<PcfComponentKind, { one: string; many: string }> = {
  COMPONENT: { one: "Komponent", many: "Komponenter" },
  PACKAGING: { one: "Emballage", many: "Emballage" },
};

/** Standardtyper for underlokationer, som alle koncerner starter med */
export const DEFAULT_INVENTORY_TYPES = ["Operation", "Warehouse"];

// ---------- Validering ----------

const text = (msg: string) => z.string().trim().min(1, msg);
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim() || null);
const optionalEmail = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim().toLowerCase() || null)
  .refine((v) => v === null || z.email().safeParse(v).success, "Ugyldig e-mailadresse");
const id = (msg: string) => z.string().trim().min(1, msg);
const optionalId = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim() || null);

/** Datofelt (yyyy-mm-dd). Tomt → null. */
const optionalDate = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    const d = new Date(`${v}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: "custom", message: "Ugyldig dato" });
      return z.NEVER;
    }
    return d;
  });
const requiredDate = optionalDate.refine((d): d is Date => d !== null, "Angiv startdato");

/** Gyldighedsperiode som i Qlik: startdato påkrævet, slutdato valgfri og efter start */
const validity = {
  validFrom: requiredDate,
  validTo: optionalDate,
};
const validityOrder = <T extends { validFrom: Date | null; validTo: Date | null }>(v: T) => !v.validTo || !v.validFrom || v.validTo >= v.validFrom;
const validityIssue = { message: "Slutdato skal ligge efter startdato", path: ["validTo"] };

const sources = (allowed: readonly PcfSource[], min: number) =>
  z
    .array(z.string())
    .transform((a) => [...new Set(a)])
    .pipe(z.array(z.enum(allowed as [PcfSource, ...PcfSource[]])).min(min, "Vælg mindst én kilde"));

export const siteSchema = z
  .object({ name: optionalText, address: optionalText, note: optionalText, locationId: optionalId, ...validity })
  .refine(validityOrder, validityIssue)
  .refine((s) => s.name !== null || s.locationId !== null, { message: "Angiv navn eller vælg en ESG-lokation", path: ["name"] });

export const inventoryTypeSchema = z.object({ name: text("Angiv typens navn").max(60, "Højst 60 tegn") });

export const inventorySchema = z
  .object({ siteId: id("Vælg lokation"), typeId: id("Vælg type"), name: text("Angiv navn"), note: optionalText, ...validity })
  .refine(validityOrder, validityIssue);

/** Én række pr. kilde. Ved oprettelse kan flere kilder vælges på én gang. */
export const sourceAssignmentSchema = z
  .object({ target: id("Vælg lokation eller underlokation"), sources: sources(PCF_SOURCES, 1), note: optionalText, ...validity })
  .refine(validityOrder, validityIssue)
  .transform(({ target, ...rest }) => ({ ...rest, ...parseTarget(target) }))
  .refine((v) => v.siteId !== null || v.inventoryId !== null, { message: "Vælg lokation eller underlokation", path: ["target"] });

export const sourceAssignmentUpdateSchema = z.object({ note: optionalText, ...validity }).refine(validityOrder, validityIssue);

export const supplierSchema = z
  .object({ name: text("Angiv navn"), address: optionalText, country: optionalText, department: optionalText, email: optionalEmail, ...validity })
  .refine(validityOrder, validityIssue);

export const componentSchema = z
  .object({
    kind: z.enum(["COMPONENT", "PACKAGING"]),
    supplierId: id("Vælg leverandør"),
    inventoryId: id("Vælg underlokation"),
    name: text("Angiv navn"),
    sources: sources(PCF_SOURCES, 1),
    note: optionalText,
    ...validity,
  })
  .refine(validityOrder, validityIssue);

export const productSchema = z.object({ name: text("Angiv produktets navn"), note: optionalText });

export const customerSchema = z.object({ name: text("Angiv navn"), address: optionalText, department: optionalText, email: optionalEmail });

/** Målet for en kilde i formularen: "site:<id>" eller "inventory:<id>" */
export function parseTarget(target: string): { siteId: string | null; inventoryId: string | null } {
  const [kind, value] = target.split(":", 2);
  if (!value) return { siteId: null, inventoryId: null };
  if (kind === "site") return { siteId: value, inventoryId: null };
  if (kind === "inventory") return { siteId: null, inventoryId: value };
  return { siteId: null, inventoryId: null };
}

/** Er rækken gyldig på datoen? (slutdato inklusiv) */
export function isActive(v: { validFrom: Date; validTo: Date | null }, at: Date) {
  return v.validFrom <= at && (v.validTo === null || v.validTo >= at);
}

/** Dato til <input type="date"> */
export const dateInput = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

/** Standard-startdato for nye rækker: 1. januar i år */
export const defaultValidFrom = (now = new Date()) => `${now.getUTCFullYear()}-01-01`;
