"use client";

import { useEffect, useId, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { cx, Input } from "@/components/ui";
import type { AddressSuggestion, ResolvedPlace } from "@/lib/address-suggest";

type Props = Omit<ComponentProps<"input">, "type" | "role" | "onSelect"> & {
  name: string;
  /** Udfyld felterne latitude/longitude i samme formular, når der vælges en adresse */
  fillCoordinates?: boolean;
};

const DEBOUNCE_MS = 250;

const newSession = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2));

/**
 * Adressefelt med forslag, mens man skriver (combobox efter WAI-ARIA-mønsteret). Feltet er et almindeligt,
 * ukontrolleret tekstfelt – uden netværk eller nøgler vises der bare ingen forslag.
 */
export function AddressInput({ fillCoordinates, className, onKeyDown, onBlur, onChange, ...props }: Props) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | null>(null);
  const session = useRef<string>("");
  const [items, setItems] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      request.current?.abort();
    },
    [],
  );

  function close() {
    setOpen(false);
    setActive(-1);
  }

  async function fetchJson<T>(params: Record<string, string>): Promise<T | null> {
    request.current?.abort();
    const ctrl = new AbortController();
    request.current = ctrl;
    try {
      const res = await fetch(`/api/address-suggest?${new URLSearchParams({ ...params, session: session.current })}`, { signal: ctrl.signal });
      return res.ok ? ((await res.json()) as T) : null;
    } catch {
      return null;
    }
  }

  function search(q: string) {
    clearTimeout(timer.current);
    if (q.trim().length < 3) {
      request.current?.abort();
      setItems([]);
      close();
      return;
    }
    if (!session.current) session.current = newSession();
    timer.current = setTimeout(async () => {
      const json = await fetchJson<{ suggestions: AddressSuggestion[] }>({ q });
      if (!json || input.current?.value !== q) return;
      setItems(json.suggestions);
      setActive(-1);
      setOpen(json.suggestions.length > 0);
      setStatus(json.suggestions.length ? `${json.suggestions.length} adresseforslag. Brug pil op og ned for at vælge.` : "");
    }, DEBOUNCE_MS);
  }

  async function choose(item: AddressSuggestion) {
    close();
    const el = input.current;
    if (!el) return;
    el.value = item.text;
    let point = item.latitude !== undefined && item.longitude !== undefined ? { latitude: item.latitude, longitude: item.longitude } : null;
    if (item.placeId) {
      const json = await fetchJson<{ place: ResolvedPlace | null }>({ place: item.placeId });
      if (json?.place) {
        el.value = json.place.text;
        point = json.place;
      }
    }
    session.current = "";
    let filled = false;
    if (fillCoordinates && point) {
      const form = el.form;
      const set = (n: string, v: number) => {
        const f = form?.elements.namedItem(n);
        if (f instanceof HTMLInputElement) {
          f.value = String(v).replace(".", ",");
          filled = true;
        }
      };
      set("latitude", point.latitude);
      set("longitude", point.longitude);
    }
    setStatus(filled ? `Valgt: ${el.value}. Koordinaterne er udfyldt.` : `Valgt: ${el.value}`);
    setNote(filled ? "Koordinaterne er udfyldt ud fra adressen." : "");
    el.focus();
  }

  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!items.length) return;
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(e.key === "ArrowDown" ? 0 : items.length - 1);
        return;
      }
      setActive((i) => (e.key === "ArrowDown" ? (i + 1) % items.length : (i <= 0 ? items.length : i) - 1));
    } else if (e.key === "Enter" && open && active >= 0) {
      e.preventDefault();
      void choose(items[active]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  const showGoogle = open && items.some((i) => i.source === "google");

  return (
    <div className="relative">
      <Input
        {...props}
        ref={input}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className={className}
        onChange={(e) => {
          onChange?.(e);
          setStatus("");
          setNote("");
          search(e.target.value);
        }}
        onKeyDown={keyDown}
        onBlur={(e) => {
          onBlur?.(e);
          close();
        }}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Adresseforslag"
        hidden={!open}
        className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-md border border-neutral-200 bg-white py-1 text-sm shadow-lg"
      >
        {items.map((item, i) => (
          <li
            key={item.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // mousedown i stedet for click, så feltet ikke mister fokus og lukker listen først
            onMouseDown={(e) => {
              e.preventDefault();
              void choose(item);
            }}
            onMouseMove={() => setActive(i)}
            className={cx("cursor-pointer px-3 py-1.5 text-neutral-800", i === active && "bg-brand-50 text-brand-900")}
          >
            {item.text}
          </li>
        ))}
        {showGoogle && (
          <li role="presentation" className="px-3 pt-1 text-right text-[11px] text-neutral-500">
            Udenlandske forslag fra Google
          </li>
        )}
      </ul>
      {note && <p className="mt-1 text-xs text-brand-700">{note}</p>}
      <p className="sr-only" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
