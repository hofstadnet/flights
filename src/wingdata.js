// Vingeregisteret: produsenter og modeller av paraglidere, speedvinger og tandemvinger med klasse.
// Satt sammen fra produsentenes modellnavn. Klassen er den vanligste for modellen (EN 926 / LTF) og er ikke kontrollert
// mot hvert sertifikat; noen størrelser kan være sertifisert i en annen klasse. «?» betyr at klassen er ukjent.
//
// Format: én blokk per produsent. Første linje er «Navn = andre skrivemåter» (kommaseparert). Linjene under starter
// med klassen og lister modellene:
//   A, B, C, D: EN-klassen · CCC: konkurranse · T: tandem · S: speedvinge · X: akro · M: minivinge eller enkeltflate
//   P: paramotorvinge · H: hangglider · ?: klassen er ikke kontrollert
// «Mantra M7 / M7» er modellen med en annen skrivemåte etter skråstreken. «Rush 2-6» blir Rush 2, Rush 3 … Rush 6, og «Buzz Z3-7» blir Buzz Z3 … Buzz Z7. Første generasjon står uten tall.
// Ulike utgaver (GT, Light, X-Alps, RS) er egne modeller og må stå hver for seg, ellers blir de stående som ukjent.
// Nye modeller legges til her. Tester: tests/unit/wings.test.mjs.
export const REGISTER = `
Ozone = ozon, osone, ozone paragliders
A: Mojo, Mojo 2-6, Element 3, Atom, Atom 3, Moxie, Electron, Ultralite 5, Jomo, Jomo 2, Alta GT / Alta
B: Element, Element 2, Atom 2, Ultralite, Ultralite 3, Buzz, Buzz Z, Buzz Z3 / Buzz 3 / Buz Z 3, Buzz Z4 / Buzz 4, Buzz Z5 / Buzz 5, Buzz Z6 / Buzz 6, Buzz Z7 / Buzz 7, Rush, Rush 2-6, Swift, Swift 2-6, Geo, Geo 2-7, Vibe, Vibe GT
C: Alpina, Alpina 2-5, Alpina 4 GT, Delta, Delta 2-5, Lyght, Photon, Vulcan, Octane, Octane 2, Proton GT, Addict, Addict 2, Swift 2
D: Zeno, Zeno 2, Zeolite / Zeolight, Zeolite 2 / Zeolight 2, Zeolite GT / Zeolight GT, Zeolite 2 GT / Zeolight 2 GT, Mantra, Mantra M3, Mantra M4 / M4 / Mantra 4, Mantra M6 / M6 / Mantra 6, Mantra M7 / M7 / Mantra 7, LM4, LM5, LM6, LM7, Z-Alps, Enzo
CCC: Enzo 2, Enzo 3, R10 / Mantra R10, R10.2 / Mantra R10.2, R11 / Mantra R11, R12 / Mantra R12
T: Magnum, Magnum 2-4, Mag2lite, Swiftmax / Swift Max, Swiftmax 2, Wisp, Wisp 2, McDaddy / Mc Daddy / Mac Daddy
S: Rapido, Rapido 2, Rapido 3 / R3, Rapido 3X / R3X, Rapido 4, Dragonfly / Dragon Fly, Rapi-Dos, Fazer, Fazer 2, Fazer 3, Litespeed, Firefly, Firefly 2, Firefly 3
M: XXLite, XXLite 2, Zero, Zero 2, Zero 3
X: Addict R, Trickster, Trickster 2
P: Viper, Viper 2-6, Spyder, Spyder 2, Spyder 3, Spyder 4, Freeride, Freeride 2, Kona, Kona 2, Kona 3, Roadster, Roadster 2-4, Speedster, Speedster 2, Speedster 3, Slalom, Mojo PWR
?: Proton, Ultralite 4, Mantra 2 / Mantra M2, Mantra 3

Advance = advanced
A: Alpha / Alfa, Alpha 2 / Alfa 2, Alpha 3 / Alfa 3, Alpha 4 / Alfa 4, Alpha 5 / Alfa 5, Alpha 6 / Alfa 6 / Apha 6, Alpha 7 / Alfa 7, Alpha 8 / Alfa 8, Pi, Pi 2, Pi 3
B: Epsilon, Epsilon 3-9, Epsilon DLS, Iota, Iota 2, Iota DLS, Xi
C: Sigma, Sigma 3-11, Sigma DLS
D: Omega, Omega 3-8, Omega ULS, Omega XAlps, Omega XAlps 2 / Omega XAlp 2 / OXA 2 / OXA2, Omega XAlps 3 / OXA 3 / OXA3, Omega XAlps 4
T: Bibeta, Bibeta 2-6, Tau, Tau DLS

Nova = nova performance paragliders
A: Prion, Prion 2-6, Aonic, Aonic 2, Aonic Light, Nivo, Ibex 4, Doubleskin, Doubleskin 2, Susi
B: Ion, Ion 2-7, Ion Light, Ion 2 Light, Ion 3 Light, Ion 5 Light, Ion 6 Light, Ion 7 Light, Mentor 2-7, Mentor 3 Light, Mentor 4 Light, Mentor 5 Light, Mentor 6 Light, Mentor 7 Light, Flux, Nexo, Phantom, Oryx
C: Factor, Factor 2, Triton 2, Triton 2 Light, Codex, Vortex, Sector
D: Xenon, Ibex 2, Bantam
T: Bion, Bion 2, Bion 3
X: Glitch
?: Mentor, Mamboo, Syntax, Tattoo, Tycoon, Supernova, Pheron, Factor 3, Triton, Triton Light, Ibex, Ibex 3, Rookie, X-Ray / X Ray, Carbon, Ra, Artax, Xenon 3, Bantam 2, Bantam X

Gin = gin gliders
A: Bolero 4-8, Yeti 4, Yeti 5, Yeti 6, Elise
B: Atlas, Atlas 2, Atlas X-Alps, Calypso, Calypso 2, Sprint, Sprint 3, Sprint EVO, Sprint X-Alps, Carrera, Carrera Plus, Explorer, Explorer 2, Explorer 3, Bonanza 2, Evora, Bandit 2, Avid
C: Camino, Camino 2, Bonanza 3, GTO 3, Rebel Race, Tribe, Gangster, Gangster 2
D: GTO 2, Leopard, Puma
CCC: Boomerang 11 / Boom 11, Boomerang 12 / Boom 12
T: Fuse 2, Fuse 3, Fuse 4, Osprey, Safari, Yeti Tandem, Yeti Tandem 3
M: Griffin
S: Bobcat, Nano, Nano 2, Nano 3, Fluid, Fluid 2
P: Vantage, Vantage 2-4, Pegasus 4, Falcon 2, Carve 2, Condor 2
?: Bolero, Bolero 2, Bolero 3, Yeti, Yeti 2, Yeti 3, Atlas 3, Sprint 2, Sprint 4, Escape, Oasis, Bonanza, Rebel, Zoom, Zoom Race, Boomerang, Boomerang 2-10, Boomerang Sport / Boom Sport, Boomerang GTO, Fuse, Pegasus, Pegasus 2, Pegasus 3, Zulu, GTO, Bandit, Boomerang X

Niviuk = niuvik
A: Koyot, Koyot 2-6
B: Hook, Hook 2-6, Hook 4P, Hook 5P, Ikuma, Ikuma 2, Ikuma 2P, Ikuma 3, Kode, Kode P
C: Artik, Artik 2 / A2, Artik 3 / A3 / Arctic 3, Artik 4 / A4, Artik 5 / A5, Artik 6, Artik P, Artik R
D: Peak, Peak 2-6
CCC: Icepeak, Icepeak 2, Icepeak 3, Icepeak 4 / IP4, Icepeak 5 / IP5, Icepeak 6 / IP6, Icepeak 7 / IP7 / Ice Peak 7, Icepeak 7 Pro / IP7 Pro, Icepeak 8 / IP8, Icepeak 9, Icepeak X-One
T: Takoo, Takoo 2-5, Biskin, Biskin 2P
M: Skin, Skin P, Skin 2, Skin 3
P: Link, Link 2, Kougar, Kougar 2, Kougar 3, Dobermann, Dobermann 2
?: Klimber, Klimber 2P, Klimber 3P, Skate, Skate 2

Skywalk = sky walk
A: Arriba, Arriba 2-5, Mescal, Mescal 2-6
B: Chili, Chili 2-6, Tequila, Tequila 2-6
C: Cayenne, Cayenne 2-6, Spice, Spice 2
D: Poison, Poison 2, Poison 3, Poison 4, Poison X-Alps, X-Alps, X-Alps 2-6
T: Join'T, Join'T 2-4, Tonka, Tonka 2
C: Arak
?: Arak 2, Arak Air, Arak Air 2, Cumeo, Cumeo 2

Gradient = gradient paragliders
A: Bliss, Bliss 2, Bliss 3, Bright, Bright 2-5
B: Golden, Golden 2-5, Delite, Delite 2-4
C: Aspen, Aspen 2-6
D: Bionyx, Bionyx 2
T: Bi Golden / Bigolden, Bi Golden 2-4
?: Freestyle, Freestyle 2, Freestyle 3, Nevada, Avax, Avax XC, Avax XC2, Onyx, Montana

UP = up paragliders, up international
A: Ascent, Ascent 2-5, Pulse / Puls, Kibo, Kibo 2, Kibo 3, Makalu, Makalu 2-4
B: Kantega, Kantega 2, Kantega 3, Kantega XC, Kantega XC2
C: Trango, Trango 2, Trango 3, Trango XC, Trango XC2, Trango XC3
D: Trango X-Race / Trango X Race / Trango Race
T: Stellar Bi, Sherpa, Sherpa 2
?: Dena, Rimo, Summit, Summit 2-5, Summit XC, Summit XC2, Summit XC3, Summit XC4, Targa, Targa 2, Lhotse, Lhotse 2

Swing = sving, swing paragliders
B: Arcus, Arcus 2-8, Arcus RS, Arcus RS Lite, Sensis, Nexus, Astral, Astral 2-7
C: Sinus
T: Twin, Twin 2-4, Twin RS, Twinlite
S: Spitfire, Spitfire 2, Spitfire 3, Spitfire 2 RS, Mirage, Mirage 2, Mirage RS, Mirage RS Plus, Mirage 2 RS / Mirage RS 2 / RS2 / Mirage2 RS, Spitfire 2 Plus
?: Discus, Mito, Mistral, Mistral 2-8, Nyos, Nyos RS, Agera, Agera RS, Mythos, Stratus, Stratus 2-10, Cirrus, Cirrus 3, Cirrus 4, Core 2, Core 3, Everest, Nimbus, Savage, Apus, Apus RS, Helios RS, Miura RS, Serac RS, Argus, Ventus

BGD = bdg, bruce goldsmith design, bruce goldsmith
A: Adam, Hope, Hope 2, Echo, Echo 2
B: Base, Base 2, Epic, Epic 2, Wasp, Lynx
C: Cure, Cure 2, Tigra
D: Diva, Diva 2
T: Dual, Dual 2
?: Magic, Riot

Mac Para = mac, macpara, mcpara, mac-para
A: Muse, Muse 2-5
B: Eden, Eden 2-8
C: Elan, Elan 2, Elan 3
D: Magus, Magus 2, Magus 3, Magus XC, Magus XC2
T: Pasha, Pasha 2-6
X: Intox, Intox 2
?: Trance, Trance 2, Velvia, Velvia 2, Envy, Envy 2, Marvel, Marvel 2

Sky = sky paragliders, sky cz
A: Fides, Fides 2-5, Kea, Kea 2, Kea 3
B: Atis, Atis 2-6
T: Metis, Metis 2, Metis 3
?: Flirt, Kooky, Ares, Kudos, Anakis, Anakis 2-4, Apollo / Appolo, Apollo 2, Apollo 2 Light, Brontes, Brontes 2, Gaia, Gaia 2

U-Turn = uturn, u turn
A: Bodyguard
B: Blacklight / Blakclight, Blacklight 2, Infinity, Infinity 2-6
C: Blackout, Blackout Plus
S: Speedmaster, Speedmaster 2
T: Twinforce, Twinforce 2-4
X: Freeforce, G-Force, G-Force 360
?: Crossrock, Evolution, Eternity, Vision, Passion, Emotion, Emotion 2-4, Obsession, Obsession 2, Lightning, Thriller, Redout, Passenger

Phi = phi-air, phi air
A: Viola, Symphonia, Symphonia 2
B: Sonata, Sonata 2, Maestro, Maestro 2, Maestro 2 Light, Maestro 3, Maestro 3 Light
C: Tenor, Tenor Light, Allegro
D: Scala
?: Maestro X-Alps, Allegro X-Alps, Beat, Beat Light, Tenor 2, Sola UL

Supair = sup'air, sup air
A: Step, Eona, Eona 2, Eona 3
C: Taska
B: Leaf, Leaf 2, Leaf 2 Light, Leaf 3, Eiko
T: Sora, Sora 2, Sora 3
?: Birdy

Independence = independence paragliding
A: Pioneer, Pioneer 2, Pioneer 3
T: Duett
S: Furio
?: Dragon 3, Geronimo 2, Geronimo 3, Avalon, Akron, Merlin, Garuda, Mountain, Voyager, Cruiser, Cruiser 2, Tensing, Geronimo, Dragon, Dragon 2

Edel
?: Confidence / Confidense, Excel / Exel, Superspace / Super Space, Superspace 2, Prime, Live, Promise, Atlas, Quantum, Control, Space, Rainbow, Unity, Saber / Sabre, Response, Sector, Prism

Airwave = air wave
B: Sport, Sport 2-4
?: Wave, Combi, Kiss, Magic, Magic 2-5, Mustang, Mustang 2, Mustang 3, Rave, Rave 2, FR3, FR4
H: K2, K3, K4

Firebird = firebird sky sports
?: Grid, Z-One / Z One, Spider, Marlin, Choice, Eagle, Matrix, Ignition, Ignition 2, Chiron, Hornet, Navajo, Grand Prix

Apco = apco aviation
T: Fiesta Bi
P: Force SP / Force Sport
P: F1, F3, F5, F7, Lift EZ-R
?: Zephira / Zefira, Twister, Tetra, Futura, Fun, Fun 2, Lift, Lift EZ, Lift EZ 2, Force, Force 2, Bagheera, Hybrid, Allegra, Presta, Presta HQ, Vista, Vista 2, Vista 3, Simba, Sierra, Thrust, Karma, Keara, Salsa, Lambada, Prima, Fiesta, Fiesta 2

Vril = vril wings
M: One / Vrilone / Vril One

Moyes = moyes delta gliders
H: Litesport / Litesport 4 / Litesport 5, Litespeed / Litespeed 4 / Litespeed 5 / Litespeed 3.5 / Litespeed 4.5, Litespeed S / LS S / Litespeed S4 / Litespeed S5 / Litespeed 4S, Litespeed RS / LS RS, Litespeed RX / RX / LS RX / RX 3.5 / RX 4 / RX3.5 / RX4, Gecko, Malibu, Malibu 2, Sonic, Xtralite, Mars, Shark, SX / SX4 / SX5, CSX, XT

Wills Wing = willswing, wills, ww
H: U2, T2, T2C / T2C-154 / T2C-144 / T2C-136, T3, Falcon, Falcon 2-4, Sport, Sport 2, Sport 2C / Sport2C, Sport 3, XC, Alpha, Condor, Eagle, Ram Air / Ramair, Ultra Sport / Ultrasport, Talon, HPAT, Fusion, Attack Duck

Icaro2000 = icaro 2000
H: Laminar, MastR / Master, Piuma, Orbiter 2, Alto, Laminar Z9 / Z9, Laminar Zero7 / Zero7, Laminar MR, Orbiter, Relax, Stratos

Aeros = aeros delta
H: Discus, Combat, Combat L, Combat GT, Target, Stalker, Fox, Ant, Still

Airborne = airborne windsports
H: Fun, C4, Sting, Sting 2, Sting 3, Climax, Rev, Blade

Avian = avian hang gliders
H: Amour, Rio, Java, Cheetah, Elan, Evo

Seedwings = seed wings
H: Sensor

Seedwings Europe = seedwings, seed wings, seedwings airsports
H: Vertigo, Spyder, Space, Funky

Bautek = bautek drachen
H: Kiss, Pamir, Astir, Twist, Twister, Fizz, Zephir, Saphir

La Mouette = lamouette, helite
H: Topless, Topless 2, Atlas, Sphinx, Top Secret, Cosmos, Ghost, Racer

Sol = sol paragliders
A: Ellus / Elus, Ellus 2-5
B: Synergy, Synergy 2-6
C: Tracer, Tracer 2
T: Kangaroo, Kangaroo 2-5
?: Atmus, Atmus 2-4, Torck, Torck 2, Torck 3, Supersonic, Sonic, Sonic 2, Prymus, Prymus 2-5, Lunix, Yess, Yess 2, Lotus

Icaro = icaro paragliders
?: Instinct, Gravis, Gravis 2, Cyber, Cyber TE, Wildcat, Wildcat TE, Wildcat 2, Nikita, Nikita 2-5, Maverick, Maverick 2, Maverick 3, Pandion, Falco, Incanto, Aura, Pica, Pica 2, Buteo, Buteo XC, Aquila, Xenus, Parus, Parus 2

Axis = axis paragliders
?: Venus, Venus 2-4, Vega, Vega 2-5, Mercury, Comet, Comet 2, Comet 3, Pluto, Pluto 2, Pluto 3

Triple Seven = 777, triple 7, tripple seven, trippel seven, 777 gliders
A: Pawn
B: Knight, Knight 2, Rook, Rook 2-4, R-Light, R-Light 2-4, K-Light
C: Queen, Queen 2, Queen 3, Q-Light
D: King

Dudek = dudek paragliders
A: Nemo, Nemo 2-4
P: Nucleon, Nucleon 2-4, Snake, Universal
?: Synthesis, Vox, Run&Fly, Run&Fly 2, Hadron, Hadron 2, Hadron 3, Coden

Aircross = air cross
?: U Fly / U-Fly, U Fly 2 / U-Fly 2, U Fly 3 / U-Fly 3, U Cross / U-Cross, U Sport / U-Sport / USport, U Prime / U-Prime, U Prime 2 / U-Prime 2

Little Cloud = littlecloud
S: Spiruline, Spiruline EZ, Superfly, Gracchio, Gracchio MK2

Flow = flow paragliders
C: Fusion
D: XC Racer / XCRacer, XC Racer 2
T: Freedom, Freedom 2
?: Future, Cosmos, Cosmos 2, Mystic, Spectra, Spectra 2

AirDesign = air design, airdesign gliders
A: Vita 2, Vita 3
M: Ufo, Ufo 2
B: Rise 3, Rise 4, Rise 5, Vivo, Vivo 2, Soar, Vita
C: Volt 4, Volt 5
?: Rise, Rise 2, Volt, Volt 2-3, Pure, Pure 2-4, Eazy, Eazy 2, Ride, Ride 2, Ride 3, LiVi, Susi 3

Freex = free x
?: Flair, Arcane, Arcane 2, Spot, Moon, Lift, Duster, Frontier

Aerodyne = aérodyne
?: Yogi, Totem, Jumbe, Shaman, Shaman Race, Dune

Windtech = wind tech, wintech, wingtech
?: Ruka, Serak, Kinetik, Quarx, Quarx 2, Pulsar, Zenith, Tempest, Rally, Syncro

Team5 = team 5
?: Green, Green 2, Blue, Blue 2, Blue 3, Red, Red 2, Black

Pro-Design = prodesign, pro design
T: Jalpa, Jalpa 2, Jalpa 3
?: Accura, Accura 2-4, Thema, Thema 2, Compact, Masala, Effect, Effect 2, Cuga, Jazz, Target

ITV = itv parapentes
?: Boxer, Boxer 2, Jedi, Dolpo, Dolpo 2-5, Bi Bolero, Pilpit

Skyman = skyman paragliders
?: Sir Edmund, Sir Edmund 2, Sir Edmund Race, Cross Alps, Cross Alps 2

Flare = flare paragliders
S: Moustache / Mustache / Mustasj, Moustache 2, Line, Line 2

Davinci = davinci gliders, da vinci
T: Tango, Tango 2, Tango 3
?: Rondo, Rondo 2, Funky, Ruby

Paramania
P: Revo / Revolution, Revo 2 / Revolution 2 / Revo2, Revo 3, Action, Action GT / GT, Fusion, GTR, GTR 2, Gearbox, GTX

Finsterwalder = finsterwalder charly, finsterwalder-charly, charly
H: Funfex, Perfex, Bergfex, Topfex, Airfex

Atos = a.i.r., air atos
H: VR, VQ, VX, VS, VC

Pegas = pegas 2000
?: Avis, Avis 2, Avis 3

Air G = airg, air g products
?: Emilie, Emilie Peace, Emilie Peace 2, Sophie, Sophie 2, Sophie High

Flight Design = flightdesign
?: A4, A5, A6, B4
H: Exxtacy

Flying Planet
?: Syrius, Spirit

Perche = perché
?: Sonic
`;

