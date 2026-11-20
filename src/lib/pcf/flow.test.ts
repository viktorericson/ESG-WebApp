import { describe, expect, it } from "vitest";
import { autoLayout, canConnect, deriveLines, hasCycle, validateFlow, type FlowCatalog, type FlowEdge, type FlowNode } from "./flow";

// Alumichem AluPAC: Saltsyre mix (i Saltsyre tank) + Trihydrat + Emballage → Produktion AluPAC
const cat: FlowCatalog = {
  sites: new Map([["site", { id: "site", name: "Produktion & Lager", sources: [{ id: "sa-site-el", source: "ELECTRICITY" }] }]]),
  inventories: new Map([
    ["pac", { id: "pac", name: "Produktion AluPAC", siteId: "site", siteName: "Produktion & Lager", sources: [{ id: "sa-water", source: "WATER" }, { id: "sa-el", source: "ELECTRICITY" }] }],
    ["tank", { id: "tank", name: "Saltsyre tank", siteId: "site", siteName: "Produktion & Lager", sources: [] }],
    ["lager", { id: "lager", name: "Lager Padborg", siteId: "site2", siteName: "Lager", sources: [] }],
  ]),
  components: new Map([
    ["salt", { id: "salt", name: "Saltsyre mix", packaging: false, inventoryId: "tank", supplierName: "Saltsyre Mix", sources: ["MATERIAL"] }],
    ["tri", { id: "tri", name: "Trihydrat", packaging: false, inventoryId: "pac", supplierName: "Trihydrat leverandør", sources: ["TRANSPORT_EXTERNAL", "MATERIAL"] }],
  ]),
};

const n = (id: string, kind: FlowNode["kind"], ref: string, y = 0): FlowNode => ({ id, kind, inventoryId: kind === "STEP" ? ref : null, componentId: kind === "COMPONENT" ? ref : null, x: 0, y });

describe("deriveLines", () => {
  const nodes = [n("s1", "STEP", "pac"), n("c1", "COMPONENT", "salt"), n("c2", "COMPONENT", "tri")];
  const edges: FlowEdge[] = [
    { from: "c1", to: "s1" },
    { from: "c2", to: "s1" },
  ];

  it("udleder kilder, komponentlinjer og intern transport som i Qlik", () => {
    const lines = deriveLines(nodes, edges, cat);
    expect(lines.map((l) => l.key)).toEqual([
      "src:sa-site-el", // lokationens el
      "src:sa-el",
      "src:sa-water",
      "comp:salt:MATERIAL",
      "tr:c:salt:pac", // saltsyren ligger i tanken, ikke i produktionen
      "comp:tri:MATERIAL",
      "comp:tri:TRANSPORT_EXTERNAL",
    ]);
    const tr = lines.find((l) => l.key === "tr:c:salt:pac")!;
    expect(tr).toMatchObject({ source: "TRANSPORT_INTERNAL", automatic: true, ref: { flowLineKey: "tr:c:salt:pac" }, detail: "fra Saltsyre tank til Produktion AluPAC" });
    expect(lines.find((l) => l.key === "comp:tri:TRANSPORT_EXTERNAL")!.detail).toBe("fra Trihydrat leverandør");
  });

  it("tæller ikke komponenter uden forbindelse med", () => {
    const lines = deriveLines(nodes, [{ from: "c2", to: "s1" }], cat);
    expect(lines.some((l) => l.key.includes("salt"))).toBe(false);
  });

  it("finder transport mellem trin på forskellige lokationer og nævner lokationen", () => {
    const lines = deriveLines([n("s1", "STEP", "pac"), n("s2", "STEP", "lager")], [{ from: "s1", to: "s2" }], cat);
    const tr = lines.find((l) => l.automatic)!;
    expect(tr.key).toBe("tr:s:pac:lager");
    expect(tr.detail).toBe("produkt til Lager · Lager Padborg");
  });

  it("giver ingen transport, når trin ligger samme sted", () => {
    const lines = deriveLines([n("a", "STEP", "pac"), n("b", "STEP", "pac")], [{ from: "a", to: "b" }], cat);
    expect(lines.some((l) => l.automatic)).toBe(false);
    // Underlokationens kilder kommer kun med én gang
    expect(lines.filter((l) => l.key === "src:sa-el")).toHaveLength(1);
  });
});

describe("forbindelser og validering", () => {
  const step = n("s", "STEP", "pac");
  const comp = n("c", "COMPONENT", "salt");
  const names = (x: FlowNode) => x.id;

  it("tillader kun pile ind i procestrin", () => {
    expect(canConnect(comp, step)).toBe(true);
    expect(canConnect(step, n("s2", "STEP", "tank"))).toBe(true);
    expect(canConnect(step, comp)).toBe(false);
    expect(canConnect(step, step)).toBe(false);
  });

  it("kræver mindst ét trin", () => {
    expect(validateFlow([comp], [], cat, names)[0]).toMatchObject({ level: "error" });
  });

  it("advarer om løse komponenter, isolerede trin og flere sluttrin", () => {
    const issues = validateFlow([step, comp, n("s2", "STEP", "tank"), n("s3", "STEP", "lager")], [{ from: "s2", to: "s" }], cat, names);
    const msgs = issues.map((i) => i.message).join(" | ");
    expect(msgs).toMatch(/c er ikke forbundet/);
    expect(msgs).toMatch(/s3 er ikke forbundet/);
    expect(msgs).toMatch(/2 sluttrin/);
  });

  it("markerer elementer, der ikke længere findes", () => {
    const issues = validateFlow([n("x", "STEP", "slettet")], [], cat, names);
    expect(issues[0]).toMatchObject({ nodeId: "x", level: "error" });
  });

  it("finder ringe", () => {
    const a = n("a", "STEP", "pac");
    const b = n("b", "STEP", "tank");
    expect(hasCycle([a, b], [{ from: "a", to: "b" }])).toBe(false);
    expect(hasCycle([a, b], [{ from: "a", to: "b" }, { from: "b", to: "a" }])).toBe(true);
    expect(validateFlow([a, b], [{ from: "a", to: "b" }, { from: "b", to: "a" }], cat, names).some((i) => /ring/.test(i.message))).toBe(true);
  });
});

describe("autoLayout", () => {
  it("lægger komponenter før deres trin og kæder trin fra venstre mod højre", () => {
    const nodes = [n("c1", "COMPONENT", "salt", 0), n("c2", "COMPONENT", "tri", 50), n("s1", "STEP", "pac"), n("s2", "STEP", "lager")];
    const pos = autoLayout(nodes, [
      { from: "c1", to: "s1" },
      { from: "c2", to: "s1" },
      { from: "s1", to: "s2" },
    ]);
    expect(pos.get("c1")!.x).toBe(0);
    expect(pos.get("c2")!.x).toBe(0);
    expect(pos.get("c2")!.y).toBeGreaterThan(pos.get("c1")!.y);
    expect(pos.get("s1")!.x).toBeGreaterThan(pos.get("c1")!.x);
    expect(pos.get("s2")!.x).toBeGreaterThan(pos.get("s1")!.x);
  });

  it("klarer ringe uden at hænge", () => {
    const nodes = [n("a", "STEP", "pac"), n("b", "STEP", "tank")];
    expect(autoLayout(nodes, [{ from: "a", to: "b" }, { from: "b", to: "a" }]).size).toBe(2);
  });
});
