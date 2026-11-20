/** Validering af PCF-rapporteringsværdier (rene funktioner, så de kan testes) */
import { z } from "zod";
import { parseDanishNumber } from "./number";

const number = (msg: string, opts: { min?: number; max?: number } = {}) =>
  z
    .unknown()
    .optional()
    .transform((v, ctx) => {
      const n = parseDanishNumber(v);
      if (n === null) return null;
      if (
        Number.isNaN(n) ||
        (opts.min !== undefined && n < opts.min) ||
        (opts.max !== undefined && n > opts.max)
      ) {
        ctx.addIssue({ code: "custom", message: msg });
        return z.NEVER;
      }
      return n;
    });
const text = z
  .unknown()
  .optional()
  .transform(
    (v) =>
      String(v ?? "")
        .trim()
        .slice(0, 2000) || null,
  );

export const outputSchema = z.object({
  outputUnit: text,
  outputQuantity: number("Angiv et positivt tal", { min: 0 }),
  kgPerUnit: number("Angiv et positivt tal", { min: 0 }),
  outputNote: text,
});

export const keySchema = z
  .object({
    name: z.string().trim().min(1, "Angiv navn, fx Masseandel"),
    productValue: number("Angiv et tal på 0 eller mere", { min: 0 }),
    totalValue: number("Angiv et tal større end 0", { min: 0 }),
    unit: text,
    note: text,
  })
  .refine((k) => k.productValue !== null, {
    message: "Angiv produktets værdi",
    path: ["productValue"],
  })
  .refine((k) => k.totalValue !== null && k.totalValue > 0, {
    message: "Angiv en total større end 0",
    path: ["totalValue"],
  })
  .refine(
    (k) =>
      k.productValue === null ||
      k.totalValue === null ||
      k.productValue <= k.totalValue,
    {
      message: "Produktets værdi kan ikke være større end totalen",
      path: ["productValue"],
    },
  );

export const valueSchema = z
  .object({
    method: z.enum(["DIRECT", "PERCENT", "KEY"]),
    quantity: number("Angiv et tal på 0 eller mere", { min: 0 }),
    total: number("Angiv et tal på 0 eller mere", { min: 0 }),
    totalFromEsg: z
      .unknown()
      .optional()
      .transform((v) => v === "on" || v === "true" || v === true),
    percent: number("Angiv en procent mellem 0 og 100", { min: 0, max: 100 }),
    keyId: z
      .unknown()
      .optional()
      .transform((v) => String(v ?? "").trim() || null),
    note: text,
  })
  .transform((v) => ({
    ...v,
    // Kun felterne for den valgte metode gemmes
    quantity: v.method === "DIRECT" ? v.quantity : null,
    total: v.method === "DIRECT" || v.totalFromEsg ? null : v.total,
    totalFromEsg: v.method !== "DIRECT" && v.totalFromEsg,
    percent: v.method === "PERCENT" ? v.percent : null,
    keyId: v.method === "KEY" ? v.keyId : null,
  }))
  .refine((v) => v.method !== "KEY" || v.keyId !== null, {
    message: "Vælg en fordelingsnøgle",
    path: ["keyId"],
  });
