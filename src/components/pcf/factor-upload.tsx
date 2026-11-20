"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Input, Label, Select } from "@/components/ui";

/** Upload af en ny version af et faktorbibliotek (platform-admin) */
export function FactorUpload({ libraries }: { libraries: { value: string; label: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [, startTransition] = useTransition();

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setMsg({});
    try {
      const res = await fetch("/api/admin/pcf-factors", { method: "POST", body: new FormData(form) });
      const body = (await res.json().catch(() => ({}))) as { ok?: string; error?: string };
      setMsg(res.ok ? { ok: body.ok } : { error: body.error ?? "Noget gik galt" });
      if (res.ok) {
        form.reset();
        startTransition(() => router.refresh());
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 px-5 py-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="fu-lib">Bibliotek</Label>
          <Select id="fu-lib" name="library" className="mt-1" defaultValue={libraries[0]?.value}>
            {libraries.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="fu-ver">Version</Label>
          <Input id="fu-ver" name="version" className="mt-1" placeholder="fx 2025 v1" required />
        </div>
        <div>
          <Label htmlFor="fu-file">Excel-fil</Label>
          <Input id="fu-file" name="file" type="file" accept=".xlsx" className="mt-1" required />
        </div>
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? "Importerer… (kan tage et halvt minut)" : "Importér version"}
      </Button>
      {msg.ok && <p className="rounded-md bg-brand-50 px-3 py-2 text-sm text-brand-700">{msg.ok}</p>}
      {msg.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{msg.error}</p>}
    </form>
  );
}
