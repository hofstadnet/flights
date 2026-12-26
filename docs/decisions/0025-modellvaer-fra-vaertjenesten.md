# 0025: Modellværet kommer fra værtjenesten

Dato: 2026-12-25

## Bakgrunn

Flyloggen hentet modellvær (beslutning 0021) og lagret det selv i `wx_days`. Eieren vil ha flyturer og vær adskilt,
og værtjenesten (hofstadnet/wx, wx.hofstad.net) er laget for å hente og lagre alt vær.

## Beslutning

- Værtjenesten henter og lagrer modellværet. Flyloggen snakker med den over service binding (`WX`, RPC `WxApi`), uten
  offentlig adresse eller token.
- Flyloggen beholder det som handler om turene og brukerne: hvilke ruter og dager som trenger vær, hvem som kan se en
  tur (`seesFlight`) og tellerne per bruker. Bare rute og dato sendes til værtjenesten.
- Svaret fra værtjenesten er datakontrakten der (`model-day`). `fromModelDay` gjør det om til det korte formatet siden
  bruker, så siden er uendret.
- De lagrede dagene og køen flyttes av jobben «weather» i bolker. `wx_days` og `wx_need` slettes i en senere endring.

## Følger

- Flyloggen kaller ikke værarkivet lenger. Kvoten brukes bare av værtjenesten.
- Uten bindingen (lokalt) gjør jobben ingenting, og API-et svarer at været kommer senere.
- Varslene (`wx_fc`) flyttes på samme måte senere.
