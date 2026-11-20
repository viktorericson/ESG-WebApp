# PCF-modul – plan

Mål: flytte PCF Configurator ud af Qlik og ind i ESG-appen. Modellen følger Qlik 1:1. Procesflowet bygges i et visuelt flowdiagram i stedet for en linjetabel.

Referencer i Qlik: `capana-dev` "ver 3.0.0 PCF VE TEST" og `pcf2-esgbricks` "PCF Configurator – Dev – VE TEST" (Alumichem, AluPAC 2025).

---

## 1. Adgang og navigation

- **Organization** får to flag, `esgEnabled` og `pcfEnabled`. Platform-admin sætter dem under koncernen i admin. Licensen er fælles for begge.
- **Header:** "ESG" bliver en lille skifter (ESG ▾ / PCF). Den vises kun, når koncernen har begge moduler. Har koncernen kun ét modul, vises det modul uden skifter.
- **Ruter:** `/org/[orgId]/pcf/...` med egen fanenavigation:
  Stamdata · CO2-faktorer · Produkter (flow) · Rapportering · Oversigt.
- **Roller:** genbruger de eksisterende roller.
  - ORG_ADMIN og COMPANY_MANAGER kan redigere selskabets PCF.
  - VIEWER kan kun læse.
  - LOCATION_CONTRIBUTOR har ingen PCF-adgang i første omgang.

## 2. Stamdata (som Qlik's "PCF Master data")

Alt hører til et **selskab** (Company). Alle rækker har start- og slutdato, så året afgør, hvad der er aktivt.

| Qlik | App-model | Felter |
|---|---|---|
| Company | `Company` (eksisterende) | navn, CVR, adresse, branche |
| Sites | `Location` (eksisterende) **eller** `PcfSite` | navn, adresse, start/slut, note |
| Inventories | `PcfInventory` | site, navn, type (Operation/Warehouse/…), start/slut, note |
| Site / Inventory GHG Sources | `PcfSourceAssignment` | site **eller** inventory, kilde, start/slut, note |
| Suppliers | `PcfSupplier` | navn, adresse, land, afdeling, e-mail, start/slut |
| Components | `PcfComponent` | leverandør, navn, inventory, kilder, start/slut, note |
| Packaging | `PcfComponent` med `kind = PACKAGING` | som komponenter |
| Products | `PcfProduct` | navn, note |
| Customers | `PcfCustomer` | navn, adresse, afdeling, e-mail |

**Kilder (fast liste):** Electricity, Heating, Material, Process emission, Sold products, Transportation external, Transportation internal, Waste, Waste water, Water.

**Lokationer (svar 2):** PCF kan genbruge selskabets ESG-lokationer. Man vælger "Brug eksisterende lokation" eller "Ny PCF-lokation". Teknisk bliver `PcfSite` en tynd række med valgfri `locationId`.

## 3. Emissionsfaktorer – tre adskilte biblioteker

Faktorerne holdes **ikke** i én fælles tabel. Hver kilde har sin egen import, sin egen tabel og sin egen kildeangivelse. En tildeling peger på præcis én kilde.

| Bibliotek | Fil | Struktur | Tabel |
|---|---|---|---|
| **Klimakompasset** (ENS) | `emissionsfaktorark_2015-2035_2024_v5.xlsx` (samme fil som ESG bruger i dag) | år × nøgle, scope 1/2/3 + udenfor, **alle lande** (DK, USA, EU27, UK …) | `PcfFactorKK` |
| **BR18 Tabel 7** (byggevarer) | `tabel-7-2025.xlsx` | ID, datatype, navn DE/DK, GWP A1–A3, C3, C4, D pr. deklareret enhed, masse-faktor, URL | `PcfFactorBR18` |
| **Den Store Klimadatabase** (CONCITO, CC BY 4.0) | `Version 1.2_DK_rev_18122025.xlsx` | ID, navn DK/EN, kategori, total kg CO2e/kg, landbrug, iLUC, forarbejdning, emballage, transport, detail; ark pr. land DK/GB/NL/FR/ES | `PcfFactorBCD` |
| **Egne faktorer** ("Non-standard") | indtastes | land, gruppe, kategori, navn, enhed, scope 1/2/3, kilde/note | `PcfCustomFactor` |

- **Klimakompasset** og **egne faktorer** har scope 1/2/3, ligesom i Qlik.
- **BR18 og BCD** er livscyklusdata uden scope-opdeling. For en PCF (cradle-to-gate) regner vi:
  - BR18 med **A1–A3**. C3, C4 og D vises som information.
  - BCD med **total**. Faserne vises som opdeling.
  - Begge bogføres som **scope 3 (indkøbte varer)** i oversigten.
- **Enheder:** BR18 er pr. m³/m²/stk/kg og har en masse-faktor, så vi kan omregne til kg/ton. BCD er altid pr. kg.
- **Tildeling** ("Apply CO2 equivalents"): pr. linje `Site | Inventory | Komponent | Kilde`. Man søger på tværs af de tre biblioteker med faneblade og ser enheden. Der kan vælges flere faktorer pr. linje, fx el med både scope 2 og upstream, eller flere affaldstyper.
- **Fejl i Qlik:** "Deponeret affald (UK)" står med 520,53 kg i stedet for ca. 0,52 t/ton. Det ligner en fejl ved talparsing og giver 2.581 t CO2e for AluPAC. Vi validerer derfor faktorer ved import.

## 4. Produktets procesflow – visuelt flowdiagram (svar 4)

Qlik har en tabel med kolonnerne Line id · Inventory · Input (line id) · Input (components) · Output (line id). Den erstattes af et lærred:

