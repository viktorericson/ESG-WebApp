/**
 * Adresseforslag, mens man skriver. Danske adresser kommer fra Dataforsyningens søgetjeneste (GSearch, kræver
 * DATAFORSYNINGEN_TOKEN). Udenlandske adresser kommer fra Google Places (New), men kun hvis GOOGLE_MAPS_API_KEY er sat.
 * Kaldes kun fra serveren, så nøglerne aldrig når browseren. Der sendes intet andet ud end den indtastede tekst.
 */

export type AddressSuggestion = {
  id: string;
  /** Adressen, som den skrives i feltet */
  text: string;
  source: "dk" | "google";
  /** Koordinater (WGS84) – kendes straks for danske adresser */
  latitude?: number;
  longitude?: number;
  /** Googles sted-id; koordinater og endelig adresse hentes først, når forslaget vælges */
  placeId?: string;
};

export type ResolvedPlace = { text: string; latitude: number; longitude: number };

/** Hvor mange danske træf der skal til, før vi ikke også spørger Google (sparer betalte opslag) */
const ENOUGH_DK = 3;
const LIMIT = 6;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Oversætter et svar fra GSearch (husnummer, srid=4326) til forslag. */
export function mapGsearchAddresses(json: unknown): AddressSuggestion[] {
  if (!Array.isArray(json)) return [];
  const out: AddressSuggestion[] = [];
  for (const raw of json) {
    const row = rec(raw);
    if (!row || typeof row.visningstekst !== "string" || !row.visningstekst) continue;
    const coords = rec(row.geometri)?.coordinates;
    const point = Array.isArray(coords) && Array.isArray(coords[0]) ? (coords[0] as unknown[]) : null;
    const lon = Number(point?.[0]);
    const lat = Number(point?.[1]);
    const hasPoint = point !== null && Number.isFinite(lat) && Number.isFinite(lon);
    out.push({
      id: `dk:${typeof row.id === "string" ? row.id : row.visningstekst}`,
      text: row.visningstekst,
      source: "dk",
      ...(hasPoint ? { latitude: round6(lat), longitude: round6(lon) } : {}),
    });
  }
  return out;
}

const DANISH = /,\s*(Danmark|Denmark)$/i;

/** Oversætter et svar fra Google Places Autocomplete (New). Danske adresser springes over – dem har vi bedre fra Dataforsyningen. */
export function mapGooglePredictions(json: unknown): AddressSuggestion[] {
  const list = rec(json)?.suggestions;
  if (!Array.isArray(list)) return [];
  const out: AddressSuggestion[] = [];
  for (const s of list) {
    const p = rec(rec(s)?.placePrediction);
    const text = rec(p?.text)?.text;
    if (!p || typeof p.placeId !== "string" || typeof text !== "string" || !text || DANISH.test(text)) continue;
    out.push({ id: `g:${p.placeId}`, text, source: "google", placeId: p.placeId });
  }
  return out;
}

/** Oversætter et svar fra Google Place Details (felterne formattedAddress og location). */
export function mapGooglePlace(json: unknown): ResolvedPlace | null {
  const r = rec(json);
  const loc = rec(r?.location);
  const latitude = Number(loc?.latitude);
  const longitude = Number(loc?.longitude);
  if (!r || typeof r.formattedAddress !== "string" || !loc || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { text: r.formattedAddress, latitude: round6(latitude), longitude: round6(longitude) };
}

async function getJson(url: URL | string, init?: RequestInit): Promise<unknown> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function danish(q: string): Promise<AddressSuggestion[]> {
  const token = process.env.DATAFORSYNINGEN_TOKEN;
  if (!token) return [];
  const url = new URL("https://api.dataforsyningen.dk/rest/gsearch/v2.0/husnummer");
  url.search = new URLSearchParams({ q, limit: String(LIMIT), srid: "4326", token }).toString();
  return mapGsearchAddresses(await getJson(url));
}

async function google(q: string, sessionToken: string | undefined): Promise<AddressSuggestion[]> {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return [];
  const json = await getJson("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
    body: JSON.stringify({
      input: q,
      languageCode: "da",
      includedPrimaryTypes: ["street_address", "premise", "subpremise", "route"],
      ...(sessionToken ? { sessionToken } : {}),
    }),
  });
  return mapGooglePredictions(json);
}

/** Forslag til en påbegyndt adresse. Tom liste ved fejl, manglende nøgler eller for kort tekst. */
export async function suggestAddresses(query: string, sessionToken?: string): Promise<AddressSuggestion[]> {
  const q = query.trim();
  if (q.length < 3 || q.length > 200) return [];
  const dk = await danish(q);
  if (dk.length >= ENOUGH_DK) return dk;
  return [...dk, ...(await google(q, sessionToken))].slice(0, LIMIT + 2);
}

/** Endelig adresse og koordinater for et valgt Google-forslag. Afslutter samtidig Googles søgesession. */
export async function resolveGooglePlace(placeId: string, sessionToken?: string): Promise<ResolvedPlace | null> {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key || !/^[\w-]{10,300}$/.test(placeId)) return null;
  const url = new URL(`https://places.googleapis.com/v1/places/${placeId}`);
  url.search = new URLSearchParams({ languageCode: "da", ...(sessionToken ? { sessionToken } : {}) }).toString();
  return mapGooglePlace(await getJson(url, { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "formattedAddress,location" } }));
}

