import type { Prisma } from "@/generated/prisma/client";
import { factorRefInclude, factorRefOf, resolveFactorRefs, type FactorRef, type ResolvedFactor } from "../pcf/transfer";

/**
 * Scope 3-delen af koncernflytningen (se org-transfer.ts): varegrupper, leverandører, kontaktstatus pr. år,
 * dokumenter, workspaces, varekategorier med deres faktorer, varer, faktorer på varerne og indkøbte mængder.
 *
 * Faktorer fra de globale biblioteker kobles som i PCF på bibliotek, version og nøgle. Egne faktorer ligger i
 * PCF-delen af pakken (pcf.customFactors) og får nye id'er der.
 */

type Db = Prisma.TransactionClient;
export type FileRef = { file: string; contentType: string };

export type Scope3Bundle = {
  groups: { id: string; name: string; category: number; description: string | null; createdAt: string }[];
  suppliers: {
    id: string;
    companyId: string;
    name: string;
    cvr: string | null;
    country: string | null;
    contactPerson: string | null;
    email: string | null;
    phone: string | null;
    note: string | null;
    createdAt: string;
    archivedAt: string | null;
  }[];
  contacts: { supplierId: string; periodId: string; status: string; contactedAt: string | null; note: string | null }[];
  documents: (FileRef & { supplierId: string; periodId: string; filename: string; size: number; uploadedBy: string | null; createdAt: string })[];
  /** Varekategorier (fra 2026-11); mangler i ældre pakker */
  families?: { id: string; supplierId: string; name: string; note?: string | null; createdAt: string }[];
  /** Workspaces (fra 2026-11); mangler i ældre pakker */
  workspaces?: { id: string; supplierId: string; name: string; createdAt: string }[];
  familyFactors?: { id: string; familyId: string; amount: number; amountFormula: string | null; factor: FactorRef; createdAt: string }[];
  items: { id: string; supplierId: string; groupId: string | null; familyId?: string | null; workspaceId?: string | null; name: string; unit: string; note: string | null; createdAt: string; archivedAt: string | null }[];
  itemFactors: { id: string; itemId: string; amount: number; amountFormula?: string | null; familyFactorId?: string | null; ownAmount?: boolean; factor: FactorRef; createdAt: string }[];
  quantities: { itemId: string; periodId: string; quantity: number }[];
};

/** Rækker med id'er, der skal have nye id'er ved import */
export const scope3IdRows = (s: Scope3Bundle) => [...s.groups, ...s.suppliers, ...(s.families ?? []), ...(s.workspaces ?? []), ...(s.familyFactors ?? []), ...s.items, ...s.itemFactors];

/** E-mails på dem, der har uploadet dokumenter (brugerne findes eller oprettes ved import) */
export const scope3Emails = (s: Scope3Bundle) => s.documents.map((d) => d.uploadedBy);

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const date = (s: string | null) => (s ? new Date(s) : null);

/* ------------------------------------------------------------------ */
/* Eksport                                                             */
/* ------------------------------------------------------------------ */

