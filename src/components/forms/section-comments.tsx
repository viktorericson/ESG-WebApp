"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Textarea, cx } from "@/components/ui";
import { addModuleComment, deleteModuleComment } from "@/lib/actions/module-comments";
import type { ModuleCommentInfo } from "@/lib/module-data";

const dateFmt = new Intl.DateTimeFormat("da-DK", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Knappen i sektionens hjørne: "+" når der ingen kommentarer er, ellers antallet */
export function CommentToggle({ count, open, onClick, sectionTitle }: { count: number; open: boolean; onClick: () => void; sectionTitle: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-label={count ? `${count} ${count === 1 ? "intern kommentar" : "interne kommentarer"} til ${sectionTitle}` : `Tilføj intern kommentar til ${sectionTitle}`}
      title={count ? `${count} ${count === 1 ? "kommentar" : "kommentarer"}` : "Tilføj kommentar"}
      className={cx(
        "inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-full border px-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        open
          ? "border-brand-600 bg-brand-600 text-white"
          : count
            ? "border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100"
            : "border-neutral-300 bg-white text-neutral-500 hover:border-neutral-400 hover:text-neutral-800",
      )}
    >
      {count > 0 ? (
        <>
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="currentColor">
            <path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H6l-3 3v-3h0.5H3.5A1.5 1.5 0 0 1 2 9.5v-6Z" />
          </svg>
          <span className="tabular-nums">{count}</span>
        </>
      ) : (
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M8 3v10M3 8h10" />
        </svg>
      )}
    </button>
  );
}

/** Panel med interne kommentarer til én sektion, delt op efter rapporteringsår */
export function SectionComments({
  comments,
  currentYear,
  currentUserId,
  isAdmin,
  canComment,
  onAdd,
  onDelete,
  onClose,
  base,
}: {
  comments: ModuleCommentInfo[];
  currentYear: number;
  currentUserId: string;
  isAdmin: boolean;
  canComment: boolean;
  onAdd: (c: ModuleCommentInfo) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  base: { orgId: string; periodId: string; moduleKey: string; target: { companyId: string; locationId?: string | null }; sectionKey: string };
}) {
  const years = useMemo(() => {
    const ys = new Set(comments.map((c) => c.year));
    ys.add(currentYear);
    return [...ys].sort((a, b) => b - a);
  }, [comments, currentYear]);
  const [year, setYear] = useState<number | "all">("all");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (canComment) inputRef.current?.focus({ preventScroll: true });
  }, [canComment]);

  const shown = year === "all" ? comments : comments.filter((c) => c.year === year);
  const groups = years.map((y) => ({ year: y, items: shown.filter((c) => c.year === y) })).filter((g) => g.items.length > 0);

  async function submit() {
    if (!draft.trim()) return;
    setBusy(true);
    setError(null);
    const res = await addModuleComment({ ...base, body: draft });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onAdd(res.comment);
    setDraft("");
    if (year !== "all" && year !== currentYear) setYear(currentYear);
  }

  async function remove(id: string) {
    if (!confirm("Slet kommentaren?")) return;
    const res = await deleteModuleComment({ orgId: base.orgId, commentId: id });
    if (res.ok) onDelete(id);
    else setError(res.error);
  }

  return (
    <aside aria-label="Interne kommentarer" className="flex min-w-0 flex-col rounded-md border border-neutral-200 bg-neutral-50">
      <div className="flex items-start justify-between gap-2 border-b border-neutral-200 px-3 py-2.5">
        <div>
          <h3 className="text-sm font-semibold">Interne kommentarer</h3>
          <p className="text-xs text-neutral-500">Kommer ikke med i rapporten. Vises igen ved næste års indrapportering.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Luk kommentarer" className="-mr-1 rounded p-1 text-neutral-500 hover:bg-neutral-200 hover:text-neutral-800">
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>

      {years.length > 1 && (
        <div role="tablist" aria-label="Rapporteringsår" className="flex flex-wrap gap-1 border-b border-neutral-200 px-3 py-2">
          {(["all", ...years] as const).map((y) => {
            const n = y === "all" ? comments.length : comments.filter((c) => c.year === y).length;
            return (
              <button
                key={y}
                type="button"
                role="tab"
                aria-selected={year === y}
                onClick={() => setYear(y)}
                className={cx(
                  "rounded-full px-2.5 py-1 text-xs font-medium tabular-nums",
                  year === y ? "bg-neutral-800 text-white" : "text-neutral-600 hover:bg-neutral-200",
                )}
              >
                {y === "all" ? "Alle" : y}
                {n > 0 && <span className={cx("ml-1", year === y ? "text-neutral-300" : "text-neutral-400")}>{n}</span>}
              </button>
            );
          })}
        </div>
      )}

      <div className="max-h-96 flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {groups.length === 0 && <p className="text-sm text-neutral-500">{year === "all" ? "Ingen kommentarer endnu." : `Ingen kommentarer fra ${year}.`}</p>}
        {groups.map((g) => (
          <section key={g.year}>
            {(year === "all" || years.length > 1) && (
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {g.year}
                {g.year === currentYear && <span className="ml-1 font-normal normal-case tracking-normal">(dette år)</span>}
              </h4>
            )}
            <ul className="space-y-2">
              {g.items.map((c) => (
                <li key={c.id} className="rounded-md border border-neutral-200 bg-white px-3 py-2">
                  <p className="whitespace-pre-wrap break-words text-sm text-neutral-800">{c.body}</p>
                  <div className="mt-1 flex items-center justify-between gap-2 text-xs text-neutral-500">
                    <span>
                      {c.author ?? "Ukendt bruger"} · {dateFmt.format(new Date(c.createdAt))}
                    </span>
                    {canComment && (c.authorId === currentUserId || isAdmin) && (
                      <button type="button" onClick={() => remove(c.id)} className="rounded px-1 text-neutral-500 hover:text-red-700">
                        Slet
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {canComment && (
        <div className="border-t border-neutral-200 px-3 py-3">
          <Textarea
            ref={inputRef}
            rows={3}
            value={draft}
            maxLength={4000}
            aria-label={`Ny kommentar for ${currentYear}`}
            placeholder={`Kommentar til ${currentYear}…`}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
            }}
          />
          {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-neutral-400">⌘/Ctrl + Enter</span>
            <Button onClick={submit} disabled={busy || !draft.trim()} className="px-3 py-1.5">
              {busy ? "Gemmer…" : "Tilføj kommentar"}
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}
