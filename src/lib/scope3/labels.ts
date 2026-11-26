import type { Scope3ContactStatus } from "@/generated/prisma/enums";

export const SCOPE3_CONTACT_STATUSES = ["NOT_CONTACTED", "CONTACTED", "DATA_RECEIVED", "NO_RESPONSE"] as const satisfies readonly Scope3ContactStatus[];

export const SCOPE3_CONTACT_LABELS: Record<Scope3ContactStatus, string> = {
  NOT_CONTACTED: "Ikke kontaktet",
  CONTACTED: "Kontaktet – afventer svar",
  DATA_RECEIVED: "Data modtaget",
  NO_RESPONSE: "Intet svar",
};

/** Farve og ikon pr. status (grå = ikke startet, gul = afventer, grøn = færdig, rød = problem) */
export const SCOPE3_CONTACT_TONES: Record<Scope3ContactStatus, { tone: "neutral" | "amber" | "green" | "red"; icon: string }> = {
  NOT_CONTACTED: { tone: "neutral", icon: "○" },
  CONTACTED: { tone: "amber", icon: "…" },
  DATA_RECEIVED: { tone: "green", icon: "✓" },
  NO_RESPONSE: { tone: "red", icon: "!" },
};
