import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { AddSection, CompanyPicker, DeleteButton, PcfForm, PcfRow, type CreateDef, type FieldDef, type Option } from "@/components/pcf/masterdata-ui";
import { Badge, Card, CardHeader, cx, EmptyState, PageHeader } from "@/components/ui";
import {
  createPcfInventoryType,
  createPcfSources,
  deletePcfEntity,
  deletePcfInventoryType,
  savePcfComponent,
  savePcfCustomer,
  savePcfInventory,
  savePcfProduct,
  savePcfSite,
  savePcfSupplier,
  updatePcfSource,
} from "@/lib/actions/pcf-masterdata";
import { db } from "@/lib/db";
import { getVisibleCompanies } from "@/lib/org-data";
import { requirePcfAccess } from "@/lib/pcf/access";
import { pcfSelection } from "@/lib/pcf/selection";
import {
  COMPONENT_SOURCES,
  dateInput,
  DEFAULT_COMPONENT_SOURCES,
  DEFAULT_INVENTORY_TYPES,
  defaultValidFrom,
  isActive,
  LOCATION_SOURCES,
  PCF_COMPONENT_KIND_LABELS,
  PCF_SOURCE_LABELS,
} from "@/lib/pcf/masterdata";
import { PCF_STEPS } from "@/lib/pcf/steps";
import type { PcfComponentKind } from "@/generated/prisma/enums";

