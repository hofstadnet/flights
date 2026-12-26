# 0026: Målt skybase og temperaturfall fra værstasjonene

- **Status:** Vedtatt

## Bakgrunn
Kristoffer ville se om målinger fra værstasjoner, også de i høyden, kan si mer om termikken enn varselet (beslutning
0023). Værtjenesten (hofstadnet/wx) henter nå timeverdier fra værstasjonene rundt de mest brukte startstedene,
tilbake til 2016, og regner ut temperaturfallet mellom en lav og en høy stasjon og skybasen fra duggpunktet i dalen.

Prøven mot klubbturene fra Kråbøl, 58 flydager i 2024–2026, sammenlignet beste høyde med tre mål kl. 12–15:

| Mål | Korrelasjon | Median fløyet minus mål | Innen ±300 m |
|---|---|---|---|
| Varslet termikktopp kvelden før (0023) | 0,40 | −370 m | 21 av 58 |
| Skybase målt i dalen (tre stasjoner, 200–375 moh) | 0,49–0,55 | −90 til −200 m | 30–33 av 58 |
| Temperaturfall mellom to stasjoner | 0,2 | – | – |

Skybasen målt samme dag traff noe bedre enn varselet hvert av de tre årene, men forskjellen er ikke stor, og den varierer
mellom stasjonene. Temperaturfallet sa lite, fordi stasjonene i lia ofte er kaldere enn lufta over dalen.

## Beslutning
1. **Flylogg henter ikke fra stasjonene selv.** Workeren spør værtjenesten over bindingen (RPC `lapse`), og
   `GET /api/stations` gir svaret videre med bare feltene i skjemaet. Bare posisjon og tidspunkt sendes.
2. **Skybasen vises som målt, ikke som varsel:** i debriefen for turen (ved toppen av den høyeste termikken) og som
   «Målt nå» i forslagene for i dag, som en kontroll av varselet.
3. **Temperaturfallet vises med stasjonene det er målt mellom**, men brukes ikke i forslagene.
4. Private stasjoner er ikke med i svaret til Flylogg.

## Konsekvenser
- Ett kall til værtjenesten per tur som åpnes, og ett når forslagene for i dag lages. Ingen lagring i Flylogg.
- Tallene er fra ett sted og tre sesonger. Prøven gjentas når historikken for flere steder er inne, særlig i nord.
- Uten værtjenesten (lokalt og i testene) svarer API-et `{ none: true, down: true }`, og ingenting vises.
