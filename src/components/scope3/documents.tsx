"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export type Scope3DocumentInfo = { id: string; filename: string; size: number; createdAt: string; uploadedBy: string | null };

const dateFmt = new Intl.DateTimeFormat("da-DK", { dateStyle: "medium" });
const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Leverandørens dokumenter for et år: upload, download og sletning */
export function Scope3Documents({ orgId, supplierId, periodId, documents, canEdit }: { orgId: string; supplierId: string; periodId: string; documents: Scope3DocumentInfo[]; canEdit: boolean }) {
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("orgId", orgId);
      fd.append("supplierId", supplierId);
      fd.append("periodId", periodId);
      fd.append("file", file);
      const res = await fetch("/api/scope3/documents", { method: "POST", body: fd });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(`${file.name}: ${json.error ?? "Upload fejlede"}`);
      }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    router.refresh();
  }

  async function remove(d: Scope3DocumentInfo) {
    if (!window.confirm(`Slet ${d.filename}?`)) return;
    const res = await fetch(`/api/scope3/documents/${d.id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
    else setError("Filen kunne ikke slettes");
  }

  return (
    <div className="space-y-3 px-5 py-4">
      {documents.length === 0 ? (
        <p className="text-sm text-neutral-500">Ingen dokumenter for året endnu.</p>
      ) : (
        <ul className="divide-y divide-neutral-100 rounded-md border border-neutral-200 text-sm">
          {documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <a href={`/api/scope3/documents/${d.id}`} className="min-w-0 truncate text-brand-700 hover:underline">
                {d.filename}
              </a>
              <span className="ml-auto shrink-0 text-xs text-neutral-500">
                {formatSize(d.size)} · {dateFmt.format(new Date(d.createdAt))}
                {d.uploadedBy ? ` · ${d.uploadedBy}` : ""}
              </span>
              {canEdit && (
                <button type="button" onClick={() => remove(d)} className="text-xs text-neutral-500 hover:text-red-600">
                  Slet
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 has-focus-visible:outline-2 has-focus-visible:outline-brand-500">
          {uploading ? "Uploader…" : "Upload dokumenter"}
          <input ref={fileRef} type="file" multiple className="sr-only" disabled={uploading} accept=".pdf,.png,.jpg,.jpeg,.csv,.xlsx,.xls,.docx" onChange={(e) => upload(e.target.files)} />
        </label>
      )}
      <p className="text-xs text-neutral-500">Fx købsoversigter eller leverandørens egne opgørelser. Gemmes kun til dokumentation. PDF, billeder, Excel, Word eller CSV, maks. 20 MB.</p>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