/** @param addFile lægger en fil fra lagringen i zip-filen og returnerer referencen */
export async function exportScope3(db: Db, orgId: string, addFile: (key: string, contentType: string) => Promise<FileRef>): Promise<Scope3Bundle> {
  const company = { company: { organizationId: orgId } };
  const [groups, suppliers] = await Promise.all([
    db.scope3Group.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } }),
    db.scope3Supplier.findMany({ where: company, orderBy: { createdAt: "asc" } }),
  ]);
  const inSuppliers = { supplierId: { in: suppliers.map((s) => s.id) } };
  const [contacts, documents, items, families, workspaces] = await Promise.all([
    db.scope3SupplierContact.findMany({ where: inSuppliers }),
    db.scope3Document.findMany({ where: inSuppliers, include: { uploadedBy: { select: { email: true } } }, orderBy: { createdAt: "asc" } }),
    db.scope3Item.findMany({ where: inSuppliers, orderBy: { createdAt: "asc" } }),
    db.scope3ItemFamily.findMany({ where: inSuppliers, orderBy: { createdAt: "asc" } }),
    db.scope3Workspace.findMany({ where: inSuppliers, orderBy: { createdAt: "asc" } }),
  ]);
  const familyFactors = await db.scope3FamilyFactor.findMany({ where: { familyId: { in: families.map((f) => f.id) } }, include: factorRefInclude, orderBy: { createdAt: "asc" } });
  const ref = (f: Parameters<typeof factorRefOf>[0] & { id: string }) => {
    const r = factorRefOf(f);
    if (!r) throw new Error(`Scope 3-faktor ${f.id} har ingen faktor.`);
    return r;
  };
  const inItems = { itemId: { in: items.map((i) => i.id) } };
  const [itemFactors, quantities] = await Promise.all([
    db.scope3ItemFactor.findMany({ where: inItems, include: factorRefInclude, orderBy: { createdAt: "asc" } }),
    db.scope3ItemQuantity.findMany({ where: inItems }),
  ]);

  const docs: Scope3Bundle["documents"] = [];
  for (const d of documents) {
    docs.push({ ...(await addFile(d.storageKey, d.contentType)), supplierId: d.supplierId, periodId: d.periodId, filename: d.filename, size: d.size, uploadedBy: d.uploadedBy?.email ?? null, createdAt: d.createdAt.toISOString() });
  }

  return {
    groups: groups.map((g) => ({ id: g.id, name: g.name, category: g.category, description: g.description, createdAt: g.createdAt.toISOString() })),
    suppliers: suppliers.map((s) => ({
      id: s.id,
      companyId: s.companyId,
      name: s.name,
      cvr: s.cvr,
      country: s.country,
      contactPerson: s.contactPerson,
      email: s.email,
      phone: s.phone,
      note: s.note,
      createdAt: s.createdAt.toISOString(),
      archivedAt: iso(s.archivedAt),
    })),
    contacts: contacts.map((c) => ({ supplierId: c.supplierId, periodId: c.periodId, status: c.status, contactedAt: iso(c.contactedAt), note: c.note })),
    documents: docs,
    families: families.map((f) => ({ id: f.id, supplierId: f.supplierId, name: f.name, note: f.note, createdAt: f.createdAt.toISOString() })),
    workspaces: workspaces.map((w) => ({ id: w.id, supplierId: w.supplierId, name: w.name, createdAt: w.createdAt.toISOString() })),
    familyFactors: familyFactors.map((f) => ({ id: f.id, familyId: f.familyId, amount: f.amount, amountFormula: f.amountFormula, factor: ref(f), createdAt: f.createdAt.toISOString() })),
    items: items.map((i) => ({ id: i.id, supplierId: i.supplierId, groupId: i.groupId, familyId: i.familyId, workspaceId: i.workspaceId, name: i.name, unit: i.unit, note: i.note, createdAt: i.createdAt.toISOString(), archivedAt: iso(i.archivedAt) })),
    itemFactors: itemFactors.map((f) => ({
      id: f.id,
      itemId: f.itemId,
      amount: f.amount,
      amountFormula: f.amountFormula,
      familyFactorId: f.familyFactorId,
      ownAmount: f.ownAmount,
      factor: ref(f),
      createdAt: f.createdAt.toISOString(),
    })),
    quantities: quantities.map((q) => ({ itemId: q.itemId, periodId: q.periodId, quantity: q.quantity })),
  };
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

/** Varefaktorernes bibliotekfaktorer i denne installation – tjekkes, før der skrives noget */
export const resolveScope3Factors = (db: Db, s: Scope3Bundle) => resolveFactorRefs(db, [...s.itemFactors, ...(s.familyFactors ?? [])]);

/**
 * Skriver scope 3-data for den nye koncern. Skal køre efter PCF-delen, så egne faktorer findes.
 * `files` giver den nye lagringsnøgle for hver fil i pakken; `user` finder brugeren på e-mail.
 */
