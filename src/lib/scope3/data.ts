import "server-only";
import { cache } from "react";
import { db } from "../db";
import { viewAssignment } from "../pcf/factors";
import { groupItemEmissions, itemKgPerUnit, type Scope3ItemInput } from "../calc/scope3-items";

/** Faktorrelationerne på en vare – samme visning som PCF bruger */
export const itemFactorInclude = { kkFactor: true, br18Factor: true, bcdFactor: true, customFactor: true } as const;

/** Selskabets leverandørvarer for et år, samlet pr. varegruppe til scope 3-beregningen */
export const scope3ItemGroups = cache(async (periodId: string, companyId: string) => {
  const items = await db.scope3Item.findMany({
    where: { supplier: { companyId, archivedAt: null }, archivedAt: null },
    include: {
      supplier: { select: { name: true } },
      group: { select: { id: true, name: true, category: true } },
      factors: { include: itemFactorInclude },
      quantities: { where: { periodId }, select: { quantity: true } },
    },
  });
  const input: Scope3ItemInput[] = items.map((it) => ({
    name: it.name,
    supplier: it.supplier.name,
    group: it.group,
    quantity: it.quantities[0]?.quantity ?? null,
    factors: it.factors.map((f) => ({ amount: f.amount, kgPerUnit: viewAssignment(f)?.total ?? null })),
  }));
  return groupItemEmissions(input);
});

/** Leverandørerne med årets status, dokumenter, varer og udledning – til oversigten */
export async function scope3SupplierOverview(periodId: string, companyId: string) {
  const suppliers = await db.scope3Supplier.findMany({
    where: { companyId, archivedAt: null },
    orderBy: { name: "asc" },
    include: {
      contacts: { where: { periodId } },
      _count: { select: { documents: { where: { periodId } } } },
      items: {
        where: { archivedAt: null },
        include: { factors: { include: itemFactorInclude }, quantities: { where: { periodId }, select: { quantity: true } } },
      },
    },
  });
  return suppliers.map((s) => {
    let tCO2e = 0;
    let missingFactor = 0;
    let withQuantity = 0;
    for (const it of s.items) {
      const q = it.quantities[0]?.quantity;
      if (q === undefined) continue;
      withQuantity++;
      const kg = itemKgPerUnit(it.factors.map((f) => ({ amount: f.amount, kgPerUnit: viewAssignment(f)?.total ?? null })));
      if (kg === null) missingFactor++;
      else tCO2e += (q * kg) / 1000;
    }
    return {
      id: s.id,
      name: s.name,
      contactPerson: s.contactPerson,
      email: s.email,
      status: s.contacts[0]?.status ?? "NOT_CONTACTED",
      contactedAt: s.contacts[0]?.contactedAt ?? null,
      documents: s._count.documents,
      items: s.items.length,
      withQuantity,
      missingFactor,
      tCO2e,
    };
  });
}
