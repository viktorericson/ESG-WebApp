"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { savePcfFlow } from "@/lib/actions/pcf-flow";
import { autoLayout, canConnect, validateFlow, type ComponentInfo, type FlowCatalog, type FlowNode, type InventoryInfo, type SiteInfo } from "@/lib/pcf/flow";
import { PCF_SOURCE_LABELS } from "@/lib/pcf/masterdata";
import { cx, Input } from "@/components/ui";

export type CatalogData = { sites: SiteInfo[]; inventories: InventoryInfo[]; components: ComponentInfo[] };

type StepData = { kind: "STEP"; inventory: InventoryInfo | undefined; issue: boolean };
type ComponentData = { kind: "COMPONENT"; component: ComponentInfo | undefined; place: string; issue: boolean };
type FlowNodeData = StepData | ComponentData;
type RFNode = Node<FlowNodeData>;

const DND_TYPE = "application/x-pcf-flow";

/** Om brugeren må redigere, og hvilken pil musen er over (styrer slet-knapperne i noder og pile) */
const EditContext = createContext<{ canEdit: boolean; hoveredEdge: string | null }>({ canEdit: false, hoveredEdge: null });

export function FlowEditor(props: { orgId: string; flowId: string; catalog: CatalogData; initialNodes: FlowNode[]; initialEdges: { from: string; to: string }[]; canEdit: boolean }) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