- **Noder** er *procestrin*, altså en Inventory, fx "Produktion AluPAC". Hver node viser sine kilder som små chips (el, varme …).
- **Komponenter** trækkes ind fra en sidebjælke ("Saltsyre mix – Saltsyre tank") og forbindes til et procestrin.
- **Pile** mellem procestrin viser, hvordan produktet flyder (input → output).
- **Transport** findes automatisk (svar 5):
  - En komponent eller et trin, der ligger i en **anden inventory end det trin, den føder ind i**, giver en *Transportation internal*-linje. Eksempel: Saltsyre tank → Produktion AluPAC.
  - En komponent fra en leverandør giver *Transportation external*.
  - Transportlinjerne vises på pilen og skal have en faktor ("Identified transport").
- **Gøres så nemt som muligt:**
  - Første trin oprettes automatisk.
  - "+ trin" lægger det nye trin til højre.
  - Træk komponent → slip på trin.
  - Hele flowet kan valideres: løse noder og trin uden kilder markeres.
  - Autosave.
- **Teknik:** React Flow (`@xyflow/react`, MIT). Flowet gemmes som `PcfFlowNode` og `PcfFlowEdge` pr. produkt og år.
- **"Build PCF":** Ud fra flowet udledes alle `Site | Inventory | Komponent | Kilde`-linjer. Hver linje har "Medtag" og en note, som i Qlik.

## 5. Rapporteringsværdier og fordeling (svar 6)

Først angives produktets **enhed og mængde** for året, fx 1.416,10 ton AluPAC, med en note.

Pr. linje vælges fordelingsmetode:

- **Direkte mængde:** "Enter quantity", fx 385 ton trihydrat.
- **Procent af total:** total 152.405 kWh × 11,66 % = 17.772 kWh.
- **Fordelingsnøgle:** total × (produktets nøgle / samlet nøgle), fx masse 1.416,1 / 12.142 ton. Nøglen kan genbruges på flere linjer, hvilket svarer til Alumichems "masseandel af samlet produktion".
- Note pr. linje.

**Beregning:** mængde × faktor (pr. scope eller fase), omregnet til ton CO2e. Resultatet summeres pr. linje og i alt, og deles med produktmængden, så vi får **CO2e pr. enhed**. Enhedskontrol advarer, hvis linjens enhed ikke matcher faktorens.

## 6. Oversigt og Excel-eksport (svar 7)

- **Skærm:** som "PCF reporting overview".
  - Produkt, enhed, mængde, t CO2e pr. enhed.
  - Detaljetabel: linje, faktor, enhed, total, rapporteret, scope 1/2/3, i alt.
  - Fordeling pr. kilde og pr. procestrin (søjle).
- **Excel (`exceljs`, er allerede i devDeps → flyttes til deps).** Følger Qliks eksport `PCF_<produkt>_<år>.xlsx` (capana-pcf-excel) med tre ark:
  1. **PCF calculation:**
     - **Kolonner:** Line item · Category (Raw material/Process energy/Energy/Waste/Water supply/Transport/Internal transport) · Site · Inventory · Component · Emission factor · Unit · Quantity · Allocated? (No / Yes – by average) · Site total before allocation · Scope 1/2/3 factor · Factor unit (kg CO₂e/enhed) · Result scope 1/2/3 (kg CO₂e, **Excel-formler** `=H*K` osv.) · Total · Share of total · Factor source · Factor ID · Notes.
     - **Bund:** total-række, derefter blokken "Product output and PCF": output, enhed, kg pr. enhed (gul antagelse), output i kg, PCF pr. kg og pr. enhed og total i ton. Til sidst "Reconciliation" og en farveforklaring.
     - **Farver:** orange række = datahul (faktor uden aktivitetsdata), gul = antagelse eller egen faktor, der skal tjekkes.
  2. **Methodology:** PCF-værdi, systemgrænse (cradle-to-gate), metode (GHG Protocol Product Standard / ISO 14067, ikke verificeret), primær- og sekundærdata, fordeling, dataår og geografi, kendte datahuller og dokumentation. Teksten genereres ud fra dataene.
  3. **Data:** rådata pr. linje inkl. faktortype (standard/egen), land, faktor-ID, bibliotek og version. Her tilføjes attribution for CONCITO CC BY.

## 7. Faser

1. **Fundament** ✅ (gren `pcf-fase-1`):
   - Flags `esgEnabled`/`pcfEnabled` med admin-UI og header-skifter.
   - Prisma-modeller og migration.
   - PCF-layout med faner.
2. **Stamdata** ✅: CRUD-tabeller for sites, inventories, kilder, leverandører, komponenter/emballage, produkter og kunder, med start/slut-datoer.
3. **Faktorbiblioteker** ✅:
   - Tre import-scripts (KK alle lande, BR18 Tabel 7, BCD alle lande) og admin-upload af nye versioner.
   - Egne faktorer.
   - Søge- og tildelingsdialog.
4. **Flowdiagram** ✅: React Flow-editor, automatisk transport og Build PCF.
5. **Rapportering og beregning** ✅: fordelingsmetoder, beregningsmotor med enhedstests (Alumichem-tallene som fixture) og oversigt.
6. **Excel-eksport** ✅.

Hver fase kan merges for sig. Fase 1–3 kan bruges, før flowet er klar.

## Afklaret

- **Excel-format:** følger Qliks eksport, se afsnit 6.
- **Site-totaler** (fx 152.405 kWh el): indtastes manuelt, eller man vælger at hente dem fra lokationens ESG-energidata for året, når PCF-site er koblet til en ESG-lokation.
- **Inventory-typer:** koncernen kan selv oprette typer. Operation og Warehouse er standard.