const TABS = [
  { key: "sites", label: "Lokationer" },
  { key: "inventories", label: "Underlokationer" },
  { key: "sources", label: "Kilder" },
  { key: "suppliers", label: "Leverandører" },
  { key: "components", label: "Komponenter" },
  { key: "packaging", label: "Emballage" },
  { key: "products", label: "Produkter" },
  { key: "customers", label: "Kunder" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const COUNTRIES = ["Danmark", "Sverige", "Norge", "Finland", "Tyskland", "Holland", "Belgien", "Frankrig", "Italien", "Spanien", "Polen", "UK", "USA", "Kina"];

const dateFmt = new Intl.DateTimeFormat("da-DK", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const fmt = (d: Date | null) => (d ? dateFmt.format(d) : "");

export default async function PcfMasterdata({ params, searchParams }: PageProps<"/org/[orgId]/pcf/masterdata">) {
  const { orgId } = await params;
  const sp = await searchParams;
  const { access } = await requirePcfAccess(orgId);
  const companies = await getVisibleCompanies(orgId, access);
  const step = PCF_STEPS.find((s) => s.slug === "masterdata")!;

  if (companies.length === 0) {
    return (
      <>
        <PageHeader title={step.title} description={step.detail} />
        <Card>
          <EmptyState>Du har ikke adgang til nogen selskaber.</EmptyState>
        </Card>
      </>
    );
  }

  const { companyId } = await pcfSelection(sp);
  const company = companies.find((c) => c.id === companyId) ?? companies[0];
  const tab: Tab = TABS.find((t) => t.key === sp.tab)?.key ?? "sites";
  const canEdit = access.canEditCompany(company.id);
  const base = `/org/${orgId}/pcf/masterdata`;
  const href = (t: Tab) => `${base}?company=${company.id}&tab=${t}`;

  // Standardtyper for underlokationer oprettes første gang
  if ((await db.pcfInventoryType.count({ where: { organizationId: orgId } })) === 0) {
    await db.pcfInventoryType.createMany({ data: DEFAULT_INVENTORY_TYPES.map((name) => ({ organizationId: orgId, name })), skipDuplicates: true });
  }

  const [sites, types, suppliers, components, products, customers] = await Promise.all([
    db.pcfSite.findMany({
      where: { companyId: company.id },
      orderBy: { name: "asc" },
      include: {
        location: { select: { name: true } },
        inventories: { orderBy: { name: "asc" }, include: { type: true, sources: { orderBy: { source: "asc" } } } },
        sources: { orderBy: { source: "asc" } },
      },
    }),
    db.pcfInventoryType.findMany({ where: { organizationId: orgId }, orderBy: { name: "asc" }, include: { _count: { select: { inventories: true } } } }),
    db.pcfSupplier.findMany({ where: { companyId: company.id }, orderBy: { name: "asc" } }),
    db.pcfComponent.findMany({
      where: { supplier: { companyId: company.id } },
      orderBy: { name: "asc" },
      include: { supplier: { select: { name: true } }, inventory: { select: { name: true, site: { select: { name: true } } } } },
    }),
    db.pcfProduct.findMany({ where: { companyId: company.id, archivedAt: null }, orderBy: { name: "asc" } }),
    db.pcfCustomer.findMany({ where: { companyId: company.id }, orderBy: { name: "asc" } }),
  ]);

  const today = new Date();
  const inventories = sites.flatMap((s) => s.inventories.map((i) => ({ ...i, site: s })));
  const counts: Record<Tab, number> = {
    sites: sites.length,
    inventories: inventories.length,
    sources: sites.reduce((n, s) => n + s.sources.length + s.inventories.reduce((m, i) => m + i.sources.length, 0), 0),
    suppliers: suppliers.length,
    components: components.filter((c) => c.kind === "COMPONENT").length,
    packaging: components.filter((c) => c.kind === "PACKAGING").length,
    products: products.length,
    customers: customers.length,
  };

  // Fælles valgmuligheder
  const siteOptions: Option[] = sites.map((s) => ({ value: s.id, label: s.name }));
  const inventoryOptions: Option[] = inventories.map((i) => ({ value: i.id, label: i.name, group: i.site.name }));
  const typeOptions: Option[] = types.map((t) => ({ value: t.id, label: t.name }));
  const supplierOptions: Option[] = suppliers.map((s) => ({ value: s.id, label: s.country ? `${s.name} (${s.country})` : s.name }));
  const sourceOptions = (list: readonly string[]): Option[] => list.map((s) => ({ value: s, label: PCF_SOURCE_LABELS[s as keyof typeof PCF_SOURCE_LABELS] }));
  const hidden = { orgId };
  const validityFields = (from?: Date | null, to?: Date | null): FieldDef[] => [
    { name: "validFrom", label: "Startdato", type: "date", required: true, defaultValue: from ? dateInput(from) : defaultValidFrom(today) },
    { name: "validTo", label: "Slutdato", type: "date", defaultValue: dateInput(to ?? null), hint: "Tom = stadig aktiv" },
  ];
  const status = (v: { validFrom: Date; validTo: Date | null }) =>
    isActive(v, today) ? null : v.validFrom > today ? <Badge tone="amber">Fremtidig</Badge> : <Badge>Udløbet</Badge>;
  const period = (v: { validFrom: Date; validTo: Date | null }) => (
    <span className="tabular-nums text-neutral-600">
      {fmt(v.validFrom)}–{fmt(v.validTo)} {status(v)}
    </span>
  );
  const del = (entity: string, id: string, confirm: string, label?: string) => <DeleteButton action={deletePcfEntity} hidden={{ ...hidden, entity, id }} confirm={confirm} label={label} />;

  // Felter pr. type. Valglister kan oprette en manglende række direkte, fx en glemt underlokation under Emballage.
  const esgLocations: Option[] = company.locations.map((l) => ({ value: l.id, label: l.name }));
  const creates = (...c: (CreateDef | false)[]) => {
    const list = c.filter((x): x is CreateDef => !!x);
    return list.length ? list : undefined;
  };
  const siteFields = (s?: (typeof sites)[number]): FieldDef[] => [
    { name: "name", label: "Navn", type: "text", required: !esgLocations.length, defaultValue: s?.name, placeholder: "fx Produktion & Lager", hint: esgLocations.length ? "Tom = ESG-lokationens navn" : undefined },
    { name: "address", label: "Adresse", type: "address", defaultValue: s?.address ?? "" },
    ...(esgLocations.length ? [{ name: "locationId", label: "Kobl til ESG-lokation", type: "select", options: esgLocations, defaultValue: s?.locationId ?? "", hint: "Genbrug adresse og energidata fra ESG" } satisfies FieldDef] : []),
    ...validityFields(s?.validFrom, s?.validTo),
    { name: "note", label: "Beskrivelse / note", type: "textarea", defaultValue: s?.note ?? "" },
  ];
  const newSite = (valuePrefix?: string): CreateDef | false =>
    canEdit && { label: "Ny lokation", action: savePcfSite, fields: siteFields(), hidden: { ...hidden, companyId: company.id }, submitLabel: "Opret lokation", valuePrefix };
  const typeFields: FieldDef[] = [{ name: "name", label: "Navn", type: "text", required: true, placeholder: "fx Kontor eller Tank" }];
  const newType: CreateDef | false = canEdit && { label: "Ny type", action: createPcfInventoryType, fields: typeFields, hidden, submitLabel: "Opret type" };
  const inventoryFields = (i?: (typeof inventories)[number]): FieldDef[] => [
    { name: "siteId", label: "Lokation", type: "select", required: true, options: siteOptions, defaultValue: i?.siteId ?? (sites.length === 1 ? sites[0].id : ""), create: creates(newSite()) },
    { name: "name", label: "Navn", type: "text", required: true, defaultValue: i?.name, placeholder: "fx Produktion AluPAC" },
    { name: "typeId", label: "Type", type: "select", required: true, options: typeOptions, defaultValue: i?.typeId ?? types[0]?.id, create: creates(newType) },
    ...validityFields(i?.validFrom, i?.validTo),
    { name: "note", label: "Beskrivelse / note", type: "textarea", defaultValue: i?.note ?? "" },
  ];
  const newInventory = (valuePrefix?: string): CreateDef | false =>
    canEdit && { label: "Ny underlokation", action: savePcfInventory, fields: inventoryFields(), hidden, submitLabel: "Opret underlokation", valuePrefix };
  const supplierFields = (s?: (typeof suppliers)[number]): FieldDef[] => [
    { name: "name", label: "Navn", type: "text", required: true, defaultValue: s?.name },
    { name: "country", label: "Land", type: "text", defaultValue: s?.country ?? "", suggestions: COUNTRIES, hint: "Bruges til at vælge emissionsfaktorer og transport" },
    { name: "address", label: "Adresse", type: "address", defaultValue: s?.address ?? "" },
    { name: "department", label: "Afdeling", type: "text", defaultValue: s?.department ?? "" },
    { name: "email", label: "E-mail", type: "email", defaultValue: s?.email ?? "" },
    ...validityFields(s?.validFrom, s?.validTo),
  ];
  const newSupplier: CreateDef | false = canEdit && { label: "Ny leverandør", action: savePcfSupplier, fields: supplierFields(), hidden: { ...hidden, companyId: company.id }, submitLabel: "Opret leverandør" };

  let content: ReactNode;
  switch (tab) {
    case "sites": {
      const fields = siteFields;
      content = (
        <Table
          title="Lokationer"
          description="Selskabets fysiske lokationer (Qlik: Sites). Kan kobles til en ESG-lokation."
          grid="grid-cols-[minmax(0,1.3fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.2fr)_2rem]"
          head={["Navn", "Adresse", "ESG-lokation", "Periode"]}
          empty="Ingen lokationer endnu."
          addLabel={canEdit ? "Tilføj lokation" : undefined}
          addForm={<PcfForm action={savePcfSite} fields={fields()} hidden={{ ...hidden, companyId: company.id }} submitLabel="Opret lokation" resetOnSuccess />}
        >
          {sites.map((s) => (
            <PcfRow
              key={s.id}
              grid="grid-cols-[minmax(0,1.3fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.2fr)_2rem]"
              cells={[<span key="n" className="font-medium">{s.name}</span>, s.address ?? "–", s.location?.name ?? "–", period(s)]}
              editLabel={`Ret ${s.name}`}
              muted={!isActive(s, today)}
              editor={
                canEdit && (
                  <>
                    <PcfForm action={savePcfSite} fields={fields(s)} hidden={{ ...hidden, id: s.id }} submitLabel="Gem lokation" />
                    {del("site", s.id, `Slet "${s.name}"? Underlokationer, komponenter og kilder på lokationen slettes også.`)}
                  </>
                )
              }
            />
          ))}
        </Table>
      );
      break;
    }

    case "inventories": {
      const fields = inventoryFields;
      const grid = "grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_2rem]";
      content = (
        <div className="space-y-6">
          <Table
              title="Underlokationer"
              description="Områder på en lokation, fx en produktionslinje, et lager eller en tank (Qlik: Inventories)."
              grid={grid}
              head={["Lokation", "Navn", "Type", "Periode"]}
              empty="Ingen underlokationer endnu."
              addLabel={canEdit ? "Tilføj underlokation" : undefined}
              addForm={<PcfForm action={savePcfInventory} fields={fields()} hidden={hidden} submitLabel="Opret underlokation" resetOnSuccess />}
            >
              {inventories.map((i) => (
                <PcfRow
                  key={i.id}
                  grid={grid}
                  cells={[i.site.name, <span key="n" className="font-medium">{i.name}</span>, i.type.name, period(i)]}
                  editLabel={`Ret ${i.name}`}
                  muted={!isActive(i, today)}
                  editor={
                    canEdit && (
                      <>
                        <PcfForm action={savePcfInventory} fields={fields(i)} hidden={{ ...hidden, id: i.id }} submitLabel="Gem underlokation" />
                        {del("inventory", i.id, `Slet "${i.name}"? Komponenter og kilder på underlokationen slettes også.`)}
                      </>
                    )
                  }
                />
              ))}
            </Table>

          <Card>
            <CardHeader title="Typer" description="Koncernens typer af underlokationer. Fælles for alle selskaber." />
            <ul className="flex flex-wrap gap-2 px-5 py-4">
              {types.map((t) => (
                <li key={t.id} className="flex items-center gap-1 rounded-full border border-neutral-200 py-1 pl-3 pr-1 text-sm">
                  {t.name}
                  <span className="text-xs text-neutral-500">({t._count.inventories})</span>
                  {canEdit && t._count.inventories === 0 && (
                    <ActionForm action={deletePcfInventoryType} confirm={`Slet typen "${t.name}"?`}>
                      <input type="hidden" name="orgId" value={orgId} />
                      <input type="hidden" name="id" value={t.id} />
                      <button type="submit" aria-label={`Slet typen ${t.name}`} title="Slet type" className="rounded-full px-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-red-700">
                        ×
                      </button>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
            {canEdit && (
              <AddSection label="Ny type">
                <PcfForm action={createPcfInventoryType} fields={typeFields} hidden={hidden} submitLabel="Opret type" resetOnSuccess />
              </AddSection>
            )}
          </Card>
        </div>
      );
      break;
    }

    case "sources": {
      const rows = [
        ...sites.flatMap((s) => s.sources.map((a) => ({ a, where: s.name, sub: null as string | null }))),
        ...inventories.flatMap((i) => i.sources.map((a) => ({ a, where: i.site.name, sub: i.name }))),
      ];
      const targets: Option[] = [
        ...sites.map((s) => ({ value: `site:${s.id}`, label: `${s.name} (hele lokationen)`, group: s.name })),
        ...inventories.map((i) => ({ value: `inventory:${i.id}`, label: i.name, group: i.site.name })),
      ];
      const grid = "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_2rem]";
      content = (
          <Table
            title="Kilder på lokationer og underlokationer"
            description="Hvilket forbrug, der findes hvor, fx el, varme, vand og affald (Qlik: Site/Inventory GHG Sources). Kilder på komponenter angives under Komponenter."
            grid={grid}
            head={["Lokation", "Underlokation", "Kilde", "Periode"]}
            empty="Ingen kilder endnu."
            addLabel={canEdit ? "Tilføj kilder" : undefined}
            addForm={
              <PcfForm
                action={createPcfSources}
                fields={[
                  { name: "target", label: "Lokation eller underlokation", type: "select", required: true, options: targets, create: creates(newSite("site:"), newInventory("inventory:")) },
                  ...validityFields(),
                  { name: "sources", label: "Kilder", type: "checkboxes", required: true, options: sourceOptions(LOCATION_SOURCES), defaultValue: ["ELECTRICITY"] },
                  { name: "note", label: "Note", type: "textarea" },
                ]}
                hidden={hidden}
                submitLabel="Tilføj kilder"
                resetOnSuccess
              />
            }
          >
            {rows.map(({ a, where, sub }) => (
              <PcfRow
                key={a.id}
                grid={grid}
                cells={[where, sub ?? <span key="s" className="text-neutral-500">Hele lokationen</span>, <span key="k" className="font-medium">{PCF_SOURCE_LABELS[a.source]}</span>, period(a)]}
                editLabel={`Ret ${PCF_SOURCE_LABELS[a.source]}`}
                muted={!isActive(a, today)}
                editor={
                  canEdit && (
                    <>
                      <PcfForm action={updatePcfSource} fields={[...validityFields(a.validFrom, a.validTo), { name: "note", label: "Note", type: "textarea", defaultValue: a.note ?? "" }]} hidden={{ ...hidden, id: a.id }} submitLabel="Gem kilde" />
                      {del("source", a.id, `Fjern kilden "${PCF_SOURCE_LABELS[a.source]}"?`, "Fjern kilde")}
                    </>
                  )
                }
              />
            ))}
          </Table>
        );
      break;
    }

    case "suppliers": {
      const fields = supplierFields;
      const grid = "grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_2rem]";
      content = (
        <Table
          title="Leverandører"
          description="Leverandører af komponenter og emballage (Qlik: Suppliers)."
          grid={grid}
          head={["Navn", "Land", "E-mail", "Periode"]}
          empty="Ingen leverandører endnu."
          addLabel={canEdit ? "Tilføj leverandør" : undefined}
          addForm={<PcfForm action={savePcfSupplier} fields={fields()} hidden={{ ...hidden, companyId: company.id }} submitLabel="Opret leverandør" resetOnSuccess />}
        >
          {suppliers.map((s) => (
            <PcfRow
              key={s.id}
              grid={grid}
              cells={[<span key="n" className="font-medium">{s.name}</span>, s.country ?? "–", s.email ?? "–", period(s)]}
              editLabel={`Ret ${s.name}`}
              muted={!isActive(s, today)}
              editor={
                canEdit && (
                  <>
                    <PcfForm action={savePcfSupplier} fields={fields(s)} hidden={{ ...hidden, id: s.id }} submitLabel="Gem leverandør" />
                    {del("supplier", s.id, `Slet leverandøren "${s.name}"?`)}
                  </>
                )
              }
            />
          ))}
        </Table>
      );
      break;
    }

    case "components":
    case "packaging": {
      const kind: PcfComponentKind = tab === "packaging" ? "PACKAGING" : "COMPONENT";
      const label = PCF_COMPONENT_KIND_LABELS[kind];
      const list = components.filter((c) => c.kind === kind);
      const fields = (c?: (typeof components)[number]): FieldDef[] => [
        { name: "name", label: "Navn", type: "text", required: true, defaultValue: c?.name, placeholder: kind === "PACKAGING" ? "fx Palle, IBC-tank" : "fx Trihydrat" },
        { name: "supplierId", label: "Leverandør", type: "select", required: true, options: supplierOptions, defaultValue: c?.supplierId, create: creates(newSupplier) },
        { name: "inventoryId", label: "Placering (underlokation)", type: "select", required: true, options: inventoryOptions, defaultValue: c?.inventoryId, hint: "Hvor varen modtages eller opbevares", create: creates(newInventory()) },
        ...validityFields(c?.validFrom, c?.validTo),
        { name: "sources", label: "Kilder", type: "checkboxes", required: true, options: sourceOptions(COMPONENT_SOURCES), defaultValue: c?.sources ?? DEFAULT_COMPONENT_SOURCES },
        { name: "note", label: "Beskrivelse / note", type: "textarea", defaultValue: c?.note ?? "" },
      ];
      const grid = "grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_2rem]";
      content = (
          <Table
            title={label.many}
            description={kind === "PACKAGING" ? "Emballage fra leverandører (Qlik: Packaging)." : "Råvarer og dele fra leverandører, placeret i en underlokation (Qlik: Components)."}
            grid={grid}
            head={["Navn", "Leverandør", "Placering", "Kilder", "Periode"]}
            empty={`Ingen ${label.many.toLowerCase()} endnu.`}
            addLabel={canEdit ? `Tilføj ${label.one.toLowerCase()}` : undefined}
            addForm={<PcfForm action={savePcfComponent} fields={fields()} hidden={{ ...hidden, kind }} submitLabel={`Opret ${label.one.toLowerCase()}`} resetOnSuccess />}
          >
            {list.map((c) => (
              <PcfRow
                key={c.id}
                grid={grid}
                cells={[
                  <span key="n" className="font-medium">{c.name}</span>,
                  c.supplier.name,
                  `${c.inventory.site.name} · ${c.inventory.name}`,
                  c.sources.map((s) => PCF_SOURCE_LABELS[s]).join(", "),
                  period(c),
                ]}
                editLabel={`Ret ${c.name}`}
                muted={!isActive(c, today)}
                editor={
                  canEdit && (
                    <>
                      <PcfForm action={savePcfComponent} fields={fields(c)} hidden={{ ...hidden, id: c.id, kind }} submitLabel="Gem" />
                      {del("component", c.id, `Slet "${c.name}"?`)}
                    </>
                  )
                }
              />
            ))}
          </Table>
        );
      break;
    }

    case "products": {
      const fields = (p?: (typeof products)[number]): FieldDef[] => [
        { name: "name", label: "Produktnavn", type: "text", required: true, defaultValue: p?.name },
        { name: "note", label: "Beskrivelse / note", type: "textarea", defaultValue: p?.note ?? "" },
      ];
      const grid = "grid-cols-[minmax(0,1fr)_minmax(0,2fr)_2rem]";
      content = (
        <Table
          title="Produkter"
          description="Produkter, der skal have en PCF. Procesflowet bygges under fanen Produkter øverst."
          grid={grid}
          head={["Produkt", "Beskrivelse"]}
          empty="Ingen produkter endnu."
          addLabel={canEdit ? "Tilføj produkt" : undefined}
          addForm={<PcfForm action={savePcfProduct} fields={fields()} hidden={{ ...hidden, companyId: company.id }} submitLabel="Opret produkt" resetOnSuccess />}
        >
          {products.map((p) => (
            <PcfRow
              key={p.id}
              grid={grid}
              cells={[<span key="n" className="font-medium">{p.name}</span>, p.note ?? "–"]}
              editLabel={`Ret ${p.name}`}
              editor={
                canEdit && (
                  <>
                    <PcfForm action={savePcfProduct} fields={fields(p)} hidden={{ ...hidden, id: p.id }} submitLabel="Gem produkt" />
                    {del("product", p.id, `Arkivér produktet "${p.name}"?`, "Arkivér produkt")}
                  </>
                )
              }
            />
          ))}
        </Table>
      );
      break;
    }

    case "customers": {
      const fields = (c?: (typeof customers)[number]): FieldDef[] => [
        { name: "name", label: "Navn", type: "text", required: true, defaultValue: c?.name },
        { name: "email", label: "E-mail", type: "email", defaultValue: c?.email ?? "" },
        { name: "address", label: "Adresse", type: "address", defaultValue: c?.address ?? "" },
        { name: "department", label: "Afdeling", type: "text", defaultValue: c?.department ?? "" },
      ];
      const grid = "grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1.5fr)_2rem]";
      content = (
        <Table
          title="Kunder"
          description="Kunder, der kan modtage produkternes PCF (Qlik: Customers)."
          grid={grid}
          head={["Navn", "E-mail", "Adresse"]}
          empty="Ingen kunder endnu."
          addLabel={canEdit ? "Tilføj kunde" : undefined}
          addForm={<PcfForm action={savePcfCustomer} fields={fields()} hidden={{ ...hidden, companyId: company.id }} submitLabel="Opret kunde" resetOnSuccess />}
        >
          {customers.map((c) => (
            <PcfRow
              key={c.id}
              grid={grid}
              cells={[<span key="n" className="font-medium">{c.name}</span>, c.email ?? "–", c.address ?? "–"]}
              editLabel={`Ret ${c.name}`}
              editor={
                canEdit && (
                  <>
                    <PcfForm action={savePcfCustomer} fields={fields(c)} hidden={{ ...hidden, id: c.id }} submitLabel="Gem kunde" />
                    {del("customer", c.id, `Slet kunden "${c.name}"?`)}
                  </>
                )
              }
            />
          ))}
        </Table>
      );
      break;
    }
  }

  return (
    <>
      <PageHeader
        title={step.title}
        description={step.detail}
        action={companies.length > 1 && <CompanyPicker companies={companies.map((c) => ({ id: c.id, name: c.name }))} value={company.id} baseHref={`${base}?tab=${tab}`} />}
      />
      {!canEdit && <p className="mb-4 rounded-md bg-neutral-100 px-3 py-2 text-sm text-neutral-700">Du kan se, men ikke ændre stamdata for {company.name}.</p>}

      <nav aria-label="Stamdata" className="mb-6 flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={href(t.key)}
            aria-current={t.key === tab ? "page" : undefined}
            className={cx(
              "rounded-full border px-3 py-1 text-sm font-medium transition-colors",
              t.key === tab ? "border-brand-600 bg-brand-600 text-white" : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50",
            )}
          >
            {t.label}
            <span className={cx("ml-1.5 text-xs tabular-nums", t.key === tab ? "text-white/80" : "text-neutral-500")}>{counts[t.key]}</span>
          </Link>
        ))}
      </nav>

      {content}
    </>
  );
}

function Table({
  title,
  description,
  grid,
  head,
  empty,
  addLabel,
  addForm,
  children,
}: {
  title: string;
  description: string;
  grid: string;
  head: string[];
  empty: string;
  addLabel?: string;
  addForm: ReactNode;
  children: ReactNode[];
}) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      {children.length === 0 ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[640px]">
            <div className={cx("grid gap-x-3 border-b border-neutral-200 px-5 py-2 text-xs font-medium text-neutral-500", grid)}>
              {head.map((h) => (
                <div key={h}>{h}</div>
              ))}
              <div />
            </div>
            <ul className="divide-y divide-neutral-100">{children}</ul>
          </div>
        </div>
      )}
      {addLabel && (
        <AddSection label={addLabel} defaultOpen={children.length === 0}>
          {addForm}
        </AddSection>
      )}
    </Card>
  );
}
