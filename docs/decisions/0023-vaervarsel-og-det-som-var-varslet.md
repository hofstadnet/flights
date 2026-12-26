# 0023: Værvarsel per rute og dag, og det som var varslet

- **Status:** Vedtatt

## Bakgrunn
Kristoffer ville vite om det som ble fløyet stemte med varselet, for eksempel om pilotene kom høyere eller lavere enn
soundingen tilsa. Oppgavene for lokal flying trenger også varselet for de neste dagene. Været Flylogg lagrer i dag
(beslutning 0021) er reanalysen, regnet ut i ettertid, ikke det som var varslet.

En prøve i desember 2026 med 18 flydager fra Sollifjellet og varslene fra det nasjonale modellarkivet viste at grenselaget i
modellen lå rundt 1 000 m over beste høyde fløyet, og fulgte den bare svakt. En termikktopp regnet fra soundingen
(Andøya) traff bedre i snitt. Gamle varsler finnes, men ikke i samme form for alle år og steder.

## Beslutning
1. **Kilden er et åpent varsel-API** (samme leverandør som 0021), i ett kall med to modeller: en nordisk modell for
   bakken og en global modell for trykkflatene, grenselaget, CAPE og frysegrensen.
2. **Termikktoppen regnes ut i Workeren som i en sounding** fra temperaturen ved bakken og i trykkflatene, og aldri
   over skybasen. Grenselaget vises, men brukes ikke som termikktopp.
3. **Lagres per rute på 0,1°, dag og ledetid** i `wx_fc` i hoveddatabasen, så det som var varslet kvelden før blir
   liggende når dagen har vært.
4. **Hver kveld kl. 20** lagres varselet for i morgen for de 25 rutene med flest flydager. Varsler noen ser på, lagres
   også.
5. **Sammenligningen bygges opp fra nå av**, ikke fra gamle varsler.

## Konsekvenser
- Sammenligningen finnes bare for dager fra og med januar 2027, og bare for rutene i jobben eller som noen så på.
- Rundt 1,5 kB per rute, dag og ledetid. 25 ruter hver kveld er under 15 MB i året.
- 25 kall om kvelden og høyst 100 per bruker i døgnet er godt under den gratis kvoten (10 000 i døgnet), som deles med
  0021.
- Den gratis tjenesten er for ikke-kommersiell bruk.
- Den globale modellen har 0,25°, så termikktoppen gjelder ruta, ikke lia der man starter. Den er et anslag, og bør vurderes mot
  termikktoppene i sporene når det er nok dager.

## Alternativer som ble vurdert
- **Det nasjonale modellarkivet** (gratis, varslene fra 2016): gir gamle varsler, men krever OPeNDAP og
  kartprojeksjon, filformatet endret seg i 2023/2024, og det dekker bare Norden. Kan brukes til en større prøve senere.
- **Tidligere kjøringer fra samme leverandør** (varsel 1–7 døgn før, fra 2024): kortere historikk, og grenselaget er like lite treffsikkert.
- **Målte soundinger (radiosonde)**: få stasjoner (nærmest Harstad er Andøya), to ganger i døgnet, og arkivet svarer ujevnt.
