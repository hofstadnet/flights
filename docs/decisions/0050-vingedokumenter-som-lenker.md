# 0050: Lineplan og håndbøker til vingene som lenker til produsenten

- **Status:** Vedtatt

## Bakgrunn
Eieren ønsket lineplan og dokumentasjon for vingen på modellsiden i vingeregisteret (#/vinger/<id>), og at
spesifikasjonene bygges opp i vårt eget register. Produsentene legger ut håndbøker, lineplaner, serviceheftet og
testrapporter som PDF på sine egne sider.

## Beslutning
- Dokumentene er lenker til filene hos produsenten, i `src/wingdocs.js` (én liste per modell med type, språk og
  størrelse). Filene kopieres ikke til oss, verken i repoet, D1 eller R2: de er produsentens, og de endres når
  produsenten retter dem.
- Lenkene finnes på produsentens modellside (lenken i `src/wingspecs.js`), bare der robotreglene tillater lesing, og
  bare filer på produsentens eget domene. Skjemaer og erklæringer som står likt på mange modeller, tas ikke med.
- Der vi ikke har lenker til modellen, lenker vi til nedlastingssiden til produsenten (`MAKER_DOCS`), som er åpnet for
  hånd. Ozone har en mappe per modell på en side som stenger for roboter: vi lenker bare til mappen fra modellsiden,
  og leser ikke innholdet.
- Tallene (spenn, linelengde, areal, vekt, klasse) står fortsatt i `src/wingspecs.js` og `src/wingshapes.js`, lest hos
  produsenten. Tall leses ikke automatisk ut av PDF-ene.

## Konsekvenser
- En lenke kan slutte å virke når produsenten flytter filene. Lista er datert (`DOCS_READ`) og leses på nytt for hånd.
- Produsenter som bare har dagens modeller på nett, får ingen dokumenter for eldre modeller.

## Alternativer som ble vurdert
- Kopi av PDF-ene i R2: raskere og varig, men filene er produsentens, og en gammel kopi kan vise en lineplan som er
  rettet siden.
- Lese tallene ut av håndbøkene automatisk: feil i tolkingen ville gitt feil linelengder, som er sikkerhetskritiske.