export async function importScope3(
  tx: Db,
  s: Scope3Bundle,
  orgId: string,
  map: (old: string | null | undefined) => string | null,
  factors: Map<string, ResolvedFactor>,
  files: ReadonlyMap<string, string>,
  user: (email: string | null) => string | null,
): Promise<void> {
  const m = (old: string) => map(old)!;
  if (s.groups.length) {
    await tx.scope3Group.createMany({ data: s.groups.map((g) => ({ id: m(g.id), organizationId: orgId, name: g.name, category: g.category, description: g.description, createdAt: new Date(g.createdAt) })) });
  }
  if (s.suppliers.length) {
    await tx.scope3Supplier.createMany({
      data: s.suppliers.map((x) => ({
        id: m(x.id),
        companyId: m(x.companyId),
        name: x.name,
        cvr: x.cvr,
        country: x.country,
        contactPerson: x.contactPerson,
        email: x.email,
        phone: x.phone,
        note: x.note,
        createdAt: new Date(x.createdAt),
        archivedAt: date(x.archivedAt),
      })),
    });
  }
  if (s.contacts.length) {
    await tx.scope3SupplierContact.createMany({
      data: s.contacts.map((c) => ({
        supplierId: m(c.supplierId),
        periodId: m(c.periodId),
        status: c.status as Prisma.Scope3SupplierContactCreateManyInput["status"],
        contactedAt: date(c.contactedAt),
        note: c.note,
      })),
    });
  }
  if (s.documents.length) {
    await tx.scope3Document.createMany({
      data: s.documents.map((d) => ({
        supplierId: m(d.supplierId),
        periodId: m(d.periodId),
        filename: d.filename,
        contentType: d.contentType,
        size: d.size,
        storageKey: files.get(d.file)!,
        uploadedById: user(d.uploadedBy),
        createdAt: new Date(d.createdAt),
      })),
    });
  }
  if (s.families?.length) {
    await tx.scope3ItemFamily.createMany({ data: s.families.map((f) => ({ id: m(f.id), supplierId: m(f.supplierId), name: f.name, note: f.note ?? null, createdAt: new Date(f.createdAt) })) });
  }
  if (s.workspaces?.length) {
    await tx.scope3Workspace.createMany({ data: s.workspaces.map((w) => ({ id: m(w.id), supplierId: m(w.supplierId), name: w.name, createdAt: new Date(w.createdAt) })) });
  }
  if (s.familyFactors?.length) {
    await tx.scope3FamilyFactor.createMany({
      data: s.familyFactors.map((f) => ({
        id: m(f.id),
        familyId: m(f.familyId),
        amount: f.amount,
        amountFormula: f.amountFormula,
        customFactorId: "custom" in f.factor ? m(f.factor.custom) : null,
        ...factors.get(f.id),
        createdAt: new Date(f.createdAt),
      })),
    });
  }
  if (s.items.length) {
    await tx.scope3Item.createMany({
      data: s.items.map((i) => ({ id: m(i.id), supplierId: m(i.supplierId), groupId: map(i.groupId), familyId: map(i.familyId), workspaceId: map(i.workspaceId), name: i.name, unit: i.unit, note: i.note, createdAt: new Date(i.createdAt), archivedAt: date(i.archivedAt) })),
    });
  }
  if (s.itemFactors.length) {
    await tx.scope3ItemFactor.createMany({
      data: s.itemFactors.map((f) => ({
        id: m(f.id),
        itemId: m(f.itemId),
        amount: f.amount,
        amountFormula: f.amountFormula ?? null,
        familyFactorId: map(f.familyFactorId),
        ownAmount: f.ownAmount ?? false,
        customFactorId: "custom" in f.factor ? m(f.factor.custom) : null,
        ...factors.get(f.id),
        createdAt: new Date(f.createdAt),
      })),
    });
  }
  if (s.quantities.length) {
    await tx.scope3ItemQuantity.createMany({ data: s.quantities.map((q) => ({ itemId: m(q.itemId), periodId: m(q.periodId), quantity: q.quantity })) });
  }
}
