import { NextResponse } from "next/server";
import { resolveGooglePlace, suggestAddresses } from "@/lib/address-suggest";
import { getCurrentUser } from "@/lib/auth";

/**
 * Adresseforslag til adressefelterne. ?q=tekst giver forslag; ?place=id slår et valgt Google-forslag op.
 * Kun for indloggede brugere, så nøglerne ikke kan bruges af andre.
 */
export async function GET(req: Request) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "Ikke logget ind" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const session = params.get("session")?.slice(0, 64) || undefined;
  const place = params.get("place");
  if (place) return NextResponse.json({ place: await resolveGooglePlace(place, session) });
  return NextResponse.json({ suggestions: await suggestAddresses(params.get("q") ?? "", session) });
}