function Editor({ orgId, flowId, catalog, initialNodes, initialEdges, canEdit }: { orgId: string; flowId: string; catalog: CatalogData; initialNodes: FlowNode[]; initialEdges: { from: string; to: string }[]; canEdit: boolean }) {
  const router = useRouter();
  const rf = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const cat: FlowCatalog = useMemo(
    () => ({
      sites: new Map(catalog.sites.map((s) => [s.id, s])),
      inventories: new Map(catalog.inventories.map((i) => [i.id, i])),
      components: new Map(catalog.components.map((c) => [c.id, c])),
    }),
    [catalog],
  );

  const toRF = useCallback(
    (n: FlowNode): RFNode => {
      if (n.kind === "STEP") return { id: n.id, type: "step", position: { x: n.x, y: n.y }, data: { kind: "STEP", inventory: n.inventoryId ? cat.inventories.get(n.inventoryId) : undefined, issue: false } };
      const c = n.componentId ? cat.components.get(n.componentId) : undefined;
      const inv = c ? cat.inventories.get(c.inventoryId) : undefined;
      return { id: n.id, type: "component", position: { x: n.x, y: n.y }, data: { kind: "COMPONENT", component: c, place: inv ? inv.name : "", issue: false } };
    },
    [cat],
  );
  const toEdge = (e: { from: string; to: string }): Edge => ({ id: `${e.from}>${e.to}`, type: "deletable", source: e.from, target: e.to, markerEnd: { type: MarkerType.ArrowClosed }, deletable: canEdit });
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>(initialNodes.map(toRF));
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges.map(toEdge));
  const [status, setStatus] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [error, setError] = useState<string | null>(null);
  const [dirtyTick, setDirtyTick] = useState(0);

  // Flowet i den form, der gemmes og valideres
  const plain = useMemo(() => {
    const ns: FlowNode[] = nodes.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      inventoryId: n.data.kind === "STEP" ? (n.data.inventory?.id ?? null) : null,
      componentId: n.data.kind === "COMPONENT" ? (n.data.component?.id ?? null) : null,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
    }));
    return { nodes: ns, edges: edges.map((e) => ({ from: e.source, to: e.target })) };
  }, [nodes, edges]);

  const nameOf = useCallback((n: FlowNode) => (n.kind === "STEP" ? (cat.inventories.get(n.inventoryId ?? "")?.name ?? "Procestrin") : (cat.components.get(n.componentId ?? "")?.name ?? "Komponent")), [cat]);
  const issues = useMemo(() => validateFlow(plain.nodes, plain.edges, cat, nameOf), [plain, cat, nameOf]);
  const issueIds = useMemo(() => new Set(issues.map((i) => i.nodeId).filter(Boolean)), [issues]);

  const markDirty = () => {
    setStatus("dirty");
    setDirtyTick((t) => t + 1);
  };

  // Autosave lidt efter sidste ændring
  useEffect(() => {
    if (dirtyTick === 0 || !canEdit) return;
    const t = setTimeout(async () => {
      setStatus("saving");
      const r = await savePcfFlow({ orgId, flowId, nodes: plain.nodes, edges: plain.edges }).catch(() => ({ error: "Forbindelsen svigtede. Prøv igen." }) as const);
      if ("error" in r && r.error) {
        setStatus("error");
        setError(r.error);
      } else {
        setStatus("saved");
        setError(null);
        router.refresh();
      }
    }, 700);
    return () => clearTimeout(t);
    // plain ændres sammen med dirtyTick; vi gemmer kun efter brugerens ændringer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirtyTick]);

  // Advarsel, hvis man forlader siden før der er gemt
  useEffect(() => {
    if (status === "saved") return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [status]);

  const byId = useMemo(() => new Map(plain.nodes.map((n) => [n.id, n])), [plain.nodes]);
  const isValidConnection = useCallback((c: Connection | Edge) => canConnect(byId.get(c.source), byId.get(c.target)) && !edges.some((e) => e.source === c.source && e.target === c.target), [byId, edges]);

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target) return;
      setEdges((es) => [...es, toEdge({ from: c.source, to: c.target })]);
      markDirty();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setEdges],
  );

  /** Tilføj et element. Uden position placeres det til højre for de eksisterende (trin) eller i venstre kolonne (komponenter). */
  const addNode = useCallback(
    (kind: "STEP" | "COMPONENT", refId: string, at?: { x: number; y: number }) => {
      const id = crypto.randomUUID();
      setNodes((ns) => {
        let pos = at;
        if (!pos) {
          const steps = ns.filter((n) => n.data.kind === "STEP");
          if (kind === "STEP") pos = { x: steps.length ? Math.max(...steps.map((n) => n.position.x)) + 300 : 300, y: steps.length ? steps[steps.length - 1].position.y : 0 };
          else {
            const minStepX = steps.length ? Math.min(...steps.map((n) => n.position.x)) : 300;
            const comps = ns.filter((n) => n.data.kind === "COMPONENT");
            pos = { x: minStepX - 300, y: comps.length ? Math.max(...comps.map((n) => n.position.y)) + 110 : 0 };
          }
        }
        const plainNode: FlowNode = { id, kind, inventoryId: kind === "STEP" ? refId : null, componentId: kind === "COMPONENT" ? refId : null, x: pos.x, y: pos.y };
        return [...ns.map((n) => ({ ...n, selected: false })), { ...toRF(plainNode), selected: true }];
      });
      // Er der kun ét procestrin, forbindes en ny komponent automatisk til det
      if (kind === "COMPONENT") {
        const steps = nodes.filter((n) => n.data.kind === "STEP");
        if (steps.length === 1) setEdges((es) => [...es, toEdge({ from: id, to: steps[0].id })]);
      }
      markDirty();
      setTimeout(() => rf.fitView({ padding: 0.2, duration: 300 }), 50);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes, setNodes, setEdges, toRF, rf],
  );

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DND_TYPE);
    if (!raw) return;
    const { kind, id } = JSON.parse(raw) as { kind: "STEP" | "COMPONENT"; id: string };
    addNode(kind, id, rf.screenToFlowPosition({ x: e.clientX - 100, y: e.clientY - 30 }));
  };

  const tidy = () => {
    const pos = autoLayout(plain.nodes, plain.edges);
    setNodes((ns) => ns.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position })));
    markDirty();
    setTimeout(() => rf.fitView({ padding: 0.2, duration: 300 }), 50);
  };

  const selectedCount = nodes.filter((n) => n.selected).length + edges.filter((e) => e.selected).length;
  const deleteSelected = () => rf.deleteElements({ nodes: nodes.filter((n) => n.selected).map((n) => ({ id: n.id })), edges: edges.filter((e) => e.selected).map((e) => ({ id: e.id })) });

  const shownNodes = useMemo(() => nodes.map((n) => (issueIds.has(n.id) === n.data.issue ? n : { ...n, data: { ...n.data, issue: issueIds.has(n.id) } })), [nodes, issueIds]);

  return (
    <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
      {canEdit && <Palette catalog={catalog} used={plain.nodes} onAdd={(k, id) => addNode(k, id)} />}
      <div className={cx("space-y-3", !canEdit && "lg:col-span-2")}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {canEdit && (
            <>
              <button type="button" onClick={tidy} disabled={nodes.length === 0} className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50">
                Ryd op
              </button>
              <button
                type="button"
                onClick={deleteSelected}
                disabled={selectedCount === 0}
                className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 disabled:text-neutral-400 disabled:opacity-60 disabled:hover:bg-white"
              >
                Slet markerede{selectedCount > 0 ? ` (${selectedCount})` : ""}
              </button>
            </>
          )}
          <span className="text-neutral-500">
            {canEdit ? "Træk eller klik i listen for at tilføje. Træk fra ● til et procestrin for at forbinde. Slet med × på et element eller en pil, eller markér og tryk Delete." : "Kun visning."}
          </span>
          {canEdit && (
            <span className={cx("ml-auto text-xs", status === "error" ? "text-red-700" : "text-neutral-500")} aria-live="polite">
              {status === "saving" ? "Gemmer…" : status === "dirty" ? "Ændret" : status === "error" ? (error ?? "Kunne ikke gemme") : "Gemt"}
            </span>
          )}
        </div>
        <div ref={wrapper} className="h-[34rem] overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50" onDragOver={(e) => e.preventDefault()} onDrop={canEdit ? onDrop : undefined}>
          <EditContext value={{ canEdit, hoveredEdge }}>
          <ReactFlow
            nodes={shownNodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onEdgeMouseEnter={(_, e) => setHoveredEdge(e.id)}
            onEdgeMouseLeave={() => setHoveredEdge(null)}
            onNodesChange={(ch) => {
              onNodesChange(ch);
              if (ch.some((c) => c.type === "remove" || (c.type === "position" && c.dragging === false))) markDirty();
            }}
            onEdgesChange={(ch) => {
              onEdgesChange(ch);
              if (ch.some((c) => c.type === "remove")) markDirty();
            }}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            nodesDraggable={canEdit}
            nodesConnectable={canEdit}
            elementsSelectable={canEdit}
            deleteKeyCode={canEdit ? ["Backspace", "Delete"] : null}
            fitView
            fitViewOptions={{ padding: 0.2, maxZoom: 1.1 }}
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
          </EditContext>
        </div>
        {nodes.length === 0 && canEdit && <p className="text-sm text-neutral-600">Start med at vælge det procestrin (underlokation), hvor produktet bliver færdigt, og tilføj derefter komponenterne, der indgår.</p>}
        {issues.length > 0 && (
          <ul className="space-y-1 text-sm">
            {issues.map((i, n) => (
              <li key={n} className={cx("rounded-md px-3 py-1.5", i.level === "error" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900")}>
                {i.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** × i hjørnet af et element. Vises ved hover eller når elementet er markeret. */
function DeleteNodeButton({ id, label, selected }: { id: string; label: string; selected: boolean }) {
  const { canEdit } = use(EditContext);
  const rf = useReactFlow();
  if (!canEdit) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        rf.deleteElements({ nodes: [{ id }] });
      }}
      aria-label={`Fjern ${label} fra flowet`}
      title="Fjern fra flowet"
      className={cx(
        "nodrag nopan absolute -right-2.5 -top-2.5 flex size-6 items-center justify-center rounded-full border border-neutral-300 bg-white text-sm leading-none text-neutral-500 shadow-sm transition-opacity hover:border-red-300 hover:bg-red-50 hover:text-red-700 focus-visible:opacity-100",
        selected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
      )}
    >
      ×
    </button>
  );
}

/** Pil med × på midten (ved hover eller markering), så den kan fjernes */
function DeletableEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, style, selected }: EdgeProps) {
  const { canEdit, hoveredEdge } = use(EditContext);
  const rf = useReactFlow();
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const show = canEdit && (selected || hoveredEdge === id);
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{ ...style, strokeWidth: selected ? 2 : 1.5, stroke: selected ? "var(--color-brand-600, #2f6f4e)" : undefined }} />
      {canEdit && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={() => rf.deleteElements({ edges: [{ id }] })}
            aria-label="Fjern pilen"
            title="Fjern pilen"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, pointerEvents: "all" }}
            className={cx(
              "nodrag nopan absolute flex size-5 items-center justify-center rounded-full border border-neutral-300 bg-white text-xs leading-none text-neutral-500 shadow-sm transition-opacity hover:border-red-300 hover:bg-red-50 hover:text-red-700 focus-visible:opacity-100",
              show ? "opacity-100" : "opacity-0 hover:opacity-100",
            )}
          >
            ×
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const EDGE_TYPES = { deletable: DeletableEdge };

function StepNode({ id, data, selected }: NodeProps<Node<StepData>>) {
  const inv = data.inventory;
  return (
    <div className={cx("group relative w-56 rounded-lg border-2 bg-white px-3 py-2 shadow-sm", selected ? "border-brand-600" : data.issue ? "border-amber-400" : "border-brand-200")}>
      <DeleteNodeButton id={id} label={inv?.name ?? "procestrinnet"} selected={!!selected} />
      <Handle type="target" position={Position.Left} className="!size-3 !border-2 !border-white !bg-brand-600" />
      <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-700">Procestrin</p>
      <p className="font-medium leading-tight">{inv?.name ?? "Findes ikke længere"}</p>
      {inv && <p className="text-xs text-neutral-500">{inv.siteName}</p>}
      {inv && inv.sources.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {inv.sources.map((s) => (
            <span key={s.id} className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-700">
              {PCF_SOURCE_LABELS[s.source]}
            </span>
          ))}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!size-3 !border-2 !border-white !bg-brand-600" />
    </div>
  );
}

function ComponentNode({ id, data, selected }: NodeProps<Node<ComponentData>>) {
  const c = data.component;
  return (
    <div className={cx("group relative w-52 rounded-lg border bg-white px-3 py-2 shadow-sm", selected ? "border-brand-600 ring-1 ring-brand-600" : data.issue ? "border-amber-400" : "border-neutral-300")}>
      <DeleteNodeButton id={id} label={c?.name ?? "komponenten"} selected={!!selected} />
      <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">{c?.packaging ? "Emballage" : "Komponent"}</p>
      <p className="font-medium leading-tight">{c?.name ?? "Findes ikke længere"}</p>
      {c && (
        <p className="text-xs text-neutral-500">
          {c.supplierName} · {data.place}
        </p>
      )}
      <Handle type="source" position={Position.Right} className="!size-3 !border-2 !border-white !bg-neutral-500" />
    </div>
  );
}

const NODE_TYPES = { step: StepNode, component: ComponentNode };

function Palette({ catalog, used, onAdd }: { catalog: CatalogData; used: FlowNode[]; onAdd: (kind: "STEP" | "COMPONENT", id: string) => void }) {
  const [q, setQ] = useState("");
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const usedInv = new Set(used.filter((n) => n.kind === "STEP").map((n) => n.inventoryId));
  const usedComp = new Set(used.filter((n) => n.kind === "COMPONENT").map((n) => n.componentId));
  const invs = catalog.inventories.filter((i) => match(`${i.name} ${i.siteName}`));
  const comps = catalog.components.filter((c) => match(`${c.name} ${c.supplierName}`));

  const item = (kind: "STEP" | "COMPONENT", id: string, title: string, sub: string, inUse: boolean) => (
    <li key={id}>
      <button
        type="button"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DND_TYPE, JSON.stringify({ kind, id }));
          e.dataTransfer.effectAllowed = "move";
        }}
        onClick={() => onAdd(kind, id)}
        title="Klik eller træk ind i diagrammet"
        className="flex w-full cursor-grab items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-brand-50 active:cursor-grabbing"
      >
        <span className={cx("size-2 shrink-0 rounded-full", kind === "STEP" ? "bg-brand-600" : "bg-neutral-400")} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-xs text-neutral-500">{sub}</span>
        </span>
        {inUse && <span className="text-[10px] text-neutral-400">i flow</span>}
      </button>
    </li>
  );

  return (
    <aside className="rounded-lg border border-neutral-200 bg-white p-3 lg:max-h-[38rem] lg:overflow-y-auto">
      <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Søg" aria-label="Søg i stamdata" />
      <h3 className="mt-3 px-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">Procestrin</h3>
      {invs.length === 0 ? <p className="px-2 py-1 text-xs text-neutral-500">Ingen underlokationer.</p> : <ul className="mt-1">{invs.map((i) => item("STEP", i.id, i.name, i.siteName, usedInv.has(i.id)))}</ul>}
      <h3 className="mt-3 px-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">Komponenter og emballage</h3>
      {comps.length === 0 ? (
        <p className="px-2 py-1 text-xs text-neutral-500">Ingen komponenter.</p>
      ) : (
        <ul className="mt-1">{comps.map((c) => item("COMPONENT", c.id, c.name, `${c.packaging ? "Emballage · " : ""}${c.supplierName}`, usedComp.has(c.id)))}</ul>
      )}
    </aside>
  );
}
