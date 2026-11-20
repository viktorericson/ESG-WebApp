# Emissionsfaktorer

`klimakompasset_emissionsfaktorark_2015-2035_2024_v5.xlsx` er Klimakompassets emissionsfaktorark
(Energistyrelsen, "emissionsfaktorark_2015-2035_2024_v._5.xlsx"), hentet fra
https://ens.dk/analyser-og-statistik/beregning-af-klimaaftryk (link "Klimakompassets emissionsfaktorer").

Ét ark pr. år (2015–2035) med nøgle, kategori, enhed, scope 1/2/3 og "udenfor scope" (kg CO2e pr. enhed) samt kilde.
GWP-værdier følger IPCC AR6 (CH4 = 28, N2O = 273), jf. Klimakompassets udvidede vejledning 2025.

Importér/opdatér faktorsættet i databasen:

    npm run factors:import -- data/factors/klimakompasset_emissionsfaktorark_2015-2035_2024_v5.xlsx

Ved en ny version fra Energistyrelsen: læg filen her og kør importen med et nyt versionsnavn
(`--version "2025 v1"`). Eksisterende rapporteringsår bevarer det faktorsæt, de er beregnet med.

## PCF-faktorbiblioteker

PCF-modulet bruger tre biblioteker, der holdes adskilt (hver sin tabel og version). Import kan ske her eller under
Admin → PCF-faktorer (upload). Den nyeste import bliver den aktuelle version; tildelinger på ældre versioner bevares.

| Bibliotek | Fil | Kilde |
|---|---|---|
| Klimakompasset (alle lande) | `klimakompasset_emissionsfaktorark_2015-2035_2024_v5.xlsx` | Energistyrelsen (se ovenfor) |
| BR18 Tabel 7 | `br18_tabel-7_2025.xlsx` | Bygningsreglementets Tabel 7 (GWP for byggevarer, modul A1–A3, C3, C4, D) |
| Den Store Klimadatabase | `den-store-klimadatabase_v1.2_DK.xlsx` | CONCITO, https://concito.dk/files/media/document/Version%201.2_DK_rev_18122025.xlsx – licens CC BY 4.0 (kreditering påkrævet) |

    npm run pcf:factors -- klimakompasset data/factors/klimakompasset_emissionsfaktorark_2015-2035_2024_v5.xlsx --version "2024 v5"
    npm run pcf:factors -- br18 data/factors/br18_tabel-7_2025.xlsx --version "2025"
    npm run pcf:factors -- bcd data/factors/den-store-klimadatabase_v1.2_DK.xlsx --version "1.2"
