# Scope 3: workspaces pr. leverandør og noter på varekategorier

## Hvorfor
Varer importeres fra flere Excel-filer pr. leverandør, og én lang liste bliver uoverskuelig. Dubletter mellem filer
(fx "Bolsjer" i to lister) skal kunne håndteres bevidst. Valget af emissionsfaktor for en varekategori skal kunne
begrundes (fx "ingen faktor for bolsjer, karamel er brugt").

## Design (godkendt i samtalen)
- **Workspace** (`Scope3Workspace`: leverandør, navn, unikt pr. leverandør). Hver vare ligger i ét workspace.
  Eksisterende varer flyttes ved migrationen til "Workspace 1".
- **Varekategorier deles** mellem alle workspaces hos leverandøren (valgt af brugeren frem for én pr. workspace),
  så "Chips" kun sættes op én gang.
- **Siden**: søgefelt + "Lav varekategorier" øverst. Derefter "Varekategorier" (fælles: faktorer, standardmængde,
  note) og så hvert workspace som en sektion, der kan foldes ud, med varerne grupperet efter varekategori og til
  sidst "Uden varekategori". Workspaces kan omdøbes og slettes (sletning fjerner workspacets varer).
- **Import**: vælg "Nyt workspace" (navn = filnavnet, kan rettes) eller et eksisterende workspace. I et
  eksisterende workspace vælges for varer med samme navn: *læg antal til* eller *overskriv antal*. Varer
  genkendes kun inden for det valgte workspace.
- **Manuel vare**: vælg workspace i formularen (også ved redigering, så varer kan flyttes).
- **Note på varekategori**: fritekst under faktorerne, altid synlig.

## Ikke med
- Separate varekategorier pr. workspace.