// Modellene der klassen er kontrollert mot produsentens egen side (modellsiden eller lista over nåværende og tidligere
// vinger), med dato. Klassen på de andre vises som ikke kontrollert, og fylles ikke inn på egne vinger. Står en modell
// her, må klassen over stemme med kilden; endres den, kontrolleres den på nytt.
// Format: «Produsent (hvor og når): modell, modell …». Tester: tests/unit/wings.test.mjs.
export const CHECKED = `
Ozone (modellsidene hos produsenten, 26.12.2026): Alpina, Alpina 2, Alpina 3, Alpina 4, Alpina 5, Atom 2, Atom 3, Buzz, Buzz Z, Buzz Z3, Buzz Z4, Buzz Z5, Buzz Z6, Buzz Z7, Delta, Delta 2, Delta 3, Delta 4, Element, Element 2, Element 3, Enzo, Enzo 2, Enzo 3, Geo, Geo 4, Geo 5, Geo 6, Geo 7, LM4, LM5, LM6, LM7, Mag2lite, Magnum 2, Magnum 3, Magnum 4, Mantra, Mantra M3, Mantra M4, Mantra M6, Mantra M7, Mojo, Mojo 2, Mojo 3, Mojo 4, Mojo 5, Mojo 6, Moxie, Photon, Rush, Rush 2, Rush 4, Rush 5, Rush 6, Swift, Swift 4, Swift 5, Swift 6, Swiftmax 2, Ultralite, Ultralite 3, Ultralite 5, Vibe, Vibe GT, Zeno, Zeno 2, Zeolite, Zeolite 2, Zeolite GT, Zeolite 2 GT, Z-Alps, Octane, Octane 2, Proton GT, Addict, Addict 2
Ozone (modellsidene hos produsenten, 29.12.2026): Alpina 4 GT, Delta 5, Lyght, Jomo, Jomo 2, Alta GT, Wisp, Wisp 2
Niviuk (modellsidene hos produsenten, 29.12.2026): Ikuma 3, Koyot 6
Phi (modellsidene hos produsenten, 29.12.2026): Allegro, Maestro, Maestro 2, Maestro 2 Light, Maestro 3, Maestro 3 Light, Symphonia, Symphonia 2
Skywalk (modellsidene hos produsenten, 29.12.2026): Chili 6, Poison 4, Tequila 6
Gin (produsentens liste over nåværende og tidligere vinger, 26.12.2026): Bolero 4, Bolero 5, Bolero 6, Bolero 7, Bolero 8, Yeti 4, Yeti 5, Yeti 6, Elise, Atlas, Atlas 2, Atlas X-Alps, Calypso, Calypso 2, Sprint, Sprint 3, Sprint EVO, Sprint X-Alps, Carrera, Carrera Plus, Explorer, Explorer 2, Explorer 3, Bonanza 2, Evora, Bandit 2, Avid, Camino, Camino 2, Bonanza 3, GTO 3, Rebel Race, Tribe, Gangster, Gangster 2, GTO 2, Leopard, Puma, Boomerang 11, Boomerang 12, Fuse 2, Fuse 3, Fuse 4, Osprey, Safari, Yeti Tandem, Yeti Tandem 3
Nova (modellsidene hos produsenten, 26.12.2026): Prion, Prion 2, Prion 3, Prion 4, Prion 5, Prion 6, Aonic, Aonic 2, Aonic Light, Nivo, Ibex 4, Doubleskin, Doubleskin 2, Susi, Ion, Ion 2, Ion 3, Ion 4, Ion 5, Ion 6, Ion 7, Ion Light, Ion 2 Light, Ion 3 Light, Ion 5 Light, Ion 6 Light, Ion 7 Light, Mentor 2, Mentor 3, Mentor 4, Mentor 5, Mentor 6, Mentor 7, Mentor 3 Light, Mentor 4 Light, Mentor 5 Light, Mentor 6 Light, Mentor 7 Light, Flux, Nexo, Phantom, Oryx, Factor, Factor 2, Triton 2, Triton 2 Light, Codex, Vortex, Sector, Xenon, Ibex 2, Bantam, Bion, Bion 2, Bion 3
Advance (modellsidene hos produsenten, 26.12.2026): Epsilon DLS, Iota DLS
`;
