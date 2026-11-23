import { describe, expect, it } from "vitest";
import { mapGooglePlace, mapGooglePredictions, mapGsearchAddresses } from "./address-suggest";

describe("adresseforslag", () => {
  it("oversætter danske adresser fra Dataforsyningen med koordinater", () => {
    const r = mapGsearchAddresses([
      {
        id: "0a3f507b",
        visningstekst: "Vesterbrogade 12, 1620 København V",
        geometri: { type: "MultiPoint", coordinates: [[12.56015964, 55.67340422]] },
      },
      { id: "x", visningstekst: "Uden punkt 1, 1000 København K" },
      { id: "y" },
    ]);
    expect(r).toEqual([
      { id: "dk:0a3f507b", text: "Vesterbrogade 12, 1620 København V", source: "dk", latitude: 55.673404, longitude: 12.56016 },
      { id: "dk:x", text: "Uden punkt 1, 1000 København K", source: "dk" },
    ]);
    expect(mapGsearchAddresses({ error: "token" })).toEqual([]);
  });

  it("bruger kun udenlandske forslag fra Google", () => {
    const r = mapGooglePredictions({
      suggestions: [
        { placePrediction: { placeId: "ChIJabc", text: { text: "Hauptstraße 1, Berlin, Tyskland" } } },
        { placePrediction: { placeId: "ChIJdk", text: { text: "Vesterbrogade 12, København, Danmark" } } },
        { queryPrediction: { text: { text: "noget" } } },
      ],
    });
    expect(r).toEqual([{ id: "g:ChIJabc", text: "Hauptstraße 1, Berlin, Tyskland", source: "google", placeId: "ChIJabc" }]);
    expect(mapGooglePredictions(null)).toEqual([]);
  });

  it("henter endelig adresse og koordinater for et Google-sted", () => {
    expect(mapGooglePlace({ formattedAddress: "Via Roma 10, 20121 Milano MI, Italien", location: { latitude: 45.4654219, longitude: 9.1859243 } })).toEqual({
      text: "Via Roma 10, 20121 Milano MI, Italien",
      latitude: 45.465422,
      longitude: 9.185924,
    });
    expect(mapGooglePlace({ formattedAddress: "x" })).toBeNull();
  });
});
