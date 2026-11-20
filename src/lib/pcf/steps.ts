/** Arbejdsgangen for en PCF, i samme rækkefølge som fanerne i PCF-modulet (og Qlik's PCF Configurator) */
export const PCF_STEPS = [
  {
    slug: "masterdata",
    title: "Stamdata",
    detail: "Lokationer, underlokationer, kilder, leverandører, komponenter, emballage, produkter og kunder.",
  },
  {
    slug: "factors",
    title: "CO2-faktorer",
    detail: "Knyt emissionsfaktorer fra Klimakompasset, BR18 Tabel 7, Den Store Klimadatabase eller egne faktorer til hver kilde.",
  },
  {
    slug: "products",
    title: "Produkter",
    detail: "Byg produktets procesflow i et diagram. Transport mellem lokationer findes automatisk.",
  },
  {
    slug: "reporting",
    title: "Rapportering",
    detail: "Angiv produceret mængde og fordel forbruget pr. linje med mængde, procent eller fordelingsnøgle. Eksportér til Excel.",
  },
] as const;

export type PcfStepSlug = (typeof PCF_STEPS)[number]["slug"];
