// Fakta om modellene i vingeregisteret (src/wingdata.js): lenke til produsentens side, størrelser med vektområde,
// vingevekt, EN-klasse per størrelse, sideforhold og testene av hver størrelse. Vises i kortet «Om vingen» på
// modellsiden (#/vinger/<id>, public/js/app/wingfacts.js) via /wings/info/<id>.
//
// Regler:
// - Bare tall som er lest hos produsenten (modellsiden, arkivet eller håndboka). Mangler et tall der, står det tomt.
// - Celler, flatt areal og flat spenn står i src/wingshapes.js (SHAPES) når 3D-vingen har dem, og lagres ikke her på
//   nytt. Her står de bare for modeller og størrelser som ikke finnes der.
// - Lenken må være åpnet og vise riktig modell. Modeller uten kontrollert side får ingen lenke.
// - Testene er bare id, nummer og dato fra testlista (oppsettet `links.wingtest`, docs/kilder.md): rapporten når
//   testorganet bak lista har testet størrelsen selv, og vurderingen av størrelsen der den finnes. Tester hos Air
//   Turquoise og EAPR står bare med testorgan, nummer og dato fra lista: vilkårene hos Air Turquoise tillater ikke
//   dyplenker eller automatisk lesing. Navnet på testorganet bak lista og lenkemalene står i oppsettet, ikke her.
//   Klasse, vekt og annet fra testene kopieres ikke hit.
// - Ingen bilder eller tekst fra produsentene.
//
// Per modell:
//   url     produsentens side for modellen (eller arkivet/håndboka for utgåtte modeller)
//   read    når siden ble lest
//   year    året modellen kom, når produsenten oppgir det
//   cells   antall celler (bare når SHAPES ikke har det)
//   sizes   størrelse → { w: [min, maks] vektområde i kg, kg: vingevekt, en: klasse, ltf: LTF-klasse, ar: flat sideforhold,
//                         a: flatt areal m², sp: flat spenn m (a og sp bare når SHAPES ikke har dem),
//                         tr: rapporten i testlista (id), lab + no: annet testorgan og nummer uten lenke,
//                         d: testdato, ev: vurderingen av størrelsen i testlista (id) }
//
// Nye modeller: legg dem inn her, med kilde. Tester: tests/unit/wingspecs.test.mjs.
import { modelById } from './wings.js';
import { SHAPES } from './wingshapes.js';
import { DOCS, DOCS_READ, DOC_KINDS, MAKER_DOCS } from './wingdocs.js';


// Satt sammen 29.12.2026 fra produsentsidene og testlistene (beslutning 0039). Rettes for hånd, med kilde.
export const SPECS = {
  "advance.alpha": {
    sizes: {
      "23": { tr: 980, no: "GS-01-0217-91", d: "1991-01-01" },
      "25": { tr: 981, no: "GS-01-0213-91", d: "1991-01-01" },
      "27": { tr: 982, no: "GS-01-0222-91", d: "1991-01-01" },
    },
  },
  "advance.alpha-3": {
    sizes: {
      "24": { tr: 3857, no: "GS-01-1138-03", d: "2003-05-21" },
      "26": { tr: 3805, no: "GS-01-1126-03", d: "2003-04-28" },
      "28": { tr: 3806, no: "GS-01-1127-03", d: "2003-04-28" },
      "30": { tr: 3856, no: "GS-01-1139-03", d: "2003-05-21" },
    },
  },
  "advance.alpha-4": {
    sizes: {
      "23": { tr: -869, no: "GS-01-1655-07", d: "2007-04-11" },
      "25": { tr: -868, no: "GS-01-1656-07", d: "2007-04-11" },
      "28": { tr: -867, no: "GS-01-1657-07", d: "2007-04-11" },
      "31": { tr: -866, no: "GS-01-1658-07", d: "2007-04-11" },
    },
  },
  "advance.alpha-5": {
    url: "https://app.advance.ch/upload/product/documents/Produkteinfo_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { w: [55, 80], kg: 4.7, lab: "Air Turquoise", no: "GS_0460.2011", d: "2011-10-08" },
      "26": { w: [70, 95], kg: 5.1, lab: "Air Turquoise", no: "GS_0446.2011", d: "2011-10-04", ev: -1973 },
      "28": { w: [85, 110], kg: 5.6, lab: "Air Turquoise", no: "GS_0447.2011", d: "2011-10-04" },
      "31": { w: [100, 130], kg: 6.1, lab: "Air Turquoise", no: "GS_0461.2011", d: "2011-10-08" },
    },
  },
  "advance.alpha-6": {
    url: "https://app.advance.ch/upload/product/documents/20170221_Handbuch_ALPHA6_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "22": { w: [50, 85], kg: 4.3, en: "A", ar: 4.8, tr: -2764, no: "GS-01-2160-15", d: "2015-11-12" },
      "24": { w: [60, 95], kg: 4.55, en: "A", ar: 4.8, tr: -2756, no: "GS-01-2161-15", d: "2015-11-13" },
      "26": { w: [70, 110], kg: 4.75, en: "A", ar: 4.8, tr: -2757, no: "GS-01-2162-15", d: "2015-10-29" },
      "28": { w: [85, 125], kg: 5.25, en: "A", ar: 4.8, tr: -2758, no: "GS-01-2163-15", d: "2015-10-29", ev: -2758 },
      "31": { w: [100, 145], kg: 5.75, en: "A", ar: 4.8, tr: -2759, no: "GS-01-2164-15", d: "2015-10-01" },
    },
  },
  "advance.alpha-7": {
    url: "https://app.advance.ch/upload/product/documents/201108_Manual_ALPHA7_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "22": { w: [50, 85], kg: 4.2, ar: 4.8 },
      "24": { w: [60, 95], kg: 4.5, ar: 4.8 },
      "26": { w: [70, 110], kg: 4.75, ar: 4.8 },
      "28": { w: [85, 125], kg: 5.15, ar: 4.8 },
      "30": { w: [100, 145], kg: 5.7, ar: 4.8, a: 31.9, sp: 12.5 },
    },
  },
  "advance.bibeta-4": {
    sizes: {
      "42": { lab: "EAPR", no: "GS-7020/08", d: "2008-04-10" },
    },
  },
  "advance.epsilon": {
    sizes: {
      "26": { tr: 989, no: "GS-01-0341-93", d: "1993-01-01" },
      "29": { tr: 990, no: "GS-01-0340-93", d: "1993-01-01" },
      "32": { tr: 991, no: "GS-01-0422-95", d: "1995-01-01" },
    },
  },
  "advance.epsilon-5": {
    sizes: {
      "23": { tr: -478, no: "GS-01-1422-05", d: "2005-09-14" },
      "25": { tr: -479, no: "GS-01-1423-05", d: "2005-09-14" },
      "28": { tr: -480, no: "GS-01-1424-05", d: "2005-09-14" },
      "31": { tr: -481, no: "GS-01-1425-05", d: "2005-09-14" },
    },
  },
  "advance.epsilon-6": {
    url: "https://app.advance.ch/upload/product/documents/epsilon_6_manual.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { w: [60, 80], kg: 5.9, lab: "EAPR", no: "GS-7117/09", d: "2009-02-25" },
      "26": { w: [70, 95], kg: 6.35, lab: "EAPR", no: "GS-7118/09", d: "2009-01-10" },
      "28": { w: [85, 110], kg: 6.7, lab: "EAPR", no: "GS-7119/09", d: "2009-01-10" },
      "31": { w: [100, 130], kg: 7.2, lab: "EAPR", no: "GS-7120/09", d: "2009-02-25" },
    },
  },
  "advance.epsilon-7": {
    url: "https://app.advance.ch/upload/product/documents/20130307_produktpraes_eps7_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { w: [60, 80], kg: 4.65, ar: 5.15, lab: "Air Turquoise", no: "GS_0686.2013", d: "2013-05-23" },
      "26": { w: [75, 95], kg: 5.1, ar: 5.15, lab: "Air Turquoise", no: "GS_0683.2013", d: "2013-03-19", ev: -2412 },
      "28": { w: [85, 110], kg: 5.45, ar: 5.15, lab: "Air Turquoise", no: "GS_0684.2013", d: "2013-03-19" },
      "30": { w: [100, 130], kg: 5.75, ar: 5.15, lab: "Air Turquoise", no: "GS_0685.2013", d: "2013-03-19" },
    },
  },
  "advance.epsilon-8": {
    url: "https://app.advance.ch/upload/product/documents/20170223_Handbuch_EPSILON8_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { w: [55, 85], kg: 4.15, en: "B", ar: 5.15 },
      "25": { w: [70, 100], kg: 4.45, en: "B", ar: 5.15 },
      "27": { w: [80, 120], kg: 4.95, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0983.2015", d: "2015-09-25", ev: -2946 },
      "29": { w: [95, 140], kg: 5.15, en: "B", ar: 5.15 },
    },
  },
  "advance.epsilon-9": {
    url: "https://app.advance.ch/upload/product/documents/190311_Handbuch_EPS9_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "22": { w: [60, 77], kg: 4.15, en: "B", ar: 5.2 },
      "24": { w: [70, 88], kg: 4.4, en: "B", ar: 5.2 },
      "26": { w: [80, 100], kg: 4.65, en: "B", ar: 5.2 },
      "28": { w: [92, 114], kg: 4.95, en: "B", ar: 5.2 },
      "30": { w: [105, 128], kg: 5.25, en: "B", ar: 5.2 },
    },
  },
  "advance.epsilon-dls": {
    url: "https://app.advance.ch/upload/product/documents/221115%20PPR%20EPSILON%20DLS_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "22": { w: [55, 77], kg: 3.65, en: "B", ar: 5.14 },
      "24": { w: [67, 90], kg: 3.85, en: "B", ar: 5.14 },
      "26": { w: [79, 103], kg: 4.1, en: "B", ar: 5.14 },
      "28": { w: [91, 118], kg: 4.35, en: "B", ar: 5.14 },
      "30": { w: [105, 135], kg: 4.6, en: "B", ar: 5.14 },
    },
  },
  "advance.iota": {
    url: "https://app.advance.ch/upload/product/documents/20161215_Handbuch_IOTA_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { w: [60, 85], kg: 4.45, en: "B", ar: 5.5 },
      "26": { w: [75, 100], kg: 4.85, en: "B", ar: 5.5 },
      "28": { w: [90, 115], kg: 5.15, en: "B", ar: 5.5, lab: "EAPR", no: "GS-328/14", d: "2014-01-30", ev: -2797 },
      "30": { w: [105, 130], kg: 5.45, en: "B", ar: 5.5 },
    },
  },
  "advance.iota-2": {
    url: "https://app.advance.ch/upload/product/documents/Producpresentation_IOTA2.pdf",
    read: "2026-12-31",
    sizes: {
      "21": { w: [60, 77], kg: 4.4, en: "B", ar: 5.6 },
      "23": { w: [70, 88], kg: 4.65, en: "B", ar: 5.6 },
      "25": { w: [80, 100], kg: 4.85, en: "B", ar: 5.6, lab: "Air Turquoise", no: "GS_1238.2017", d: "2017-10-12" },
      "27": { w: [92, 114], kg: 5.15, en: "B", ar: 5.6 },
      "29": { w: [105, 128], kg: 5.4, en: "B", ar: 5.6 },
    },
  },
  "advance.omega-8": {
    url: "https://app.advance.ch/upload/product/documents/Manual_OMEGA8_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { w: [65, 85], kg: 5.4, lab: "Air Turquoise", no: "GS_0344.2010", d: "2010-07-08" },
      "25": { w: [75, 95], kg: 5.7, lab: "Air Turquoise", no: "GS_0332.2010", d: "2010-07-08" },
      "27": { w: [85, 110], kg: 6, lab: "Air Turquoise", no: "GS_0333.2010", d: "2010-07-08" },
      "29": { w: [100, 130], kg: 6.4, lab: "Air Turquoise", no: "GS_0334.2010", d: "2010-07-08" },
    },
  },
  "advance.omega-xalps-2": {
    url: "https://app.advance.ch/upload/product/documents/171107_HB_OXA2_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "22": { w: [70, 85], kg: 3.3, en: "D", ar: 7.05 },
      "23": { w: [80, 97], kg: 3.5, en: "D", ar: 7.05 },
      "24": { w: [90, 110], kg: 3.7, en: "D", ar: 7.05 },
    },
  },
  "advance.omega-xalps-3": {
    url: "https://app.advance.ch/upload/product/documents/190703_Handbuch_OMEGA-XALPS3_Enduser_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "22": { w: [75, 87], kg: 3.5, en: "D", ar: 6.95 },
      "23": { w: [85, 97], kg: 3.6, en: "D", ar: 6.95 },
      "24": { w: [95, 110], kg: 3.8, en: "D", ar: 6.95 },
    },
  },
  "advance.pi-3": {
    url: "https://app.advance.ch/upload/product/documents/210222%20Handbuch%20PI3_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "16": { w: [50, 90], kg: 1.85, ar: 4.5 },
      "19": { w: [50, 95], kg: 2.15, ar: 4.5 },
      "21": { w: [60, 100], kg: 2.55, ar: 4.5 },
      "23": { w: [70, 110], kg: 2.75, ar: 4.5 },
      "25": { w: [80, 120], kg: 2.95, ar: 4.5 },
      "27": { w: [92, 125], kg: 3.15, ar: 4.5 },
    },
  },
  "advance.sigma-10": {
    url: "https://app.advance.ch/upload/product/documents/20170426_PPR_S10_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "21": { w: [60, 77], kg: 4.5, en: "C" },
      "23": { w: [70, 88], kg: 4.75, en: "C" },
      "25": { w: [80, 100], kg: 4.85, en: "C" },
      "27": { w: [92, 114], kg: 5.15, en: "C" },
      "29": { w: [105, 128], kg: 5.45, en: "C" },
    },
  },
  "advance.sigma-11": {
    url: "https://app.advance.ch/upload/product/documents/20210310_Handbuch_SIGMA11_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "20": { w: [60, 77], kg: 4, en: "C", ar: 6.07 },
      "22": { w: [70, 88], kg: 4.2, en: "C", ar: 6.07 },
      "24": { w: [80, 100], kg: 4.45, en: "C", ar: 6.07 },
      "26": { w: [92, 114], kg: 4.75, en: "C", ar: 6.07 },
      "28": { w: [105, 128], kg: 5.05, en: "C", ar: 6.07 },
    },
  },
  "advance.sigma-3": {
    sizes: {
      "27": { tr: 996, no: "GS-01-0428-95", d: "1995-01-01" },
      "30": { tr: 998, no: "GS-01-0426-95", d: "1995-01-01" },
    },
  },
  "advance.sigma-5": {
    sizes: {
      "23": { tr: 3404, no: "GS-01-0932-01", d: "2001-10-26" },
      "26": { tr: 3374, no: "GS-01-0926-01", d: "2001-09-19" },
      "28": { tr: 3375, no: "GS-01-0927-01", d: "2001-09-19" },
      "31": { tr: 3405, no: "GS-01-0933-01", d: "2001-10-26" },
    },
  },
  "advance.sigma-6": {
    sizes: {
      "22": { tr: -385, no: "GS-01-1379-05", d: "2005-06-13" },
      "26": { tr: -291, no: "GS-01-1303-05", d: "2005-01-12" },
      "28": { tr: -292, no: "GS-01-1304-05", d: "2005-01-13" },
      "31": { tr: -293, no: "GS-01-1305-05", d: "2005-01-13" },
    },
  },
  "advance.sigma-7": {
    url: "https://app.advance.ch/upload/product/documents/SIGMA7_Manual.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { w: [60, 80], kg: 5.7, tr: -1051, no: "GS-01-1781-08", d: "2008-07-07" },
      "26": { w: [70, 95], kg: 6.4, tr: -1052, no: "GS-01-1775-08", d: "2008-07-07" },
      "28": { w: [85, 110], kg: 6.8, tr: -1053, no: "GS-01-1776-08", d: "2008-07-07" },
      "31": { w: [100, 130], kg: 7.3, tr: -1054, no: "GS-01-1780-08", d: "2008-07-07" },
    },
  },
  "advance.sigma-8": {
    url: "https://app.advance.ch/upload/product/documents/UserManual_SIGMA_8_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { w: [65, 85], kg: 5.3 },
      "25": { w: [75, 95], kg: 5.6, lab: "Air Turquoise", no: "GS_0370.2010", d: "2011-03-07" },
      "27": { w: [85, 110], kg: 5.9, lab: "Air Turquoise", no: "GS_0373.2010", d: "2011-03-07" },
      "29": { w: [100, 130], kg: 6.3, lab: "Air Turquoise", no: "GS_0374.2010", d: "2011-03-07" },
    },
  },
  "advance.sigma-9": {
    url: "https://app.advance.ch/upload/product/documents/20161216_HB_SIGMA_9_EN_Screen.pdf",
    read: "2026-12-31",
    sizes: {
      "23": { kg: 4.55, en: "C", ar: 5.8 },
      "25": { kg: 4.9, en: "C", ar: 5.8 },
      "27": { kg: 5.25, en: "C", ar: 5.8 },
      "29": { kg: 5.55, en: "C", ar: 5.8 },
    },
  },
  "advance.xi": {
    url: "https://app.advance.ch/upload/product/documents/180808_Handbuch_XI_EN.pdf",
    read: "2026-12-31",
    sizes: {
      "21": { w: [60, 77], kg: 3.4, en: "B", ar: 5.6 },
      "23": { w: [70, 88], kg: 3.6, en: "B", ar: 5.6 },
      "25": { w: [80, 100], kg: 3.8, en: "B", ar: 5.6 },
      "27": { w: [92, 114], kg: 4.05, en: "B", ar: 5.6 },
      "29": { w: [105, 128], kg: 4.3, en: "B", ar: 5.6 },
    },
  },
  "bgd.adam": {
    url: "https://www.flybgd.com/en/paragliders/adam--paragliders-2021-903-0.html",
    read: "2026-12-31",
    sizes: {
      S: { w: [55, 75], kg: 4.3, en: "A", ar: 4.5 },
      M: { w: [70, 95], kg: 4.9, en: "A", ar: 4.5 },
      ML: { w: [90, 110], kg: 5.4, en: "A", ar: 4.5 },
      L: { w: [105, 130], kg: 5.9, en: "A", ar: 4.5 },
    },
  },
  "bgd.base": {
    sizes: {
      ML: { lab: "EAPR", no: "GS-0380/15", d: "2015-02-11", ev: -2873 },
    },
  },
  "bgd.cure": {
    url: "https://www.flybgd.com/en/paragliders/cure--paragliders-2021-1023-0.html",
    read: "2026-12-31",
    sizes: {
      S: { w: [60, 80], kg: 4.2, en: "C", ar: 6.8 },
      M: { w: [75, 95], kg: 4.6, en: "C", ar: 6.8 },
      ML: { w: [90, 110], kg: 5, en: "C", ar: 6.8 },
      L: { w: [105, 125], kg: 5.4, en: "C", ar: 6.8 },
    },
  },
  "bgd.dual": {
    sizes: {
      "40": { lab: "Air Turquoise", no: "GS_0748.2013", d: "2013-09-10" },
    },
  },
  "bgd.epic": {
    url: "https://www.flybgd.com/en/paragliders/epic--paragliders-2021-920-0.html",
    read: "2026-12-31",
    sizes: {
      XS: { w: [50, 65], kg: 4.2, en: "B", ar: 5 },
      S: { w: [60, 80], kg: 4.6, en: "B", ar: 5 },
      M: { w: [75, 95], kg: 4.9, en: "B", ar: 5 },
      ML: { w: [90, 110], kg: 5.1, en: "B", ar: 5 },
      L: { w: [105, 125], kg: 5.4, en: "B", ar: 5 },
    },
  },
  "bgd.magic": {
    url: "https://www.flybgd.com/en/paragliders/magic--paragliders-2021-867-0.html",
    read: "2026-12-31",
    sizes: {
      XS: { w: [50, 70], kg: 4.4, en: "A", ar: 4.7 },
      S: { w: [60, 80], kg: 4.6, en: "A", ar: 4.7 },
      M: { w: [75, 95], kg: 4.9, en: "A", ar: 4.7 },
      ML: { w: [88, 108], kg: 5.2, en: "A", ar: 4.7 },
      L: { w: [100, 125], kg: 5.5, en: "A", ar: 4.7 },
    },
  },
  "dudek.coden": {
    sizes: {
      "25.5": { lab: "Air Turquoise", no: "GS_0592.2012", d: "2012-06-29" },
    },
  },
  "dudek.nemo-2": {
    sizes: {
      XS: { lab: "Air Turquoise", no: "GS_0580.2012", d: "2012-08-29" },
      XL: { lab: "Air Turquoise", no: "GS_0430.2011", d: "2011-04-12" },
      L: { lab: "Air Turquoise", no: "GS_0369.2010", d: "2011-04-12" },
      M: { lab: "Air Turquoise", no: "GS_0376.2010", d: "2011-04-12" },
      S: { lab: "Air Turquoise", no: "GS_0429.2011", d: "2011-04-12" },
    },
  },
  "dudek.nucleon": {
    sizes: {
      "34": { lab: "Air Turquoise", no: "GS_0321.2010", d: "2010-05-04" },
    },
  },
  "dudek.universal": {
    sizes: {
      "23": { lab: "Air Turquoise", no: "GS_0770.2013", d: "2013-12-27" },
      "28": { lab: "Air Turquoise", no: "GS_0755.2013", d: "2013-11-15" },
      "31": { lab: "Air Turquoise", no: "GS_0758.2013", d: "2013-11-15" },
      "25.5": { lab: "Air Turquoise", no: "GS_0757.2013", d: "2013-12-27" },
    },
  },
  "gin.atlas": {
    sizes: {
      XL: { lab: "Air Turquoise", no: "GS_0637.2012", d: "2013-08-23" },
      L: { lab: "Air Turquoise", no: "GS_0636.2012", d: "2013-07-17" },
      XS: { lab: "Air Turquoise", no: "GS_0634.2012", d: "2013-06-14" },
      S: { lab: "Air Turquoise", no: "GS_0635.2012", d: "2013-03-07" },
      M: { lab: "Air Turquoise", no: "GS_0632.2012", d: "2013-01-08", ev: -2294 },
    },
  },
  "gin.atlas-2": {
    sizes: {
      M: { lab: "Air Turquoise", no: "GS_1337.2018", d: "2018-05-18", ev: -3354 },
    },
  },
  "gin.avid": {
    url: "https://www.gingliders.com/en/paragliders/sport/avid/",
    read: "2026-12-29",
    cells: 59,
    sizes: {
      XXS: { w: [55, 75], kg: 4.05, en: "B", ar: 6.07, a: 20.54, sp: 11.17, tr: -3683, no: "GS-01-2716-22", d: "2022-06-10" },
      XS: { w: [65, 85], kg: 4.3, en: "B", ar: 6.07, a: 22.1, sp: 11.58, tr: -3682, no: "GS-01-2715-22", d: "2022-06-10" },
      S: { w: [75, 95], kg: 4.65, en: "B", ar: 6.07, a: 23.99, sp: 12.07, tr: -3681, no: "GS-01-2714-22", d: "2022-06-10" },
      M: { w: [85, 105], kg: 4.85, en: "B", ar: 6.07, a: 25.96, sp: 12.55, tr: -3680, no: "GS-01-2713-22", d: "2022-06-10" },
      L: { w: [95, 120], kg: 5.15, en: "B", ar: 6.07, a: 28.07, sp: 13.05, tr: -3679, no: "GS-01-2712-22", d: "2022-06-10" },
    },
  },
  "gin.bandit": {
    sizes: {
      M: { tr: 2970, no: "GS-01-0734-00", d: "2000-02-18" },
      L: { tr: 2971, no: "GS-01-0735-00", d: "2000-02-18" },
      S: { tr: 2982, no: "GS-01-0737-00", d: "2000-02-23" },
    },
  },
  "gin.bandit-2": {
    url: "https://www.gingliders.com/en/paragliders/beginner-and-intermediate/bandit-2/",
    read: "2026-12-29",
    cells: 55,
    sizes: {
      XXS: { w: [55, 75], kg: 2.84, en: "B", ar: 5.5, a: 20.99, sp: 10.75, tr: -4138, no: "GS-01-3057-25", d: "2025-12-15" },
      XS: { w: [65, 85], kg: 3.04, en: "B", ar: 5.5, a: 22.29, sp: 11.08, tr: -4137, no: "GS-01-3056-25", d: "2025-12-15" },
      S: { w: [75, 95], kg: 3.24, en: "B", ar: 5.5, a: 24.29, sp: 11.56, tr: -4128, no: "GS-01-3053-25", d: "2025-12-15" },
      M: { w: [85, 105], kg: 3.44, en: "B", ar: 5.5, a: 26.38, sp: 12.05, tr: -4127, no: "GS-01-3055-25", d: "2025-12-15" },
      L: { w: [95, 120], kg: 3.64, en: "B", ar: 5.5, a: 28.48, sp: 12.52, tr: -4126, no: "GS-01-3054-25", d: "2025-12-15" },
    },
  },
  "gin.bolero": {
    sizes: {
      L: { tr: 2761, no: "GS-01-0670-99", d: "1999-04-29" },
      M: { tr: 2762, no: "GS-01-0669-99", d: "1999-04-29" },
      S: { tr: 2764, no: "GS-01-0668-99", d: "1999-04-29" },
      XL: { tr: 2884, no: "GS-01-0694-99", d: "1999-08-12" },
      XS: { tr: 2885, no: "GS-01-0693-99", d: "1999-08-12" },
    },
  },
  "gin.bolero-3": {
    sizes: {
      XL: { tr: -718, no: "GS-01-1715-07", d: "2007-10-31" },
      XS: { tr: -738, no: "GS-01-1582-07", d: "2007-01-02" },
      S: { tr: -737, no: "GS-01-1583-07", d: "2007-01-02" },
      L: { tr: -717, no: "GS-01-1585-07", d: "2007-01-02" },
      M: { tr: -700, no: "GS-01-1584-07", d: "2007-01-02" },
    },
  },
  "gin.bolero-4": {
    sizes: {
      XS: { lab: "Air Turquoise", no: "GS_0306.2010", d: "2010-08-02" },
      XL: { lab: "Air Turquoise", no: "GS_0310.2010", d: "2010-05-25" },
      L: { lab: "Air Turquoise", no: "GS_0309.2010", d: "2010-05-25" },
      M: { lab: "Air Turquoise", no: "GS_0308.2010", d: "2010-05-25" },
      S: { lab: "Air Turquoise", no: "GS_0307.2010", d: "2010-05-25" },
    },
  },
  "gin.bolero-5": {
    sizes: {
      XXS: { tr: -2789, no: "GS-01-2148-15", d: "2015-05-19" },
      XL: { tr: -2689, no: "GS-01-2149-15", d: "2015-05-19" },
      XS: { tr: -2685, no: "GS-01-2147-15", d: "2015-05-19" },
      L: { tr: -2688, no: "GS-01-2128-15", d: "2015-02-20" },
      M: { tr: -2687, no: "GS-01-2127-15", d: "2015-02-20", ev: -2687 },
      S: { tr: -2686, no: "GS-01-2126-15", d: "2015-02-20" },
    },
  },
  "gin.bolero-6": {
    sizes: {
      XXS: { tr: -3023, no: "GS-01-2273-17", d: "2017-05-18" },
      XS: { tr: -3022, no: "GS-01-2274-17", d: "2017-05-18" },
      S: { tr: -3021, no: "GS-01-2275-17", d: "2017-05-18" },
      M: { tr: -3020, no: "GS-01-2276-17", d: "2017-05-18" },
      L: { tr: -3019, no: "GS-01-2277-17", d: "2017-05-18" },
      XL: { tr: -3012, no: "GS-01-2278-17", d: "2017-05-18" },
    },
  },
  "gin.bolero-7": {
    sizes: {
      XXS: { tr: -3521, no: "GS-01-2687-22", d: "2022-05-18" },
      XS: { tr: -3520, no: "GS-01-2688-22", d: "2022-03-06" },
      S: { tr: -3519, no: "GS-01-2689-22", d: "2022-03-06" },
      M: { tr: -3518, no: "GS-01-2690-22", d: "2022-03-06" },
      L: { tr: -3517, no: "GS-01-2691-22", d: "2022-03-06" },
    },
  },
  "gin.bolero-8": {
    url: "https://www.gingliders.com/en/paragliders/beginner-and-intermediate/bolero-8/",
    read: "2026-12-29",
    cells: 36,
    sizes: {
      XXS: { w: [50, 80], kg: 3.9, en: "A", ar: 4.8, a: 22.59, sp: 10.41, tr: -4159, no: "GS-01-3084-26", d: "2026-04-14" },
      XS: { w: [55, 90], kg: 4.1, en: "A", ar: 4.8, a: 24.37, sp: 10.82, tr: -4160, no: "GS-01-3083-26", d: "2026-04-14" },
      S: { w: [65, 100], kg: 4.3, en: "A", ar: 4.8, a: 26.28, sp: 11.23, tr: -4162, no: "GS-01-3068-26", d: "2026-03-12" },
      M: { w: [75, 110], kg: 4.7, en: "A", ar: 4.8, a: 28.52, sp: 11.7, tr: -4161, no: "GS-01-3069-26", d: "2026-03-12" },
      L: { w: [90, 130], kg: 5, en: "A", ar: 4.8, a: 31.44, sp: 12.29, tr: -4158, no: "GS-01-3070-26", d: "2026-03-12" },
    },
  },
  "gin.bonanza": {
    sizes: {
      S: { tr: 2666, no: "GS-01-0632-98", d: "1998-12-07" },
      L: { tr: 2675, no: "GS-01-0633-98", d: "1998-12-07" },
    },
  },
  "gin.bonanza-2": {
    sizes: {
      XL: { tr: -3201, no: "GS-01-2379-18", d: "2018-12-20" },
      XXS: { tr: -3200, no: "GS-01-2378-18", d: "2018-12-20" },
      XS: { tr: -3199, no: "GS-01-2377-18", d: "2018-12-20" },
      S: { tr: -3198, no: "GS-01-2376-18", d: "2018-10-11" },
      M: { tr: -3197, no: "GS-01-2375-18", d: "2018-10-11" },
      L: { tr: -3141, no: "GS-01-2374-18", d: "2018-10-11" },
    },
  },
  "gin.bonanza-3": {
    url: "https://www.gingliders.com/en/paragliders/sport/bonanza-3/",
    read: "2026-12-29",
    cells: 65,
    sizes: {
      XXS: { w: [60, 75], kg: 4.3, en: "C", ar: 6.3, a: 19.53, sp: 11.09, tr: -3784, no: "GS-01-2801-23", d: "2023-03-08" },
      XS: { w: [75, 90], kg: 4.5, en: "C", ar: 6.3, a: 21.2, sp: 11.56, tr: -3794, no: "GS-01-2802-23", d: "2023-03-08" },
      S: { w: [85, 100], kg: 4.75, en: "C", ar: 6.3, a: 23, sp: 12.04, tr: -3795, no: "GS-01-2803-23", d: "2023-03-08" },
      M: { w: [95, 110], kg: 5.15, en: "C", ar: 6.3, a: 24.88, sp: 12.52, tr: -3796, no: "GS-01-2804-23", d: "2023-03-08" },
      L: { w: [105, 125], kg: 5.55, en: "C", ar: 6.3, a: 26.9, sp: 13.02, tr: -3797, no: "GS-01-2805-23", d: "2023-03-08" },
    },
  },
  "gin.boomerang": {
    sizes: {
      XL: { lab: "Air Turquoise", no: "GS_0513.2011", d: "2012-01-20" },
      XS: { lab: "Air Turquoise", no: "GS_0511.2011", d: "2012-01-20" },
    },
  },
  "gin.boomerang-12": {
    url: "https://www.gingliders.com/en/paragliders/high-performance/boomerang-12/",
    read: "2026-12-29",
    cells: 105,
    sizes: {
      S: { w: [80, 95], kg: 5.7, ar: 7.55, a: 21.5, sp: 12.74 },
      SM: { w: [95, 105], kg: 5.9, ar: 7.55, a: 22.41, sp: 13 },
      M: { w: [100, 112], kg: 6, ar: 7.55, a: 23.33, sp: 13.27 },
      ML: { w: [105, 117], kg: 6.1, ar: 7.55, a: 24.3, sp: 13.55 },
      L: { w: [110, 127], kg: 6.3, ar: 7.55, a: 25.92, sp: 13.99 },
      XL: { w: [120, 137], kg: 6.5, ar: 7.55, a: 27.41, sp: 14.39 },
    },
  },
  "gin.boomerang-9": {
    sizes: {
      L: { tr: -2544, no: "GS-01-2055-13", d: "2013-11-13" },
      S: { tr: -2542, no: "GS-01-2056-13", d: "2013-11-13" },
      M: { lab: "Air Turquoise", no: "GS_0639.2012", d: "2013-01-07" },
    },
  },
  "gin.boomerang-gto": {
    sizes: {
      L: { lab: "Air Turquoise", no: "GS_0317.2010", d: "2010-04-16" },
      ML: { lab: "Air Turquoise", no: "GS_0316.2010", d: "2010-04-16" },
      M: { lab: "Air Turquoise", no: "GS_0315.2010", d: "2010-04-16" },
      S: { lab: "Air Turquoise", no: "GS_0314.2010", d: "2010-04-16" },
      XS: { lab: "Air Turquoise", no: "GS_0313.2010", d: "2010-04-16" },
    },
  },
  "gin.boomerang-sport": {
    sizes: {
      XS: { tr: -591, no: "GS-01-1528-06", d: "2006-06-28" },
      L: { tr: -592, no: "GS-01-1503-06", d: "2006-04-12" },
      S: { tr: -590, no: "GS-01-1502-06", d: "2006-04-07" },
      M: { tr: -589, no: "GS-01-1487-06", d: "2006-02-27" },
    },
  },
  "gin.calypso": {
    sizes: {
      XXS: { tr: -3300, no: "GS-01-2441-19", d: "2019-09-27" },
      XS: { tr: -3299, no: "GS-01-2442-19", d: "2019-09-27" },
      S: { tr: -3298, no: "GS-01-2443-19", d: "2019-07-16" },
      L: { tr: -3297, no: "GS-01-2445-19", d: "2019-07-16" },
      M: { tr: -3295, no: "GS-01-2444-19", d: "2019-07-16" },
    },
  },
  "gin.calypso-2": {
    url: "https://www.gingliders.com/en/paragliders/beginner-and-intermediate/calypso-2/",
    read: "2026-12-29",
    cells: 47,
    sizes: {
      XXS: { w: [55, 75], kg: 3.22, en: "B", ar: 5.05, a: 20.99, sp: 10.3, tr: -3954, no: "GS-01-2903-24", d: "2024-04-22" },
      XS: { w: [65, 85], kg: 3.4, en: "B", ar: 5.05, a: 22.43, sp: 10.64, tr: -3953, no: "GS-01-2904-24", d: "2024-04-22" },
      S: { w: [75, 95], kg: 3.65, en: "B", ar: 5.05, a: 24.42, sp: 11.11, tr: -3930, no: "GS-01-2905-24", d: "2024-04-22" },
      M: { w: [85, 105], kg: 3.86, en: "B", ar: 5.05, a: 26.5, sp: 11.57, tr: -3951, no: "GS-01-2906-24", d: "2024-04-22" },
      L: { w: [95, 115], kg: 4.1, en: "B", ar: 5.05, a: 28.66, sp: 12.03, tr: -3952, no: "GS-01-2907-24", d: "2024-04-22" },
    },
  },
  "gin.camino": {
    sizes: {
      M: { tr: -3390, no: "GS-01-2506-19", d: "2019-11-07" },
      XXS: { tr: -3389, no: "GS-01-2509-19", d: "2019-11-07" },
      XS: { tr: -3388, no: "GS-01-2508-19", d: "2019-11-07" },
      S: { tr: -3372, no: "GS-01-2507-19", d: "2019-11-07" },
      L: { tr: -3370, no: "GS-01-2505-19", d: "2019-11-07" },
    },
  },
  "gin.camino-2": {
    url: "https://www.gingliders.com/en/paragliders/sport/camino-2/",
    read: "2026-12-29",
    cells: 65,
    sizes: {
      XXS: { w: [60, 75], kg: 3.09, en: "C", ar: 6.3, a: 19.53, sp: 11.09, tr: -3923, no: "GS-01-2893-24", d: "2024-04-09" },
      XS: { w: [75, 90], kg: 3.34, en: "C", ar: 6.3, a: 21.2, sp: 11.56, tr: -3924, no: "GS-01-2894-24", d: "2024-04-09" },
      S: { w: [85, 100], kg: 3.6, en: "C", ar: 6.3, a: 23, sp: 12.04, tr: -3925, no: "GS-01-2895-24", d: "2024-04-09" },
      M: { w: [95, 110], kg: 3.96, en: "C", ar: 6.3, a: 24.9, sp: 12.53, tr: -3926, no: "GS-01-2896-24", d: "2024-04-09" },
      L: { w: [105, 125], kg: 4.15, en: "C", ar: 6.3, a: 26.9, sp: 13.02, tr: -3927, no: "GS-01-2897-24", d: "2024-04-09" },
    },
  },
  "gin.carrera": {
    sizes: {
      XL: { lab: "Air Turquoise", no: "GS_0785.2013", d: "2013-12-28" },
      XS: { lab: "Air Turquoise", no: "GS_0782.2013", d: "2013-12-19" },
      L: { lab: "Air Turquoise", no: "GS_0784.2013", d: "2013-11-26" },
      S: { lab: "Air Turquoise", no: "GS_0783.2013", d: "2013-11-26", ev: -2592 },
      M: { lab: "Air Turquoise", no: "GS_0699.2013", d: "2013-04-14" },
    },
  },
  "gin.carrera-plus": {
    sizes: {
      XL: { tr: -2784, no: "GS-01-2146-15", d: "2015-05-11" },
      L: { tr: -2774, no: "GS-01-2141-15", d: "2015-05-11" },
      M: { tr: -2773, no: "GS-01-2140-15", d: "2015-05-11" },
      S: { tr: -2772, no: "GS-01-2139-15", d: "2015-05-11" },
      XS: { tr: -2771, no: "GS-01-2138-15", d: "2015-05-11" },
    },
  },
  "gin.elise": {
    url: "https://www.gingliders.com/en/paragliders/beginner-and-intermediate/elise/",
    read: "2026-12-29",
    cells: 47,
    sizes: {
      XXS: { w: [55, 75], kg: 3.25, en: "A", ar: 5, a: 20.7, sp: 10.18, tr: -4091, no: "GS-01-3026-25", d: "2025-06-19" },
      XS: { w: [65, 85], kg: 3.45, en: "A", ar: 5, a: 22.31, sp: 10.56, tr: -4090, no: "GS-01-3025-25", d: "2025-06-19" },
      S: { w: [75, 95], kg: 3.7, en: "A", ar: 5, a: 24.22, sp: 11.01, tr: -4089, no: "GS-01-3024-25", d: "2025-06-19" },
      M: { w: [85, 105], kg: 3.9, en: "A", ar: 5, a: 26.45, sp: 11.5, tr: -4088, no: "GS-01-3023-25", d: "2025-06-19" },
      L: { w: [95, 115], kg: 4.1, en: "A", ar: 5, a: 28.5, sp: 11.94, tr: -4087, no: "GS-01-3022-25", d: "2025-06-18" },
    },
  },
  "gin.evora": {
    url: "https://www.gingliders.com/en/paragliders/beginner-and-intermediate/evora/",
    read: "2026-12-29",
    cells: 51,
    sizes: {
      XXS: { w: [55, 75], kg: 4.2, en: "B", ar: 5.3, a: 21.54, sp: 10.69, tr: -3716, no: "GS-01-2747-23", d: "2023-02-16" },
      XS: { w: [65, 85], kg: 4.5, en: "B", ar: 5.3, a: 23.45, sp: 11.15, tr: -3717, no: "GS-01-2746-23", d: "2023-02-15" },
      S: { w: [75, 95], kg: 4.7, en: "B", ar: 5.3, a: 25.45, sp: 11.61, tr: -3704, no: "GS-01-2745-23", d: "2023-02-15" },
      M: { w: [85, 105], kg: 5, en: "B", ar: 5.3, a: 27.53, sp: 12.08, tr: -3718, no: "GS-01-2744-23", d: "2023-02-15" },
      L: { w: [100, 120], kg: 5.3, en: "B", ar: 5.3, a: 29.68, sp: 12.54, tr: -3719, no: "GS-01-2743-23", d: "2023-02-16" },
      XL: { w: [115, 135], kg: 5.65, en: "B", ar: 5.3, a: 31.92, sp: 13.01, tr: -3720, no: "GS-01-2742-23", d: "2023-02-16" },
    },
  },
  "gin.explorer": {
    sizes: {
      L: { tr: -2983, no: "GS-01-2262-17", d: "2017-01-02" },
      M: { tr: -2982, no: "GS-01-2261-17", d: "2017-01-02" },
      S: { tr: -2981, no: "GS-01-2260-17", d: "2017-01-02" },
      XS: { tr: -2980, no: "GS-01-2259-17", d: "2017-01-02" },
      XXS: { tr: -2979, no: "GS-01-2258-17", d: "2017-01-02" },
    },
  },
  "gin.explorer-2": {
    sizes: {
      XXS: { tr: -3583, no: "GS-01-2645-21", d: "2021-06-10" },
      XS: { tr: -3572, no: "GS-01-2632-21", d: "2021-04-15" },
      S: { tr: -3571, no: "GS-01-2633-21", d: "2021-04-15" },
      M: { tr: -3570, no: "GS-01-2634-21", d: "2021-04-15" },
      L: { tr: -3561, no: "GS-01-2635-21", d: "2021-04-15" },
    },
  },
  "gin.explorer-3": {
    url: "https://www.gingliders.com/en/paragliders/sport/explorer-3/",
    read: "2026-12-29",
    cells: 59,
    sizes: {
      XXS: { w: [55, 75], kg: 3.15, en: "B", ar: 5.9, a: 20.8, sp: 11.07 },
      XS: { w: [65, 85], kg: 3.35, en: "B", ar: 5.9, a: 22.34, sp: 11.48 },
      S: { w: [75, 95], kg: 3.55, en: "B", ar: 5.9, a: 24, sp: 11.9 },
      M: { w: [85, 105], kg: 3.75, en: "B", ar: 5.9, a: 26, sp: 12.38 },
      L: { w: [95, 120], kg: 3.95, en: "B", ar: 5.9, a: 27.99, sp: 12.85 },
    },
  },
  "gin.fuse": {
    sizes: {
      "37": { tr: -2906, no: "GS-01-2223-16", d: "2016-04-13" },
    },
  },
  "gin.fuse-2": {
    sizes: {
      "37": { tr: -3182, no: "GS-01-2381-18", d: "2018-08-16" },
      "41": { tr: -2844, no: "GS-01-2362-18", d: "2018-04-27" },
    },
  },
  "gin.fuse-3": {
    sizes: {
      "37": { tr: -3545, no: "GS-01-2610-21", d: "2021-02-17" },
      "41": { tr: -3522, no: "GS-01-2605-21", d: "2021-01-10" },
      "44": { tr: -3745, no: "GS-01-2787-23", d: "2023-04-06" },
    },
  },
  "gin.fuse-4": {
    url: "https://www.gingliders.com/en/paragliders/tandem/fuse-4/",
    read: "2026-12-29",
    cells: 49,
    sizes: {
      "37": { w: [90, 190], kg: 6.3, en: "B", ar: 5.35, a: 37, sp: 14.07, tr: -3933, no: "GS-01-2901-24", d: "2024-02-17" },
      "41": { w: [90, 220], kg: 7, en: "B", ar: 5.35, a: 41.15, sp: 14.84, tr: -3928, no: "GS-01-2898-24", d: "2024-02-17" },
      "44": { w: [120, 240], kg: 7.35, en: "B", ar: 5.35, a: 43.97, sp: 15.34, tr: -3932, no: "GS-01-2900-24", d: "2024-02-17" },
    },
  },
  "gin.gangster": {
    sizes: {
      M: { tr: 3763, no: "GS-01-1135-03", d: "2003-05-20" },
      XS: { tr: 3793, no: "GS-01-1125-03", d: "2003-04-24" },
      S: { tr: 3876, no: "GS-01-1136-03", d: "2003-05-20" },
    },
  },
  "gin.gangster-2": {
    sizes: {
      "22": { tr: -2985, no: "GS-01-2264-17", d: "2017-12-20" },
    },
  },
  "gin.griffin": {
    url: "https://www.gingliders.com/en/paragliders/mini-wings/griffin/",
    read: "2026-12-29",
    cells: 36,
    sizes: {
      "14": { w: [55, 105], kg: 1.8, ar: 4.8, a: 14, sp: 8.2 },
      "16": { w: [55, 105], kg: 2.1, en: "C", ar: 4.8, a: 16, sp: 8.76, tr: -2944, no: "GS-01-2251-16", d: "2016-07-25" },
      "18": { w: [65, 115], kg: 2.3, ar: 4.8, a: 18, sp: 9.3 },
    },
  },
  "gin.gto-2": {
    sizes: {
      XS: { tr: -2788, no: "GS-01-2151-15", d: "2015-05-20" },
      L: { tr: -2719, no: "GS-01-2125-15", d: "2015-01-05" },
      S: { tr: -2690, no: "GS-01-2123-15", d: "2015-01-05" },
      M: { tr: -2682, no: "GS-01-2124-15", d: "2015-01-05" },
    },
  },
  "gin.gto-3": {
    url: "https://www.gingliders.com/en/paragliders/sport/gto-3/",
    read: "2026-12-29",
    cells: 71,
    sizes: {
      XXS: { w: [60, 75], kg: 3.86, en: "C", ar: 6.5, a: 19.75, sp: 11.24, tr: -3956, no: "GS-01-2908-25", d: "2025-06-25" },
      XS: { w: [70, 85], kg: 4.1, en: "C", ar: 6.5, a: 21.2, sp: 11.7, tr: -3955, no: "GS-01-2909-25", d: "2025-04-01" },
      S: { w: [80, 95], kg: 4.3, en: "C", ar: 6.5, a: 22.77, sp: 12.3, tr: -3922, no: "GS-01-2910-25", d: "2025-04-01" },
      M: { w: [90, 105], kg: 4.46, en: "C", ar: 6.5, a: 24.39, sp: 12.5, tr: -3958, no: "GS-01-2911-25", d: "2025-04-01" },
      L: { w: [100, 115], kg: 4.7, en: "C", ar: 6.5, a: 26.1, sp: 12.87, tr: -3140, no: "GS-01-2912-25", d: "2025-04-01" },
      XL: { w: [110, 130], kg: 4.9, en: "C", ar: 6.5, a: 27.9, sp: 13.32, tr: -3957, no: "GS-01-2913-25", d: "2025-03-24" },
    },
  },
  "gin.leopard": {
    url: "https://www.gingliders.com/en/paragliders/high-performance/leopard/",
    read: "2026-12-29",
    cells: 86,
    sizes: {
      XS: { w: [70, 88], kg: 4.85, en: "D", ar: 6.86, a: 20.5, sp: 12.08, tr: -3301, no: "GS-01-2437-19", d: "2019-06-27" },
      S: { w: [85, 102], kg: 5.3, en: "D", ar: 6.9, a: 22.32, sp: 12.65, tr: -3291, no: "GS-01-2438-19", d: "2019-05-10" },
      M: { w: [95, 112], kg: 5.65, en: "D", ar: 6.93, a: 24.22, sp: 13.18, tr: -3292, no: "GS-01-2439-19", d: "2019-05-10" },
      L: { w: [105, 127], kg: 5.95, en: "D", ar: 6.93, a: 26.7, sp: 13.84, tr: -3293, no: "GS-01-2440-19", d: "2019-06-27" },
    },
  },
  "gin.oasis": {
    sizes: {
      M: { tr: 3408, no: "GS-01-0940-01", d: "2001-12-11" },
      S: { tr: 3411, no: "GS-01-0941-01", d: "2001-12-11" },
      L: { tr: 3412, no: "GS-01-0939-01", d: "2001-12-11" },
      XS: { tr: 3425, no: "GS-01-0942-01", d: "2001-12-11" },
      XL: { tr: 3792, no: "GS-01-1158-03", d: "2003-08-05" },
    },
  },
  "gin.osprey": {
    sizes: {
      "34": { tr: -2991, no: "GS-01-2263-17", d: "2017-05-10" },
    },
  },
  "gin.pegasus": {
    sizes: {
      "22": { tr: -2815, no: "GS-01-2169-15", d: "2015-06-16" },
      "24": { tr: -2793, no: "GS-01-2159-15", d: "2015-06-16" },
      "26": { tr: -2794, no: "GS-01-2158-15", d: "2015-06-16" },
      "28": { tr: -2795, no: "GS-01-2157-15", d: "2015-06-16" },
      "30": { tr: -2796, no: "GS-01-2156-15", d: "2015-06-16" },
      "34": { tr: -3085, no: "GS-01-2313-17", d: "2017-08-04" },
    },
  },
  "gin.pegasus-2": {
    sizes: {
      "24": { tr: -3176, no: "GS-01-2358-18", d: "2018-04-19" },
      "26": { tr: -3177, no: "GS-01-2359-18", d: "2018-04-19" },
      "28": { tr: -3178, no: "GS-01-2360-18", d: "2018-04-19" },
      "30": { tr: -3179, no: "GS-01-2361-18", d: "2018-04-19" },
    },
  },
  "gin.pegasus-3": {
    sizes: {
      "24": { tr: -3541, no: "GS-01-2606-21", d: "2021-03-02" },
      "26": { tr: -3542, no: "GS-01-2607-21", d: "2021-03-02" },
      "28": { tr: -3543, no: "GS-01-2608-21", d: "2021-03-02" },
      "30": { tr: -3534, no: "GS-01-2609-21", d: "2021-03-02" },
    },
  },
  "gin.puma": {
    url: "https://www.gingliders.com/en/paragliders/high-performance/puma/",
    read: "2026-12-29",
    cells: 86,
    sizes: {
      XS: { w: [70, 88], kg: 3.83, en: "D", ar: 6.86, a: 20.5, sp: 12.08, tr: -3208, no: "GS-01-2436-19", d: "2019-03-04" },
      S: { w: [85, 102], kg: 4.13, en: "D", ar: 6.9, a: 22.32, sp: 12.63, tr: -3476, no: "GS-01-2563-20", d: "2020-06-30" },
    },
  },
  "gin.rebel": {
    sizes: {
      XL: { tr: -897, no: "GS-01-1796-08", d: "2008-08-13" },
      L: { tr: -896, no: "GS-01-1701-07", d: "2007-08-07" },
      S: { tr: -895, no: "GS-01-1699-07", d: "2007-08-07" },
      M: { tr: -874, no: "GS-01-1700-07", d: "2007-08-07" },
    },
  },
  "gin.rebel-race": {
    sizes: {
      S: { tr: -1095, no: "GS-01-1810-08", d: "2008-10-18" },
      M: { tr: -1093, no: "GS-01-1809-08", d: "2008-10-18" },
      L: { tr: -1075, no: "GS-01-1808-08", d: "2008-10-18" },
    },
  },
  "gin.safari": {
    sizes: {
      "40": { lab: "Air Turquoise", no: "GS_0396.2010", d: "2011-04-01" },
      "42": { lab: "Air Turquoise", no: "GS_0375.2010", d: "2011-04-01" },
    },
  },
  "gin.sprint": {
    sizes: {
      XXS: { lab: "Air Turquoise", no: "GS_0263.2009", d: "2009-08-05" },
      XS: { lab: "Air Turquoise", no: "GS_0262.2009", d: "2009-07-29" },
      S: { lab: "Air Turquoise", no: "GS_0242.2009", d: "2009-06-08" },
      M: { lab: "Air Turquoise", no: "GS_0241.2009", d: "2009-06-08" },
      L: { lab: "Air Turquoise", no: "GS_0243.2009", d: "2009-06-08" },
    },
  },
  "gin.sprint-3": {
    sizes: {
      XL: { tr: -2929, no: "GS-01-2236-16", d: "2016-08-12" },
      XXS: { tr: -2928, no: "GS-01-2232-16", d: "2016-08-02" },
      XS: { tr: -2927, no: "GS-01-2233-16", d: "2016-08-02" },
      S: { tr: -2926, no: "GS-01-2234-16", d: "2016-06-09" },
      L: { tr: -2925, no: "GS-01-2235-16", d: "2016-06-09" },
      M: { tr: -2856, no: "GS-01-2224-16", d: "2016-06-09", ev: -2856 },
    },
  },
  "gin.sprint-evo": {
    sizes: {
      XXS: { lab: "Air Turquoise", no: "GS_0427.2011", d: "2011-10-03" },
      XS: { lab: "Air Turquoise", no: "GS_0426.2011", d: "2011-07-24" },
      L: { lab: "Air Turquoise", no: "GS_0425.2011", d: "2011-03-23" },
      M: { lab: "Air Turquoise", no: "GS_0424.2011", d: "2011-03-23", ev: -1869 },
      S: { lab: "Air Turquoise", no: "GS_0423.2011", d: "2011-03-23" },
    },
  },
  "gin.sprint-xalps": {
    sizes: {
      L: { lab: "Air Turquoise", no: "GS_0285.2009", d: "2010-02-04" },
      M: { lab: "Air Turquoise", no: "GS_0284.2009", d: "2010-02-04" },
      S: { lab: "Air Turquoise", no: "GS_0283.2009", d: "2010-02-04" },
      XS: { lab: "Air Turquoise", no: "GS_0282.2009", d: "2010-02-04" },
      XXS: { lab: "Air Turquoise", no: "GS_0281.2009", d: "2010-02-04" },
    },
  },
  "gin.tribe": {
    sizes: {
      L: { lab: "Air Turquoise", no: "GS_0324.2010", d: "2010-06-28" },
      ML: { lab: "Air Turquoise", no: "GS_0320.2010", d: "2010-06-28" },
      M: { lab: "Air Turquoise", no: "GS_0318.2010", d: "2010-06-28" },
      S: { lab: "Air Turquoise", no: "GS_0319.2010", d: "2010-06-28" },
      XS: { lab: "Air Turquoise", no: "GS_0323.2010", d: "2010-06-28" },
    },
  },
  "gin.vantage-2": {
    sizes: {
      "21": { tr: -3048, no: "GS-01-2295-17", d: "2017-05-31" },
      "23": { tr: -3049, no: "GS-01-2296-17", d: "2017-05-31" },
      "25": { tr: -3050, no: "GS-01-2297-17", d: "2017-05-31" },
      "27": { tr: -3051, no: "GS-01-2298-17", d: "2017-05-31" },
      "29": { tr: -3052, no: "GS-01-2299-17", d: "2017-05-31" },
    },
  },
  "gin.vantage-3": {
    sizes: {
      "22": { tr: -3464, no: "GS-01-2558-20", d: "2020-05-20" },
      "24": { tr: -3463, no: "GS-01-2559-20", d: "2020-05-20" },
      "26": { tr: -3462, no: "GS-01-2560-20", d: "2020-05-20" },
      "28": { tr: -3461, no: "GS-01-2561-20", d: "2020-05-20" },
    },
  },
  "gin.yeti": {
    sizes: {
      L: { tr: -140, no: "GS-01-1231-04", d: "2004-05-05" },
      M: { tr: -105, no: "GS-01-1230-04", d: "2004-05-05" },
      S: { tr: -70, no: "GS-01-1229-04", d: "2004-05-05" },
      XS: { tr: -106, no: "GS-01-1185-04", d: "2004-01-13" },
    },
  },
  "gin.yeti-4": {
    sizes: {
      "20": { tr: -2895, no: "GS-01-2222-16", d: "2016-04-13" },
      "22": { tr: -2870, no: "GS-01-2195-15", d: "2016-01-14" },
      "24": { tr: -2867, no: "GS-01-2194-15", d: "2016-01-14" },
      "26": { tr: -2866, no: "GS-01-2193-15", d: "2016-01-14" },
      "28": { tr: -2810, no: "GS-01-2192-15", d: "2016-01-14" },
      "30": { tr: -2809, no: "GS-01-2191-15", d: "2016-01-14" },
    },
  },
  "gin.yeti-5": {
    sizes: {
      "21": { tr: -3455, no: "GS-01-2554-20", d: "2020-07-08" },
      "23": { tr: -3456, no: "GS-01-2555-20", d: "2020-07-08" },
      "25": { tr: -3454, no: "GS-01-2556-20", d: "2020-07-08" },
      "27": { tr: -3457, no: "GS-01-2557-20", d: "2020-07-08" },
    },
  },
  "gin.yeti-6": {
    url: "https://www.gingliders.com/en/paragliders/beginner-and-intermediate/yeti-6/",
    read: "2026-12-29",
    cells: 36,
    sizes: {
      "21": { w: [50, 75], kg: 2.42, en: "A", ar: 4.77, a: 20.8, sp: 9.96, tr: -3919, no: "GS-01-2889-24", d: "2024-03-26" },
      "23": { w: [65, 90], kg: 2.63, en: "A", ar: 4.77, a: 22.8, sp: 10.43, tr: -3920, no: "GS-01-2890-24", d: "2024-03-26" },
      "25": { w: [75, 100], kg: 2.76, en: "A", ar: 4.77, a: 24.8, sp: 10.88, tr: -3918, no: "GS-01-2891-24", d: "2024-03-26" },
      "27": { w: [85, 110], kg: 2.99, en: "A", ar: 4.77, a: 26.8, sp: 11.31, tr: -3921, no: "GS-01-2892-24", d: "2024-03-26" },
    },
  },
  "gin.yeti-tandem-3": {
    url: "https://www.gingliders.com/en/paragliders/tandem/yeti-tandem-3/",
    read: "2026-12-29",
    cells: 49,
    sizes: {
      "37": { w: [90, 190], kg: 4.8, en: "A", ar: 5.35, a: 37, sp: 14.07, tr: -3294, no: "GS-01-2435-19", d: "2019-07-04" },
      "41": { w: [120, 208], kg: 5.4, en: "B", ar: 5.35, a: 40.95, sp: 14.8, tr: -3483, no: "GS-01-2577-20", d: "2020-07-29" },
    },
  },
  "gin.zoom": {
    sizes: {
      XS: { tr: -148, no: "GS-01-1223-04", d: "2004-04-01" },
      S: { tr: -147, no: "GS-01-1220-04", d: "2004-04-01" },
      L: { tr: -143, no: "GS-01-1222-04", d: "2004-04-01" },
      M: { tr: -142, no: "GS-01-1221-04", d: "2004-04-01" },
    },
  },
  "gin.zulu": {
    sizes: {
      XS: { tr: -464, no: "GS-01-1410-05", d: "2005-08-16" },
      S: { tr: -463, no: "GS-01-1411-05", d: "2005-08-16" },
      L: { tr: -423, no: "GS-01-1412-05", d: "2005-08-16" },
      M: { tr: -411, no: "GS-01-1384-05", d: "2005-06-29" },
    },
  },
  "gradient.aspen": {
    sizes: {
      "24": { tr: 3810, no: "GS-01-1094-03", d: "2003-03-12" },
      "26": { tr: 3726, no: "GS-01-1070-03", d: "2003-01-16" },
      "28": { tr: 3725, no: "GS-01-1071-03", d: "2003-01-16" },
      "30": { tr: -12, no: "GS-01-1154-03", d: "2003-07-29" },
    },
  },
  "gradient.aspen-2": {
    sizes: {
      "22": { tr: -556, no: "GS-01-1544-06", d: "2006-07-13" },
      "24": { tr: -553, no: "GS-01-1480-06", d: "2006-02-23" },
      "26": { tr: -554, no: "GS-01-1481-06", d: "2006-02-23" },
      "28": { tr: -504, no: "GS-01-1482-06", d: "2006-02-23" },
      "30": { tr: -535, no: "GS-01-1483-06", d: "2006-02-23" },
    },
  },
  "gradient.aspen-3": {
    sizes: {
      "22": { lab: "Air Turquoise", no: "GS_0265.2009", d: "2009-09-16" },
      "24": { lab: "Air Turquoise", no: "GS_0221.2009", d: "2009-06-07" },
      "26": { lab: "Air Turquoise", no: "GS_0222.2009", d: "2009-06-07" },
      "28": { lab: "Air Turquoise", no: "GS_0201.2008", d: "2009-06-07" },
      "30": { lab: "Air Turquoise", no: "GS_0223.2009", d: "2009-06-07" },
    },
  },
  "gradient.aspen-4": {
    sizes: {
      "22": { lab: "Air Turquoise", no: "GS_0567.2012", d: "2012-05-31" },
      "24": { lab: "Air Turquoise", no: "GS_0506.2011", d: "2012-01-31" },
      "26": { lab: "Air Turquoise", no: "GS_0505.2011", d: "2011-12-30" },
      "28": { lab: "Air Turquoise", no: "GS_0488.2011", d: "2011-12-30" },
      "30": { lab: "Air Turquoise", no: "GS_0578.2012", d: "2012-05-30" },
    },
  },
  "gradient.avax-xc-2": {
    sizes: {
      "24": { tr: -1038, no: "GS-01-1770-08", d: "2008-05-01" },
      "26": { tr: -1039, no: "GS-01-1771-08", d: "2008-05-01" },
      "28": { tr: -1040, no: "GS-01-1804-08", d: "2008-09-18" },
    },
  },
  "gradient.bi-golden": {
    sizes: {
      "42": { tr: -101, no: "GS-01-1262-04", d: "2004-07-08" },
    },
  },
  "gradient.bi-golden-3": {
    sizes: {
      "39": { lab: "Air Turquoise", no: "GS_0849.2013", d: "2014-01-13" },
      "42": { lab: "Air Turquoise", no: "GS_0791.2013", d: "2014-01-13" },
    },
  },
  "gradient.bright": {
    sizes: {
      "24": { tr: 3558, no: "GS-01-1000-02", d: "2002-04-25" },
      "26": { tr: 3495, no: "GS-01-0971-02", d: "2002-03-20" },
      "28": { tr: 3430, no: "GS-01-0972-02", d: "2002-03-20" },
      "30": { tr: 3496, no: "GS-01-0973-02", d: "2002-03-20" },
    },
  },
  "gradient.bright-3": {
    sizes: {
      "24": { tr: -558, no: "GS-01-1543-06", d: "2006-07-13" },
      "26": { tr: -555, no: "GS-01-1484-06", d: "2006-02-23" },
      "28": { tr: -503, no: "GS-01-1485-06", d: "2006-02-23" },
      "30": { tr: -557, no: "GS-01-1486-06", d: "2006-02-23" },
    },
  },
  "gradient.bright-4": {
    sizes: {
      "22": { tr: -1679, no: "GS-01-1948-11", d: "2011-05-24" },
      "24": { tr: -1680, no: "GS-01-1917-11", d: "2011-01-04" },
      "26": { tr: -1681, no: "GS-01-1916-11", d: "2011-01-04", ev: -1681 },
      "28": { tr: -1682, no: "GS-01-1915-11", d: "2011-01-04" },
      "30": { tr: -1683, no: "GS-01-1914-11", d: "2011-01-04" },
    },
  },
  "gradient.bright-5": {
    sizes: {
      "24": { tr: -2587, no: "GS-01-2070-13", d: "2013-12-23" },
      "26": { tr: -2588, no: "GS-01-2071-13", d: "2013-12-23", ev: -2588 },
      "28": { tr: -2589, no: "GS-01-2072-13", d: "2013-12-23" },
      "30": { tr: -2590, no: "GS-01-2073-13", d: "2013-12-23" },
    },
  },
  "gradient.delite": {
    sizes: {
      "22": { tr: -453, no: "GS-01-1396-05", d: "2005-07-18" },
      "24": { tr: -452, no: "GS-01-1397-05", d: "2005-07-18" },
      "26": { tr: -451, no: "GS-01-1398-05", d: "2005-07-18" },
      "28": { tr: -450, no: "GS-01-1399-05", d: "2005-07-18" },
      "30": { tr: -428, no: "GS-01-1400-05", d: "2005-07-18" },
    },
  },
  "gradient.golden": {
    sizes: {
      "22": { tr: -132, no: "GS-01-1232-04", d: "2004-05-07" },
      "24": { tr: -44, no: "GS-01-1169-03", d: "2003-09-04" },
      "26": { tr: -43, no: "GS-01-1163-03", d: "2003-08-07" },
      "28": { tr: -19, no: "GS-01-1155-03", d: "2003-07-29" },
      "30": { tr: -37, no: "GS-01-1164-03", d: "2003-08-07" },
    },
  },
  "gradient.golden-2": {
    sizes: {
      "22": { tr: -722, no: "GS-01-1608-07", d: "2007-02-07" },
      "24": { tr: -721, no: "GS-01-1607-07", d: "2007-02-07" },
      "26": { tr: -720, no: "GS-01-1578-06", d: "2006-12-21" },
      "28": { tr: -711, no: "GS-01-1579-06", d: "2006-12-21" },
      "30": { tr: -719, no: "GS-01-1580-06", d: "2006-12-21" },
    },
  },
  "gradient.golden-3": {
    sizes: {
      "22": { lab: "Air Turquoise", no: "GS_0322.2010", d: "2010-05-10" },
      "24": { lab: "Air Turquoise", no: "GS_0301.2010", d: "2010-03-12" },
      "26": { lab: "Air Turquoise", no: "GS_0302.2010", d: "2010-02-04", ev: -1533 },
      "28": { lab: "Air Turquoise", no: "GS_0289.2009", d: "2010-02-04" },
      "30": { lab: "Air Turquoise", no: "GS_0303.2010", d: "2010-02-04" },
    },
  },
  "gradient.golden-4": {
    sizes: {
      "22": { lab: "Air Turquoise", no: "GS_0746.2013", d: "2013-08-15" },
      "24": { lab: "Air Turquoise", no: "GS_0747.2013", d: "2013-07-24" },
      "26": { lab: "Air Turquoise", no: "GS_0719.2013", d: "2013-06-13", ev: -2455 },
      "28": { lab: "Air Turquoise", no: "GS_0701.2013", d: "2013-06-13" },
      "30": { lab: "Air Turquoise", no: "GS_0720.2013", d: "2013-06-13" },
    },
  },
  "gradient.golden-5": {
    sizes: {
      "22": { tr: -3092, no: "GS-01-2380-18", d: "2018-06-29" },
      "24": { tr: -3091, no: "GS-01-2364-18", d: "2018-04-25" },
      "26": { tr: -3090, no: "GS-01-2336-17", d: "2017-12-13", ev: -3090 },
      "28": { tr: -3083, no: "GS-01-2335-17", d: "2017-12-13" },
      "30": { tr: -3082, no: "GS-01-2365-18", d: "2018-04-26" },
    },
  },
  "gradient.montana": {
    sizes: {
      "24": { tr: -1068, no: "GS-01-1789-08", d: "2008-08-25" },
      "26": { tr: -1069, no: "GS-01-1790-08", d: "2008-08-25" },
      "28": { tr: -1070, no: "GS-01-1791-08", d: "2008-08-25" },
    },
  },
  "gradient.nevada": {
    sizes: {
      "22": { tr: -2235, no: "GS-01-2008-13", d: "2013-01-23" },
      "24": { tr: -302, no: "GS-01-2005-12", d: "2012-10-02" },
      "26": { tr: -304, no: "GS-01-2004-12", d: "2012-09-12" },
      "28": { tr: -303, no: "GS-01-2001-12", d: "2012-07-11", ev: -303 },
      "30": { tr: -2232, no: "GS-01-2006-12", d: "2012-10-02" },
    },
  },
  "independence.pioneer-3": {
    url: "https://www.independence.aero/en/paragliders/previous-models/pioneer3/",
    read: "2026-12-31",
    sizes: {
      XXS: { w: [50, 70], kg: 3.7, ar: 4.69 },
      XS: { w: [60, 85], kg: 3.9, ar: 4.69 },
      S: { w: [75, 95], kg: 4.4, ar: 4.69 },
      M: { w: [85, 110], kg: 4.8, ar: 4.69 },
      L: { w: [105, 130], kg: 5.25, ar: 4.69 },
    },
  },
  "mac-para.eden": {
    sizes: {
      "27": { tr: 2795, no: "GS-01-0684-99", d: "1999-07-09" },
    },
  },
  "mac-para.eden-4": {
    sizes: {
      "23": { lab: "EAPR", no: "GS-7195/09", d: "2009-07-09" },
      "25": { lab: "EAPR", no: "GS-7162/09", d: "2009-03-20" },
      "28": { lab: "EAPR", no: "GS-7161/09", d: "2009-03-25" },
      "30": { lab: "EAPR", no: "GS-7181/09", d: "2009-03-25" },
      "33": { lab: "EAPR", no: "GS-7196/09", d: "2009-06-15" },
    },
  },
  "mac-para.eden-5": {
    sizes: {
      "28": { lab: "EAPR", no: "GS-7619/12", d: "2012-08-03", ev: -2678 },
    },
  },
  "mac-para.eden-6": {
    sizes: {
      "22": { tr: -2907, no: "GS-01-2240-16", d: "2016-04-28" },
      "24": { tr: -2884, no: "GS-01-2213-16", d: "2016-02-03" },
      "26": { tr: -2885, no: "GS-01-2211-16", d: "2016-02-02" },
      "28": { tr: -2851, no: "GS-01-2212-16", d: "2016-02-03" },
      "30": { tr: -2863, no: "GS-01-2214-16", d: "2016-02-03" },
      "33": { tr: -2918, no: "GS-01-2252-16", d: "2016-10-13" },
    },
  },
  "mac-para.eden-7": {
    sizes: {
      "22": { tr: -3323, no: "GS-01-2484-19", d: "2020-03-06" },
      "24": { tr: -3322, no: "GS-01-2479-19", d: "2019-06-13" },
      "26": { tr: -3321, no: "GS-01-2480-19", d: "2019-06-13" },
      "28": { tr: -3320, no: "GS-01-2481-19", d: "2019-06-19" },
      "30": { tr: -3319, no: "GS-01-2482-19", d: "2019-06-14" },
      "33": { tr: -3318, no: "GS-01-2483-19", d: "2019-06-13" },
    },
  },
  "mac-para.elan-2": {
    sizes: {
      "22": { tr: -3054, no: "GS-01-2291-17", d: "2017-05-26" },
      "24": { tr: -3053, no: "GS-01-2290-17", d: "2017-05-24" },
      "26": { tr: -3016, no: "GS-01-2287-17", d: "2017-05-24" },
      "28": { tr: -3036, no: "GS-01-2288-17", d: "2017-05-24" },
      "30": { tr: -3037, no: "GS-01-2289-17", d: "2017-05-24" },
      "33": { tr: -3035, no: "GS-01-2314-17", d: "2017-08-11" },
    },
  },
  "mac-para.elan-3": {
    sizes: {
      "22": { tr: -3579, no: "GS-01-2650-21", d: "2021-07-01" },
      "24": { tr: -3578, no: "GS-01-2649-21", d: "2021-07-01" },
      "26": { tr: -3577, no: "GS-01-2648-21", d: "2021-07-01" },
      "28": { tr: -3580, no: "GS-01-2647-21", d: "2021-07-01" },
      "30": { tr: -3581, no: "GS-01-2651-21", d: "2021-07-01" },
      "33": { tr: -3584, no: "GS-01-2654-21", d: "2021-08-17" },
    },
  },
  "mac-para.envy": {
    sizes: {
      "23": { tr: -687, no: "GS-01-1557-06", d: "2006-09-26" },
      "25": { tr: -632, no: "GS-01-1558-06", d: "2006-09-26" },
      "27": { tr: -633, no: "GS-01-1559-06", d: "2006-09-26" },
      "30": { tr: -671, no: "GS-01-1560-06", d: "2006-09-26" },
    },
  },
  "mac-para.intox": {
    sizes: {
      "25": { tr: 3847, no: "GS-01-1121-03", d: "2003-04-22" },
      "28": { tr: 3801, no: "GS-01-1122-03", d: "2003-04-22" },
      "30": { tr: 3852, no: "GS-01-1123-03", d: "2003-04-22" },
    },
  },
  "mac-para.magus-xc": {
    sizes: {
      "21": { tr: -996, no: "GS-01-1752-08", d: "2008-03-14" },
      "24": { tr: -878, no: "GS-01-1708-07", d: "2007-09-28" },
      "26": { tr: -879, no: "GS-01-1709-07", d: "2007-09-28" },
      "29": { tr: -943, no: "GS-01-1710-07", d: "2007-09-28" },
    },
  },
  "mac-para.marvel": {
    sizes: {
      "25": { lab: "EAPR", no: "GS-7450/11", d: "2011-09-10" },
      "27": { lab: "EAPR", no: "GS-7451/11", d: "2011-09-10" },
    },
  },
  "mac-para.muse": {
    sizes: {
      "23": { tr: -57, no: "GS-01-1179-03", d: "2003-11-14" },
      "25": { tr: 3648, no: "GS-01-1048-02", d: "2002-08-26" },
      "28": { tr: 3553, no: "GS-01-1013-02", d: "2002-05-28" },
      "30": { tr: 3590, no: "GS-01-1014-02", d: "2002-05-28" },
    },
  },
  "mac-para.muse-3": {
    sizes: {
      "26": { lab: "EAPR", no: "GS-7380/11", d: "2011-06-07" },
      "28": { lab: "EAPR", no: "GS-7406/11", d: "2011-06-07" },
    },
  },
  "mac-para.muse-4": {
    sizes: {
      "22": { tr: -2868, no: "GS-01-2225-16", d: "2016-03-16" },
      "24": { tr: -2739, no: "GS-01-2135-15", d: "2015-02-09" },
      "26": { tr: -2738, no: "GS-01-2134-15", d: "2015-02-09" },
      "28": { tr: -2701, no: "GS-01-2137-15", d: "2015-02-10", ev: -2701 },
      "30": { tr: -2735, no: "GS-01-2136-15", d: "2015-02-10" },
    },
  },
  "mac-para.muse-5": {
    sizes: {
      "22": { tr: -3573, no: "GS-01-2641-21", d: "2021-05-18" },
      "25": { tr: -3515, no: "GS-01-2640-21", d: "2021-03-25" },
      "27": { tr: -3491, no: "GS-01-2639-21", d: "2021-03-25" },
      "29": { tr: -3492, no: "GS-01-2638-21", d: "2021-03-25" },
      "31": { tr: -3526, no: "GS-01-2637-21", d: "2021-03-26" },
      "34": { tr: -3524, no: "GS-01-2636-21", d: "2021-03-25" },
    },
  },
  "mac-para.pasha-2": {
    sizes: {
      "42": { tr: 3893, no: "GS-01-1120-03", d: "2003-04-22" },
    },
  },
  "mac-para.pasha-6": {
    sizes: {
      "39": { tr: -2961, no: "GS-01-2300-17", d: "2017-06-21" },
      "42": { tr: -2958, no: "GS-01-2265-16", d: "2016-12-02" },
    },
  },
  "mac-para.velvia": {
    sizes: {
      "24": { tr: -670, no: "GS-01-1561-06", d: "2006-09-26" },
      "28": { tr: -631, no: "GS-01-1562-06", d: "2006-09-26" },
    },
  },
  "niviuk.artik": {
    sizes: {
      L: { tr: -576, no: "GS-01-1533-06", d: "2006-07-03" },
      XS: { tr: -627, no: "GS-01-1532-06", d: "2006-07-02" },
      M: { tr: -575, no: "GS-01-1500-06", d: "2006-03-30" },
      S: { tr: -561, no: "GS-01-1499-06", d: "2006-03-30" },
    },
  },
  "niviuk.artik-2": {
    sizes: {
      "23": { lab: "Air Turquoise", no: "GS_0229.2009", d: "2009-06-07" },
      "25": { lab: "Air Turquoise", no: "GS_0206.2009", d: "2009-06-07" },
      "27": { lab: "Air Turquoise", no: "GS_0205.2009", d: "2009-06-07" },
      "29": { lab: "Air Turquoise", no: "GS_0230.2009", d: "2009-06-07" },
    },
  },
  "niviuk.artik-3": {
    sizes: {
      "21": { lab: "Air Turquoise", no: "GS_0614.2012", d: "2012-09-04" },
      "23": { lab: "Air Turquoise", no: "GS_0508.2011", d: "2012-02-15" },
      "25": { lab: "Air Turquoise", no: "GS_0463.2011", d: "2011-10-12" },
      "27": { lab: "Air Turquoise", no: "GS_0464.2011", d: "2011-10-12" },
      "29": { lab: "Air Turquoise", no: "GS_0514.2011", d: "2012-02-15" },
    },
  },
  "niviuk.hook": {
    sizes: {
      XS: { tr: -492, no: "GS-01-1436-05", d: "2005-10-26" },
      L: { tr: -477, no: "GS-01-1439-05", d: "2005-10-26" },
      M: { tr: -476, no: "GS-01-1438-05", d: "2005-10-26" },
      S: { tr: -449, no: "GS-01-1437-05", d: "2005-10-26" },
    },
  },
  "niviuk.hook-2": {
    sizes: {
      "21": { lab: "Air Turquoise", no: "GS_0327.2010", d: "2010-08-17" },
      "23": { lab: "Air Turquoise", no: "GS_0311.2010", d: "2010-04-07" },
      "25": { lab: "Air Turquoise", no: "GS_0304.2010", d: "2010-02-05" },
      "27": { lab: "Air Turquoise", no: "GS_0305.2010", d: "2010-02-05", ev: -1537 },
      "29": { lab: "Air Turquoise", no: "GS_0312.2010", d: "2010-04-07" },
    },
  },
  "niviuk.hook-3": {
    sizes: {
      "21": { lab: "Air Turquoise", no: "GS_0721.2013", d: "2013-06-11" },
      "23": { lab: "Air Turquoise", no: "GS_0668.2013", d: "2013-02-06" },
      "25": { lab: "Air Turquoise", no: "GS_0630.2012", d: "2013-01-09", ev: -2322 },
      "27": { lab: "Air Turquoise", no: "GS_0669.2013", d: "2013-02-21" },
      "29": { lab: "Air Turquoise", no: "GS_0698.2013", d: "2013-05-17" },
    },
  },
  "niviuk.icepeak-6": {
    sizes: {
      "21": { lab: "Air Turquoise", no: "GS_0588.2012", d: "2012-06-19" },
      "23": { lab: "Air Turquoise", no: "GS_0550.2012", d: "2012-04-09" },
      "24": { lab: "Air Turquoise", no: "GS_0510.2011", d: "2012-01-17" },
      "26": { lab: "Air Turquoise", no: "GS_0551.2012", d: "2012-05-31" },
    },
  },
  "niviuk.icepeak-7": {
    sizes: {
      "21": { lab: "Air Turquoise", no: "GS_0771.2013", d: "2013-12-23" },
      "23": { lab: "Air Turquoise", no: "GS_0772.2013", d: "2013-12-23" },
      "24": { lab: "Air Turquoise", no: "GS_0773.2013", d: "2013-12-23" },
      "26": { lab: "Air Turquoise", no: "GS_0774.2013", d: "2013-12-23" },
    },
  },
  "niviuk.ikuma-3": {
    url: "https://niviuk.com/en/ikuma-3",
    read: "2026-12-29",
    cells: 62,
    sizes: {
      "20": { w: [55, 75], kg: 3.85, en: "B" },
      "22": { w: [65, 85], kg: 4.2, en: "B" },
      "24": { w: [75, 95], kg: 4.5, en: "B" },
      "26": { w: [85, 105], kg: 4.7, en: "B" },
      "28": { w: [95, 115], kg: 5, en: "B" },
      "30": { w: [105, 130], kg: 5.3, en: "B" },
    },
  },
  "niviuk.klimber-3-p": {
    url: "https://niviuk.com/en/klimber-3-p",
    read: "2026-12-29",
    cells: 64,
    sizes: {
      "20": { w: [60, 78], kg: 2.85, en: "D" },
      "21": { w: [73, 93], kg: 2.95, en: "D" },
      "23": { w: [85, 105], kg: 3.1, en: "D" },
    },
  },
  "niviuk.kougar": {
    sizes: {
      "23": { lab: "Air Turquoise", no: "GS_0441.2011", d: "2011-10-10" },
      "25": { lab: "Air Turquoise", no: "GS_0455.2011", d: "2011-10-10" },
      "28": { lab: "Air Turquoise", no: "GS_0462.2011", d: "2011-10-10" },
    },
  },
  "niviuk.koyot": {
    sizes: {
      XS: { lab: "Air Turquoise", no: "GS_0371.2010", d: "2010-09-28" },
    },
  },
  "niviuk.koyot-2": {
    sizes: {
      "22": { lab: "Air Turquoise", no: "GS_0522.2012", d: "2012-03-06" },
      "24": { lab: "Air Turquoise", no: "GS_0523.2012", d: "2012-05-23" },
      "26": { lab: "Air Turquoise", no: "GS_0524.2012", d: "2012-03-06" },
      "28": { lab: "Air Turquoise", no: "GS_0525.2012", d: "2012-03-06", ev: -2089 },
      "31": { lab: "Air Turquoise", no: "GS_0526.2012", d: "2012-03-03" },
    },
  },
  "niviuk.koyot-6": {
    url: "https://niviuk.com/en/koyot-6",
    read: "2026-12-29",
    cells: 38,
    sizes: {
      "20": { w: [50, 70], kg: 4.08, en: "A" },
      "22": { w: [55, 80], kg: 4.48, en: "A" },
      "24": { w: [65, 90], kg: 4.78, en: "A" },
      "26": { w: [80, 105], kg: 5.14, en: "A" },
      "28": { w: [95, 119], kg: 5.42, en: "A" },
      "30": { w: [110, 135], kg: 5.63, en: "A" },
    },
  },
  "niviuk.link": {
    sizes: {
      "23": { lab: "Air Turquoise", no: "GS_0489.2011", d: "2012-01-03" },
      "25": { lab: "Air Turquoise", no: "GS_0451.2011", d: "2012-01-03" },
      "27": { lab: "Air Turquoise", no: "GS_0490.2011", d: "2012-01-03" },
      "29": { lab: "Air Turquoise", no: "GS_0491.2011", d: "2012-01-03" },
    },
  },
  "niviuk.peak": {
    sizes: {
      "23": { lab: "EAPR", no: "GS-7026/08", d: "2008-07-02" },
      "25": { lab: "EAPR", no: "GS-7001/08", d: "2008-06-17" },
      "27": { lab: "EAPR", no: "GS-7027/08", d: "2008-07-02" },
      "29": { lab: "EAPR", no: "GS-7028/08", d: "2008-07-02" },
    },
  },
  "niviuk.peak-3": {
    sizes: {
      "21": { lab: "Air Turquoise", no: "GS_0710.2013", d: "2013-05-17" },
      "23": { lab: "Air Turquoise", no: "GS_0682.2013", d: "2013-03-28" },
      "25": { lab: "Air Turquoise", no: "GS_0690.2013", d: "2013-03-28" },
      "27": { lab: "Air Turquoise", no: "GS_0734.2013", d: "2013-06-11" },
    },
  },
  "niviuk.takoo": {
    sizes: {
      "42": { tr: -1035, no: "GS-01-1821-09", d: "2009-01-22" },
    },
  },
  "niviuk.takoo-3": {
    sizes: {
      "42": { lab: "Air Turquoise", no: "GS_0769.2013", d: "2013-11-19" },
    },
  },
  "nova.aonic": {
    url: "https://www.nova.eu/en/gliders/aonic",
    read: "2026-12-29",
    year: 2020,
    cells: 49,
    sizes: {
      XXS: { w: [55, 80], kg: 4.05, en: "A", ar: 5.17, a: 22.32, sp: 10.75, tr: -3376, no: "GS-01-2502-19", d: "2020-03-17" },
      XS: { w: [70, 90], kg: 4.4, en: "A", ar: 5.17, a: 24.64, sp: 11.29, tr: -3375, no: "GS-01-2501-19", d: "2020-03-17" },
      S: { w: [80, 100], kg: 4.75, en: "A", ar: 5.17, a: 26.92, sp: 11.8, tr: -3374, no: "GS-01-2500-19", d: "2020-03-17" },
      M: { w: [90, 110], kg: 5.05, en: "A", ar: 5.17, a: 29.35, sp: 12.32, tr: -3373, no: "GS-01-2499-19", d: "2020-03-17" },
      L: { w: [100, 130], kg: 5.4, en: "A", ar: 5.17, a: 31.95, sp: 12.86, tr: -3371, no: "GS-01-2498-19", d: "2020-03-17" },
    },
  },
  "nova.aonic-2": {
    url: "https://www.nova.eu/en/gliders/aonic-2",
    read: "2026-12-29",
    cells: 51,
    sizes: {
      XXXS: { w: [55, 70], kg: 3.55, en: "A", ar: 5.2, a: 19.99, sp: 10.2 },
      XXS: { w: [60, 80], kg: 3.75, en: "A", ar: 5.2, a: 22.42, sp: 10.8, tr: -4100, no: "GS-01-3019-25", d: "2026-05-13" },
      XS: { w: [70, 90], kg: 3.95, en: "A", ar: 5.2, a: 24.76, sp: 11.35, tr: -4099, no: "GS-01-3018-25", d: "2026-05-13" },
      S: { w: [80, 100], kg: 4.2, en: "A", ar: 5.2, a: 27.01, sp: 11.85, tr: -4098, no: "GS-01-3017-25", d: "2026-05-13" },
      M: { w: [90, 110], kg: 4.45, en: "A", ar: 5.2, a: 29.19, sp: 12.32, tr: -4095, no: "GS-01-3016-25", d: "2026-05-13" },
      L: { w: [100, 125], kg: 4.85, en: "A", ar: 5.2, a: 32.59, sp: 13.02, tr: -4083, no: "GS-01-3015-25", d: "2026-05-13" },
    },
  },
  "nova.aonic-light": {
    url: "https://www.nova.eu/en/gliders/aonic-light",
    read: "2026-12-29",
    year: 2023,
    cells: 49,
    sizes: {
      XXS: { w: [55, 80], kg: 3.4, en: "A", ar: 5.17, a: 22.32, sp: 10.75, tr: -3677, no: "GS-01-2722-22", d: "2025-03-07" },
      XS: { w: [70, 90], kg: 3.7, en: "A", ar: 5.17, a: 24.64, sp: 11.29, tr: -3628, no: "GS-01-2723-22", d: "2025-03-07" },
      S: { w: [80, 100], kg: 3.9, en: "A", ar: 5.17, a: 26.92, sp: 11.8, tr: -3678, no: "GS-01-2721-22", d: "2025-03-07" },
      M: { w: [90, 115], kg: 4.2, en: "A", ar: 5.17, a: 29.35, sp: 12.32, tr: -3687, no: "GS-01-2720-22", d: "2023-09-22" },
    },
  },
  "nova.artax": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/artax",
    read: "2026-12-29",
    year: 2003,
    cells: 53,
    sizes: {
      XS: { w: [60, 85], kg: 6, ltf: "2", ar: 5.17, a: 24.08, sp: 11.16, tr: -56, no: "GS-01-1270-04", d: "2004-08-09" },
      S: { w: [70, 95], kg: 6.5, ltf: "1-2", ar: 5.17, a: 26.36, sp: 11.67, tr: 3850, no: "GS-01-1107-03", d: "2003-04-02" },
      M: { w: [85, 105], kg: 7, ltf: "1-2", ar: 5.17, a: 28.76, sp: 12.19, tr: 3694, no: "GS-01-1074-03", d: "2003-01-29" },
      L: { w: [100, 130], kg: 7.5, ltf: "1-2", ar: 5.17, a: 31.26, sp: 12.72, tr: 3778, no: "GS-01-1103-03", d: "2003-04-01" },
    },
  },
  "nova.bantam": {
    url: "https://www.nova.eu/en/gliders/bantam",
    read: "2026-12-29",
    year: 2019,
    sizes: {
      "10": { kg: 1.5, ar: 4.4 },
      "12": { w: [60, 90], kg: 1.65, en: "D", ar: 4.4 },
      "14": { w: [55, 100], kg: 1.8, en: "D", ar: 4.4 },
    },
  },
  "nova.bantam-2": {
    url: "https://www.nova.eu/en/gliders/bantam-2",
    read: "2026-12-29",
    sizes: {
      "12": { w: [60, 90], kg: 1.6, en: "D", ar: 4.5, tr: -3857, no: "GS-01-2842-23", d: "2023-07-28" },
      "14": { w: [55, 100], kg: 1.8, en: "C", ar: 4.5, tr: -3854, no: "GS-01-2841-23", d: "2023-11-10" },
    },
  },
  "nova.bantam-x": {
    url: "https://www.nova.eu/en/gliders/bantam-x",
    read: "2026-12-29",
    cells: 33,
    sizes: {
      "11": { kg: 1.5, ar: 4.5, a: 13.1, sp: 7.67 },
      "14": { kg: 1.7, ar: 4.5, a: 16, sp: 8.39 },
    },
  },
  "nova.bion": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/bion",
    read: "2026-12-29",
    year: 2011,
    cells: 43,
    sizes: {
      "33": { w: [90, 200], kg: 7.5, en: "B", ar: 5.14, a: 39.1, sp: 14.18, lab: "EAPR", no: "GS-7437/11", d: "2011-07-11" },
      "37": { w: [115, 230], kg: 8.5, en: "B", ar: 5.14, a: 44, sp: 15.05, lab: "EAPR", no: "GS-7385/11", d: "2011-04-13" },
    },
  },
  "nova.bion-2": {
    url: "https://www.nova.eu/en/gliders/bion-2",
    read: "2026-12-29",
    year: 2016,
    cells: 49,
    sizes: {
      M: { w: [90, 200], kg: 7.5, en: "B", ar: 5.39, a: 37, sp: 14.11, tr: -2950, no: "GS-01-2246-16", d: "2016-08-16" },
      L: { w: [120, 225], kg: 7.9, en: "B", ar: 5.39, a: 41.75, sp: 15, tr: -2935, no: "GS-01-2242-16", d: "2016-06-28" },
    },
  },
  "nova.bion-3": {
    url: "https://www.nova.eu/en/gliders/bion-3",
    read: "2026-12-29",
    cells: 51,
    sizes: {
      L: { w: [110, 220], kg: 6.8, en: "B", ar: 5.3, a: 40.68, sp: 14.69, tr: -3915, no: "GS-01-2972-25", d: "2026-04-14" },
    },
  },
  "nova.carbon": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/carbon",
    read: "2026-12-29",
    year: 2000,
    sizes: {
      XS: { w: [60, 80], ltf: "1-2", tr: 3231, no: "GS-01-0949-02", d: "2002-01-30" },
      S: { w: [75, 95], ltf: "1-2", tr: 3156, no: "GS-01-0809-00", d: "2000-12-11" },
      M: { w: [85, 105], ltf: "1-2", tr: 3137, no: "GS-01-0807-00", d: "2000-11-06" },
      L: { w: [95, 125], ltf: "1-2", tr: 3209, no: "GS-01-0849-01", d: "2001-04-04" },
    },
  },
  "nova.codex": {
    url: "https://www.nova.eu/en/gliders/codex",
    read: "2026-12-29",
    cells: 65,
    sizes: {
      XXS: { w: [60, 85], kg: 4, en: "C", ar: 6.1, a: 20, sp: 11.04, tr: -3994, no: "GS-01-2951-24", d: "2024-07-16" },
      XS: { w: [70, 95], kg: 4.2, en: "C", ar: 6.1, a: 22.09, sp: 11.61, tr: -3858, no: "GS-01-2844-23", d: "2023-12-12" },
      S: { w: [80, 105], kg: 4.4, en: "C", ar: 6.1, a: 23.78, sp: 12.22, tr: -3834, no: "GS-01-2830-23", d: "2023-12-12" },
      M: { w: [90, 115], kg: 4.7, en: "C", ar: 6.1, a: 25.21, sp: 12.59, tr: -3866, no: "GS-01-2845-23", d: "2023-12-13" },
      L: { w: [100, 130], kg: 5, en: "C", ar: 6.1, a: 27.15, sp: 13.07, tr: -3867, no: "GS-01-2931-24", d: "2024-05-15" },
    },
  },
  "nova.doubleskin": {
    url: "https://www.nova.eu/en/gliders/doubleskin",
    read: "2026-12-29",
    year: 2019,
    cells: 33,
    sizes: {
      "17": { w: [55, 75], kg: 2.1, en: "A", ar: 4.4, a: 20, sp: 9.4, tr: -3339, no: "GS-01-2476-19", d: "2019-09-26" },
      "20": { w: [75, 105], kg: 2.4, en: "A", ar: 4.4, a: 23, sp: 10.1, tr: -3338, no: "GS-01-2477-19", d: "2019-09-26" },
      "23": { w: [90, 120], kg: 2.8, en: "A", ar: 4.4, a: 27.5, sp: 11.1, tr: -3334, no: "GS-01-2478-19", d: "2019-09-26" },
      "17+": { w: [75, 90], en: "B" },
    },
  },
  "nova.doubleskin-2": {
    url: "https://www.nova.eu/en/gliders/doubleskin-2",
    read: "2026-12-29",
    cells: 35,
    sizes: {
      "16": { w: [55, 80], kg: 2.41, en: "A", ar: 4.9, a: 19.16, sp: 9.7 },
      "19": { w: [65, 100], kg: 2.63, en: "A", ar: 4.9, a: 21.66, sp: 10.31 },
      "21": { w: [75, 110], kg: 2.83, en: "A", ar: 4.9, a: 24.25, sp: 10.91 },
      "23": { w: [85, 120], kg: 3.05, en: "A", ar: 4.9, a: 26.75, sp: 11.46 },
    },
  },
  "nova.factor": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/factor",
    read: "2026-12-29",
    year: 2008,
    sizes: {
      "19": { w: [65, 95], kg: 5, en: "C", ltf: "2", ar: 6, lab: "EAPR", no: "GS-7167/09", d: "2009-02-03" },
      "21": { w: [80, 105], kg: 5.5, en: "C", ltf: "2", ar: 6, lab: "EAPR", no: "GS-7097/08", d: "2008-08-28" },
      "23": { w: [90, 115], kg: 6, en: "C", ltf: "2", ar: 6, lab: "EAPR", no: "GS-7098/08", d: "2008-08-28" },
      "25": { w: [100, 130], kg: 6.5, en: "C", ltf: "2", ar: 6, lab: "EAPR", no: "GS-7099/08", d: "2008-09-30" },
    },
  },
  "nova.factor-2": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/factor-2",
    read: "2026-12-29",
    year: 2011,
    sizes: {
      XS: { w: [65, 90], kg: 5.8, en: "C", ar: 6.03, lab: "EAPR", no: "GS-7436/11", d: "2011-08-20" },
      S: { w: [80, 100], kg: 6.1, en: "C", ar: 6.03, lab: "EAPR", no: "GS-7414/11", d: "2011-06-12" },
      M: { w: [90, 110], kg: 6.4, en: "C", ar: 6.03, lab: "EAPR", no: "GS-7435/11", d: "2011-06-10" },
      L: { w: [100, 130], kg: 6.7, en: "C", ar: 6.03, lab: "EAPR", no: "GS-7463/11", d: "2011-08-29" },
    },
  },
  "nova.flux": {
    url: "https://www.nova.eu/en/gliders/flux",
    read: "2026-12-29",
    cells: 73,
    sizes: {
      XXS: { w: [50, 70], kg: 2.9, en: "B", ar: 5.75, a: 17.6, sp: 10.06 },
      XS: { w: [60, 80], kg: 3.15, en: "B", ar: 5.75, a: 19.61, sp: 10.62 },
      S: { w: [70, 90], kg: 3.4, en: "B", ar: 5.75, a: 21.85, sp: 11.21 },
      M: { w: [80, 100], kg: 3.65, en: "B", ar: 5.75, a: 24, sp: 11.75 },
      L: { w: [90, 110], kg: 3.9, en: "B", ar: 5.75, a: 26.12, sp: 12.26 },
      XL: { w: [100, 125], kg: 4.15, en: "B", ar: 5.75, a: 28.24, sp: 12.75 },
    },
  },
  "nova.glitch": {
    url: "https://www.nova.eu/en/gliders/glitch",
    read: "2026-12-29",
    cells: 55,
    sizes: {
      "13": { kg: 3.9, ar: 5.5, a: 12.98, sp: 8.48 },
      "16": { kg: 4.4, ar: 5.5, a: 15.98, sp: 9.41 },
      "18": { kg: 4.8, ar: 5.5, a: 17.98, sp: 9.98 },
      "20": { kg: 5.2, ar: 5.5, a: 19.98, sp: 10.52 },
      "22": { kg: 5.5, ar: 5.5, a: 21.97, sp: 11.04 },
      "14.5": { kg: 4.2, ar: 5.5, a: 14.48, sp: 8.96 },
    },
  },
  "nova.ibex": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ibex",
    read: "2026-12-29",
    year: 2007,
    cells: 39,
    sizes: {
      "15": { w: [50, 90], kg: 3, ltf: "2-3", ar: 5.12, a: 18, sp: 9.52, tr: -891, no: "GS-01-1675-07", d: "2007-06-26" },
      "17": { w: [50, 100], kg: 3.4, ltf: "2-3", ar: 5.12, a: 20, sp: 10.14, tr: -892, no: "GS-01-1674-07", d: "2007-06-26" },
      "19": { w: [55, 110], kg: 3.8, ltf: "1-2", ar: 5.12, a: 23, sp: 10.76, tr: -817, no: "GS-01-1676-07", d: "2007-06-26" },
    },
  },
  "nova.ibex-2": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ibex-2",
    read: "2026-12-29",
    year: 2011,
    cells: 39,
    sizes: {
      "15": { w: [65, 90], kg: 3.1, en: "D", ar: 5, a: 17.7, sp: 9.52, lab: "EAPR", no: "GS-7456/11", d: "2011-08-31" },
      "17": { w: [60, 100], kg: 3.5, en: "D", ar: 5, a: 20.08, sp: 10.14, lab: "EAPR", no: "GS-7459/11", d: "2011-09-09" },
    },
  },
  "nova.ibex-3": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ibex-3",
    read: "2026-12-29",
    year: 2015,
    cells: 39,
    sizes: {
      XS: { w: [58, 95], kg: 3, en: "A", ar: 4.68, a: 22.6, sp: 10.28, tr: -2742, no: "GS-01-2144-15", d: "2015-09-17" },
      S: { w: [75, 110], kg: 3.5, en: "A", ar: 4.68, a: 26.9, sp: 11.23, tr: -2696, no: "GS-01-2145-15", d: "2015-09-17" },
      XXS: { w: [50, 98], en: "C", tr: -2766, no: "GS-01-2143-15", d: "2015-09-17" },
    },
  },
  "nova.ibex-4": {
    url: "https://www.nova.eu/en/gliders/ibex-4",
    read: "2026-12-29",
    year: 2018,
    sizes: {
      XS: { w: [70, 100], en: "A", tr: -3118, no: "GS-01-2328-17", d: "2018-04-18" },
      S: { w: [75, 110], en: "A", tr: -3070, no: "GS-01-2302-17", d: "2018-04-18" },
      M: { w: [80, 120], en: "A", tr: -3119, no: "GS-01-2327-17", d: "2018-04-18" },
      XXS: { w: [55, 90], en: "A", tr: -3071, no: "GS-01-2303-17", d: "2018-04-18" },
    },
  },
  "nova.ion": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion",
    read: "2026-12-29",
    year: 2009,
    cells: 37,
    sizes: {
      "19": { w: [60, 80], kg: 4.9, en: "B", ltf: "1-2", ar: 5.05, a: 22.62, sp: 10.69, lab: "EAPR", no: "GS-7227/09", d: "2009-10-03" },
      "21": { w: [70, 90], kg: 5.3, en: "B", ltf: "1-2", ar: 5.05, a: 25, sp: 11.24, lab: "EAPR", no: "GS-7226/09", d: "2009-09-15" },
      "23": { w: [75, 100], kg: 5.8, en: "B", ltf: "1-2", ar: 5.05, a: 27.41, sp: 11.77, lab: "EAPR", no: "GS-7207/09", d: "2009-09-15" },
      "25": { w: [90, 110], kg: 6.1, en: "B", ltf: "1-2", ar: 5.05, a: 29.77, sp: 12.27, lab: "EAPR", no: "GS-7197/09", d: "2009-09-15" },
      "27": { w: [100, 130], kg: 6.4, en: "B", ltf: "1-2", ar: 5.05, a: 32.25, sp: 12.75, lab: "EAPR", no: "GS-7208/09", d: "2009-09-15" },
    },
  },
  "nova.ion-2": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion-2",
    read: "2026-12-29",
    year: 2012,
    sizes: {
      XXS: { w: [55, 80], kg: 4.9, en: "B", ar: 5.12, lab: "EAPR", no: "GS-7512/12", d: "2012-01-24" },
      XS: { w: [70, 90], kg: 5.3, en: "B", ar: 5.12, lab: "EAPR", no: "GS-7500/12", d: "2012-01-18" },
      S: { w: [80, 100], kg: 5.7, en: "B", ar: 5.12, lab: "EAPR", no: "GS-7501/12", d: "2012-01-24" },
      M: { w: [90, 110], kg: 6.1, en: "B", ar: 5.12, lab: "EAPR", no: "GS-7508/12", d: "2012-01-24", ev: -2076 },
      L: { w: [100, 130], kg: 6.5, en: "B", ar: 5.12, lab: "EAPR", no: "GS-7509/12", d: "2012-01-24" },
    },
  },
  "nova.ion-2-light": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion-2-light",
    read: "2026-12-29",
    year: 2012,
    cells: 45,
    sizes: {
      XXS: { kg: 3.9, ar: 5.12, a: 22.67, sp: 10.77 },
      XS: { kg: 4.2, ar: 5.12, a: 25.05, sp: 11.33 },
      S: { kg: 4.5, ar: 5.12, a: 27.28, sp: 11.82 },
      M: { kg: 4.8, ar: 5.12, a: 29.6, sp: 12.31 },
      L: { kg: 5.1, ar: 5.12, a: 32.02, sp: 12.8 },
    },
  },
  "nova.ion-3": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion-3",
    read: "2026-12-29",
    year: 2013,
    sizes: {
      XXS: { w: [55, 80], kg: 4.9, en: "B", ar: 5.09, tr: -2611, no: "GS-01-2100-13", d: "2013-12-23" },
      XS: { w: [70, 90], kg: 5.3, en: "B", ar: 5.09, tr: -2585, no: "GS-01-2101-13", d: "2013-12-23" },
      S: { w: [80, 100], kg: 5.7, en: "B", ar: 5.09, tr: -2583, no: "GS-01-2057-13", d: "2013-12-23", ev: -2583 },
      M: { w: [90, 110], kg: 6.1, en: "B", ar: 5.09, tr: -2582, no: "GS-01-2058-13", d: "2013-12-23" },
      L: { w: [100, 130], kg: 6.5, en: "B", ar: 5.09, tr: -2584, no: "GS-01-2059-13", d: "2013-12-23" },
    },
  },
  "nova.ion-3-light": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion-3-light",
    read: "2026-12-29",
    year: 2015,
    cells: 49,
    sizes: {
      XXS: { w: [57, 80], kg: 3.55, en: "B", ar: 5.09, a: 22.1, sp: 10.61 },
      XS: { w: [70, 90], kg: 3.8, en: "B", ar: 5.09, a: 24.59, sp: 11.19 },
      S: { w: [80, 100], kg: 4.05, en: "B", ar: 5.09, a: 26.99, sp: 11.73 },
      M: { w: [90, 110], kg: 4.3, en: "B", ar: 5.09, a: 29.44, sp: 12.25 },
      L: { w: [100, 130], kg: 4.55, en: "B", ar: 5.09, a: 32.06, sp: 12.78 },
    },
  },
  "nova.ion-4": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion-4",
    read: "2026-12-29",
    year: 2016,
    sizes: {
      XS: { w: [70, 90], en: "B" },
      S: { w: [80, 100], en: "B" },
      M: { w: [90, 110], en: "B" },
      L: { w: [100, 130], en: "B" },
      XXS: { w: [55, 80], en: "B" },
    },
  },
  "nova.ion-5": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion-5",
    read: "2026-12-29",
    year: 2018,
    sizes: {
      XS: { w: [70, 90], kg: 4.3, en: "B" },
      S: { w: [80, 100], kg: 4.65, en: "B" },
      M: { w: [90, 110], kg: 4.95, en: "B" },
      L: { w: [100, 130], kg: 5.25, en: "B" },
      XXS: { w: [55, 80], en: "B" },
    },
  },
  "nova.ion-5-light": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion-5-light",
    read: "2026-12-29",
    year: 2018,
    sizes: {
      XXS: { w: [55, 80], en: "B" },
      XS: { w: [70, 90], en: "B" },
      S: { w: [80, 100], en: "B" },
      M: { w: [90, 110], en: "B" },
      L: { w: [100, 130], en: "B" },
      XXXS: { w: [50, 80], en: "B" },
    },
  },
  "nova.ion-6": {
    url: "https://www.nova.eu/en/gliders/ion-6",
    read: "2026-12-29",
    year: 2020,
    cells: 51,
    sizes: {
      XXS: { w: [60, 80], kg: 4.2, en: "B", ar: 5.19, a: 21.28, sp: 10.51 },
      XS: { w: [70, 90], kg: 4.45, en: "B", ar: 5.19, a: 23.57, sp: 11.06 },
      S: { w: [80, 100], kg: 4.7, en: "B", ar: 5.19, a: 25.97, sp: 11.61 },
      M: { w: [90, 110], kg: 5, en: "B", ar: 5.19, a: 28.3, sp: 12.12 },
      L: { w: [100, 130], kg: 5.3, en: "B", ar: 5.19, a: 30.67, sp: 12.62 },
    },
  },
  "nova.ion-6-light": {
    url: "https://www.nova.eu/en/gliders/ion-6-light",
    read: "2026-12-29",
    year: 2020,
    cells: 51,
    sizes: {
      XXS: { w: [60, 80], kg: 3.2, en: "B", ar: 5.19, a: 21.28, sp: 10.51 },
      XS: { w: [70, 90], kg: 3.5, en: "B", ar: 5.19, a: 23.57, sp: 11.06 },
      S: { w: [80, 100], kg: 3.9, en: "B", ar: 5.19, a: 25.97, sp: 11.61 },
      M: { w: [90, 110], kg: 4.1, en: "B", ar: 5.19, a: 28.3, sp: 12.12 },
      L: { w: [100, 130], kg: 4.4, en: "B", ar: 5.19, a: 30.67, sp: 12.62 },
    },
  },
  "nova.ion-7": {
    url: "https://www.nova.eu/en/gliders/ion-7",
    read: "2026-12-29",
    year: 2023,
    cells: 51,
    sizes: {
      XXS: { w: [55, 85], kg: 4.2, en: "B", ar: 5.17, a: 21.4, sp: 10.5, tr: -3726, no: "GS-01-2749-22", d: "2023-08-17" },
      XS: { w: [70, 95], kg: 4.5, en: "B", a: 23.6, sp: 11, tr: -3727, no: "GS-01-2750-22", d: "2023-04-27" },
      S: { w: [80, 105], kg: 4.8, en: "B", a: 26, sp: 11.6, tr: -3722, no: "GS-01-2751-22", d: "2023-04-27" },
      M: { w: [90, 115], kg: 5.1, en: "B", a: 28.4, sp: 12.1, tr: -3728, no: "GS-01-2752-22", d: "2023-08-02" },
      L: { w: [100, 130], kg: 5.4, en: "B", a: 30.8, sp: 12.6, tr: -3729, no: "GS-01-2753-22", d: "2023-09-18" },
    },
  },
  "nova.ion-7-light": {
    url: "https://www.nova.eu/en/gliders/ion-7-light",
    read: "2026-12-29",
    year: 2023,
    cells: 51,
    sizes: {
      XXXS: { w: [55, 75], kg: 3.4, en: "B", ar: 5.17, a: 19.3, sp: 10 },
      XXS: { w: [55, 85], kg: 3.6, en: "B", ar: 5.17, a: 21.4, sp: 10.5, tr: -3761, no: "GS-01-2789-23", d: "2023-08-17" },
      XS: { w: [70, 95], kg: 3.8, en: "B", ar: 5.17, a: 23.6, sp: 11, tr: -3760, no: "GS-01-2790-23", d: "2023-04-27" },
      S: { w: [80, 105], kg: 4.1, en: "B", ar: 5.17, a: 26, sp: 11.6, tr: -3759, no: "GS-01-2791-23", d: "2023-04-27" },
      M: { w: [90, 115], kg: 4.3, en: "B", ar: 5.17, a: 28.4, sp: 12.1, tr: -3762, no: "GS-01-2792-23", d: "2023-04-27" },
      L: { w: [100, 130], kg: 4.6, en: "B", ar: 5.17, a: 30.8, sp: 12.6, tr: -3763, no: "GS-01-2793-23", d: "2023-04-27" },
    },
  },
  "nova.ion-light": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ion-light",
    read: "2026-12-29",
    year: 2010,
    cells: 37,
    sizes: {
      "19": { w: [60, 80], kg: 3.8, en: "B", ltf: "1-2", ar: 5.05, a: 22.62, sp: 10.69, lab: "EAPR", no: "GS-7320/10", d: "2010-09-02" },
      "21": { w: [70, 90], kg: 4.1, en: "B", ltf: "1-2", ar: 5.05, a: 25, sp: 11.24, lab: "EAPR", no: "GS-7321/10", d: "2010-09-02" },
      "23": { w: [75, 100], kg: 4.3, en: "B", ltf: "1-2", ar: 5.05, a: 27.41, sp: 11.77, lab: "EAPR", no: "GS-7322/10", d: "2010-09-02" },
      "25": { w: [90, 110], kg: 4.6, en: "B", ltf: "1-2", ar: 5.05, a: 29.77, sp: 12.27, lab: "EAPR", no: "GS-7323/10", d: "2010-09-02", ev: -1764 },
      "27": { w: [100, 130], kg: 4.9, en: "B", ltf: "1-2", ar: 5.05, a: 32.25, sp: 12.75, lab: "EAPR", no: "GS-7324/10", d: "2010-09-02" },
    },
  },
  "nova.mamboo": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mamboo",
    read: "2026-12-29",
    year: 2005,
    cells: 53,
    sizes: {
      XS: { w: [55, 85], kg: 5.5, ltf: "1-2", ar: 5.45, a: 23.93, sp: 11.42, tr: -341, no: "GS-01-1383-05", d: "2005-06-28" },
      S: { w: [80, 100], kg: 6, ltf: "1-2", ar: 5.45, a: 26.25, sp: 11.96, tr: -338, no: "GS-01-1345-05", d: "2005-04-07" },
      M: { w: [90, 110], kg: 6.5, ltf: "1-2", ar: 5.45, a: 28.56, sp: 12.48, tr: -316, no: "GS-01-1346-05", d: "2005-04-07" },
      L: { w: [100, 130], kg: 7, ltf: "1-2", ar: 5.45, a: 30.86, sp: 12.97, tr: -339, no: "GS-01-1347-05", d: "2005-04-07" },
    },
  },
  "nova.mentor": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mentor",
    read: "2026-12-29",
    year: 2007,
    sizes: {
      XXS: { w: [60, 80], kg: 5.2, en: "B", ltf: "1-2", ar: 5.43, lab: "EAPR", no: "GS-7040/08", d: "2008-08-19" },
      XS: { w: [70, 90], kg: 5.4, en: "B", ltf: "1-2", ar: 5.43, lab: "EAPR", no: "GS-7012/08", d: "2008-03-07" },
      S: { w: [80, 100], kg: 5.9, en: "B", ltf: "1-2", ar: 5.43, lab: "EAPR", no: "GS-7004/07", d: "2007-12-22" },
      M: { w: [95, 110], kg: 6.4, ltf: "1-2", ar: 5.43, tr: -901, no: "GS-01-1719-07", d: "2007-11-08" },
      L: { w: [105, 130], kg: 6.8, en: "B", ltf: "1-2", ar: 5.43, lab: "EAPR", no: "GS-7003/07", d: "2007-11-17" },
    },
  },
  "nova.mentor-2": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mentor-2",
    read: "2026-12-29",
    year: 2010,
    sizes: {
      XXS: { w: [60, 80], kg: 5.2, en: "B", ar: 5.43, lab: "EAPR", no: "GS-7410/11", d: "2011-04-11" },
      XS: { w: [70, 90], kg: 5.4, en: "B", ar: 5.43, lab: "EAPR", no: "GS-7330/10", d: "2010-10-03" },
      S: { w: [80, 100], kg: 5.7, en: "B", ar: 5.43, lab: "EAPR", no: "GS-7331/10", d: "2010-09-15" },
      M: { w: [90, 110], kg: 6, en: "B", ar: 5.43, lab: "EAPR", no: "GS-7332/10", d: "2010-09-15", ev: -1769 },
      L: { w: [100, 130], kg: 6.3, en: "B", ar: 5.43, lab: "EAPR", no: "GS-7333/10", d: "2010-11-09" },
    },
  },
  "nova.mentor-3": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mentor-3",
    read: "2026-12-29",
    year: 2013,
    sizes: {
      XXS: { w: [60, 80], kg: 5, en: "B", ar: 5.43, tr: -2389, no: "GS-01-2030-13", d: "2013-07-05" },
      XS: { kg: 5.3, en: "B", ar: 5.43 },
      S: { w: [80, 100], kg: 5.6, en: "B", ar: 5.43, lab: "EAPR", no: "GS-7664/13", d: "2013-01-16" },
      M: { w: [90, 110], kg: 5.9, en: "B", ar: 5.43, ev: -2692 },
      L: { w: [100, 130], kg: 6.2, en: "B", ar: 5.43, tr: -2256, no: "GS-01-2029-13", d: "2013-04-22" },
    },
  },
  "nova.mentor-3-light": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mentor-3-light",
    read: "2026-12-29",
    year: 2013,
    cells: 51,
    sizes: {
      XXS: { kg: 3.4, en: "B", ar: 5.43, a: 21.68, sp: 10.86 },
      XS: { kg: 3.7, en: "B", ar: 5.43, a: 24, sp: 11.42 },
      S: { w: [80, 100], kg: 4, en: "B", ar: 5.43, a: 26.33, sp: 11.96 },
      M: { kg: 4.3, en: "B", ar: 5.43, a: 28.65, sp: 12.48 },
      L: { kg: 4.6, en: "B", ar: 5.43, a: 30.96, sp: 12.97 },
    },
  },
  "nova.mentor-4": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mentor-4",
    read: "2026-12-29",
    year: 2015,
    sizes: {
      XS: { w: [70, 90], kg: 5, en: "B", ar: 5.43, tr: -2727, no: "GS-01-2115-14", d: "2015-03-02" },
      S: { w: [80, 100], kg: 5.3, en: "B", ar: 5.43, tr: -2726, no: "GS-01-2114-14", d: "2015-02-27" },
      M: { w: [90, 110], kg: 5.6, en: "B", ar: 5.43, tr: -2724, no: "GS-01-2116-14", d: "2015-02-27", ev: -2724 },
      L: { w: [100, 130], kg: 5.9, en: "B", ar: 5.43, tr: -2718, no: "GS-01-2113-14", d: "2015-02-27" },
    },
  },
  "nova.mentor-4-light": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mentor-4-light",
    read: "2026-12-29",
    year: 2015,
    cells: 55,
    sizes: {
      XXS: { kg: 3.25, en: "B", ar: 5.43, a: 21.48, sp: 10.8 },
      XS: { kg: 3.5, en: "B", ar: 5.43, a: 23.78, sp: 11.36 },
      S: { kg: 3.75, en: "B", ar: 5.43, a: 26.09, sp: 11.89 },
      M: { kg: 4, en: "B", ar: 5.43, a: 28.39, sp: 12.41 },
    },
  },
  "nova.mentor-5": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mentor-5",
    read: "2026-12-29",
    year: 2017,
    sizes: {
      XS: { w: [70, 90], kg: 4.8, en: "B", ar: 5.4, tr: -2975, no: "GS-01-2256-16", d: "2017-03-09" },
      S: { w: [80, 100], kg: 5.05, en: "B", ar: 5.4, tr: -2976, no: "GS-01-2254-16", d: "2017-03-09" },
      M: { w: [90, 110], kg: 5.3, en: "B", ar: 5.4, tr: -2977, no: "GS-01-2253-16", d: "2017-03-09" },
      L: { w: [100, 130], kg: 5.55, en: "B", ar: 5.4, tr: -2978, no: "GS-01-2255-16", d: "2017-03-09" },
    },
  },
  "nova.mentor-5-light": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/mentor-5-light",
    read: "2026-12-29",
    year: 2017,
    cells: 59,
    sizes: {
      XS: { w: [70, 90], kg: 3.7, en: "B", ar: 5.4, a: 24.16, sp: 11.42, tr: -3032, no: "GS-01-2285-17", d: "2017-10-09" },
      S: { w: [80, 100], kg: 4, en: "B", ar: 5.4, a: 26.49, sp: 11.96, tr: -3033, no: "GS-01-2284-17", d: "2017-10-09" },
      M: { w: [90, 110], kg: 4.3, en: "B", ar: 5.4, a: 28.88, sp: 12.48, tr: -3034, no: "GS-01-2283-17", d: "2017-10-09" },
      XXS: { w: [55, 80], en: "B", tr: -2974, no: "GS-01-2257-16", d: "2017-06-14" },
    },
  },
  "nova.mentor-6": {
    url: "https://www.nova.eu/en/gliders/mentor-6",
    read: "2026-12-29",
    year: 2019,
    cells: 59,
    sizes: {
      XS: { w: [70, 90], kg: 4.8, en: "B", ar: 5.43, a: 23.8, sp: 11.4, tr: -3257, no: "GS-01-2409-18", d: "2019-03-06" },
      S: { w: [80, 100], kg: 5.05, en: "B", ar: 5.43, a: 26.2, sp: 11.9, tr: -3256, no: "GS-01-2408-18", d: "2019-03-05" },
      M: { w: [90, 110], kg: 5.3, en: "B", ar: 5.43, a: 28.5, sp: 12.4, tr: -3254, no: "GS-01-2406-18", d: "2019-03-05" },
      L: { w: [100, 130], kg: 5.55, en: "B", ar: 5.43, a: 30.9, sp: 13, tr: -3255, no: "GS-01-2407-18", d: "2019-03-13" },
    },
  },
  "nova.mentor-6-light": {
    url: "https://www.nova.eu/en/gliders/mentor-6-light",
    read: "2026-12-29",
    year: 2019,
    cells: 59,
    sizes: {
      XXXS: { w: [55, 70], kg: 3.2, en: "B", ar: 5.43, a: 19.5, sp: 10.3 },
      XXS: { w: [60, 80], kg: 3.55, en: "B", ar: 5.43, a: 21.5, sp: 10.8, tr: -3307, no: "GS-01-2450-19", d: "2019-07-22" },
      XS: { w: [70, 90], kg: 3.9, en: "B", ar: 5.43, a: 23.8, sp: 11.4, tr: -3304, no: "GS-01-2449-19", d: "2019-07-15" },
      S: { w: [80, 100], kg: 4.2, en: "B", ar: 5.43, a: 26.2, sp: 11.9, tr: -3303, no: "GS-01-2448-19", d: "2019-07-15" },
      M: { w: [90, 110], kg: 4.5, en: "B", ar: 5.43, a: 28.5, sp: 12.4, tr: -3302, no: "GS-01-2447-19", d: "2019-07-15" },
    },
  },
  "nova.mentor-7": {
    url: "https://www.nova.eu/en/gliders/mentor-7",
    read: "2026-12-29",
    year: 2023,
    cells: 66,
    sizes: {
      XS: { w: [70, 95], kg: 5.1, en: "B", ar: 5.5, a: 23.36, sp: 11.34 },
      S: { w: [80, 105], kg: 5.3, en: "B", a: 25.69, sp: 11.89 },
      M: { w: [90, 115], kg: 5.6, en: "B", a: 27.99, sp: 12.41 },
    },
  },
  "nova.mentor-7-light": {
    url: "https://www.nova.eu/en/gliders/mentor-7-light",
    read: "2026-12-29",
    year: 2022,
    sizes: {
      XXS: { w: [68, 85], kg: 3.65, en: "B", ar: 5.5 },
      XS: { w: [70, 95], kg: 3.9, en: "B", ar: 5.5 },
      S: { w: [80, 105], kg: 4.15, en: "B", ar: 5.5 },
      M: { w: [90, 115], kg: 4.4, en: "B", ar: 5.5 },
      L: { w: [100, 130], kg: 4.65, en: "B", ar: 5.5 },
    },
  },
  "nova.nexo": {
    url: "https://www.nova.eu/en/gliders/nexo",
    read: "2026-12-29",
    cells: 51,
    sizes: {
      XXS: { w: [50, 70], kg: 3.8, en: "B", ar: 5.15, a: 19.61, sp: 8.89, tr: -4177, no: "GS-01-3077-26", d: "2026-08-17" },
      XS: { w: [60, 80], kg: 4.1, en: "B", ar: 5.15, a: 21.02, sp: 9.64, tr: -4176, no: "GS-01-3078-26", d: "2026-08-17" },
      S: { w: [70, 90], kg: 4.5, en: "B", ar: 5.15, a: 22.9, sp: 10.45, tr: -4172, no: "GS-01-3081-26", d: "2026-08-17" },
      M: { w: [80, 100], kg: 4.8, en: "B", ar: 5.15, a: 24.9, sp: 11.32, tr: -4173, no: "GS-01-3080-26", d: "2026-08-17" },
      L: { w: [90, 110], kg: 5.1, en: "B", ar: 5.15, a: 26.99, sp: 11.79, tr: -4174, no: "GS-01-3079-26", d: "2026-08-17" },
      XL: { w: [100, 125], kg: 5.5, en: "B", ar: 5.15, a: 29.95, sp: 12.42, tr: -4168, no: "GS-01-3082-26", d: "2026-06-18" },
    },
  },
  "nova.nivo": {
    url: "https://www.nova.eu/en/gliders/nivo",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      XXS: { w: [54, 70], kg: 3.75, en: "A", ar: 4.87, a: 19.91, sp: 9.85, tr: -4166, no: "GS-01-3067-26", d: "2026-04-30" },
      XS: { w: [60, 80], kg: 4.15, en: "A", ar: 4.87, a: 21.5, sp: 10.24, tr: -4151, no: "GS-01-3058-26", d: "2026-04-30" },
      S: { w: [70, 90], kg: 4.45, en: "A", ar: 4.87, a: 23.7, sp: 10.75, tr: -4152, no: "GS-01-3059-26", d: "2026-04-30" },
      M: { w: [80, 100], kg: 4.75, en: "A", ar: 4.87, a: 26, sp: 11.26, tr: -4153, no: "GS-01-3060-26", d: "2026-04-30" },
      L: { w: [90, 115], kg: 5.05, en: "A", ar: 4.87, a: 28.34, sp: 11.75, tr: -4155, no: "GS-01-3061-26", d: "2026-04-30" },
      XL: { w: [100, 130], kg: 5.55, en: "A", ar: 4.87, a: 31.49, sp: 12.39, tr: -4154, no: "GS-01-3062-26", d: "2026-04-30" },
    },
  },
  "nova.oryx": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/oryx",
    read: "2026-12-29",
    year: 2009,
    cells: 53,
    sizes: {
      XXS: { w: [60, 80], kg: 3.9, en: "B", ltf: "1-2", ar: 5, a: 21.68, sp: 10.86, lab: "EAPR", no: "GS-7234/09", d: "2009-10-01" },
      XS: { w: [70, 90], kg: 4.2, en: "B", ltf: "1-2", ar: 5, a: 24, sp: 11.42, lab: "EAPR", no: "GS-7236/09", d: "2009-10-01" },
      S: { w: [80, 100], kg: 4.5, en: "B", ltf: "1-2", ar: 5, a: 26.33, sp: 11.96, lab: "EAPR", no: "GS-7237/09", d: "2009-10-01" },
      M: { w: [95, 110], kg: 4.8, en: "B", ltf: "1-2", ar: 5, a: 28.65, sp: 12.48, lab: "EAPR", no: "GS-7238/09", d: "2009-10-01" },
      L: { w: [105, 130], kg: 5.2, en: "B", ltf: "1-2", ar: 5, a: 30.69, sp: 12.97, lab: "EAPR", no: "GS-7239/09", d: "2009-10-01" },
    },
  },
  "nova.phantom": {
    url: "https://www.nova.eu/en/gliders/phantom",
    read: "2026-12-29",
    year: 2016,
    cells: 99,
    sizes: {
      "45": { tr: 1946, no: "GS-01-0199-91", d: "1991-01-01" },
      "49": { tr: 1948, no: "GS-01-0215-91", d: "1991-01-01" },
      XS: { w: [55, 90], kg: 4.8, en: "B", ar: 5.19, a: 23.52, sp: 11.05, tr: -2949, no: "GS-01-2250-16", d: "2017-02-22" },
      S: { w: [80, 100], kg: 5, en: "B", ar: 5.19, a: 25.84, sp: 11.58, tr: -2943, no: "GS-01-2249-16", d: "2016-10-06" },
      M: { w: [90, 110], kg: 5.25, en: "B", ar: 5.19, a: 28.16, sp: 12.09, tr: -2942, no: "GS-01-2248-16", d: "2016-10-05" },
      L: { w: [100, 130], kg: 5.5, en: "B", ar: 5.19, a: 30.46, sp: 12.58, tr: -2939, no: "GS-01-2247-16", d: "2016-10-05" },
    },
  },
  "nova.pheron": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/pheron",
    read: "2026-12-29",
    year: 2002,
    cells: 33,
    sizes: {
      XS: { w: [60, 80], kg: 5, ltf: "1", ar: 5.04, a: 24, sp: 10.97, tr: 3548, no: "GS-01-0996-02", d: "2002-04-24" },
      S: { w: [75, 95], kg: 5.5, ltf: "1", ar: 5.04, a: 26, sp: 11.47, tr: 3455, no: "GS-01-0979-02", d: "2002-04-08" },
      M: { w: [85, 105], kg: 6, ltf: "1", ar: 5.04, a: 28, sp: 11.97, tr: 3410, no: "GS-01-0948-02", d: "2002-01-25" },
      L: { w: [95, 125], kg: 6.5, ltf: "1", ar: 5.04, a: 31, sp: 12.59, tr: 3499, no: "GS-01-0978-02", d: "2002-04-08" },
    },
  },
  "nova.prion": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/prion",
    read: "2026-12-29",
    year: 2010,
    cells: 35,
    sizes: {
      "19": { w: [60, 80], kg: 4.9, en: "A", ltf: "1", ar: 4.75, a: 22.32, sp: 10.3, lab: "EAPR", no: "GS-7261/10", d: "2010-06-10" },
      "21": { w: [70, 90], kg: 5.3, en: "A", ltf: "1", ar: 4.75, a: 24.67, sp: 10.83, lab: "EAPR", no: "GS-7262/10", d: "2010-03-15" },
      "23": { w: [75, 100], kg: 5.6, en: "A", ltf: "1", ar: 4.75, a: 27, sp: 11.32, lab: "EAPR", no: "GS-7263/10", d: "2010-03-15" },
      "25": { w: [90, 110], kg: 5.9, en: "A", ltf: "1", ar: 4.75, a: 29.37, sp: 11.81, lab: "EAPR", no: "GS-7264/10", d: "2010-03-15", ev: -1551 },
      "27": { w: [100, 130], kg: 6.3, en: "A", ltf: "1", ar: 4.75, a: 31.65, sp: 12.26, lab: "EAPR", no: "GS-7265/10", d: "2010-03-15" },
    },
  },
  "nova.prion-2": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/prion-2",
    read: "2026-12-29",
    year: 2012,
    cells: 39,
    sizes: {
      XXS: { kg: 4.8, en: "A", ar: 4.67, a: 22.6, sp: 10.27 },
      XS: { kg: 5.1, en: "A", ar: 4.67, a: 24.73, sp: 10.74 },
      S: { w: [80, 100], kg: 5.5, en: "A", ar: 4.67, a: 26.96, sp: 11.22, lab: "EAPR", no: "GS-7515/12", d: "2012-05-03" },
      M: { w: [90, 110], kg: 5.8, en: "A", ar: 4.67, a: 29.27, sp: 11.69, lab: "EAPR", no: "GS-7513/12", d: "2012-05-03" },
      L: { w: [100, 130], kg: 6.2, en: "A", ar: 4.67, a: 31.69, sp: 12.16, lab: "EAPR", no: "GS-7514/12", d: "2012-05-03" },
    },
  },
  "nova.prion-3": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/prion-3",
    read: "2026-12-29",
    year: 2015,
    sizes: {
      S: { w: [75, 100], en: "A", tr: -2762, no: "GS-01-2131-15", d: "2015-07-16" },
      M: { w: [90, 110], en: "A", tr: -2755, no: "GS-01-2130-15", d: "2015-07-16", ev: -2755 },
      L: { w: [100, 130], en: "A", tr: -2754, no: "GS-01-2132-15", d: "2015-07-16" },
      XS: { w: [55, 85], en: "A", tr: -2777, no: "GS-01-2155-15", d: "2015-07-16" },
    },
  },
  "nova.prion-4": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/prion-4",
    read: "2026-12-29",
    year: 2018,
    sizes: {
      S: { w: [75, 100], en: "A", tr: -3112, no: "GS-01-2324-17", d: "2018-03-09" },
      M: { w: [90, 110], en: "A", tr: -3110, no: "GS-01-2323-17", d: "2018-03-09" },
      L: { w: [100, 130], en: "A", tr: -3114, no: "GS-01-2325-17", d: "2018-03-09" },
      XS: { w: [55, 90], en: "A", tr: -3113, no: "GS-01-2326-17", d: "2018-03-09" },
    },
  },
  "nova.prion-5": {
    url: "https://www.nova.eu/en/gliders/prion-5",
    read: "2026-12-29",
    year: 2021,
    cells: 33,
    sizes: {
      XXS: { w: [55, 75], kg: 3.9, en: "A", ar: 4.42, a: 21.69, sp: 9.81, tr: -3510, no: "GS-01-2596-20", d: "2021-03-18" },
      XS: { w: [65, 85], kg: 4.3, en: "A", ar: 4.42, a: 24.51, sp: 10.43, tr: -3511, no: "GS-01-2595-20", d: "2021-03-18" },
      S: { w: [75, 100], kg: 4.7, en: "A", ar: 4.42, a: 26.97, sp: 10.94, tr: -3512, no: "GS-01-2594-20", d: "2021-03-18" },
      M: { w: [90, 115], kg: 5.1, en: "A", ar: 4.42, a: 29.67, sp: 11.47, tr: -3513, no: "GS-01-2593-20", d: "2021-03-18" },
      L: { w: [105, 140], kg: 5.5, en: "A", ar: 4.42, a: 33.19, sp: 12.13, tr: -3514, no: "GS-01-2592-20", d: "2021-03-18" },
    },
  },
  "nova.prion-6": {
    url: "https://www.nova.eu/en/gliders/prion-6",
    read: "2026-12-29",
    year: 2024,
    cells: 35,
    sizes: {
      XXS: { w: [55, 85], kg: 4.6, en: "A", ar: 4.9, a: 21.8, sp: 10.3, tr: -3886, no: "GS-01-2876-24", d: "2024-04-18" },
      XS: { w: [70, 95], kg: 4.8, en: "A", ar: 4.9, a: 24.4, sp: 10.9, tr: -3885, no: "GS-01-2875-24", d: "2024-04-18" },
      S: { w: [80, 105], kg: 5.1, en: "A", ar: 4.9, a: 26.7, sp: 11.5, tr: -3884, no: "GS-01-2874-24", d: "2024-04-18" },
      M: { w: [90, 115], kg: 5.4, en: "A", ar: 4.9, a: 29.1, sp: 12, tr: -3883, no: "GS-01-2873-24", d: "2024-04-18" },
      L: { w: [100, 130], kg: 5.7, en: "A", ar: 4.9, a: 31.4, sp: 12.4, tr: -3882, no: "GS-01-2872-24", d: "2024-04-18" },
    },
  },
  "nova.ra": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/ra",
    read: "2026-12-29",
    year: 2006,
    cells: 62,
    sizes: {
      XS: { kg: 5, ltf: "2", ar: 6, a: 22.52, sp: 11.63 },
      S: { w: [80, 100], kg: 5.5, ltf: "2", ar: 6, a: 24.83, sp: 12.21, tr: -761, no: "GS-01-1673-07", d: "2007-06-13" },
      M: { w: [90, 112], kg: 6, ltf: "2", ar: 6, a: 27.15, sp: 12.77, tr: -725, no: "GS-01-1571-06", d: "2006-11-29" },
      L: { kg: 6.5, ltf: "2", ar: 6, a: 29.48, sp: 13.3 },
    },
  },
  "nova.rookie": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/rookie",
    read: "2026-12-29",
    year: 2006,
    cells: 39,
    sizes: {
      XXS: { w: [55, 85], kg: 5, ltf: "1-2", ar: 5.12, a: 22.6, sp: 10.76, tr: -695, no: "GS-01-1568-06", d: "2006-11-09" },
      XS: { w: [65, 90], kg: 5.4, en: "B", ltf: "1-2", ar: 5.12, a: 24.73, sp: 11.26, tr: -694, no: "GS-01-1569-06", d: "2006-11-09" },
      S: { w: [75, 100], kg: 5.8, en: "B", ltf: "1-2", ar: 5.12, a: 27.52, sp: 11.87, tr: -571, no: "GS-01-1531-06", d: "2006-06-30" },
      M: { w: [85, 110], kg: 6.3, en: "B", ltf: "1-2", ar: 5.12, a: 29.86, sp: 12.37, tr: -569, no: "GS-01-1530-06", d: "2006-06-30" },
      L: { w: [100, 130], kg: 6.8, en: "B", ltf: "1-2", ar: 5.12, a: 31.98, sp: 12.8, tr: -570, no: "GS-01-1529-06", d: "2006-06-30" },
    },
  },
  "nova.sector": {
    url: "https://www.nova.eu/en/gliders/sector",
    read: "2026-12-29",
    year: 2018,
    sizes: {
      XS: { w: [70, 90], kg: 3.8, en: "C", ar: 5.92, tr: -3116, no: "GS-01-2331-17", d: "2018-03-09" },
      S: { w: [80, 100], kg: 4.1, en: "C", ar: 5.92, tr: -3115, no: "GS-01-2330-17", d: "2018-03-09" },
      M: { w: [90, 110], kg: 4.4, en: "C", ar: 5.92, tr: -3111, no: "GS-01-2329-17", d: "2018-03-09" },
      L: { w: [100, 130], kg: 4.7, en: "C", ar: 5.92, tr: -3117, no: "GS-01-2332-17", d: "2018-03-09" },
    },
  },
  "nova.susi": {
    url: "https://www.nova.eu/en/gliders/susi",
    read: "2026-12-29",
    year: 2012,
    cells: 29,
    sizes: {
      XXS: { kg: 4.5, en: "A", ar: 3.95, a: 23.65, sp: 9.67 },
      XS: { kg: 5, en: "A", ar: 3.95, a: 26.06, sp: 10.15 },
      S: { w: [80, 110], kg: 5.3, en: "A", ar: 3.95, a: 28.36, sp: 10.59, lab: "EAPR", no: "GS-7617/12", d: "2012-08-17" },
      M: { w: [90, 120], kg: 5.6, en: "A", ar: 3.95, a: 30.7, sp: 11.02, lab: "EAPR", no: "GS-7618/12", d: "2012-08-17", ev: -2691 },
      L: { kg: 5.9, en: "A", ar: 3.95, a: 33.07, sp: 11.43 },
    },
  },
  "nova.syntax": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/syntax",
    read: "2026-12-29",
    year: 2004,
    cells: 31,
    sizes: {
      XXS: { w: [55, 80], kg: 5.2, ltf: "1-2", ar: 5.12, a: 22.6, sp: 10.76, tr: -209, no: "GS-01-1271-04", d: "2004-08-09" },
      XS: { w: [65, 85], kg: 5.6, ltf: "1-2", ar: 5.12, a: 24.73, sp: 11.26, tr: -63, no: "GS-01-1190-04", d: "2004-01-15" },
      S: { w: [75, 100], kg: 6, ltf: "1-2", ar: 5.12, a: 27.52, sp: 11.87, tr: -59, no: "GS-01-1188-04", d: "2004-01-15" },
      M: { w: [85, 110], kg: 6.5, ltf: "1-2", ar: 5.12, a: 29.86, sp: 12.37, tr: -62, no: "GS-01-1187-04", d: "2004-01-15" },
      L: { w: [100, 130], kg: 7, ltf: "1-2", ar: 5.12, a: 31.98, sp: 12.8, tr: -71, no: "GS-01-1189-04", d: "2004-01-15" },
    },
  },
  "nova.tattoo": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/tattoo",
    read: "2026-12-29",
    year: 2005,
    cells: 55,
    sizes: {
      XS: { w: [65, 85], kg: 5.5, ltf: "2", ar: 5.55, a: 22.5, sp: 11.17, tr: -314, no: "GS-01-1330-05", d: "2005-03-03" },
      S: { w: [80, 100], kg: 6, ltf: "2", ar: 5.55, a: 24.73, sp: 11.72, tr: -309, no: "GS-01-1331-05", d: "2005-03-03" },
      M: { w: [90, 110], kg: 6.5, ltf: "2", ar: 5.55, a: 27.07, sp: 12.26, tr: -274, no: "GS-01-1313-05", d: "2005-01-18" },
      L: { w: [100, 130], kg: 7, ltf: "2", ar: 5.55, a: 29.51, sp: 12.8, tr: -272, no: "GS-01-1332-05", d: "2005-03-04" },
    },
  },
  "nova.triton": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/triton",
    read: "2026-12-29",
    year: 2008,
    cells: 71,
    sizes: {
      "18": { w: [70, 95], en: "D", ltf: "2-3", ar: 6.41, a: 21.94, sp: 11.86, lab: "EAPR", no: "GS-7202/09", d: "2009-06-15" },
      "20": { w: [80, 105], kg: 5.6, en: "D", ltf: "2-3", ar: 6.41, a: 24.3, sp: 12.49, lab: "EAPR", no: "GS-7095/08", d: "2008-09-26" },
      "22": { w: [90, 115], kg: 5.9, en: "D", ltf: "2-3", ar: 6.41, a: 26.57, sp: 13.05, lab: "EAPR", no: "GS-7096/08", d: "2008-09-26" },
      "24": { w: [100, 130], kg: 6.3, en: "C", ltf: "2-3", ar: 6.41, a: 28.66, sp: 13.55, lab: "EAPR", no: "GS-7112/08", d: "2008-09-26" },
    },
  },
  "nova.triton-2": {
    url: "https://www.nova.eu/en/gliders/triton-2",
    read: "2026-12-29",
    year: 2014,
    cells: 71,
    sizes: {
      S: { kg: 5.1, en: "C", ar: 6.4, a: 23.73, sp: 12.34 },
      M: { kg: 5.4, en: "C", ar: 6.4, a: 26.29, sp: 12.98 },
      L: { kg: 5.7, en: "C", ar: 6.4, a: 28.43, sp: 13.5 },
    },
  },
  "nova.triton-2-light": {
    url: "https://www.nova.eu/en/gliders/triton-2-light",
    read: "2026-12-29",
    year: 2015,
    cells: 71,
    sizes: {
      XS: { kg: 3.4, en: "CCC", ar: 6.4, a: 21.93, sp: 11.86 },
      S: { w: [80, 95], kg: 3.55, en: "C", ar: 6.4, a: 23.73, sp: 12.34, tr: -2802, no: "GS-01-2168-15", d: "2015-06-01" },
      M: { w: [90, 110], kg: 3.85, en: "C", ar: 6.4, a: 26.29, sp: 12.98, tr: -2790, no: "GS-01-2182-15", d: "2016-04-27" },
    },
  },
  "nova.tycoon": {
    url: "https://www.nova.eu/en/gliders/previous-gliders/tycoon",
    read: "2026-12-29",
    year: 2005,
    cells: 71,
    sizes: {
      S: { w: [80, 100], kg: 5.5, ltf: "2-3", ar: 6.41, a: 24.3, sp: 12.49, tr: -510, no: "GS-01-1455-06", d: "2006-01-11" },
      M: { w: [90, 110], kg: 6, ltf: "2-3", ar: 6.41, a: 26.57, sp: 13.05, tr: -509, no: "GS-01-1450-05", d: "2005-12-17" },
      L: { w: [100, 130], kg: 6.5, ltf: "2-3", ar: 6.41, a: 28.92, sp: 13.62, tr: -511, no: "GS-01-1494-06", d: "2006-03-22" },
    },
  },
  "nova.vortex": {
    url: "https://www.nova.eu/en/gliders/vortex",
    read: "2026-12-29",
    cells: 65,
    sizes: {
      XXXS: { w: [55, 75], kg: 3.1, en: "C", ar: 6.1, a: 18.24, sp: 10.55 },
      XXS: { w: [60, 85], kg: 3.3, en: "C", ar: 6.1, a: 19.99, sp: 11.04, tr: -4043, no: "GS-01-2983-25", d: "2025-06-16" },
      XS: { w: [70, 95], kg: 3.5, en: "C", ar: 6.1, a: 22.09, sp: 11.61, tr: -4042, no: "GS-01-2982-25", d: "2025-06-16" },
      S: { w: [80, 105], kg: 3.75, en: "C", ar: 6.1, a: 23.78, sp: 12.22, tr: -4037, no: "GS-01-2981-25", d: "2025-06-16" },
      M: { w: [90, 115], kg: 3.95, en: "C", ar: 6.1, a: 25.99, sp: 12.59, tr: -4036, no: "GS-01-2980-25", d: "2025-06-16" },
    },
  },
  "nova.xenon": {
    url: "https://www.nova.eu/en/gliders/xenon",
    read: "2026-12-29",
    year: 2021,
    cells: 65,
    sizes: {
      "17": { w: [65, 85], kg: 3.15, en: "D", ar: 6.7, a: 20.24, sp: 11.65, tr: -3562, no: "GS-01-2627-21", d: "2021-03-16" },
      "18": { w: [75, 90], kg: 3.3, en: "D", ar: 6.7, a: 21.49, sp: 12, tr: -3553, no: "GS-01-2626-21", d: "2021-03-16" },
      "20": { w: [80, 105], kg: 3.6, en: "D", ar: 6.7, a: 23.88, sp: 12.67, tr: -3688, no: "GS-01-2717-22", d: "2022-08-04" },
      "22": { w: [95, 115], kg: 3.9, en: "D", ar: 6.7, a: 26.25, sp: 13.26, tr: -3684, no: "GS-01-2718-22", d: "2023-08-01" },
    },
  },
  "nova.xenon-3": {
    url: "https://www.nova.eu/en/gliders/xenon-3",
    read: "2026-12-29",
    cells: 73,
    sizes: {
      XS: { w: [60, 78], kg: 3.05, en: "D", ar: 6.8, a: 20.36, sp: 11.77, tr: -4165, no: "GS-01-3063-26", d: "2026-06-10" },
      S: { w: [70, 88], kg: 3.25, en: "D", ar: 6.8, a: 21.89, sp: 12.2, tr: -4156, no: "GS-01-3064-26", d: "2026-06-10" },
      M: { w: [80, 98], kg: 3.5, en: "D", ar: 6.8, a: 23.49, sp: 12.64, tr: -4164, no: "GS-01-3065-26", d: "2026-06-10" },
      L: { w: [90, 110], kg: 3.8, en: "C", ar: 6.8, a: 25.09, sp: 13.06, tr: -4143, no: "GS-01-3066-26", d: "2026-06-10" },
    },
  },
  "ozone.addict": {
    url: "https://flyozone.com/paragliders/products/gliders/addict",
    read: "2026-12-29",
    cells: 59,
    sizes: {
      XS: { kg: 5, tr: -580, no: "GS-01-1512-06", d: "2006-05-10" },
      S: { kg: 5.3, tr: -528, no: "GS-01-1468-06", d: "2006-01-30" },
      M: { kg: 5.6, tr: -502, no: "GS-01-1445-05", d: "2005-11-22" },
      L: { kg: 6, tr: -517, no: "GS-01-1469-06", d: "2006-01-30" },
      XL: { kg: 6.3, tr: -518, no: "GS-01-1470-06", d: "2006-01-30" },
    },
  },
  "ozone.addict-2": {
    url: "https://flyozone.com/paragliders/products/gliders/addict-2",
    read: "2026-12-29",
    cells: 59,
    sizes: {
      XS: { w: [55, 70], kg: 5.1, ltf: "2", lab: "EAPR", no: "GS-7049/08", d: "2008-07-02" },
      S: { w: [65, 85], kg: 5.4, ltf: "2", tr: -981, no: "GS-01-1725-08", d: "2008-01-07" },
      M: { w: [80, 100], kg: 5.8, ltf: "2" },
      L: { w: [95, 115], kg: 6.2, ltf: "2", tr: -982, no: "GS-01-1723-08", d: "2008-01-07" },
      XL: { w: [110, 135], kg: 6.6, ltf: "2" },
    },
  },
  "ozone.alpina": {
    url: "https://flyozone.com/paragliders/products/gliders/alpina",
    read: "2026-12-29",
    cells: 58,
    sizes: {
      XS: { w: [55, 70], kg: 4.11, en: "C", lab: "Air Turquoise", no: "GS_0465.2011", d: "2011-10-05" },
      S: { w: [65, 85], kg: 4.31, en: "C", lab: "Air Turquoise", no: "GS_0466.2011", d: "2011-10-05" },
      M: { w: [80, 100], kg: 4.51, en: "C", lab: "Air Turquoise", no: "GS_0467.2011", d: "2011-10-05" },
      L: { w: [95, 115], kg: 4.71, en: "C", lab: "Air Turquoise", no: "GS_0468.2011", d: "2011-10-05" },
    },
  },
  "ozone.alpina-2": {
    url: "https://flyozone.com/paragliders/products/gliders/alpina-2",
    read: "2026-12-29",
    sizes: {
      XS: { w: [58, 70], kg: 3.7, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0726.2013", d: "2013-09-25" },
      S: { w: [65, 85], kg: 4, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0727.2013", d: "2013-09-25" },
      MS: { w: [75, 95], kg: 4.2, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0728.2013", d: "2013-09-25" },
      ML: { w: [85, 105], kg: 4.5, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0735.2013", d: "2013-09-25" },
      L: { w: [95, 115], kg: 4.8, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0729.2013", d: "2013-09-25" },
    },
  },
  "ozone.alpina-3": {
    url: "https://flyozone.com/paragliders/products/gliders/alpina-3",
    read: "2026-12-29",
    sizes: {
      XS: { w: [58, 70], kg: 3.9, en: "C", ar: 6 },
      S: { w: [65, 85], kg: 4.15, en: "C", ar: 6 },
      MS: { w: [75, 95], kg: 4.3, en: "C", ar: 6 },
      ML: { w: [85, 105], kg: 4.5, en: "C", ar: 6 },
      L: { w: [95, 115], kg: 4.7, en: "C", ar: 6 },
    },
  },
  "ozone.alpina-4": {
    url: "https://flyozone.com/paragliders/products/gliders/alpina-4",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 3.5, en: "C", ar: 6.05 },
      S: { w: [65, 85], kg: 3.8, en: "C", ar: 6.05 },
      MS: { w: [75, 95], kg: 3.9, en: "C", ar: 6.05 },
      ML: { w: [85, 105], kg: 4.1, en: "C", ar: 6.05 },
      L: { w: [95, 115], kg: 4.3, en: "C", ar: 6.05 },
    },
  },
  "ozone.alpina-4-gt": {
    url: "https://flyozone.com/paragliders/products/gliders/alpina-4-gt",
    read: "2026-12-29",
    cells: 66,
    sizes: {
      XS: { w: [55, 70], kg: 3.91, en: "C", ar: 6.05, a: 19.3, sp: 10.81 },
      S: { w: [65, 85], kg: 4.19, en: "C", ar: 6.05, a: 21.7, sp: 11.46 },
      MS: { w: [75, 95], kg: 4.42, en: "C", ar: 6.05, a: 23.1, sp: 11.83 },
      ML: { w: [85, 105], kg: 4.56, en: "C", ar: 6.05, a: 24.4, sp: 12.16 },
      L: { w: [95, 115], kg: 4.75, en: "C", ar: 6.05, a: 25.7, sp: 12.47 },
      XL: { w: [110, 130], kg: 5.02, en: "C", ar: 6.05, a: 27.6, sp: 12.92 },
    },
  },
  "ozone.alpina-5": {
    url: "https://flyozone.com/paragliders/products/gliders/alpina-5",
    read: "2026-12-29",
    cells: 65,
    sizes: {
      XS: { w: [55, 75], kg: 3.53, en: "C", ar: 6.07, a: 19.3, sp: 10.82 },
      S: { w: [65, 85], kg: 3.75, en: "C", ar: 6.07, a: 21.1, sp: 11.31 },
      MS: { w: [75, 95], kg: 3.96, en: "C", ar: 6.07, a: 22.8, sp: 11.76 },
      ML: { w: [85, 105], kg: 4.15, en: "C", ar: 6.07, a: 24.4, sp: 12.16 },
      L: { w: [95, 115], kg: 4.35, en: "C", ar: 6.07, a: 25.9, sp: 12.53 },
      XL: { w: [110, 130], kg: 4.62, en: "C", ar: 6.07, a: 27.8, sp: 13 },
    },
  },
  "ozone.alta-gt": {
    url: "https://flyozone.com/paragliders/products/gliders/alta-gt",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      XXS: { w: [45, 65], kg: 3.18, en: "A", ar: 5, a: 20.16, sp: 10.05 },
      XS: { w: [55, 75], kg: 3.54, en: "A", ar: 5, a: 22.16, sp: 10.53 },
      S: { w: [65, 85], kg: 3.74, en: "A", ar: 5, a: 24.24, sp: 11.02 },
      M: { w: [80, 100], kg: 4.02, en: "A", ar: 5, a: 26.41, sp: 11.5 },
      L: { w: [95, 115], kg: 4.29, en: "A", ar: 5, a: 28.7, sp: 11.99 },
      XL: { w: [110, 130], kg: 4.55, en: "A", ar: 5, a: 31.2, sp: 12.5 },
    },
  },
  "ozone.atom": {
    sizes: {
      M: { tr: 3207, no: "GS-01-0844-01", d: "2001-03-20" },
      S: { tr: 3257, no: "GS-01-0848-01", d: "2001-03-29" },
      L: { tr: 3258, no: "GS-01-0847-01", d: "2001-03-29" },
      XS: { tr: 3351, no: "GS-01-0928-01", d: "2001-09-19" },
    },
  },
  "ozone.atom-2": {
    url: "https://flyozone.com/paragliders/products/gliders/atom-2",
    read: "2026-12-29",
    cells: 33,
    sizes: {
      XS: { w: [55, 75], ar: 4.86, a: 22.9, sp: 11.57 },
      S: { w: [60, 85], ar: 4.86, a: 25.37, sp: 11.1 },
      M: { w: [80, 100], ar: 4.86, a: 27.52, sp: 11.57 },
      L: { w: [95, 120], ar: 4.86, a: 29.76, sp: 12.03 },
    },
  },
  "ozone.atom-3": {
    url: "https://flyozone.com/paragliders/products/gliders/atom-3",
    read: "2026-12-29",
    sizes: {
      XXS: { w: [49, 70], kg: 3.88, en: "A", ar: 4.26 },
      XS: { w: [55, 75], kg: 4.17, en: "A", ar: 4.26 },
      S: { w: [65, 90], kg: 4.45, en: "A", ar: 4.26 },
      M: { w: [75, 105], kg: 4.76, en: "A", ar: 4.26, lab: "Air Turquoise", no: "GS_0920.2015", d: "2015-02-26", ev: -2872 },
      L: { w: [95, 125], kg: 5.2, en: "A", ar: 4.26 },
    },
  },
  "ozone.buzz": {
    url: "https://flyozone.com/paragliders/products/gliders/buzz",
    read: "2026-12-29",
    cells: 42,
    sizes: {
      XS: { w: [55, 70], kg: 5.2, tr: -330, no: "GS-01-1324-05", d: "2005-02-22" },
      S: { w: [65, 85], kg: 5.5, tr: -281, no: "GS-01-1312-05", d: "2005-01-17" },
      M: { w: [80, 100], kg: 5.8, tr: -264, no: "GS-01-1306-05", d: "2005-01-14" },
      L: { w: [95, 115], kg: 6.2, tr: -280, no: "GS-01-1307-05", d: "2005-01-14" },
      XL: { w: [110, 135], kg: 6.5, tr: -276, no: "GS-01-1308-05", d: "2005-01-14" },
    },
  },
  "ozone.buzz-z": {
    url: "https://flyozone.com/paragliders/products/gliders/buzz-z",
    read: "2026-12-29",
    cells: 45,
    sizes: {
      XS: { w: [55, 70], kg: 4.95, ltf: "1-2", tr: -875, no: "GS-01-1667-07", d: "2007-05-22" },
      S: { w: [65, 85], kg: 5.3, ltf: "1-2", tr: -872, no: "GS-01-1650-07", d: "2007-05-09" },
      MS: { w: [75, 95], kg: 5.65, en: "B", ltf: "1-2" },
      ML: { w: [85, 105], kg: 5.8, en: "B", ltf: "1-2", tr: -871, no: "GS-01-1664-07", d: "2007-05-09" },
      L: { w: [95, 115], kg: 6.1, ltf: "1-2", tr: -870, no: "GS-01-1665-07", d: "2007-05-09" },
      XL: { w: [110, 130], kg: 6.6, ltf: "1-2", tr: -812, no: "GS-01-1666-07", d: "2007-05-09" },
      SM: { tr: -776, no: "GS-01-1637-07", d: "2007-03-15" },
    },
  },
  "ozone.buzz-z3": {
    url: "https://flyozone.com/paragliders/products/gliders/buzz-z3",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 4.8, en: "B", ltf: "1-2", ar: 5.15, lab: "Air Turquoise", no: "GS_0364.2010", d: "2010-08-17" },
      S: { w: [65, 85], kg: 5, en: "B", ltf: "1-2", ar: 5.15, lab: "Air Turquoise", no: "GS_0292.2009", d: "2009-12-17" },
      MS: { w: [75, 95], kg: 5.2, en: "B", ltf: "1-2", ar: 5.15, lab: "Air Turquoise", no: "GS_0293.2009", d: "2009-12-17" },
      ML: { w: [85, 105], kg: 5.4, en: "B", ltf: "1-2", ar: 5.15, lab: "Air Turquoise", no: "GS_0252.2009", d: "2009-12-02" },
      L: { w: [95, 115], kg: 5.6, en: "B", ltf: "1-2", ar: 5.15, lab: "Air Turquoise", no: "GS_0294.2009", d: "2009-12-17" },
      XL: { w: [110, 130], kg: 5.8, en: "B", ltf: "1-2", ar: 5.15, lab: "Air Turquoise", no: "GS_0295.2009", d: "2009-12-17" },
    },
  },
  "ozone.buzz-z4": {
    url: "https://flyozone.com/paragliders/products/gliders/buzz-z4",
    read: "2026-12-29",
    sizes: {
      XS: { w: [58, 70], kg: 4.8, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0640.2012", d: "2013-06-14" },
      S: { w: [65, 85], kg: 5.2, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0641.2012", d: "2013-03-21" },
      MS: { w: [75, 95], kg: 5.4, en: "B", ar: 5.15 },
      ML: { w: [85, 105], kg: 5.6, en: "B", ar: 5.15 },
      L: { w: [95, 115], kg: 6, en: "B", ar: 5.15 },
      XL: { w: [110, 130], kg: 6.4, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0643.2012", d: "2013-03-21" },
    },
  },
  "ozone.buzz-z5": {
    url: "https://flyozone.com/paragliders/products/gliders/buzz-z5",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 4.75, en: "B", ar: 5.16 },
      S: { w: [65, 85], kg: 5, en: "B", ar: 5.16 },
      MS: { w: [75, 95], kg: 5.31, en: "B", ar: 5.16 },
      ML: { w: [85, 105], kg: 5.53, en: "B", ar: 5.16 },
      L: { w: [95, 115], kg: 5.78, en: "B", ar: 5.16 },
      XL: { w: [110, 130], kg: 6.2, en: "B", ar: 5.16 },
    },
  },
  "ozone.buzz-z6": {
    url: "https://flyozone.com/paragliders/products/gliders/buzz-z6",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 4.3, en: "B", ar: 5.16 },
      S: { w: [65, 85], kg: 4.6, en: "B", ar: 5.16 },
      MS: { w: [75, 95], kg: 4.8, en: "B", ar: 5.16 },
      ML: { w: [85, 105], kg: 5.1, en: "B", ar: 5.16, lab: "Air Turquoise", no: "GS_1405.2018", d: "2018-10-25", ev: -3353 },
      L: { w: [95, 115], kg: 5.4, en: "B", ar: 5.16 },
      XL: { w: [110, 130], kg: 5.7, en: "B", ar: 5.16 },
    },
  },
  "vril.one": {
    url: "https://vril-wings.com/vrilone/",
    read: "2027-01-01",
    sizes: {
      "12": { w: [45, 104], kg: 1.1, ar: 5.5 },
      "14": { w: [45, 104], kg: 1.2, ar: 5.5 },
      "16": { w: [45, 104], kg: 1.3, ar: 5.5 },
    },
  },
  "apco.force-sp": {
    read: "2027-01-01",
    sizes: {
      S: { w: [70, 100], kg: 6.2, ar: 5.54 },
      M: { w: [85, 120], kg: 6.6, ar: 5.76 },
      L: { w: [110, 140], kg: 7, ar: 6 },
    },
  },
  "paramania.gtx": {
    url: "https://flyparamania.com/index.php?option=com_content&view=article&id=210&Itemid=100026&lang=en",
    read: "2027-01-01",
    cells: 54,
    sizes: {
      "22": { w: [80, 160] },
      "24": { w: [90, 170] },
    },
  },
  "ozone.buzz-z7": {
    url: "https://flyozone.com/paragliders/products/gliders/buzz-z7",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 4.36, en: "B", ar: 5.15 },
      S: { w: [65, 85], kg: 4.66, en: "B", ar: 5.15 },
      MS: { w: [75, 95], kg: 4.9, en: "B", ar: 5.15 },
      ML: { w: [85, 105], kg: 5.12, en: "B", ar: 5.15 },
      L: { w: [95, 115], kg: 5.43, en: "B", ar: 5.15 },
      XL: { w: [110, 130], kg: 5.74, en: "B", ar: 5.15 },
    },
  },
  "ozone.delta": {
    url: "https://flyozone.com/paragliders/products/gliders/delta",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 5.2, en: "C", ar: 5.85, lab: "Air Turquoise", no: "GS_0345.2010", d: "2010-08-12" },
      S: { w: [65, 85], kg: 5.4, en: "C", ar: 5.85, lab: "Air Turquoise", no: "GS_0346.2010", d: "2010-07-21" },
      M: { w: [80, 100], kg: 5.6, en: "C", ar: 5.85, lab: "Air Turquoise", no: "GS_0342.2010", d: "2010-06-02" },
      L: { w: [95, 115], kg: 5.8, en: "C", ar: 5.85, lab: "Air Turquoise", no: "GS_0347.2010", d: "2010-07-21" },
      XL: { w: [110, 130], kg: 6, en: "C", ar: 5.85, lab: "Air Turquoise", no: "GS_0348.2010", d: "2010-07-21" },
    },
  },
  "ozone.delta-2": {
    url: "https://flyozone.com/paragliders/products/gliders/delta-2",
    read: "2026-12-29",
    sizes: {
      XS: { w: [58, 70], kg: 4.4, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0645.2012", d: "2013-08-28" },
      S: { w: [65, 85], kg: 4.7, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0646.2012", d: "2013-06-04" },
      MS: { w: [75, 95], kg: 5, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0647.2012", d: "2013-03-21" },
      ML: { w: [85, 105], kg: 5.3, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0590.2012", d: "2013-03-21" },
      L: { w: [95, 115], kg: 5.7, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0648.2012", d: "2013-03-21" },
      XL: { w: [110, 130], kg: 6, en: "C", ar: 6, lab: "Air Turquoise", no: "GS_0649.2012", d: "2013-03-21" },
    },
  },
  "ozone.delta-3": {
    url: "https://flyozone.com/paragliders/products/gliders/delta-3",
    read: "2026-12-29",
    sizes: {
      XS: { w: [58, 70], kg: 4.7, en: "C", ar: 6 },
      S: { w: [65, 85], kg: 5, en: "C", ar: 6 },
      MS: { w: [75, 95], kg: 5.28, en: "C", ar: 6 },
      ML: { w: [85, 105], kg: 5.44, en: "C", ar: 6 },
      L: { w: [95, 115], kg: 5.75, en: "C", ar: 6 },
      XL: { w: [110, 130], kg: 6.2, en: "C", ar: 6 },
    },
  },
  "ozone.delta-4": {
    url: "https://flyozone.com/paragliders/products/gliders/delta-4",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 4.5, en: "C", ar: 6.05 },
      S: { w: [65, 85], kg: 4.8, en: "C", ar: 6.05 },
      MS: { w: [75, 95], kg: 5, en: "C", ar: 6.05 },
      ML: { w: [85, 105], kg: 5.3, en: "C", ar: 6.05 },
      L: { w: [95, 115], kg: 5.5, en: "C", ar: 6.05 },
      XL: { w: [110, 130], kg: 5.8, en: "C", ar: 6.05 },
    },
  },
  "ozone.delta-5": {
    url: "https://flyozone.com/paragliders/products/gliders/delta-5",
    read: "2026-12-29",
    cells: 65,
    sizes: {
      XS: { w: [55, 75], kg: 4.58, en: "C", ar: 6.07, a: 19.3, sp: 10.82 },
      S: { w: [65, 85], kg: 4.89, en: "C", ar: 6.07, a: 21.1, sp: 11.31 },
      MS: { w: [75, 95], kg: 5.15, en: "C", ar: 6.07, a: 22.8, sp: 11.76 },
      ML: { w: [85, 105], kg: 5.44, en: "C", ar: 6.07, a: 24.4, sp: 12.16 },
      L: { w: [95, 115], kg: 5.71, en: "C", ar: 6.07, a: 25.9, sp: 12.53 },
      XL: { w: [110, 130], kg: 5.98, en: "C", ar: 6.07, a: 27.8, sp: 13 },
    },
  },
  "ozone.electron": {
    url: "https://flyozone.com/paragliders/products/gliders/electron",
    read: "2026-12-29",
    cells: 43,
    sizes: {
      S: { w: [55, 85], ar: 4.78, a: 24.68, sp: 11.02, tr: 2774, no: "GS-01-0673-99", d: "1999-05-12" },
      M: { w: [80, 100], ar: 4.78, a: 26.78, sp: 11.48, tr: 2757, no: "GS-01-0661-99", d: "1999-04-07" },
      L: { w: [95, 115], ar: 4.78, a: 28.96, sp: 11.94, tr: 2758, no: "GS-01-0666-99", d: "1999-04-20" },
      XL: { w: [110, 130], ar: 4.78, a: 31.24, sp: 12.4, tr: 2899, no: "GS-01-0701-99", d: "1999-09-07" },
    },
  },
  "ozone.element": {
    url: "https://flyozone.com/paragliders/products/gliders/element",
    read: "2026-12-29",
    sizes: {
      XXS: { w: [45, 70], ltf: "1-2", ar: 4.54, lab: "Air Turquoise", no: "GS_0260.2009", d: "2009-08-26" },
      XS: { w: [55, 75], ltf: "1", ar: 4.54, tr: -640, no: "GS-01-1517-06", d: "2006-05-24" },
      S: { w: [65, 90], ltf: "1", ar: 4.54, tr: -605, no: "GS-01-1518-06", d: "2006-05-24" },
      M: { w: [75, 105], ltf: "1", ar: 4.54, tr: -604, no: "GS-01-1519-06", d: "2006-05-24" },
      L: { w: [95, 125], ltf: "1", ar: 4.54, tr: -606, no: "GS-01-1520-06", d: "2006-05-24" },
    },
  },
  "ozone.element-2": {
    url: "https://flyozone.com/paragliders/products/gliders/element-2",
    read: "2026-12-29",
    sizes: {
      XXS: { w: [45, 70], ltf: "1-2", ar: 4.54, lab: "Air Turquoise", no: "GS_0378.2010", d: "2010-12-06" },
      XS: { w: [55, 75], ltf: "1", ar: 4.54, lab: "Air Turquoise", no: "GS_0379.2010", d: "2010-12-06" },
      S: { w: [65, 90], ltf: "1", ar: 4.54, lab: "Air Turquoise", no: "GS_0380.2010", d: "2010-12-06" },
      M: { w: [75, 105], ltf: "1", ar: 4.54, lab: "Air Turquoise", no: "GS_0381.2010", d: "2010-12-06" },
      L: { w: [95, 125], ltf: "1", ar: 4.54, lab: "Air Turquoise", no: "GS_0382.2010", d: "2010-12-06" },
    },
  },
  "ozone.element-3": {
    url: "https://flyozone.com/paragliders/products/gliders/element-3",
    read: "2026-12-29",
    cells: 34,
    sizes: {
      XXS: { w: [45, 70], kg: 3.9, en: "A", ar: 4.54, a: 20, sp: 9.53 },
      XS: { w: [55, 75], kg: 4.2, en: "A", ar: 4.54, a: 22.3, sp: 10.05 },
      S: { w: [65, 90], kg: 4.5, en: "A", ar: 4.54, a: 24.3, sp: 10.5 },
      M: { w: [75, 105], kg: 4.8, en: "A", ar: 4.54, a: 26.3, sp: 10.93 },
      L: { w: [95, 125], kg: 5.3, en: "A", ar: 4.54, a: 29.9, sp: 11.64 },
    },
  },
  "ozone.enzo": {
    url: "https://flyozone.com/paragliders/products/gliders/enzo",
    read: "2026-12-29",
    sizes: {
      S: { w: [90, 105], kg: 5.7, en: "D", ar: 7.55, lab: "Air Turquoise", no: "GS_0543.2012", d: "2012-03-13" },
      M: { w: [100, 115], kg: 5.9, en: "D", ar: 7.55, lab: "Air Turquoise", no: "GS_0504.2011", d: "2012-01-18" },
      L: { w: [110, 125], kg: 6.1, en: "D", ar: 7.55, lab: "Air Turquoise", no: "GS_0544.2012", d: "2012-03-13" },
    },
  },
  "ozone.enzo-2": {
    url: "https://flyozone.com/paragliders/products/gliders/enzo-2",
    read: "2026-12-29",
    cells: 101,
    sizes: {
      XS: { w: [85, 95], kg: 5.7, en: "CCC", ar: 7.55, a: 20.3, sp: 12.4 },
      S: { w: [90, 105], kg: 5.9, en: "CCC", ar: 7.55, a: 22, sp: 12.9 },
      M: { w: [95, 115], kg: 6.1, en: "CCC", ar: 7.55, a: 23.7, sp: 13.4 },
      L: { w: [105, 125], kg: 6.3, en: "CCC", ar: 7.55, a: 25.7, sp: 13.9 },
    },
  },
  "ozone.enzo-3": {
    url: "https://flyozone.com/paragliders/products/gliders/enzo-3",
    read: "2026-12-29",
    sizes: {
      XXS: { w: [80, 90], kg: 5.3, en: "CCC", ar: 7.55 },
      XS: { w: [85, 95], kg: 5.5, en: "CCC", ar: 7.55 },
      S: { w: [90, 105], kg: 5.6, en: "CCC", ar: 7.55 },
      M: { w: [95, 115], kg: 5.9, en: "CCC", ar: 7.55 },
      L: { w: [105, 125], kg: 6.2, en: "CCC", ar: 7.55 },
      XL: { w: [115, 130], kg: 6.4, en: "CCC", ar: 7.55 },
    },
  },
  "ozone.geo": {
    url: "https://flyozone.com/paragliders/products/gliders/geo",
    read: "2026-12-29",
    cells: 39,
    sizes: {
      XS: { w: [55, 70], kg: 3.9, tr: -282, no: "GS-01-1295-04", d: "2004-11-30" },
      S: { w: [65, 85], kg: 4.3, tr: -266, no: "GS-01-1296-04", d: "2004-11-30" },
      M: { w: [80, 100], kg: 4.6, tr: -267, no: "GS-01-1297-04", d: "2004-11-30" },
      L: { w: [95, 115], kg: 4.9, tr: -268, no: "GS-01-1298-04", d: "2004-11-30" },
    },
  },
  "ozone.geo-2": {
    url: "https://flyozone.com/paragliders/products/gliders/geo-ii",
    read: "2026-12-29",
    cells: 45,
    sizes: {
      XS: { w: [55, 70], kg: 4.15, ltf: "1-2", tr: -958, no: "GS-01-1703-07", d: "2007-09-13" },
      S: { w: [65, 85], kg: 4.45, ltf: "1-2", tr: -959, no: "GS-01-1704-07", d: "2007-09-13" },
      MS: { w: [75, 95], kg: 4.75, ltf: "1-2", tr: -953, no: "GS-01-1705-07", d: "2007-09-13" },
      ML: { w: [85, 105], kg: 5.05, ltf: "1-2", tr: -960, no: "GS-01-1706-07", d: "2007-09-13" },
      L: { w: [95, 115], kg: 5.35, ltf: "1-2", tr: -952, no: "GS-01-1707-07", d: "2007-09-13" },
    },
  },
  "ozone.geo-3": {
    url: "https://flyozone.com/paragliders/products/gliders/geo-iii",
    read: "2026-12-29",
    cells: 45,
    sizes: {
      XS: { w: [55, 70], kg: 3.95, en: "A", lab: "Air Turquoise", no: "GS_0354.2010", d: "2010-11-02" },
      S: { w: [65, 85], kg: 4.1, en: "B", lab: "Air Turquoise", no: "GS_0355.2010", d: "2010-11-02" },
      MS: { w: [75, 95], kg: 4.25, en: "B", lab: "Air Turquoise", no: "GS_0356.2010", d: "2010-11-02" },
      ML: { w: [85, 105], kg: 4.4, en: "B", lab: "Air Turquoise", no: "GS_0357.2010", d: "2010-11-26" },
      L: { w: [95, 115], kg: 4.75, en: "B", lab: "Air Turquoise", no: "GS_0358.2010", d: "2010-11-02" },
    },
  },
  "ozone.geo-4": {
    url: "https://flyozone.com/paragliders/products/gliders/geo-4",
    read: "2026-12-29",
    sizes: {
      XS: { w: [58, 70], kg: 3.3, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0730.2013", d: "2013-09-25" },
      S: { w: [65, 85], kg: 3.495, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0737.2013", d: "2013-09-25" },
      MS: { w: [75, 95], kg: 3.675, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0738.2013", d: "2013-09-25" },
      ML: { w: [85, 105], kg: 3.845, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0739.2013", d: "2013-09-25" },
      L: { w: [95, 115], kg: 4.06, en: "B", ar: 5.15, lab: "Air Turquoise", no: "GS_0740.2013", d: "2013-09-25" },
    },
  },
  "ozone.geo-5": {
    url: "https://flyozone.com/paragliders/products/gliders/geo-5",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 3.6, en: "B", ar: 5.16 },
      S: { w: [65, 85], kg: 3.85, en: "B", ar: 5.16 },
      MS: { w: [75, 95], kg: 4, en: "B", ar: 5.16 },
      ML: { w: [85, 105], kg: 4.2, en: "B", ar: 5.16 },
      L: { w: [95, 115], kg: 4.45, en: "B", ar: 5.16 },
    },
  },
  "ozone.geo-6": {
    url: "https://flyozone.com/paragliders/products/gliders/geo-6",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 3.3, en: "B", ar: 5.16 },
      S: { w: [65, 85], kg: 3.5, en: "B", ar: 5.16 },
      MS: { w: [75, 95], kg: 3.7, en: "B", ar: 5.16 },
      ML: { w: [85, 105], kg: 3.9, en: "B", ar: 5.16 },
      L: { w: [95, 115], kg: 4.1, en: "B", ar: 5.16 },
    },
  },
  "ozone.geo-7": {
    url: "https://flyozone.com/paragliders/products/gliders/geo-7",
    read: "2026-12-29",
    cells: 48,
    sizes: {
      XS: { w: [55, 70], kg: 3.34, en: "B", ar: 5.16, a: 22.2, sp: 10.69 },
      S: { w: [65, 85], kg: 3.59, en: "B", ar: 5.16, a: 24.1, sp: 11.14 },
      MS: { w: [75, 95], kg: 3.66, en: "B", ar: 5.16, a: 25.8, sp: 11.52 },
      ML: { w: [85, 105], kg: 3.87, en: "B", ar: 5.16, a: 27.3, sp: 11.85 },
      L: { w: [95, 115], kg: 4.11, en: "B", ar: 5.16, a: 29, sp: 12.22 },
    },
  },
  "ozone.jomo": {
    url: "https://flyozone.com/paragliders/products/gliders/jomo",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      XS: { w: [55, 70], kg: 3.35, en: "A", ar: 4.9, a: 22, sp: 10.39 },
      S: { w: [65, 85], kg: 3.6, en: "A", ar: 4.9, a: 23.9, sp: 10.83 },
      M: { w: [80, 100], kg: 3.8, en: "A", ar: 4.9, a: 26, sp: 11.29 },
      L: { w: [95, 115], kg: 3.98, en: "A", ar: 4.9, a: 28.3, sp: 11.77 },
      XL: { w: [110, 130], kg: 4.27, en: "A", ar: 4.9, a: 30.7, sp: 12.27 },
    },
  },
  "ozone.jomo-2": {
    url: "https://flyozone.com/paragliders/products/gliders/jomo-2",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      XS: { w: [60, 75], kg: 3.3, en: "A", ar: 4.91, a: 22.4, sp: 10.48 },
      S: { w: [65, 85], kg: 3.5, en: "A", ar: 4.91, a: 24.3, sp: 10.92 },
      M: { w: [80, 100], kg: 3.8, en: "A", ar: 4.9, a: 26.4, sp: 11.39 },
      L: { w: [95, 115], kg: 4, en: "A", ar: 4.9, a: 28.72, sp: 11.87 },
    },
  },
  "ozone.lm-4": {
    url: "https://flyozone.com/paragliders/products/gliders/lm4",
    read: "2026-12-29",
    cells: 63,
    sizes: {
      S: { w: [65, 85], kg: 4.57, en: "D", lab: "Air Turquoise", no: "GS_0527.2012", d: "2012-01-31" },
      MS: { w: [80, 95], kg: 4.77, en: "D", lab: "Air Turquoise", no: "GS_0528.2012", d: "2012-01-31" },
      ML: { w: [90, 105], kg: 4.87, en: "D", lab: "Air Turquoise", no: "GS_0529.2012", d: "2012-01-31" },
      L: { w: [100, 120], kg: 5.07, en: "D", lab: "Air Turquoise", no: "GS_0530.2012", d: "2012-01-31" },
    },
  },
  "ozone.lm-5": {
    url: "https://flyozone.com/paragliders/products/gliders/lm5",
    read: "2026-12-29",
    cells: 62,
    sizes: {
      S: { w: [65, 85], kg: 3.25, en: "D", lab: "Air Turquoise", no: "GS_0722.2013", d: "2013-07-03" },
      MS: { w: [80, 95], kg: 3.35, en: "D", lab: "Air Turquoise", no: "GS_0723.2013", d: "2013-06-13" },
      ML: { w: [90, 105], kg: 3.55, en: "D", lab: "Air Turquoise", no: "GS_0724.2013", d: "2013-07-03" },
    },
  },
  "ozone.lm-6": {
    url: "https://flyozone.com/paragliders/products/gliders/lm6",
    read: "2026-12-29",
    cells: 66,
    sizes: {
      S: { w: [65, 85], kg: 3.89, en: "D", ar: 6.9, a: 22, sp: 12.35 },
      MS: { w: [80, 95], kg: 4.06, en: "D", ar: 6.9, a: 23.3, sp: 12.69 },
      ML: { w: [90, 105], kg: 4.22, en: "D", ar: 6.9, a: 24.6, sp: 13.04 },
      L: { w: [100, 120], kg: 4.4, en: "D", ar: 6.9, a: 26, sp: 13.43 },
    },
  },
  "ozone.lm-7": {
    url: "https://flyozone.com/paragliders/products/gliders/lm7",
    read: "2026-12-29",
    cells: 78,
    sizes: {
      XS: { w: [60, 75], kg: 4, en: "D", ar: 6.5, a: 19.3, sp: 11.2 },
      S: { w: [70, 85], kg: 4.3, en: "D", ar: 6.5, a: 20.9, sp: 11.6 },
      MS: { w: [80, 95], kg: 4.5, en: "D", ar: 6.5, a: 22.6, sp: 12.1 },
      ML: { w: [90, 105], kg: 4.7, en: "D", ar: 6.5, a: 24.2, sp: 12.5 },
      L: { w: [100, 115], kg: 5, en: "D", ar: 6.5, a: 25.7, sp: 12.9 },
    },
  },
  "ozone.lyght": {
    url: "https://flyozone.com/paragliders/products/gliders/lyght",
    read: "2026-12-29",
    cells: 71,
    sizes: {
      XS: { w: [60, 75], kg: 3.55, en: "C", ar: 6.5, a: 19.1, sp: 11.1 },
      S: { w: [70, 85], kg: 3.72, en: "C", ar: 6.5, a: 20.7, sp: 11.6 },
      MS: { w: [80, 95], kg: 3.95, en: "C", ar: 6.5, a: 22.3, sp: 12 },
      ML: { w: [90, 105], kg: 4.16, en: "C", ar: 6.5, a: 23.9, sp: 12.5 },
      L: { w: [100, 115], kg: 4.4, en: "C", ar: 6.5, a: 25.5, sp: 12.9 },
    },
  },
  "ozone.mag2lite": {
    url: "https://flyozone.com/paragliders/products/gliders/mag2lite",
    read: "2026-12-29",
    cells: 52,
    sizes: {
      "38": { w: [110, 185], kg: 6.95, en: "B", ar: 5.25, a: 38, sp: 14.12, lab: "Air Turquoise", no: "GS_0677.2013", d: "2013-02-06" },
      "41": { w: [130, 220], kg: 7.31, en: "B", ar: 5.25, a: 41, sp: 14.67, lab: "Air Turquoise", no: "GS_0644.2012", d: "2013-02-04" },
    },
  },
  "ozone.magnum": {
    url: "https://flyozone.com/paragliders/products/gliders/magnum",
    read: "2026-12-29",
    cells: 46,
    sizes: {
      "38": { lab: "EAPR", no: "GS-7166/09", d: "2009-04-14" },
      "46": { w: [130, 220], kg: 8.2, ltf: "1-2" },
    },
  },
  "ozone.magnum-2": {
    url: "https://flyozone.com/paragliders/products/gliders/magnum-2",
    read: "2026-12-29",
    sizes: {
      "38": { w: [110, 185], kg: 8, en: "B", ar: 5.25, lab: "Air Turquoise", no: "GS_0559.2012", d: "2012-05-23" },
      "41": { w: [130, 220], kg: 8.37, en: "B", ar: 5.25, lab: "Air Turquoise", no: "GS_0542.2012", d: "2012-05-23" },
    },
  },
  "ozone.magnum-3": {
    url: "https://flyozone.com/paragliders/products/gliders/magnum-3",
    read: "2026-12-29",
    cells: 54,
    sizes: {
      "38": { w: [110, 185], kg: 7.3, en: "B", ar: 5.2, a: 38.2, sp: 14.1 },
      "41": { w: [130, 220], kg: 7.7, en: "B", ar: 5.2, a: 41.2, sp: 14.7 },
    },
  },
  "ozone.magnum-4": {
    url: "https://flyozone.com/paragliders/products/gliders/magnum-4",
    read: "2026-12-29",
    cells: 54,
    sizes: {
      "38": { w: [110, 190], kg: 7.44, en: "B", ar: 5.45, a: 38.1, sp: 14.41 },
      "41": { w: [130, 220], kg: 7.85, en: "B", ar: 5.45, a: 41.1, sp: 14.96 },
      "44": { w: [140, 239], kg: 8.34, en: "B", ar: 5.45, a: 44.1, sp: 15.51 },
    },
  },
  "ozone.mantra": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra",
    read: "2026-12-29",
    cells: 59,
    sizes: {
      S: { w: [70, 87], kg: 5.3, tr: -378, no: "GS-01-1380-05", d: "2005-06-20" },
      M: { w: [82, 102], kg: 5.6, tr: -376, no: "GS-01-1381-05", d: "2005-06-20" },
      L: { w: [97, 117], kg: 6, tr: -377, no: "GS-01-1382-05", d: "2005-06-20" },
      XL: { w: [112, 135], kg: 6.3, tr: -404, no: "GS-01-1387-05", d: "2005-07-05" },
    },
  },
  "ozone.mantra-2": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra-m2",
    read: "2026-12-29",
    cells: 59,
    sizes: {
      S: { kg: 5.5, ltf: "2-3", tr: -706, no: "GS-01-1629-07", d: "2007-03-07" },
      M: { w: [82, 102], kg: 5.8, ltf: "2-3", tr: -704, no: "GS-01-1572-06", d: "2006-12-01" },
      L: { w: [97, 117], kg: 6.1, ltf: "2-3", tr: -707, no: "GS-01-1630-07", d: "2007-03-07" },
    },
  },
  "ozone.mantra-m3": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra-m3",
    read: "2026-12-29",
    cells: 63,
    sizes: {
      S: { kg: 5.8, ltf: "2-3", lab: "Air Turquoise", no: "GS_0227.2009", d: "2009-06-07" },
      M: { w: [82, 102], kg: 6, ltf: "2-3", lab: "Air Turquoise", no: "GS_0219.2009", d: "2009-06-07" },
      L: { w: [97, 117], kg: 6.2, ltf: "2-3", lab: "Air Turquoise", no: "GS_0228.2009", d: "2009-06-07" },
    },
  },
  "ozone.mantra-m4": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra-m4",
    read: "2026-12-29",
    cells: 63,
    sizes: {
      S: { w: [65, 85], kg: 5.6, en: "D", lab: "Air Turquoise", no: "GS_0402.2011", d: "2011-05-11" },
      MS: { w: [80, 95], kg: 5.8, en: "D", lab: "Air Turquoise", no: "GS_0403.2011", d: "2011-03-25" },
      ML: { w: [90, 105], kg: 5.9, en: "D", lab: "Air Turquoise", no: "GS_0404.2011", d: "2011-02-23" },
      L: { w: [100, 120], kg: 6.1, en: "D", lab: "Air Turquoise", no: "GS_0405.2011", d: "2011-03-25" },
      XL: { w: [115, 130], kg: 6.3, en: "D", lab: "Air Turquoise", no: "GS_0453.2011", d: "2011-07-22" },
    },
  },
  "ozone.mantra-m6": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra-m6",
    read: "2026-12-29",
    sizes: {
      S: { w: [65, 85], kg: 5.1, en: "D", ar: 6.9 },
      MS: { w: [80, 95], kg: 5.35, en: "D", ar: 6.9, lab: "Air Turquoise", no: "GS_0764.2013", d: "2013-12-28" },
      ML: { w: [90, 105], kg: 5.55, en: "D", ar: 6.9 },
      L: { w: [100, 120], kg: 5.85, en: "D", ar: 6.9 },
    },
  },
  "ozone.mantra-m7": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra-m7",
    read: "2026-12-29",
    sizes: {
      XS: { w: [60, 75], kg: 4.6, en: "D", ar: 6.5 },
      S: { w: [70, 85], kg: 4.9, en: "D", ar: 6.5 },
      MS: { w: [80, 95], kg: 5.2, en: "D", ar: 6.5 },
      ML: { w: [90, 105], kg: 5.5, en: "D", ar: 6.5 },
      L: { w: [100, 115], kg: 5.6, en: "D", ar: 6.5 },
      XL: { w: [110, 130], kg: 6, en: "D", ar: 6.5 },
    },
  },
  "ozone.mojo": {
    url: "https://flyozone.com/paragliders/products/gliders/mojo",
    read: "2026-12-29",
    cells: 39,
    sizes: {
      XS: { w: [55, 70], kg: 5, tr: -129, no: "GS-01-1259-04", d: "2004-06-30" },
      S: { w: [65, 85], kg: 5.25, tr: -126, no: "GS-01-1228-04", d: "2004-05-03" },
      M: { w: [80, 100], kg: 5.5, tr: -100, no: "GS-01-1194-04", d: "2004-02-20" },
      L: { w: [95, 115], kg: 6, tr: -127, no: "GS-01-1227-04", d: "2004-05-03" },
      XL: { w: [110, 135], kg: 6.5, tr: -128, no: "GS-01-1260-04", d: "2004-06-30" },
    },
  },
  "ozone.mojo-2": {
    url: "https://flyozone.com/paragliders/products/gliders/mojo-2",
    read: "2026-12-29",
    cells: 39,
    sizes: {
      XS: { w: [55, 70], en: "B", ltf: "1", ar: 5.02, a: 22.8, sp: 10.67, tr: -800, no: "GS-01-1622-07", d: "2007-03-02" },
      S: { w: [65, 85], en: "B", ltf: "1", ar: 5.02, a: 25.1, sp: 11.2, tr: -741, no: "GS-01-1624-07", d: "2007-03-02" },
      M: { w: [80, 100], kg: 5.8, en: "A", ltf: "1", ar: 5.02, a: 27.4, sp: 11.73, tr: -703, no: "GS-01-1625-07", d: "2007-03-02" },
      L: { w: [95, 115], en: "B", ltf: "1", ar: 5.02, a: 29.7, sp: 12.18, tr: -742, no: "GS-01-1626-07", d: "2007-03-02" },
      XL: { w: [110, 135], en: "B", ltf: "1", ar: 5.02, a: 32, sp: 12.64, tr: -696, no: "GS-01-1627-07", d: "2007-03-02" },
    },
  },
  "ozone.mojo-3": {
    url: "https://flyozone.com/paragliders/products/gliders/mojo-3",
    read: "2026-12-29",
    cells: 39,
    sizes: {
      XS: { w: [55, 70], kg: 5.5, en: "B", ltf: "1", ar: 5.01, a: 22.8, sp: 10.68, lab: "Air Turquoise", no: "GS_0244.2009", d: "2009-06-16" },
      S: { w: [65, 85], kg: 5.8, en: "B", ltf: "1", ar: 5.01, a: 25.19, sp: 11.23, lab: "Air Turquoise", no: "GS_0224.2009", d: "2009-06-07" },
      M: { w: [80, 100], kg: 6.1, en: "B", ltf: "1", ar: 5.01, a: 27.49, sp: 11.73, lab: "Air Turquoise", no: "GS_0218.2009", d: "2009-06-07", ev: -1486 },
      L: { w: [95, 115], kg: 6.24, en: "A", ltf: "1", ar: 5.01, a: 29.79, sp: 12.21, lab: "Air Turquoise", no: "GS_0225.2009", d: "2009-06-07" },
      XL: { w: [110, 135], kg: 6.7, en: "B", ltf: "1", ar: 5.01, a: 32, sp: 12.66, lab: "Air Turquoise", no: "GS_0245.2009", d: "2009-06-16" },
    },
  },
  "ozone.mojo-4": {
    url: "https://flyozone.com/paragliders/products/gliders/mojo-4",
    read: "2026-12-29",
    cells: 39,
    sizes: {
      XS: { w: [55, 70], kg: 4.5, en: "A", ar: 5, a: 22.2, sp: 10.54, lab: "Air Turquoise", no: "GS_0555.2012", d: "2012-05-16" },
      S: { w: [65, 85], kg: 5, en: "A", ar: 5, a: 24.3, sp: 11.03, lab: "Air Turquoise", no: "GS_0556.2012", d: "2012-04-09" },
      M: { w: [80, 100], kg: 5.45, en: "A", ar: 5, a: 26.5, sp: 11.52, lab: "Air Turquoise", no: "GS_0531.2012", d: "2012-01-20" },
      L: { w: [95, 115], kg: 5.7, en: "A", ar: 5, a: 28.7, sp: 11.98, lab: "Air Turquoise", no: "GS_0557.2012", d: "2012-04-09", ev: -2135 },
      XL: { w: [110, 135], kg: 6, en: "A", ar: 5, a: 31, sp: 12.45, lab: "Air Turquoise", no: "GS_0558.2012", d: "2012-04-09" },
    },
  },
  "ozone.mojo-5": {
    url: "https://flyozone.com/paragliders/products/gliders/mojo-5",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 4.5, en: "A", ar: 4.9 },
      S: { w: [65, 85], kg: 4.77, en: "A", ar: 4.9 },
      M: { w: [80, 100], kg: 5.03, en: "A", ar: 4.9, lab: "Air Turquoise", no: "GS_0922.2015", d: "2015-02-15", ev: -2839 },
      L: { w: [95, 115], kg: 5.45, en: "A", ar: 4.9 },
      XL: { w: [110, 130], kg: 5.83, en: "A", ar: 4.9 },
    },
  },
  "ozone.mojo-6": {
    url: "https://flyozone.com/paragliders/products/gliders/mojo-6",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      XS: { w: [60, 75], kg: 4.3, en: "A", ar: 4.91, a: 22.4, sp: 10.48 },
      S: { w: [65, 85], kg: 4.7, en: "A", ar: 4.91, a: 24.3, sp: 10.92 },
      M: { w: [80, 100], kg: 4.9, en: "A", ar: 4.91, a: 26.4, sp: 11.39 },
      L: { w: [95, 115], kg: 5.3, en: "A", ar: 4.91, a: 28.7, sp: 11.88 },
      XL: { w: [110, 130], kg: 5.8, en: "A", ar: 4.91, a: 31.2, sp: 12.48 },
    },
  },
  "ozone.moxie": {
    url: "https://flyozone.com/paragliders/products/gliders/moxie",
    read: "2026-12-29",
    cells: 38,
    sizes: {
      XXS: { w: [45, 65], kg: 4.16, en: "A", ar: 4.81, a: 20.4, sp: 9.9 },
      XS: { w: [55, 75], kg: 4.48, en: "A", ar: 4.81, a: 22.4, sp: 10.38 },
      S: { w: [60, 90], kg: 4.82, en: "A", ar: 4.81, a: 24.33, sp: 10.81 },
      M: { w: [75, 105], kg: 5.05, en: "A", ar: 4.81, a: 26.47, sp: 11.28 },
      L: { w: [90, 120], kg: 5.49, en: "A", ar: 4.81, a: 28.76, sp: 11.76 },
      XL: { w: [105, 135], kg: 5.9, en: "A", ar: 4.81, a: 31.3, sp: 12.26 },
    },
  },
  "ozone.octane": {
    url: "https://flyozone.com/paragliders/products/gliders/octane",
    read: "2026-12-29",
    cells: 53,
    sizes: {
      S: { w: [65, 85], ar: 5.16, a: 24.78, sp: 11.31, tr: 3044, no: "GS-01-0771-00", d: "2000-06-06" },
      M: { w: [80, 100], ar: 5.16, a: 26.89, sp: 11.78, tr: 3024, no: "GS-01-0760-00", d: "2000-05-04" },
      L: { w: [95, 115], ar: 5.16, a: 29.08, sp: 12.25, tr: 3043, no: "GS-01-0770-00", d: "2000-06-06" },
      XL: { w: [110, 135], ar: 5.16, a: 31.36, sp: 12.72, tr: 3057, no: "GS-01-0769-00", d: "2000-06-06" },
    },
  },
  "ozone.octane-2": {
    url: "https://flyozone.com/paragliders/products/gliders/octane-2",
    read: "2026-12-29",
    cells: 44,
    sizes: {
      "20": { kg: 5, ar: 5.2, a: 20, sp: 10.2 },
      "22": { w: [55, 90], kg: 5.3, en: "C", ar: 5.2, a: 21.6, sp: 10.6, lab: "Air Turquoise", no: "GS_0744.2013", d: "2013-09-06" },
      "25": { w: [65, 105], kg: 5.5, en: "C", ar: 5.2, a: 24.2, sp: 11.2, lab: "Air Turquoise", no: "GS_0745.2013", d: "2013-09-06" },
    },
  },
  "ozone.photon": {
    url: "https://flyozone.com/paragliders/products/gliders/photon",
    read: "2026-12-29",
    sizes: {
      XS: { w: [60, 75], kg: 4.28, en: "C", ar: 6.5 },
      S: { w: [70, 85], kg: 4.47, en: "C", ar: 6.5 },
      MS: { w: [80, 95], kg: 4.75, en: "C", ar: 6.5 },
      ML: { w: [90, 105], kg: 5, en: "C", ar: 6.5 },
      L: { w: [100, 115], kg: 5.27, en: "C", ar: 6.5 },
      XL: { w: [110, 130], kg: 5.55, en: "C", ar: 6.5 },
    },
  },
  "ozone.proton": {
    url: "https://flyozone.com/paragliders/products/gliders/proton",
    read: "2026-12-29",
    cells: 65,
    sizes: {
      S: { w: [60, 85], ar: 5.72, a: 23.09, sp: 11.49, tr: 2890, no: "GS-01-0685-99", d: "1999-07-14" },
      M: { w: [80, 105], ar: 5.72, a: 25.58, sp: 12.09, tr: 2760, no: "GS-01-0662-99", d: "1999-04-07" },
      L: { w: [100, 125], ar: 5.72, a: 28.7, sp: 12.82, tr: 2759, no: "GS-01-0663-99", d: "1999-04-07" },
    },
  },
  "ozone.proton-gt": {
    url: "https://flyozone.com/paragliders/products/gliders/proton-gt",
    read: "2026-12-29",
    cells: 61,
    sizes: {
      S: { w: [65, 85], ar: 5.85, a: 25.2, sp: 12.09, tr: 3336, no: "GS-01-0876-01", d: "2001-06-05" },
      M: { w: [80, 100], ar: 5.85, a: 26.86, sp: 12.53, tr: 3246, no: "GS-01-0851-01", d: "2001-04-11" },
      L: { w: [95, 115], ar: 5.85, a: 28.5, sp: 12.92, tr: 3285, no: "GS-01-0874-01", d: "2001-06-05" },
      XL: { w: [110, 135], ar: 5.85, a: 30, sp: 13.26, tr: 3337, no: "GS-01-0875-01", d: "2001-06-05" },
    },
  },
  "ozone.r10": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra-r10",
    read: "2026-12-29",
    cells: 73,
    sizes: {
      S: { w: [90, 100], kg: 5.6, ar: 7.3, a: 22.9 },
      M: { w: [100, 110], kg: 5.8, ar: 7.3, a: 24.7 },
      L: { w: [110, 120], kg: 6, ar: 7.3, a: 26.7 },
    },
  },
  "ozone.r11": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra-r11",
    read: "2026-12-29",
    cells: 82,
    sizes: {
      XXS: { w: [75, 85], kg: 5.4, ar: 7.55, a: 19.5 },
      XS: { w: [80, 90], kg: 5.6, ar: 7.55, a: 20.7 },
      S: { w: [90, 100], kg: 5.5, ar: 7.55, a: 22 },
      M: { w: [100, 110], kg: 5.7, ar: 7.55, a: 23.7 },
      L: { w: [110, 120], kg: 5.9, ar: 7.55, a: 25.7 },
      XL: { w: [120, 130], kg: 6.1, ar: 7.55, a: 27.6 },
    },
  },
  "ozone.r12": {
    url: "https://flyozone.com/paragliders/products/gliders/mantra-r12",
    read: "2026-12-29",
    cells: 82,
    sizes: {
      XS: { w: [80, 95], kg: 5.6, ar: 7.55, a: 20.7, sp: 12.5 },
      S: { w: [90, 105], kg: 5.8, ar: 7.55, a: 22, sp: 12.9 },
      M: { w: [100, 115], kg: 6, ar: 7.55, a: 23.7, sp: 13.4 },
      L: { w: [110, 125], kg: 6.2, ar: 7.55, a: 25.7, sp: 13.9 },
    },
  },
  "ozone.rush": {
    url: "https://flyozone.com/paragliders/products/gliders/rush",
    read: "2026-12-29",
    cells: 46,
    sizes: {
      XS: { w: [55, 75], kg: 5.3, tr: -307, no: "GS-01-1315-05", d: "2005-01-26" },
      S: { w: [70, 90], kg: 5.6, tr: -279, no: "GS-01-1311-05", d: "2005-01-17" },
      M: { w: [85, 105], kg: 5.9, tr: -265, no: "GS-01-1309-05", d: "2005-01-14" },
      L: { w: [100, 120], kg: 6.3, tr: -278, no: "GS-01-1314-05", d: "2005-01-26" },
      XL: { w: [115, 135], kg: 6.6, tr: -277, no: "GS-01-1310-05", d: "2005-01-14" },
    },
  },
  "ozone.rush-2": {
    url: "https://flyozone.com/paragliders/products/gliders/rush-2",
    read: "2026-12-29",
    cells: 51,
    sizes: {
      XS: { w: [55, 75], kg: 5, en: "B", ltf: "2", lab: "Air Turquoise", no: "GS_0151.2008", d: "2009-08-19" },
      S: { w: [70, 90], kg: 5.3, en: "B", ltf: "1-2", lab: "EAPR", no: "GS-7039/08", d: "2008-05-06" },
      M: { w: [85, 105], kg: 5.6, en: "B", ltf: "1-2", lab: "EAPR", no: "GS-7038/08", d: "2008-05-06" },
      L: { w: [100, 120], kg: 5.95, en: "B", ltf: "1-2", lab: "EAPR", no: "GS-7037/08", d: "2008-05-06" },
      XL: { w: [115, 135], kg: 6.3, en: "B", ltf: "1-2", lab: "Air Turquoise", no: "GS_0150.2008", d: "2009-08-19" },
    },
  },
  "ozone.rush-3": {
    url: "https://flyozone.com/paragliders/products/gliders/rush-3",
    read: "2026-12-29",
    cells: 51,
    sizes: {
      XS: { w: [55, 75], kg: 5.2, en: "C", lab: "Air Turquoise", no: "GS_0397.2011", d: "2011-07-22" },
      S: { w: [70, 90], kg: 5.4, en: "B", lab: "Air Turquoise", no: "GS_0398.2011", d: "2011-03-25" },
      M: { w: [85, 105], kg: 5.6, en: "B", lab: "Air Turquoise", no: "GS_0399.2011", d: "2011-03-18", ev: -1818 },
      L: { w: [100, 120], kg: 5.8, en: "B", lab: "Air Turquoise", no: "GS_0400.2011", d: "2011-04-15" },
      XL: { w: [115, 130], kg: 6, en: "B", lab: "Air Turquoise", no: "GS_0401.2011", d: "2011-05-11" },
    },
  },
  "ozone.rush-4": {
    url: "https://flyozone.com/paragliders/products/gliders/rush-4",
    read: "2026-12-29",
    sizes: {
      XS: { kg: 4.9, en: "B", ar: 5.55 },
      S: { kg: 5.2, en: "B", ar: 5.55 },
      MS: { kg: 5.5, en: "B", ar: 5.55 },
      ML: { kg: 5.7, en: "B", ar: 5.55, lab: "Air Turquoise", no: "GS_0805.2013", d: "2014-03-10", ev: -2723 },
      L: { kg: 6, en: "B", ar: 5.55 },
      XL: { kg: 6.3, en: "B", ar: 5.55 },
    },
  },
  "ozone.rush-5": {
    url: "https://flyozone.com/paragliders/products/gliders/rush-5",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 4.6, en: "B", ar: 5.55 },
      S: { w: [65, 85], kg: 5, en: "B", ar: 5.55 },
      MS: { w: [75, 95], kg: 5.2, en: "B", ar: 5.55 },
      ML: { w: [85, 105], kg: 5.5, en: "B", ar: 5.55 },
      L: { w: [95, 115], kg: 5.7, en: "B", ar: 5.55 },
      XL: { w: [110, 130], kg: 6.2, en: "B", ar: 5.55 },
    },
  },
  "ozone.rush-6": {
    url: "https://flyozone.com/paragliders/products/gliders/rush-6",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 72], kg: 4.32, en: "B", ar: 5.7 },
      S: { w: [65, 85], kg: 4.74, en: "B", ar: 5.7 },
      MS: { w: [75, 95], kg: 4.96, en: "B", ar: 5.7 },
      ML: { w: [85, 105], kg: 5.19, en: "B", ar: 5.7 },
      L: { w: [95, 115], kg: 5.39, en: "B", ar: 5.7 },
      XL: { w: [110, 130], kg: 5.65, en: "B", ar: 5.7 },
    },
  },
  "ozone.speedster": {
    sizes: {
      "24": { lab: "Air Turquoise", no: "GS_0406.2011", d: "2011-05-11" },
      "26": { lab: "Air Turquoise", no: "GS_0407.2011", d: "2011-02-23" },
      "28": { lab: "Air Turquoise", no: "GS_0408.2011", d: "2011-05-11" },
      "30": { lab: "Air Turquoise", no: "GS_0409.2011", d: "2011-05-11" },
      "33": { lab: "Air Turquoise", no: "GS_0454.2011", d: "2011-07-22" },
    },
  },
  "ozone.swift": {
    url: "https://flyozone.com/paragliders/products/gliders/swift",
    read: "2026-12-29",
    cells: 51,
    sizes: {
      XS: { w: [55, 75], kg: 3.6, en: "B", ltf: "1-2", lab: "Air Turquoise", no: "GS_0249.2009", d: "2009-07-28" },
      S: { w: [70, 90], kg: 3.8, en: "B", ltf: "1-2", lab: "Air Turquoise", no: "GS_0250.2009", d: "2009-07-28" },
      M: { w: [85, 105], kg: 4, en: "B", ltf: "1-2", lab: "Air Turquoise", no: "GS_0248.2009", d: "2009-07-28" },
      L: { w: [100, 120], kg: 4.2, en: "B", ltf: "1-2", lab: "Air Turquoise", no: "GS_0251.2009", d: "2009-07-28" },
    },
  },
  "ozone.swift-2": {
    url: "https://flyozone.com/paragliders/products/gliders/swift-2",
    read: "2026-12-29",
    cells: 51,
    sizes: {
      XS: { w: [55, 75], kg: 4, en: "C", lab: "Air Turquoise", no: "GS_0469.2011", d: "2011-10-09" },
      S: { w: [70, 90], kg: 4.3, en: "B", lab: "Air Turquoise", no: "GS_0470.2011", d: "2011-10-09" },
      M: { w: [85, 105], kg: 4.55, en: "B", lab: "Air Turquoise", no: "GS_0471.2011", d: "2011-10-09" },
      L: { w: [100, 120], kg: 4.85, en: "B", lab: "Air Turquoise", no: "GS_0472.2011", d: "2011-10-09" },
    },
  },
  "ozone.swift-4": {
    url: "https://flyozone.com/paragliders/products/gliders/swift-4",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 3.74, en: "B", ar: 5.55 },
      S: { w: [65, 85], kg: 4.05, en: "B", ar: 5.55 },
      MS: { w: [75, 95], kg: 4.19, en: "B", ar: 5.55 },
      ML: { w: [85, 105], kg: 4.35, en: "B", ar: 5.55 },
      L: { w: [95, 115], kg: 4.55, en: "B", ar: 5.55 },
    },
  },
  "ozone.swift-5": {
    url: "https://flyozone.com/paragliders/products/gliders/swift-5",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], kg: 3.3, en: "B", ar: 5.55 },
      S: { w: [65, 85], kg: 3.6, en: "B", ar: 5.55 },
      MS: { w: [75, 95], kg: 3.8, en: "B", ar: 5.55 },
      ML: { w: [85, 105], kg: 3.9, en: "B", ar: 5.55 },
      L: { w: [95, 115], kg: 4.1, en: "B", ar: 5.55 },
    },
  },
  "ozone.swift-6": {
    url: "https://flyozone.com/paragliders/products/gliders/swift-6",
    read: "2026-12-29",
    cells: 62,
    sizes: {
      XS: { w: [55, 72], kg: 3.57, en: "B", ar: 5.7, a: 20.05, sp: 10.69 },
      S: { w: [65, 85], kg: 3.88, en: "B", ar: 5.7, a: 22.54, sp: 11.34 },
      MS: { w: [75, 95], kg: 4.11, en: "B", ar: 5.7, a: 24.04, sp: 11.71 },
      ML: { w: [85, 105], kg: 4.27, en: "B", ar: 5.7, a: 25.38, sp: 12.03 },
      L: { w: [95, 115], kg: 4.41, en: "B", ar: 5.7, a: 26.7, sp: 12.34 },
    },
  },
  "ozone.swiftmax": {
    url: "https://flyozone.com/paragliders/products/gliders/swiftmax",
    read: "2026-12-29",
    cells: 57,
    sizes: {
      "38": { w: [110, 185], kg: 6.38, en: "C", ar: 5.55, a: 38, sp: 14.52 },
      "41": { w: [150, 210], kg: 7, en: "C", ar: 5.55, a: 41, sp: 15.09 },
    },
  },
  "ozone.swiftmax-2": {
    url: "https://flyozone.com/paragliders/products/gliders/swiftmax-2",
    read: "2026-12-29",
    cells: 57,
    sizes: {
      "41": { w: [120, 230], kg: 7.12, en: "B", ar: 5.55, a: 41, sp: 15.09 },
    },
  },
  "ozone.trickster": {
    url: "https://flyozone.com/paragliders/products/gliders/trickster",
    read: "2026-12-29",
    cells: 50,
    sizes: {
      "17": { w: [70, 90], ar: 5.6, a: 17, sp: 9.7 },
      "20": { w: [90, 110], ar: 5.6, a: 20, sp: 10.6 },
      "18.5": { w: [80, 100], ar: 5.6, a: 18.5, sp: 10.1 },
    },
  },
  "ozone.trickster-2": {
    url: "https://flyozone.com/paragliders/products/gliders/trickster-2",
    read: "2026-12-29",
    cells: 48,
    sizes: {
      "17": { w: [70, 90], ar: 5.56, a: 17, sp: 9.7 },
      "20": { w: [90, 110], ar: 5.56, a: 20, sp: 10.6 },
      "18.5": { w: [80, 100], ar: 5.56, a: 18.5, sp: 10.1 },
    },
  },
  "ozone.ultralite": {
    url: "https://flyozone.com/paragliders/products/gliders/ultralite",
    read: "2026-12-29",
    cells: 35,
    sizes: {
      "16": { kg: 2.2, ar: 4.54, a: 16, sp: 8.53 },
      "19": { w: [55, 90], kg: 2.5, ltf: "1-2", ar: 4.54, a: 19, sp: 9.29 },
      "23": { w: [55, 90], kg: 2.85, ltf: "1-2", ar: 4.54, a: 22.89, sp: 10.2, tr: -698, no: "GS-01-1581-07", d: "2007-01-02" },
      "25": { w: [65, 105], kg: 3, ltf: "1-2", ar: 4.54, a: 25, sp: 10.66, tr: -724, no: "GS-01-1619-07", d: "2007-03-02" },
    },
  },
  "ozone.ultralite-3": {
    url: "https://flyozone.com/paragliders/products/gliders/ultralite-3",
    read: "2026-12-29",
    cells: 35,
    sizes: {
      "19": { w: [55, 90], kg: 2.145, en: "B", ar: 4.5, a: 19, sp: 9.3, lab: "Air Turquoise", no: "GS_0609.2012", d: "2012-09-25" },
      "21": { w: [55, 90], kg: 2.33, en: "B", ar: 4.5, a: 21, sp: 9.6, lab: "Air Turquoise", no: "GS_0610.2012", d: "2012-09-25" },
      "23": { w: [55, 90], kg: 2.495, en: "B", ar: 4.5, a: 22.9, sp: 10.2, lab: "Air Turquoise", no: "GS_0611.2012", d: "2012-09-25" },
      "25": { w: [65, 110], kg: 2.7, en: "B", ar: 4.5, a: 25, sp: 10.7, lab: "Air Turquoise", no: "GS_0612.2012", d: "2012-09-25" },
    },
  },
  "ozone.ultralite-4": {
    url: "https://flyozone.com/paragliders/products/gliders/ultralite-4",
    read: "2026-12-29",
    cells: 34,
    sizes: {
      "17": { w: [55, 90], kg: 1.87, en: "C", ar: 4.5, a: 17, sp: 8.8 },
      "19": { w: [55, 90], kg: 2.03, en: "B", ar: 4.5, a: 19, sp: 9.3 },
      "21": { w: [55, 95], kg: 2.19, en: "A", ar: 4.5, a: 20.9, sp: 9.8 },
      "23": { w: [65, 105], kg: 2.36, en: "A", ar: 4.5, a: 23, sp: 10.2 },
      "25": { w: [75, 120], kg: 2.56, en: "A", ar: 4.5, a: 25.2, sp: 10.7 },
    },
  },
  "ozone.ultralite-5": {
    url: "https://flyozone.com/paragliders/products/gliders/ultralite-5",
    read: "2026-12-29",
    cells: 34,
    sizes: {
      "13": { w: [55, 90], kg: 1.44, ar: 4.56, a: 12.9, sp: 7.7 },
      "15": { w: [55, 90], kg: 1.59, ar: 4.56, a: 14.9, sp: 8.2 },
      "17": { w: [55, 90], kg: 1.76, en: "C", ar: 4.56, a: 16.9, sp: 8.8 },
      "19": { w: [55, 95], kg: 1.93, en: "B", ar: 4.56, a: 18.9, sp: 9.3 },
      "21": { w: [55, 100], kg: 2.07, en: "A", ar: 4.56, a: 20.8, sp: 9.7 },
      "23": { w: [65, 110], kg: 2.23, en: "A", ar: 4.56, a: 22.8, sp: 10.2 },
      "25": { w: [75, 120], kg: 2.41, en: "A", ar: 4.56, a: 25.1, sp: 10.7 },
    },
  },
  "ozone.vibe": {
    url: "https://flyozone.com/paragliders/products/gliders/vibe",
    read: "2026-12-29",
    sizes: {
      XS: { w: [55, 70], ar: 5.03, tr: 3505, no: "GS-01-0960-02", d: "2002-02-28" },
      S: { w: [70, 80], ar: 5.03, tr: 3555, no: "GS-01-0983-02", d: "2002-04-16" },
      MS: { w: [80, 90], ar: 5.03, tr: 3528, no: "GS-01-0982-02", d: "2002-04-16" },
      ML: { w: [90, 100], ar: 5.03, tr: 3506, no: "GS-01-0961-02", d: "2002-02-28" },
      L: { w: [100, 115], ar: 5.03, tr: 3507, no: "GS-01-0962-02", d: "2002-02-28" },
      XL: { w: [115, 131], ar: 5.03, tr: 3492, no: "GS-01-0984-02", d: "2002-04-16" },
    },
  },
  "ozone.vibe-gt": {
    url: "https://flyozone.com/paragliders/products/gliders/vibe-gt",
    read: "2026-12-29",
    cells: 55,
    sizes: {
      XXS: { w: [50, 65], kg: 3.52, en: "B", ar: 5.45, a: 19.3, sp: 10.25 },
      XS: { w: [55, 75], kg: 3.73, en: "B", ar: 5.45, a: 21.04, sp: 10.71 },
      S: { w: [65, 85], kg: 4.13, en: "B", ar: 5.45, a: 23.22, sp: 11.25 },
      MS: { w: [75, 95], kg: 4.23, en: "B", ar: 5.45, a: 24.75, sp: 11.61 },
      ML: { w: [85, 105], kg: 4.39, en: "B", ar: 5.45, a: 26.32, sp: 11.97 },
      L: { w: [95, 115], kg: 4.58, en: "B", ar: 5.45, a: 27.75, sp: 12.29 },
      XL: { w: [110, 130], kg: 4.85, en: "B", ar: 5.45, a: 29.9, sp: 12.76 },
    },
  },
  "ozone.viper-2": {
    sizes: {
      "24": { lab: "Air Turquoise", no: "GS_0188.2008", d: "2009-11-17" },
      "26": { lab: "Air Turquoise", no: "GS_0246.2009", d: "2009-11-17" },
      "28": { lab: "Air Turquoise", no: "GS_0226.2009", d: "2009-11-17" },
    },
  },
  "ozone.vulcan": {
    url: "https://flyozone.com/paragliders/products/gliders/vulcan",
    read: "2026-12-29",
    cells: 56,
    sizes: {
      XS: { w: [55, 70], ar: 5.4, a: 22.6, sp: 11.04, tr: 3804, no: "GS-01-1176-03", d: "2003-11-06" },
      S: { w: [65, 85], ar: 5.4, a: 25, sp: 11.61, tr: 3762, no: "GS-01-1079-03", d: "2003-02-05" },
      M: { w: [80, 100], ar: 5.4, a: 27.1, sp: 12.09, tr: 3765, no: "GS-01-1080-03", d: "2003-02-05" },
      L: { w: [95, 115], ar: 5.4, a: 29.3, sp: 12.57, tr: 3802, no: "GS-01-1109-03", d: "2003-04-10" },
      XL: { w: [110, 135], ar: 5.4, a: 32, sp: 13.14, tr: 3803, no: "GS-01-1110-03", d: "2003-04-10" },
    },
  },
  "ozone.wisp": {
    url: "https://flyozone.com/paragliders/products/gliders/wisp",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      "38": { w: [110, 180], kg: 4.4, en: "B", ar: 4.9, a: 37.8, sp: 13.6 },
    },
  },
  "ozone.wisp-2": {
    url: "https://flyozone.com/paragliders/products/gliders/wisp-2",
    read: "2026-12-29",
    cells: 44,
    sizes: {
      "37": { w: [90, 180], kg: 4.15, en: "B", ar: 5.3, a: 37.1, sp: 14.01 },
    },
  },
  "ozone.xxlite": {
    url: "https://flyozone.com/paragliders/products/gliders/xxlite",
    read: "2026-12-29",
    sizes: {
      "16": { w: [65, 95], kg: 1.2, ar: 5.4, a: 16, sp: 9.3 },
      "19": { w: [85, 115], kg: 1.37, ar: 5.4, a: 18.9, sp: 10.1 },
    },
  },
  "ozone.xxlite-2": {
    url: "https://flyozone.com/paragliders/products/gliders/xxlite-2",
    read: "2026-12-29",
  },
  "ozone.zalps": {
    url: "https://flyozone.com/paragliders/products/gliders/z-alps",
    read: "2026-12-29",
    cells: 78,
    sizes: {
      XS: { ar: 6.9, a: 19.6, sp: 11.6 },
      S: { w: [75, 90], kg: 4.17, en: "D", ar: 6.9, a: 21, sp: 12 },
      MS: { w: [85, 100], kg: 4.36, en: "D", ar: 6.9, a: 22.5, sp: 12.5 },
      ML: { w: [95, 110], en: "D", ar: 6.9, a: 24.1, sp: 12.9 },
    },
  },
  "ozone.zeno": {
    url: "https://flyozone.com/paragliders/products/gliders/zeno",
    read: "2026-12-29",
    sizes: {
      S: { w: [75, 90], kg: 4.8, en: "D", ar: 6.9 },
      MS: { w: [85, 100], kg: 5, en: "D", ar: 6.9 },
      ML: { w: [95, 110], kg: 5.3, en: "D", ar: 6.9 },
      L: { w: [105, 125], kg: 5.8, en: "D", ar: 6.9 },
    },
  },
  "ozone.zeno-2": {
    url: "https://flyozone.com/paragliders/products/gliders/zeno-2",
    read: "2026-12-29",
    sizes: {
      XS: { w: [65, 80], kg: 4.5, en: "D", ar: 6.9 },
      S: { w: [75, 90], kg: 4.7, en: "D", ar: 6.9 },
      MS: { w: [85, 100], kg: 4.92, en: "D", ar: 6.9 },
      ML: { w: [95, 110], kg: 5.22, en: "D", ar: 6.9 },
      L: { w: [105, 125], kg: 5.62, en: "D", ar: 6.9 },
    },
  },
  "ozone.zeolite": {
    url: "https://flyozone.com/paragliders/products/gliders/zeolite",
    read: "2026-12-29",
    cells: 64,
    sizes: {
      S: { w: [65, 85], kg: 2.9, en: "D", ar: 6.7, a: 20.7, sp: 11.8 },
      MS: { w: [80, 95], kg: 3, en: "D", ar: 6.7, a: 22.1, sp: 12.2 },
      ML: { w: [90, 105], kg: 3.2, en: "D", ar: 6.7, a: 23.6, sp: 12.6 },
    },
  },
  "ozone.zeolite-2": {
    url: "https://flyozone.com/paragliders/products/gliders/zeolite-2",
    read: "2026-12-29",
    sizes: {
      XS: { w: [60, 75], kg: 2.72, en: "D", ar: 6.8 },
      S: { w: [65, 85], kg: 2.88, en: "D", ar: 6.8 },
      MS: { w: [80, 95], kg: 3.03, en: "D", ar: 6.8 },
      ML: { w: [90, 105], kg: 3.16, en: "D", ar: 6.8 },
    },
  },
  "ozone.zeolite-2-gt": {
    url: "https://flyozone.com/paragliders/products/gliders/zeolite-2-gt",
    read: "2026-12-29",
    cells: 71,
    sizes: {
      XS: { w: [60, 75], kg: 3.38, en: "D", ar: 6.8, a: 18.9, sp: 11.3 },
      S: { w: [65, 85], kg: 3.56, en: "D", ar: 6.8, a: 20.4, sp: 11.8 },
      MS: { w: [80, 95], kg: 3.75, en: "D", ar: 6.8, a: 22, sp: 12.2 },
      ML: { w: [90, 105], kg: 3.91, en: "D", ar: 6.8, a: 23.5, sp: 12.6 },
      L: { w: [100, 115], kg: 4.19, en: "D", ar: 6.8, a: 25.1, sp: 13.1 },
    },
  },
  "ozone.zeolite-gt": {
    url: "https://flyozone.com/paragliders/products/gliders/zeolite-gt",
    read: "2026-12-29",
    cells: 64,
    sizes: {
      S: { w: [65, 85], kg: 3.5, en: "D", ar: 6.7, a: 20.7, sp: 11.8 },
      MS: { w: [80, 95], kg: 3.7, en: "D", ar: 6.7, a: 22.1, sp: 12.2 },
      ML: { w: [90, 105], kg: 3.9, en: "D", ar: 6.7, a: 23.6, sp: 12.6 },
    },
  },
  "phi.allegro": {
    url: "https://phi-air.com/project/allegro/",
    read: "2026-12-29",
    cells: 72,
    sizes: {
      "19": { w: [65, 85], kg: 4.4, en: "C", ar: 6.03, a: 22.11, sp: 11.55 },
      "20": { w: [75, 95], kg: 4.6, en: "C", ar: 6.03, a: 23.85, sp: 12 },
      "21": { w: [83, 103], kg: 4.75, en: "C", ar: 6.03, a: 25.02, sp: 12.29 },
      "22": { w: [90, 110], kg: 4.9, en: "C", ar: 6.03, a: 26.23, sp: 12.58 },
      "24": { w: [105, 130], kg: 5.2, en: "C", ar: 6.03, a: 28.62, sp: 13.14 },
    },
  },
  "phi.allegro-xalps": {
    url: "https://phi-air.com/project/allegro_x-alps/",
    read: "2026-12-29",
    sizes: {
      "17": { w: [50, 75], kg: 3, en: "C", ar: 6.03 },
      "19": { w: [65, 85], kg: 3.35, en: "C", ar: 6.03 },
      "20": { w: [75, 95], kg: 3.57, en: "C", ar: 6.03 },
      "21": { w: [83, 103], kg: 3.7, en: "C", ar: 6.03 },
      "22": { w: [90, 110], kg: 3.85, en: "C", ar: 6.03 },
      "24": { w: [105, 130], kg: 4.15, en: "C", ar: 6.03 },
    },
  },
  "phi.beat": {
    url: "https://phi-air.com/project/beat-1/",
    read: "2026-12-29",
    cells: 56,
    sizes: {
      "18": { w: [50, 75], kg: 4.3, en: "B", ar: 5.31, a: 20.8, sp: 10.51 },
      "20": { w: [65, 85], kg: 4.6, en: "B", ar: 5.31, a: 23.11, sp: 11.07 },
      "22": { w: [75, 95], kg: 4.9, en: "B", ar: 5.31, a: 25.48, sp: 11.63 },
      "23": { w: [83, 103], kg: 5.15, en: "B", ar: 5.31, a: 26.7, sp: 11.9 },
      "24": { w: [90, 110], kg: 5.2, en: "B", ar: 5.31, a: 27.9, sp: 12.17 },
      "26": { w: [105, 130], kg: 5.5, en: "B", ar: 5.31, a: 30.37, sp: 12.69 },
    },
  },
  "phi.maestro": {
    url: "https://phi-air.com/project/maestro-1/",
    read: "2026-12-29",
    cells: 60,
    sizes: {
      "19": { w: [65, 90], kg: 4.3, en: "B", ar: 5.56, a: 22.56, sp: 11.2 },
      "21": { w: [75, 100], kg: 4.6, en: "B", ar: 5.56, a: 24.91, sp: 11.77 },
      "22": { w: [83, 108], kg: 4.75, en: "B", ar: 5.56, a: 26.1, sp: 12.05 },
      "23": { w: [90, 115], kg: 4.9, en: "B", ar: 5.56, a: 27.27, sp: 12.31 },
      "25": { w: [105, 135], kg: 5.2, en: "B", ar: 5.56, a: 29.68, sp: 12.85 },
    },
  },
  "phi.maestro-2": {
    url: "https://phi-air.com/project/maestro/",
    read: "2026-12-29",
    sizes: {
      "19": { w: [65, 90], kg: 4.3, en: "B", ar: 5.56 },
      "21": { w: [75, 100], kg: 4.75, en: "B", ar: 5.56 },
      "22": { w: [83, 108], kg: 4.95, en: "B", ar: 5.56 },
      "23": { w: [90, 115], kg: 5.1, en: "B", ar: 5.56 },
      "25": { w: [105, 135], kg: 5.45, en: "B", ar: 5.56 },
    },
  },
  "phi.maestro-2-light": {
    url: "https://phi-air.com/project/maestro_light/",
    read: "2026-12-29",
    cells: 76,
    sizes: {
      "17": { w: [55, 75], kg: 3, en: "B", ar: 5.56, a: 19.58, sp: 10.43 },
      "18": { w: [60, 85], kg: 3.15, en: "B", ar: 5.56, a: 20.59, sp: 10.67 },
      "19": { w: [65, 90], kg: 3.35, en: "B", ar: 5.56, a: 21.86, sp: 11.02 },
      "21": { w: [75, 100], kg: 3.6, en: "B", ar: 5.56, a: 24.17, sp: 11.59 },
      "22": { w: [83, 108], kg: 3.7, en: "B", ar: 5.56, a: 25.35, sp: 11.87 },
      "23": { w: [90, 115], kg: 3.85, en: "B", ar: 5.56, a: 26.45, sp: 12.12 },
      "25": { w: [105, 135], kg: 4.1, en: "B", ar: 5.56, a: 28.72, sp: 12.63 },
    },
  },
  "phi.maestro-3": {
    url: "https://phi-air.com/project/maestro-3/",
    read: "2026-12-29",
    cells: 76,
    sizes: {
      "19": { w: [65, 90], kg: 4.3, en: "B", ar: 5.65, a: 21.75, sp: 11.08 },
      "21": { w: [75, 100], kg: 4.75, en: "B", ar: 5.65, a: 24.12, sp: 11.67 },
      "22": { w: [83, 108], kg: 4.95, en: "B", ar: 5.65, a: 25.29, sp: 11.95 },
      "23": { w: [90, 115], kg: 5.1, en: "B", ar: 5.65, a: 26.4, sp: 12.21 },
    },
  },
  "phi.maestro-3-light": {
    url: "https://phi-air.com/project/maestro-3-light/",
    read: "2026-12-29",
    sizes: {
      "17": { w: [55, 75], kg: 3, en: "B", ar: 5.65 },
      "18": { w: [60, 85], kg: 3.15, en: "B", ar: 5.65 },
      "19": { w: [65, 90], kg: 3.35, en: "B", ar: 5.65 },
      "21": { w: [75, 100], kg: 3.6, en: "B", ar: 5.65 },
      "22": { w: [83, 108], kg: 3.7, en: "B", ar: 5.65 },
      "23": { w: [90, 115], kg: 3.85, en: "B", ar: 5.65 },
      "24": { w: [100, 125], kg: 4, en: "B", ar: 5.65 },
      "25": { w: [105, 135], kg: 4.15, en: "B", ar: 5.65 },
    },
  },
  "phi.sola-ul": {
    url: "https://phi-air.com/project/sola-ul/",
    read: "2026-12-29",
    sizes: {
      "12": { kg: 1.39, ar: 4.7 },
      "14": { w: [55, 105], kg: 1.56, en: "D", ar: 4.7 },
      "16": { w: [55, 90], kg: 1.72, en: "C", ar: 4.7 },
      "19": { w: [55, 88], kg: 1.95, en: "A", ar: 4.7 },
    },
  },
  "phi.sonata": {
    url: "https://phi-air.com/project/sonata-1/",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      "18": { w: [55, 75], kg: 4.6, en: "A", ar: 4.72, a: 21.43, sp: 10.05 },
      "20": { w: [65, 85], kg: 4.9, en: "A", ar: 4.72, a: 23.71, sp: 10.57 },
      "22": { w: [75, 95], kg: 5.2, en: "A", ar: 4.72, a: 26.1, sp: 11.1 },
      "24": { w: [90, 110], kg: 5.5, en: "A", ar: 4.72, a: 28.32, sp: 11.56 },
      "26": { w: [105, 130], kg: 5.8, en: "A", ar: 4.72, a: 30.81, sp: 12.05 },
    },
  },
  "phi.sonata-2": {
    url: "https://phi-air.com/project/sonata/",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      "18": { w: [55, 75], kg: 4, en: "A", ar: 4.72, a: 21.43, sp: 10.05 },
      "20": { w: [65, 85], kg: 4.35, en: "A", ar: 4.72, a: 23.71, sp: 10.57 },
      "22": { w: [75, 95], kg: 4.75, en: "A", ar: 4.72, a: 26.1, sp: 11.1 },
      "24": { w: [90, 110], kg: 5.05, en: "A", ar: 4.72, a: 28.32, sp: 11.56 },
      "26": { w: [105, 130], kg: 5.35, en: "A", ar: 4.72, a: 30.81, sp: 12.05 },
    },
  },
  "phi.symphonia": {
    url: "https://phi-air.com/project/symphonia-1/",
    read: "2026-12-29",
    cells: 50,
    sizes: {
      "18": { w: [55, 75], kg: 4.1, en: "A", ar: 5.14, a: 21.54, sp: 10.52 },
      "20": { w: [65, 85], kg: 4.3, en: "A", ar: 5.14, a: 23.72, sp: 11.04 },
      "22": { w: [75, 95], kg: 4.5, en: "A", ar: 5.14, a: 26, sp: 11.56 },
      "24": { w: [90, 110], kg: 4.7, en: "A", ar: 5.14, a: 28.4, sp: 12.08 },
      "26": { w: [105, 130], kg: 4.95, en: "A", ar: 5.14, a: 30.62, sp: 12.54 },
    },
  },
  "phi.symphonia-2": {
    url: "https://phi-air.com/project/symphonia/",
    read: "2026-12-29",
    cells: 50,
    sizes: {
      "18": { w: [55, 75], kg: 3.65, en: "A", ar: 5.14, a: 21.54, sp: 10.52 },
      "20": { w: [65, 85], kg: 3.95, en: "A", ar: 5.14, a: 23.72, sp: 11.04 },
      "22": { w: [75, 95], kg: 4.15, en: "A", ar: 5.14, a: 26, sp: 11.56 },
      "23": { w: [83, 103], kg: 4.3, en: "A", ar: 5.14, a: 27.17, sp: 11.81 },
      "24": { w: [90, 110], kg: 4.4, en: "A", ar: 5.14, a: 28.4, sp: 12.08 },
      "26": { w: [105, 130], kg: 4.65, en: "A", ar: 5.14, a: 30.62, sp: 12.54 },
    },
  },
  "phi.tenor": {
    url: "https://phi-air.com/project/tenor-1/",
    read: "2026-12-29",
    cells: 50,
    sizes: {
      "17": { w: [50, 75], kg: 4.1, en: "B", ar: 5.14, a: 20.6, sp: 10.29 },
      "19": { w: [65, 85], kg: 4.4, en: "B", ar: 5.14, a: 22.74, sp: 10.81 },
      "21": { w: [75, 95], kg: 4.7, en: "B", ar: 5.14, a: 24.98, sp: 11.33 },
      "23": { w: [90, 110], kg: 5, en: "B", ar: 5.14, a: 27.27, sp: 11.84 },
      "25": { w: [105, 130], kg: 5.4, en: "B", ar: 5.14, a: 29.67, sp: 12.35 },
    },
  },
  "phi.tenor-light": {
    url: "https://phi-air.com/project/tenor-1_light/",
    read: "2026-12-29",
    cells: 50,
    sizes: {
      "17": { w: [50, 75], kg: 2.95, en: "B", ar: 5.14, a: 20.6, sp: 10.29 },
      "19": { w: [65, 95], kg: 3.2, en: "B", ar: 5.14, a: 22.74, sp: 10.81 },
      "21": { w: [75, 105], kg: 3.4, en: "B", ar: 5.14, a: 24.98, sp: 11.33 },
      "23": { w: [90, 120], kg: 3.64, en: "B", ar: 5.14, a: 27.27, sp: 11.84 },
      "25": { w: [105, 140], kg: 3.85, en: "B", ar: 5.14, a: 29.67, sp: 12.35 },
    },
  },
  "phi.viola": {
    url: "https://phi-air.com/project/viola-1/",
    read: "2026-12-29",
    cells: 40,
    sizes: {
      "12": { w: [50, 90], kg: 2, en: "D", ar: 4.72, a: 14.08, sp: 8.15 },
      "14": { w: [50, 90], kg: 2.2, en: "C", ar: 4.72, a: 16.36, sp: 8.78 },
      "16": { w: [50, 75], kg: 2.5, en: "A", ar: 4.72, a: 19.04, sp: 9.47 },
      "18": { w: [50, 90], kg: 2.78, en: "A", ar: 4.72, a: 21.43, sp: 10.05 },
      "20": { w: [65, 100], kg: 2.99, en: "A", ar: 4.72, a: 23.71, sp: 10.57 },
      "22": { w: [75, 110], kg: 3.25, en: "A", ar: 4.72, a: 26.1, sp: 11.1 },
      "24": { w: [90, 120], kg: 3.5, en: "A", ar: 4.72, a: 28.32, sp: 11.56 },
      "26": { w: [105, 145], kg: 3.75, en: "A", ar: 4.72, a: 30.81, sp: 12.05 },
    },
  },
  "pro-design.masala": {
    sizes: {
      XS: { tr: -1072, no: "GS-01-1784-08", d: "2008-07-08" },
      SM: { tr: -962, no: "GS-01-1714-07", d: "2007-10-25" },
    },
  },
  "sky.anakis": {
    sizes: {
      S: { lab: "Air Turquoise", no: "GS_0198.2008", d: "2009-05-18" },
      M: { lab: "Air Turquoise", no: "GS_0193.2008", d: "2009-05-18" },
      L: { lab: "Air Turquoise", no: "GS_0194.2008", d: "2009-05-18" },
      XL: { lab: "Air Turquoise", no: "GS_0199.2008", d: "2009-05-18" },
    },
  },
  "sky.anakis-2": {
    sizes: {
      XL: { lab: "Air Turquoise", no: "GS_0499.2011", d: "2012-01-20" },
      L: { lab: "Air Turquoise", no: "GS_0498.2011", d: "2012-01-20", ev: -2048 },
      M: { lab: "Air Turquoise", no: "GS_0497.2011", d: "2012-01-20" },
      S: { lab: "Air Turquoise", no: "GS_0496.2011", d: "2012-01-20" },
    },
  },
  "sky.atis": {
    sizes: {
      L: { tr: 3641, no: "GS-01-1041-02", d: "2002-08-05" },
      S: { tr: 3653, no: "GS-01-1046-02", d: "2002-08-12" },
      M: { tr: 3688, no: "GS-01-1054-02", d: "2002-10-21" },
      XS: { tr: 3728, no: "GS-01-1112-03", d: "2003-04-11" },
    },
  },
  "sky.atis-2": {
    url: "https://sky-cz.com/en/atis-2-(2006-2010)",
    read: "2026-12-31",
    year: 2006,
    sizes: {
      S: { w: [60, 80], kg: 5, en: "B", ar: 5.1 },
      M: { w: [75, 95], kg: 5.2, en: "B", ar: 5.1 },
      L: { w: [87, 110], kg: 5.4, en: "B", ar: 5.1 },
      XL: { w: [105, 130], kg: 5.7, en: "B", ar: 5.1 },
    },
  },
  "sky.atis-3": {
    sizes: {
      S: { lab: "Air Turquoise", no: "GS_0271.2009", d: "2009-11-30" },
      M: { lab: "Air Turquoise", no: "GS_0272.2009", d: "2009-11-30" },
      L: { lab: "Air Turquoise", no: "GS_0273.2009", d: "2009-11-30" },
      XL: { lab: "Air Turquoise", no: "GS_0274.2009", d: "2009-11-30" },
    },
  },
  "sky.atis-4": {
    sizes: {
      S: { lab: "Air Turquoise", no: "GS_0687.2013", d: "2013-04-11" },
      M: { lab: "Air Turquoise", no: "GS_0631.2012", d: "2013-04-11", ev: -2424 },
      L: { lab: "Air Turquoise", no: "GS_0638.2012", d: "2013-04-11" },
      XL: { lab: "Air Turquoise", no: "GS_0692.2013", d: "2013-04-11" },
    },
  },
  "sky.brontes": {
    sizes: {
      M: { tr: 3550, no: "GS-01-0980-02", d: "2002-04-15" },
      S: { tr: 3589, no: "GS-01-1003-02", d: "2002-05-13" },
      L: { tr: 3593, no: "GS-01-1002-02", d: "2002-05-13" },
    },
  },
  "sky.fides": {
    sizes: {
      "26": { tr: 3355, no: "GS-01-0905-01", d: "2001-08-14" },
      "28": { tr: 3356, no: "GS-01-0906-01", d: "2001-08-14" },
      "30": { tr: 3357, no: "GS-01-0907-01", d: "2001-08-14" },
    },
  },
  "sky.fides-2": {
    sizes: {
      L: { tr: -381, no: "GS-01-1368-05", d: "2005-06-03" },
      S: { tr: -352, no: "GS-01-1366-05", d: "2005-06-03" },
      M: { tr: -351, no: "GS-01-1367-05", d: "2005-06-03" },
    },
  },
  "sky.fides-3": {
    sizes: {
      S: { lab: "Air Turquoise", no: "GS_0389.2010", d: "2011-02-01" },
      M: { lab: "Air Turquoise", no: "GS_0383.2010", d: "2011-02-01" },
      L: { lab: "Air Turquoise", no: "GS_0390.2010", d: "2011-02-01" },
      XL: { lab: "Air Turquoise", no: "GS_0391.2010", d: "2011-02-01" },
    },
  },
  "sky.fides-4": {
    sizes: {
      XL: { lab: "Air Turquoise", no: "GS_0622.2012", d: "2012-10-04" },
      L: { lab: "Air Turquoise", no: "GS_0621.2012", d: "2012-10-04" },
      M: { lab: "Air Turquoise", no: "GS_0620.2012", d: "2012-10-04" },
      S: { lab: "Air Turquoise", no: "GS_0619.2012", d: "2012-10-04" },
    },
  },
  "sky.gaia": {
    sizes: {
      S: { lab: "Air Turquoise", no: "GS_0410.2011", d: "2011-01-31" },
      M: { lab: "Air Turquoise", no: "GS_0411.2011", d: "2011-01-31" },
      L: { lab: "Air Turquoise", no: "GS_0412.2011", d: "2011-01-31" },
      XL: { lab: "Air Turquoise", no: "GS_0413.2011", d: "2011-01-31" },
    },
  },
  "sky.kea": {
    sizes: {
      XL: { lab: "Air Turquoise", no: "GS_0811.2013", d: "2013-12-10" },
      L: { lab: "Air Turquoise", no: "GS_0810.2013", d: "2013-12-10" },
      M: { lab: "Air Turquoise", no: "GS_0809.2013", d: "2013-12-10" },
      S: { lab: "Air Turquoise", no: "GS_0808.2013", d: "2013-12-10" },
    },
  },
  "skywalk.arak": {
    sizes: {
      XXS: { tr: -3240, no: "GS-01-2399-18", d: "2018-11-02" },
      XS: { tr: -3220, no: "GS-01-2398-18", d: "2018-11-02" },
      S: { tr: -3219, no: "GS-01-2397-18", d: "2018-11-02" },
      M: { tr: -3218, no: "GS-01-2395-18", d: "2018-11-02", ev: -3218 },
      L: { tr: -3215, no: "GS-01-2396-18", d: "2018-11-02" },
    },
  },
  "skywalk.arak-2": {
    url: "https://skywalk.info/project/arak2/",
    read: "2026-12-29",
    cells: 49,
    sizes: {
      "75": { w: [55, 75], kg: 3.95, en: "B", ar: 5.22, a: 21.5, sp: 10.6, tr: -3900, no: "GS-01-2881-24", d: "2024-03-21" },
      "85": { w: [65, 85], kg: 4.2, en: "B", ar: 5.22, a: 23.45, sp: 11.07, tr: -3901, no: "GS-01-2877-24", d: "2024-03-21" },
      "95": { w: [75, 95], kg: 4.4, en: "B", ar: 5.22, a: 24.97, sp: 11.42, tr: -3902, no: "GS-01-2878-24", d: "2024-03-21" },
      "105": { w: [85, 105], kg: 4.65, en: "B", ar: 5.22, a: 26.54, sp: 11.77 },
      "115": { w: [95, 115], kg: 4.85, en: "B", ar: 5.22, a: 28.29, sp: 12.16 },
      "135": { w: [105, 135], kg: 5.2, en: "B", ar: 5.22, a: 30.67, sp: 12.66 },
    },
  },
  "skywalk.arak-air": {
    sizes: {
      XXS: { tr: -3490, no: "GS-01-2581-20", d: "2021-03-19" },
      XS: { tr: -3489, no: "GS-01-2582-20", d: "2021-03-19" },
      S: { tr: -3488, no: "GS-01-2580-20", d: "2021-03-19" },
      M: { tr: -3487, no: "GS-01-2579-20", d: "2021-03-19" },
      L: { tr: -3486, no: "GS-01-2578-20", d: "2021-03-19" },
    },
  },
  "skywalk.arak-air-2": {
    url: "https://skywalk.info/project/arak-air2/",
    read: "2026-12-29",
    cells: 49,
    sizes: {
      "70+": { w: [55, 75], kg: 2.9, en: "B", ar: 5.35, a: 20.33, sp: 10.4 },
      "80+": { w: [60, 85], kg: 3.05, en: "B", ar: 5.35, a: 22.44, sp: 10.93 },
      "95+": { w: [75, 100], kg: 3.3, en: "B", ar: 5.35, a: 24.84, sp: 11.5 },
      "105+": { w: [85, 110], kg: 3.45, en: "B", ar: 5.35, a: 26.4, sp: 11.85 },
      "115+": { w: [95, 120], kg: 3.6, en: "B", ar: 5.35, a: 28.14, sp: 12.24 },
    },
  },
  "skywalk.arriba": {
    sizes: {
      L: { tr: -1122, no: "GS-01-1820-09", d: "2009-01-16" },
      S: { tr: -1121, no: "GS-01-1819-09", d: "2009-01-16" },
      XS: { tr: -1120, no: "GS-01-1818-09", d: "2009-01-16" },
      M: { tr: -1105, no: "GS-01-1817-09", d: "2009-01-16" },
    },
  },
  "skywalk.arriba-2": {
    sizes: {
      XXS: { tr: -2105, no: "GS-01-1975-12", d: "2012-06-22" },
      XS: { tr: -2106, no: "GS-01-1976-12", d: "2012-05-23" },
      L: { tr: -2037, no: "GS-01-1979-12", d: "2012-05-23" },
      S: { tr: -2035, no: "GS-01-1977-12", d: "2012-05-23" },
      M: { tr: -2013, no: "GS-01-1978-12", d: "2012-05-23" },
    },
  },
  "skywalk.arriba-4": {
    sizes: {
      XXS: { tr: -3222, no: "GS-01-2404-18", d: "2019-08-08" },
      XS: { tr: -3221, no: "GS-01-2403-18", d: "2019-08-08" },
      S: { tr: -3189, no: "GS-01-2402-18", d: "2019-08-08" },
      L: { tr: -3187, no: "GS-01-2400-18", d: "2019-08-08" },
      M: { tr: -3186, no: "GS-01-2401-18", d: "2019-08-08" },
    },
  },
  "skywalk.cayenne": {
    sizes: {
      M: { tr: 3697, no: "GS-01-1061-02", d: "2002-12-10" },
      S: { tr: 3698, no: "GS-01-1060-02", d: "2002-12-10" },
      L: { tr: 3767, no: "GS-01-1095-03", d: "2003-03-14" },
      XS: { tr: 3796, no: "GS-01-1096-03", d: "2003-03-14" },
    },
  },
  "skywalk.cayenne-2": {
    sizes: {
      L: { tr: -519, no: "GS-01-1495-06", d: "2006-03-28" },
      XS: { tr: -529, no: "GS-01-1462-06", d: "2006-01-17" },
      S: { tr: -514, no: "GS-01-1461-06", d: "2006-01-17" },
      M: { tr: -513, no: "GS-01-1460-06", d: "2006-01-17" },
    },
  },
  "skywalk.cayenne-3": {
    sizes: {
      XS: { tr: -1144, no: "GS-01-1848-09", d: "2009-06-12" },
      XL: { tr: -1125, no: "GS-01-1847-09", d: "2009-06-12" },
      L: { tr: -1126, no: "GS-01-1836-09", d: "2009-04-07" },
      S: { tr: -1128, no: "GS-01-1831-09", d: "2009-03-31" },
      M: { tr: -1127, no: "GS-01-1832-09", d: "2009-03-31" },
    },
  },
  "skywalk.cayenne-4": {
    sizes: {
      XL: { tr: -2025, no: "GS-01-1972-12", d: "2012-04-25" },
      XS: { tr: -2022, no: "GS-01-1973-12", d: "2012-04-25" },
      L: { tr: -2024, no: "GS-01-1971-12", d: "2012-03-15" },
      S: { tr: -2023, no: "GS-01-1970-12", d: "2012-03-15" },
      M: { tr: -2018, no: "GS-01-1969-12", d: "2012-03-15" },
    },
  },
  "skywalk.chili": {
    sizes: {
      XL: { tr: -677, no: "GS-01-1563-06", d: "2006-10-11" },
      XS: { tr: -638, no: "GS-01-1527-06", d: "2006-06-26" },
      L: { tr: -522, no: "GS-01-1526-06", d: "2006-06-26" },
      S: { tr: -524, no: "GS-01-1504-06", d: "2006-04-12" },
      M: { tr: -523, no: "GS-01-1501-06", d: "2006-03-31" },
    },
  },
  "skywalk.chili-2": {
    sizes: {
      XL: { tr: -1239, no: "GS-01-1905-10", d: "2010-06-09" },
      L: { tr: -1238, no: "GS-01-1897-10", d: "2010-04-20" },
      XS: { tr: -1235, no: "GS-01-1898-10", d: "2010-04-20" },
      M: { tr: -1237, no: "GS-01-1874-10", d: "2010-02-08", ev: -1237 },
      S: { tr: -1236, no: "GS-01-1875-10", d: "2010-02-08" },
    },
  },
  "skywalk.chili-3": {
    sizes: {
      XXS: { tr: -2268, no: "GS-01-2012-13", d: "2013-06-08" },
      L: { tr: -2265, no: "GS-01-2010-13", d: "2013-03-14" },
      XS: { tr: -2267, no: "GS-01-2011-13", d: "2013-02-21" },
      S: { tr: -2266, no: "GS-01-2018-13", d: "2013-02-21" },
      M: { tr: -2260, no: "GS-01-2017-13", d: "2013-02-20", ev: -2260 },
    },
  },
  "skywalk.chili-6": {
    url: "https://skywalk.info/project/chili6/",
    read: "2026-12-29",
    cells: 62,
    sizes: {
      "75": { w: [55, 75], kg: 4.1, en: "B", ar: 5.7, a: 20.8, sp: 10.89, tr: -4212, no: "GS-01-3092-26", d: "2026-08-18" },
      "85": { w: [65, 85], kg: 4.3, en: "B", ar: 5.7, a: 22.4, sp: 11.3, tr: -4211, no: "GS-01-3093-26", d: "2026-08-18" },
      "95": { w: [75, 95], kg: 4.6, en: "B", ar: 5.7, a: 24.25, sp: 11.76, tr: -4214, no: "GS-01-3097-26", d: "2026-08-17" },
      "105": { w: [85, 105], kg: 4.8, en: "B", ar: 5.7, a: 26, sp: 12.17 },
      "115": { w: [95, 115], kg: 5.1, en: "B", ar: 5.7, a: 27.72, sp: 12.57 },
      "125+": { w: [105, 130], kg: 5.4, en: "B", ar: 5.7, a: 29.64, sp: 13 },
    },
  },
  "skywalk.cumeo": {
    sizes: {
      S: { lab: "EAPR", no: "GS-0658/17", d: "2017-11-16", ev: -3237 },
    },
  },
  "skywalk.cumeo-2": {
    url: "https://skywalk.info/project/cumeo2/",
    read: "2026-12-29",
    cells: 57,
    sizes: {
      "75": { w: [50, 75], kg: 3.35, en: "B", ar: 5.6, a: 21.1, sp: 10.87 },
      "85": { w: [55, 85], kg: 3.55, en: "B", ar: 5.6, a: 22.79, sp: 11.3 },
      "95": { w: [70, 95], kg: 3.75, en: "B", ar: 5.6, a: 24.53, sp: 11.72 },
      "105": { w: [85, 105], kg: 3.95, en: "B", ar: 5.6, a: 26.35, sp: 12.15 },
      "115": { w: [95, 115], kg: 4.15, en: "B", ar: 5.6, a: 28.23, sp: 12.57 },
    },
  },
  "skywalk.mescal": {
    sizes: {
      XS: { tr: -116, no: "GS-01-1211-04", d: "2004-03-12" },
      S: { tr: -74, no: "GS-01-1186-04", d: "2004-01-14" },
      L: { tr: -58, no: "GS-01-1178-03", d: "2003-11-14" },
      M: { tr: -47, no: "GS-01-1171-03", d: "2003-09-10" },
    },
  },
  "skywalk.mescal-2": {
    sizes: {
      XL: { tr: -754, no: "GS-01-1635-07", d: "2007-03-09" },
      XS: { tr: -733, no: "GS-01-1591-07", d: "2007-01-04" },
      S: { tr: -709, no: "GS-01-1592-07", d: "2007-01-04" },
      L: { tr: -708, no: "GS-01-1594-07", d: "2007-01-04" },
      M: { tr: -701, no: "GS-01-1593-07", d: "2007-01-04" },
    },
  },
  "skywalk.mescal-3": {
    sizes: {
      XL: { lab: "Air Turquoise", no: "GS_0388.2010", d: "2011-02-18" },
      L: { lab: "Air Turquoise", no: "GS_0387.2010", d: "2011-02-18", ev: -1789 },
      M: { lab: "Air Turquoise", no: "GS_0386.2010", d: "2011-02-18" },
      S: { lab: "Air Turquoise", no: "GS_0385.2010", d: "2011-02-18" },
      XS: { lab: "Air Turquoise", no: "GS_0384.2010", d: "2011-02-18" },
    },
  },
  "skywalk.mescal-4": {
    sizes: {
      L: { tr: -2264, no: "GS-01-2015-13", d: "2013-05-06" },
      XS: { tr: -2261, no: "GS-01-2016-13", d: "2013-03-15" },
      M: { tr: -2263, no: "GS-01-2013-13", d: "2013-02-21", ev: -2263 },
      S: { tr: -2262, no: "GS-01-2014-13", d: "2013-02-21" },
    },
  },
  "skywalk.mescal-5": {
    sizes: {
      XL: { tr: -2998, no: "GS-01-2270-16", d: "2017-06-06" },
      XS: { tr: -2997, no: "GS-01-2269-16", d: "2017-06-06" },
      L: { tr: -2996, no: "GS-01-2268-16", d: "2017-05-24" },
      M: { tr: -2995, no: "GS-01-2266-16", d: "2017-05-24" },
      S: { tr: -2994, no: "GS-01-2267-16", d: "2017-05-24" },
    },
  },
  "skywalk.mescal-6": {
    sizes: {
      XXS: { tr: -3434, no: "GS-01-2551-20", d: "2020-11-06" },
      XS: { tr: -3433, no: "GS-01-2550-20", d: "2020-11-06" },
      S: { tr: -3432, no: "GS-01-2549-20", d: "2020-11-06" },
      M: { tr: -3431, no: "GS-01-2548-20", d: "2020-11-06" },
      L: { tr: -3430, no: "GS-01-2547-20", d: "2020-11-06" },
    },
  },
  "skywalk.poison": {
    sizes: {
      L: { tr: -402, no: "GS-01-1407-05", d: "2005-08-03" },
      S: { tr: -407, no: "GS-01-1385-05", d: "2005-07-01" },
      M: { tr: -406, no: "GS-01-1362-05", d: "2005-05-30" },
    },
  },
  "skywalk.poison-2": {
    sizes: {
      L: { tr: -919, no: "GS-01-1712-07", d: "2007-10-05" },
      XS: { tr: -920, no: "GS-01-1711-07", d: "2007-10-01" },
      S: { tr: -918, no: "GS-01-1686-07", d: "2007-07-20" },
      M: { tr: -894, no: "GS-01-1685-07", d: "2007-07-20" },
    },
  },
  "skywalk.poison-3": {
    sizes: {
      XS: { tr: -1684, no: "GS-01-1933-11", d: "2011-05-13" },
      XL: { tr: -1685, no: "GS-01-1935-11", d: "2011-05-05" },
      L: { tr: -1677, no: "GS-01-1934-11", d: "2011-05-05" },
      S: { tr: -1676, no: "GS-01-1919-11", d: "2011-02-01" },
      M: { tr: -1675, no: "GS-01-1918-11", d: "2011-02-01" },
    },
  },
  "skywalk.poison-4": {
    url: "https://skywalk.info/project/poison4/",
    read: "2026-12-29",
    cells: 78,
    sizes: {
      "95": { w: [75, 95], kg: 5.4, en: "D", ar: 6.9, a: 21.86, sp: 12.28, tr: -3990, no: "GS-01-2938-24", d: "2024-10-23" },
      "105": { w: [85, 105], kg: 5.6, en: "D", ar: 6.9, a: 23, sp: 12.6 },
      "115": { w: [95, 115], kg: 5.8, en: "D", ar: 6.9, a: 24.16, sp: 12.91 },
      "125": { w: [105, 125], kg: 6, en: "D", ar: 6.9, a: 25.36, sp: 13.23 },
    },
  },
  "skywalk.spice": {
    url: "https://skywalk.info/project/spice/",
    read: "2026-12-29",
    sizes: {
      M: { tr: -2910, no: "GS-01-2231-16", d: "2016-08-23" },
      S: { tr: -2909, no: "GS-01-2230-16", d: "2016-08-23" },
      XS: { tr: -2908, no: "GS-01-2229-16", d: "2016-08-23" },
    },
  },
  "skywalk.tequila": {
    sizes: {
      XXS: { tr: -308, no: "GS-01-1343-05", d: "2005-03-30" },
      XS: { tr: -176, no: "GS-01-1257-04", d: "2004-06-30" },
      L: { tr: -136, no: "GS-01-1258-04", d: "2004-06-30" },
      S: { tr: -137, no: "GS-01-1226-04", d: "2004-05-03" },
      M: { tr: -135, no: "GS-01-1219-04", d: "2004-03-26" },
    },
  },
  "skywalk.tequila-2": {
    sizes: {
      XL: { tr: -1005, no: "GS-01-1785-08", d: "2008-07-15" },
      XS: { tr: -1001, no: "GS-01-1753-08", d: "2008-03-14" },
      L: { tr: -1000, no: "GS-01-1755-08", d: "2008-03-14" },
      S: { tr: -999, no: "GS-01-1754-08", d: "2008-03-14" },
      M: { tr: -998, no: "GS-01-1732-08", d: "2008-01-15" },
    },
  },
  "skywalk.tequila-3": {
    sizes: {
      XXS: { lab: "Air Turquoise", no: "GS_0473.2011", d: "2012-01-10" },
      XS: { tr: -1804, no: "GS-01-1936-11", d: "2011-06-03" },
      XL: { tr: -1800, no: "GS-01-1940-11", d: "2011-06-03" },
      S: { tr: -1803, no: "GS-01-1937-11", d: "2011-05-05" },
      M: { tr: -1802, no: "GS-01-1938-11", d: "2011-05-05", ev: -1802 },
      L: { tr: -1801, no: "GS-01-1939-11", d: "2011-05-05" },
    },
  },
  "skywalk.tequila-4": {
    sizes: {
      XS: { tr: -2610, no: "GS-01-2078-13", d: "2013-12-27" },
      L: { tr: -2600, no: "GS-01-2079-13", d: "2013-12-27" },
      S: { tr: -2599, no: "GS-01-2077-13", d: "2013-12-27", ev: -2599 },
      M: { tr: -2598, no: "GS-01-2076-13", d: "2013-12-27" },
    },
  },
  "skywalk.tequila-5": {
    sizes: {
      XS: { tr: -3146, no: "GS-01-2344-18", d: "2018-07-16" },
      XL: { tr: -3150, no: "GS-01-2345-18", d: "2018-05-16" },
      L: { tr: -3149, no: "GS-01-2343-18", d: "2018-04-17" },
      M: { tr: -3148, no: "GS-01-2342-18", d: "2018-04-17" },
      S: { tr: -3147, no: "GS-01-2341-18", d: "2018-04-17" },
    },
  },
  "skywalk.tequila-6": {
    url: "https://skywalk.info/project/tequila6/",
    read: "2026-12-29",
    cells: 49,
    sizes: {
      "75": { w: [55, 75], kg: 4.6, en: "B", ar: 5.22, a: 21.5, sp: 10.6, tr: -3847, no: "GS-01-2831-23", d: "2023-10-18" },
      "85": { w: [65, 85], kg: 4.8, en: "B", ar: 5.22, a: 23.45, sp: 11.07, tr: -3848, no: "GS-01-2832-23", d: "2023-10-18" },
      "95": { w: [75, 95], kg: 5, en: "B", ar: 5.22, a: 24.97, sp: 11.42, tr: -3849, no: "GS-01-2833-23", d: "2023-10-18" },
      "105": { w: [85, 105], kg: 5.3, en: "B", ar: 5.22, a: 26.54, sp: 11.77 },
      "115": { w: [95, 115], kg: 5.6, en: "B", ar: 5.22, a: 28.29, sp: 12.16 },
      "135": { w: [105, 135], kg: 5.8, en: "B", ar: 5.22, a: 30.67, sp: 12.66 },
    },
  },
  "skywalk.xalps": {
    sizes: {
      "22": { lab: "Air Turquoise", no: "GS_0678.2013", d: "2013-07-03" },
    },
  },
  "skywalk.xalps-4": {
    sizes: {
      M: { tr: -3359, no: "GS-01-2504-19", d: "2019-10-17" },
      XS: { tr: -3290, no: "GS-01-2434-19", d: "2019-03-04" },
      S: { tr: -3289, no: "GS-01-2433-19", d: "2019-03-04" },
    },
  },
  "supair.sora": {
    sizes: {
      "41": { lab: "Air Turquoise", no: "GS_0815.2013", d: "2013-12-28" },
    },
  },
  "supair.sora-2": {
    sizes: {
      "42": { lab: "Air Turquoise", no: "GS_1429.2018", d: "2019-02-21" },
    },
  },
  "swing.agera-rs": {
    url: "https://www.swing.de/produkte/agera-rs/",
    read: "2026-12-29",
    cells: 69,
    sizes: {
      XS: { w: [65, 82], kg: 4.6, en: "C", ar: 6.3, a: 20.4, sp: 11.3 },
      S: { w: [78, 90], kg: 4.8, en: "C", ar: 6.3, a: 22, sp: 11.8 },
      SM: { w: [88, 100], kg: 5, en: "C", ar: 6.3, a: 24.3, sp: 12.4 },
      ML: { w: [98, 112], kg: 5.3, en: "C", ar: 6.3, a: 26.7, sp: 13 },
      L: { w: [110, 125], kg: 5.7, en: "C", ar: 6.3, a: 29, sp: 13.6 },
    },
  },
  "swing.arcus": {
    sizes: {
      M: { tr: 2664, no: "GS-01-0639-99", d: "1999-01-11" },
      L: { tr: 2717, no: "GS-01-0646-99", d: "1999-02-04" },
      S: { tr: 2736, no: "GS-01-0658-99", d: "1999-03-31" },
      XL: { tr: 2903, no: "GS-01-0695-99", d: "1999-08-13" },
    },
  },
  "swing.arcus-rs": {
    sizes: {
      M: { tr: -3014, no: "GS-01-2286-17", d: "2017-04-13", ev: -3014 },
    },
  },
  "swing.astral": {
    sizes: {
      M: { tr: 841, no: "GS-01-0559-98", d: "1998-02-16" },
      L: { tr: 856, no: "GS-01-0563-98", d: "1998-03-12" },
      S: { tr: 862, no: "GS-01-0564-98", d: "1998-03-13" },
    },
  },
  "swing.astral-7": {
    sizes: {
      "22": { tr: -2027, no: "GS-01-1998-12", d: "2012-06-25" },
      "24": { tr: -1956, no: "GS-01-1966-11", d: "2011-12-22" },
      "26": { tr: -1957, no: "GS-01-1967-11", d: "2012-01-13" },
      "28": { tr: -1927, no: "GS-01-1968-11", d: "2012-01-13" },
    },
  },
  "swing.discus": {
    sizes: {
      S: { tr: -2601, no: "GS-01-2081-13", d: "2013-12-28" },
      L: { tr: -2596, no: "GS-01-2082-13", d: "2013-12-28" },
      M: { tr: -2571, no: "GS-01-2080-13", d: "2013-12-28", ev: -2571 },
    },
  },
  "swing.mirage-2-rs": {
    url: "https://www.swing.de/produkte/mirage-2-rs/",
    read: "2026-12-29",
    sizes: {
      "11": { kg: 2, ar: 3.8 },
      "13": { kg: 2.2, ar: 3.8 },
      "15": { kg: 2.4, ar: 3.8 },
      "8.5": { kg: 1.7, ar: 3.8 },
      "9.5": { kg: 1.8, ar: 3.8 },
      "Twin 17": { kg: 3.3, ar: 3.8 },
    },
  },
  "swing.mirage-rs-plus": {
    url: "https://www.swing.de/produkte/mirage-rs-plus/",
    read: "2026-12-29",
    sizes: {
      "11": { kg: 2.21, ar: 3.62 },
      "13": { kg: 2.47, ar: 3.62 },
      "8.5": { kg: 1.9, ar: 3.62 },
      "9.5": { kg: 2.04, ar: 3.62 },
      "15.5": { kg: 2.7, ar: 3.62 },
      "17.5": { kg: 3.05, ar: 3.6 },
    },
  },
  "swing.mistral": {
    sizes: {
      "24": { tr: 1792, no: "GS-01-0483-96", d: "1996-09-05" },
      "27": { tr: 1793, no: "GS-01-0442-96", d: "1996-01-01" },
      "30": { tr: 1794, no: "GS-01-0443-96", d: "1996-01-01" },
      "33": { tr: 1795, no: "GS-01-0477-96", d: "1996-01-01" },
    },
  },
  "swing.mistral-7": {
    sizes: {
      L: { tr: -2487, no: "GS-01-2043-13", d: "2013-08-08" },
      M: { ev: -2733 },
    },
  },
  "swing.mito": {
    url: "https://www.swing.de/produkte/mito/",
    read: "2026-12-29",
    cells: 34,
    sizes: {
      XS: { w: [55, 80], kg: 4.8, en: "A", ar: 4.9, a: 23, sp: 10.5, tr: -2876, no: "GS-01-2201-15", d: "2016-04-25" },
      S: { w: [70, 95], kg: 5.2, en: "A", ar: 4.9, a: 26, sp: 11.2, tr: -2836, no: "GS-01-2199-15", d: "2016-04-25" },
      M: { w: [85, 110], kg: 5.6, en: "A", ar: 4.9, a: 29, sp: 11.8, tr: -2835, no: "GS-01-2198-15", d: "2016-04-25" },
      L: { w: [100, 130], kg: 6, en: "A", ar: 4.9, a: 32, sp: 12.4, tr: -2854, no: "GS-01-2200-15", d: "2016-04-25" },
    },
  },
  "swing.nexus": {
    sizes: {
      XS: { tr: -2803, no: "GS-01-2188-15", d: "2015-10-06" },
      S: { tr: -2776, no: "GS-01-2152-15", d: "2015-04-21" },
      M: { tr: -2775, no: "GS-01-2153-15", d: "2015-04-21" },
      L: { tr: -2769, no: "GS-01-2154-15", d: "2015-04-21" },
    },
  },
  "swing.nyos": {
    sizes: {
      XL: { tr: -2855, no: "GS-01-2245-16", d: "2016-06-21" },
      XS: { tr: -2879, no: "GS-01-2205-15", d: "2016-02-29" },
      S: { tr: -2878, no: "GS-01-2203-15", d: "2016-02-04" },
      M: { tr: -2877, no: "GS-01-2202-15", d: "2016-02-04" },
      L: { tr: -2834, no: "GS-01-2204-15", d: "2016-02-04" },
    },
  },
  "swing.nyos-rs": {
    url: "https://www.swing.de/produkte/nyos-rs/",
    read: "2026-12-29",
    cells: 61,
    sizes: {
      XS: { w: [60, 80], kg: 4.5, en: "B", ar: 5.7, a: 22, sp: 11.2 },
      S: { w: [75, 95], kg: 4.7, en: "B", ar: 5.7, a: 24.7, sp: 11.8 },
      M: { w: [85, 109], kg: 5, en: "B", ar: 5.7, a: 27, sp: 12.4 },
      L: { w: [95, 120], kg: 5.4, en: "B", ar: 5.7, a: 29.4, sp: 12.9 },
      XL: { w: [110, 140], kg: 5.7, en: "B", ar: 5.7, a: 31.7, sp: 13.4 },
    },
  },
  "swing.sensis": {
    sizes: {
      SM: { tr: -2748, no: "GS-01-2129-15", d: "2015-02-09" },
      XS: { tr: -2714, no: "GS-01-2121-14", d: "2015-02-09" },
      S: { tr: -2713, no: "GS-01-2119-14", d: "2015-02-09" },
      L: { tr: -2712, no: "GS-01-2120-14", d: "2015-02-09" },
      M: { tr: -2683, no: "GS-01-2133-15", d: "2015-02-09", ev: -2683 },
    },
  },
  "swing.sinus": {
    sizes: {
      M: { tr: 817, no: "GS-01-0532-97", d: "1997-09-23" },
      L: { tr: 835, no: "GS-01-0543-97", d: "1997-10-13" },
      S: { tr: 842, no: "GS-01-0580-98", d: "1998-05-26" },
      XL: { tr: 853, no: "GS-01-0599-98", d: "1998-07-06" },
    },
  },
  "swing.spitfire-3": {
    url: "https://www.swing.de/produkte/spitfire-3/",
    read: "2026-12-29",
    cells: 23,
    sizes: {
      "11": { kg: 2.2, ar: 3.3, a: 10.5, sp: 5.9 },
      "13": { kg: 2.4, ar: 3.3, a: 12.5, sp: 6.4 },
      "15": { kg: 2.6, ar: 3.3, a: 14.5, sp: 6.9 },
      "8.5": { kg: 1.8, ar: 3.3, a: 7.8, sp: 5.1 },
      "9.5": { kg: 2, ar: 3.3, a: 9, sp: 5.5 },
    },
  },
  "swing.stratus-8": {
    sizes: {
      "25": { tr: -1671, no: "GS-01-1932-11", d: "2011-03-18" },
    },
  },
  "swing.twin-4": {
    sizes: {
      S: { tr: -1610, no: "GS-01-1911-10", d: "2010-08-05" },
    },
  },
  "triple-seven.queen": {
    sizes: {
      L: { lab: "Air Turquoise", no: "GS_0754.2013", d: "2013-11-14" },
      M: { lab: "Air Turquoise", no: "GS_0749.2013", d: "2013-07-24" },
    },
  },
  "triple-seven.rook": {
    sizes: {
      L: { lab: "Air Turquoise", no: "GS_0584.2012", d: "2012-10-13" },
      S: { lab: "Air Turquoise", no: "GS_0589.2012", d: "2012-10-03" },
      M: { lab: "Air Turquoise", no: "GS_0547.2012", d: "2012-03-09" },
    },
  },
  "up.ascent": {
    sizes: {
      XL: { tr: -688, no: "GS-01-1636-07", d: "2007-03-15" },
      L: { tr: -702, no: "GS-01-1598-07", d: "2007-01-04" },
      XS: { tr: -692, no: "GS-01-1595-07", d: "2007-01-04" },
      S: { tr: -691, no: "GS-01-1596-07", d: "2007-01-04" },
      M: { tr: -641, no: "GS-01-1597-07", d: "2007-01-04" },
    },
  },
  "up.ascent-2": {
    sizes: {
      XS: { tr: -1142, no: "GS-01-1846-09", d: "2009-05-24" },
      S: { tr: -1141, no: "GS-01-1837-09", d: "2009-05-07" },
      L: { tr: -1132, no: "GS-01-1839-09", d: "2009-05-07" },
      M: { tr: -1114, no: "GS-01-1838-09", d: "2009-05-07" },
    },
  },
  "up.ascent-3": {
    sizes: {
      L: { tr: -2569, no: "GS-01-2063-13", d: "2013-12-29" },
      XS: { tr: -2568, no: "GS-01-2061-13", d: "2013-12-29" },
      S: { tr: -2567, no: "GS-01-2060-13", d: "2013-12-29" },
      M: { tr: -2523, no: "GS-01-2062-13", d: "2013-12-29", ev: -2523 },
    },
  },
  "up.ascent-4": {
    sizes: {
      M: { lab: "EAPR", no: "GS-0766/18", d: "2018-01-11", ev: -3183 },
    },
  },
  "up.dena": {
    url: "https://www.up-paragliders.com/paragliders/dena",
    read: "2026-12-29",
    cells: 50,
    sizes: {
      XS: { w: [58, 75], kg: 4, ar: 5.2, a: 20.7, sp: 10.4, tr: -3397, no: "GS-01-2515-20", d: "2021-05-25" },
      S: { w: [65, 85], kg: 4.2, ar: 5.2, a: 23.1, sp: 11, tr: -3398, no: "GS-01-2514-20", d: "2020-03-19" },
      SM: { w: [75, 95], kg: 4.4, ar: 5.2, a: 25.3, sp: 11.5, tr: -3399, no: "GS-01-2513-20", d: "2020-03-19" },
      M: { w: [85, 110], kg: 4.7, ar: 5.2, a: 27.3, sp: 11.9, tr: -3400, no: "GS-01-2512-20", d: "2020-03-19" },
      L: { w: [100, 130], kg: 5, ar: 5.2, a: 29.2, sp: 12.4, tr: -3401, no: "GS-01-2511-20", d: "2020-03-19" },
    },
  },
  "up.kantega": {
    url: "https://www.up-paragliders.com/images/downloads/KANTEGA/KantegaHandb_E.pdf",
    read: "2026-12-31",
    sizes: {
      M: { w: [80, 105], kg: 6.6, tr: 3758, no: "GS-01-1075-03", d: "2003-01-29" },
      L: { w: [95, 120], kg: 7, tr: 3759, no: "GS-01-1128-03", d: "2003-04-28" },
      S: { w: [65, 85], kg: 6.2, tr: 3854, no: "GS-01-1129-03", d: "2003-04-28" },
      XS: { w: [55, 75], kg: 5.8, tr: 3912, no: "GS-01-1172-03", d: "2003-10-01" },
      XL: { w: [110, 145], kg: 7.4 },
    },
  },
  "up.kantega-2": {
    sizes: {
      XL: { tr: -623, no: "GS-01-1570-06", d: "2006-11-20" },
      L: { tr: -636, no: "GS-01-1545-06", d: "2006-08-09" },
      S: { tr: -635, no: "GS-01-1523-06", d: "2006-06-26" },
      XS: { tr: -634, no: "GS-01-1525-06", d: "2006-06-26" },
      M: { tr: -544, no: "GS-01-1522-06", d: "2006-06-10" },
    },
  },
  "up.kantega-xc": {
    url: "https://www.up-paragliders.com/images/downloads/KANTEGA_XC/UP_Kantega_XC_2010-2012.pdf",
    read: "2026-12-31",
    year: 2010,
    sizes: {
      L: { w: [100, 125], kg: 6.3, en: "B", ltf: "1-2", ar: 5.6, tr: -1119, no: "GS-01-1830-09", d: "2009-04-06" },
      XS: { w: [60, 75], kg: 5.1, en: "B", ltf: "1-2", ar: 5.6, tr: -1118, no: "GS-01-1827-09", d: "2009-04-06" },
      S: { w: [70, 90], kg: 5.5, en: "B", ltf: "1-2", ar: 5.6, tr: -1117, no: "GS-01-1828-09", d: "2009-04-06" },
      M: { w: [85, 105], kg: 5.9, en: "B", ltf: "1-2", ar: 5.6, tr: -1098, no: "GS-01-1829-09", d: "2009-04-06" },
    },
  },
  "up.kantega-xc-2": {
    sizes: {
      L: { lab: "Air Turquoise", no: "GS_0814.2013", d: "2013-12-30" },
      M: { lab: "Air Turquoise", no: "GS_0813.2013", d: "2013-12-30", ev: -2655 },
      S: { lab: "Air Turquoise", no: "GS_0812.2013", d: "2013-12-30" },
      XS: { lab: "Air Turquoise", no: "GS_0650.2013", d: "2013-12-23" },
    },
  },
  "up.kibo": {
    sizes: {
      S: { tr: -2901, no: "GS-01-2218-16", d: "2016-07-28" },
      L: { tr: -2903, no: "GS-01-2220-16", d: "2016-04-26" },
      SM: { tr: -2902, no: "GS-01-2219-16", d: "2016-04-26" },
      M: { tr: -2893, no: "GS-01-2217-16", d: "2016-03-23" },
    },
  },
  "up.kibo-2": {
    sizes: {
      S: { tr: -3316, no: "GS-01-2456-19", d: "2019-10-08" },
      L: { tr: -3308, no: "GS-01-2458-19", d: "2019-07-09" },
      SM: { tr: -3315, no: "GS-01-2457-19", d: "2019-07-04" },
      M: { tr: -3296, no: "GS-01-2459-19", d: "2019-07-04" },
    },
  },
  "up.lhotse": {
    sizes: {
      S: { tr: -2931, no: "GS-01-2238-16", d: "2016-09-15" },
      M: { tr: -2930, no: "GS-01-2237-16", d: "2016-07-07" },
      L: { tr: -2921, no: "GS-01-2239-16", d: "2016-07-07" },
    },
  },
  "up.makalu": {
    url: "https://www.up-paragliders.com/paragliders/makalu",
    read: "2026-12-29",
    cells: 46,
    sizes: {
      S: { w: [69, 85], kg: 4.3, en: "B", ar: 5.3, a: 23.1, sp: 11.1, tr: 3157, no: "GS-01-0828-01", d: "2001-02-13" },
      SM: { w: [79, 95], kg: 4.6, en: "B", ar: 5.3, a: 25.3, sp: 11.6 },
      M: { w: [90, 109], kg: 4.9, en: "B", ar: 5.3, a: 27.3, sp: 12, tr: 3132, no: "GS-01-0829-01", d: "2001-02-13" },
      L: { w: [103, 126], kg: 5.3, en: "B", ar: 5.3, a: 29.1, sp: 12.4, tr: 3168, no: "GS-01-0830-01", d: "2001-02-13" },
      XS: { tr: 3210, no: "GS-01-0827-01", d: "2001-02-13" },
      XL: { tr: 3318, no: "GS-01-0902-01", d: "2001-06-29" },
    },
  },
  "up.makalu-2": {
    url: "https://www.up-paragliders.com/images/downloads/MAKALU_2/Makalu2_Handb_E.pdf",
    read: "2026-12-31",
    sizes: {
      XS: { kg: 5.5, ltf: "1-2", ar: 5 },
      S: { kg: 6, ltf: "1-2", ar: 5 },
      M: { kg: 6.3, ltf: "1-2", ar: 5 },
      L: { kg: 6.6, ltf: "1-2", ar: 5 },
      XL: { kg: 6.8, ltf: "1-2", ar: 5 },
    },
  },
  "up.makalu-3": {
    sizes: {
      XS: { tr: -2006, no: "GS-01-1962-11", d: "2012-05-14" },
      L: { tr: -2008, no: "GS-01-1965-11", d: "2012-02-09" },
      M: { tr: -2007, no: "GS-01-1964-11", d: "2012-02-09", ev: -2007 },
      S: { tr: -1926, no: "GS-01-1963-11", d: "2012-02-09" },
    },
  },
  "up.makalu-4": {
    sizes: {
      XS: { tr: -2889, no: "GS-01-2210-16", d: "2016-07-28" },
      S: { tr: -2890, no: "GS-01-2209-16", d: "2016-06-02" },
      L: { tr: -2883, no: "GS-01-2207-16", d: "2016-03-03" },
      SM: { tr: -2891, no: "GS-01-2208-16", d: "2016-02-11" },
      M: { tr: -2874, no: "GS-01-2206-16", d: "2016-02-11", ev: -2874 },
    },
  },
  "up.pulse": {
    sizes: {
      M: { tr: 3039, no: "GS-01-0799-00", d: "2000-09-21" },
      L: { tr: 3040, no: "GS-01-0798-00", d: "2000-09-21" },
      S: { tr: 3041, no: "GS-01-0800-00", d: "2000-09-21" },
    },
  },
  "up.rimo": {
    sizes: {
      S: { tr: -3550, no: "GS-01-2624-21", d: "2022-04-27" },
      XS: { tr: -3551, no: "GS-01-2625-21", d: "2021-08-16" },
      SM: { tr: -3549, no: "GS-01-2623-21", d: "2021-04-27" },
      L: { tr: -3548, no: "GS-01-2621-21", d: "2021-04-27" },
      M: { tr: -3533, no: "GS-01-2622-21", d: "2021-04-27" },
    },
  },
  "up.summit": {
    sizes: {
      S: { tr: 3190, no: "GS-01-0810-01", d: "2000-12-18" },
      L: { tr: 3191, no: "GS-01-0812-01", d: "2000-12-18" },
      M: { tr: 3192, no: "GS-01-0811-01", d: "2000-12-18" },
    },
  },
  "up.summit-2": {
    url: "https://www.up-paragliders.com/images/downloads/SUMMIT_2/Summit2Handb_E.pdf",
    read: "2026-12-31",
    sizes: {
      XS: { w: [55, 75], kg: 5.6, tr: -31, no: "GS-01-1175-03", d: "2003-10-24" },
      S: { w: [65, 85], kg: 6 },
      M: { w: [80, 105], kg: 6.4 },
      L: { w: [95, 120], kg: 6.7 },
    },
  },
  "up.summit-3": {
    sizes: {
      L: { tr: -515, no: "GS-01-1463-06", d: "2006-01-18" },
      SM: { tr: -541, no: "GS-01-1458-06", d: "2006-01-11" },
      XS: { tr: -536, no: "GS-01-1456-06", d: "2006-01-11" },
      S: { tr: -516, no: "GS-01-1457-06", d: "2006-01-11" },
      M: { tr: -512, no: "GS-01-1459-06", d: "2006-01-11" },
    },
  },
  "up.summit-xc": {
    sizes: {
      SM: { tr: -973, no: "GS-01-1733-08", d: "2008-01-16" },
      L: { tr: -971, no: "GS-01-1736-08", d: "2008-01-16" },
      S: { tr: -970, no: "GS-01-1734-08", d: "2008-01-16" },
      M: { tr: -969, no: "GS-01-1735-08", d: "2008-01-16" },
    },
  },
  "up.summit-xc-2": {
    sizes: {
      S: { tr: -1809, no: "GS-01-1947-11", d: "2011-07-01" },
      SM: { tr: -1712, no: "GS-01-1925-11", d: "2011-04-29" },
      L: { tr: -1711, no: "GS-01-1927-11", d: "2011-04-05" },
      M: { tr: -1707, no: "GS-01-1926-11", d: "2011-03-28" },
    },
  },
  "up.trango": {
    sizes: {
      M: { tr: 3395, no: "GS-01-0951-02", d: "2002-01-30" },
      L: { tr: 3406, no: "GS-01-0950-02", d: "2002-01-30" },
      S: { tr: 3407, no: "GS-01-0952-02", d: "2002-01-30" },
    },
  },
  "up.trango-2": {
    sizes: {
      L: { tr: -356, no: "GS-01-1337-05", d: "2005-03-20" },
      S: { tr: -355, no: "GS-01-1334-05", d: "2005-03-20" },
      SM: { tr: -354, no: "GS-01-1335-05", d: "2005-03-20" },
      M: { tr: -310, no: "GS-01-1336-05", d: "2005-03-20" },
    },
  },
  "up.trango-3": {
    sizes: {
      SM: { tr: -801, no: "GS-01-1633-07", d: "2007-03-09" },
      L: { tr: -746, no: "GS-01-1634-07", d: "2007-03-09" },
      S: { tr: -745, no: "GS-01-1632-07", d: "2007-03-09" },
      M: { tr: -744, no: "GS-01-1603-07", d: "2007-01-26" },
    },
  },
  "up.trango-xc": {
    sizes: {
      S: { tr: -1227, no: "GS-01-1903-10", d: "2010-04-23" },
      L: { tr: -1229, no: "GS-01-1893-10", d: "2010-03-03" },
      SM: { tr: -1228, no: "GS-01-1891-10", d: "2010-03-03" },
      M: { tr: -1218, no: "GS-01-1892-10", d: "2010-03-03" },
    },
  },
  "up.trango-xc-2": {
    sizes: {
      SM: { lab: "Air Turquoise", no: "GS_0563.2012", d: "2012-06-04" },
      S: { lab: "Air Turquoise", no: "GS_0561.2012", d: "2012-06-04" },
      M: { lab: "Air Turquoise", no: "GS_0549.2012", d: "2012-04-20" },
      L: { lab: "Air Turquoise", no: "GS_0562.2012", d: "2012-04-20" },
    },
  },
  "uturn.blacklight": {
    sizes: {
      L: { lab: "EAPR", no: "GS-7564/12", d: "2012-05-31" },
      SM: { lab: "EAPR", no: "GS-7574/12", d: "2012-04-27", ev: -2137 },
    },
  },
  "uturn.bodyguard": {
    sizes: {
      XS: { tr: -420, no: "GS-01-1413-05", d: "2005-08-17" },
      L: { tr: -288, no: "GS-01-1323-05", d: "2005-02-15" },
      M: { tr: -287, no: "GS-01-1322-05", d: "2005-02-15" },
      S: { tr: -286, no: "GS-01-1321-05", d: "2005-02-14" },
    },
  },
  "uturn.emotion": {
    sizes: {
      XS: { tr: -947, no: "GS-01-1799-08", d: "2008-09-03" },
      S: { tr: -946, no: "GS-01-1731-08", d: "2008-01-09" },
      M: { tr: -945, no: "GS-01-1730-08", d: "2008-01-09" },
      L: { tr: -944, no: "GS-01-1729-08", d: "2008-01-09" },
    },
  },
  "uturn.emotion-2": {
    sizes: {
      XS: { lab: "EAPR", no: "GS-7449/11", d: "2011-07-20" },
      M: { lab: "EAPR", no: "GS-7384/11", d: "2011-03-02", ev: -1798 },
      S: { lab: "EAPR", no: "GS-7389/11", d: "2011-03-02" },
      L: { lab: "EAPR", no: "GS-7390/11", d: "2011-03-02" },
    },
  },
  "uturn.emotion-3": {
    sizes: {
      SM: { lab: "EAPR", no: "GS-0352/15", d: "2015-03-01", ev: -2806 },
    },
  },
  "uturn.evolution": {
    sizes: {
      XS: { tr: -2572, no: "GS-01-2099-13", d: "2013-12-31" },
      L: { tr: -2533, no: "GS-01-2050-13", d: "2013-10-16" },
      SM: { tr: -2532, no: "GS-01-2049-13", d: "2013-10-16" },
      S: { tr: -2485, no: "GS-01-2045-13", d: "2013-10-16" },
      M: { tr: -2390, no: "GS-01-2044-13", d: "2013-10-16" },
    },
  },
  "uturn.infinity": {
    sizes: {
      S: { tr: 3752, no: "GS-01-1097-03", d: "2003-03-18" },
      M: { tr: 3754, no: "GS-01-1098-03", d: "2003-03-18" },
      L: { tr: 3848, no: "GS-01-1147-03", d: "2003-07-06" },
    },
  },
  "uturn.infinity-2": {
    sizes: {
      L: { tr: -587, no: "GS-01-1567-06", d: "2006-11-09" },
      S: { tr: -588, no: "GS-01-1541-06", d: "2006-07-12" },
      M: { tr: -586, no: "GS-01-1542-06", d: "2006-07-12" },
    },
  },
  "uturn.infinity-3": {
    sizes: {
      L: { tr: -1167, no: "GS-01-1845-09", d: "2010-01-15" },
      S: { tr: -1166, no: "GS-01-1843-09", d: "2010-01-15" },
      M: { tr: -1164, no: "GS-01-1844-09", d: "2010-01-15" },
    },
  },
  "uturn.infinity-4": {
    sizes: {
      M: { lab: "EAPR", no: "GS-0177/14", d: "2014-01-30", ev: -2799 },
    },
  },
  "uturn.infinity-5": {
    sizes: {
      S: { tr: -3264, no: "GS-01-2417-18", d: "2019-05-27" },
      M: { tr: -3268, no: "GS-01-2419-18", d: "2019-05-15", ev: -3268 },
      L: { tr: -3261, no: "GS-01-2416-18", d: "2019-05-15" },
      SM: { tr: -3249, no: "GS-01-2415-18", d: "2019-05-15" },
    },
  },
  "uturn.obsession": {
    sizes: {
      M: { tr: -652, no: "GS-01-1638-07", d: "2007-03-15" },
    },
  },
  "uturn.obsession-2": {
    sizes: {
      L: { tr: -1134, no: "GS-01-1842-09", d: "2009-09-09" },
      M: { tr: -1133, no: "GS-01-1841-09", d: "2009-09-09" },
      S: { tr: -1044, no: "GS-01-1840-09", d: "2009-07-31" },
    },
  },
  "uturn.passion": {
    sizes: {
      M: { lab: "EAPR", no: "GS-7452/11", d: "2011-09-08" },
      SM: { lab: "EAPR", no: "GS-7467/11", d: "2011-09-08" },
    },
  },
  "uturn.vision": {
    sizes: {
      L: { tr: 2345, no: "GS-01-0356-94", d: "1994-01-01" },
      M: { tr: 2346, no: "GS-01-0358-94", d: "1994-01-01" },
      S: { tr: 2347, no: "GS-01-0357-94", d: "1994-01-01" },
    },
  },
};

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const firstUrl = (s) => (String(s || '').match(/https:\/\/[^\s()']+/) || [])[0] || null;

/** Lenken til produsentens side for en modell: fra SPECS, ellers kilden til målene i SHAPES. kind: 'side' eller 'pdf'. */
export function makerLink(id) {
  const url = (SPECS[id] && SPECS[id].url) || firstUrl(SHAPES[id] && SHAPES[id].src);
  return url ? { url, kind: /\.pdf(\b|$)/i.test(url) ? 'pdf' : 'side' } : null;
}

/**
 * Testene av én størrelse som lenker: [{ by, no, date, url, kind }]. kind: 'test' eller 'rating'. t er oppsettet
 * `links.wingtest`: { label, report, rating, ratingLabel } med {id} i lenkemalene. Uten oppsett står testen uten
 * navn og lenke, og vurderingen står ikke med.
 */
export function testLinks(s, t = null) {
  const out = [], fill = (tpl, id) => (tpl ? String(tpl).replace('{id}', encodeURIComponent(id)) : null);
  if (s.tr) out.push({ by: (t && t.label) || null, no: s.no || null, date: s.d || null, url: t && t.report ? fill(t.report, s.tr) : null, kind: 'test' });
  else if (s.lab) out.push({ by: s.lab, no: s.no || null, date: s.d || null, url: null, kind: 'test' });
  if (s.ev && t && t.rating) out.push({ by: t.ratingLabel || t.label || null, no: null, date: null, url: fill(t.rating, s.ev), kind: 'rating' });
  return out;
}

/**
 * Det vi vet om en modell: { id, name, brand, model, cls, checked, kind, link, read, cells, sizes, first, docs, docsRead,
 * makerDocs } eller null når modellen ikke finnes i registeret. sizes: [{ size, w, kg, en, ltf, ar, area, span, pspan,
 * chord, lines, tests }] i produsentens rekkefølge (pspan, chord og lines er projisert spenn, rotkorde og linelengde fra
 * SHAPES). docs: se wingDocs. first: året for den første testen vi har lenke til. tests: oppsettet `links.wingtest` (se testLinks).
 */
export function wingInfo(id, tests = null) {
  const m = modelById(id);
  if (!m) return null;
  const sp = SPECS[id] || {}, sh = SHAPES[id] || {};
  const names = [...new Set([...Object.keys(sp.sizes || {}), ...Object.keys(sh.sizes || {})])];
  const sizes = names.map((size) => {
    const s = (sp.sizes || {})[size] || {}, d = (sh.sizes || {})[size] || [];
    const area = num(d[0]) ?? num(s.a), span = num(d[1]) ?? num(s.sp);
    return {
      size, w: Array.isArray(s.w) ? s.w : null, kg: num(s.kg), en: s.en || null, ltf: s.ltf || null, ar: num(s.ar), area, span,
      pspan: num(d[2]), chord: num(d[3]), lines: num(d[4]), tests: testLinks(s, tests),
    };
  });
  const years = sizes.flatMap((s) => s.tests.map((t) => t.date)).filter(Boolean).map((d) => +d.slice(0, 4));
  return {
    id, name: `${m.brand} ${m.model}`, brand: m.brand, model: m.model, cls: m.cls, checked: m.checked, kind: m.kind,
    link: makerLink(id), read: sp.read || null, year: num(sp.year), cells: num(sh.cells) ?? num(sp.cells), sizes,
    first: years.length ? Math.min(...years) : null, ...wingDocs(id, m.brand),
  };
}

/**
 * Dokumentene til en modell (src/wingdocs.js): { docs: [{ k, url, lang, size }], docsRead, makerDocs }. docs står i
 * rekkefølgen i DOC_KINDS (lineplan først). makerDocs er nedlastingssiden til produsenten når modellen ikke har egen
 * håndbok, lineplan eller mappe her.
 */
export function wingDocs(id, brand) {
  const rank = (k) => DOC_KINDS.indexOf(k);
  const docs = (DOCS[id] || []).map((d) => ({ k: d.k, url: d.url, lang: d.lang || [], size: d.size || null }))
    .sort((a, b) => rank(a.k) - rank(b.k));
  const own = docs.some((d) => d.k === 'lines' || d.k === 'manual' || d.k === 'folder');
  return { docs, docsRead: docs.length ? DOCS_READ : null, makerDocs: own ? null : MAKER_DOCS[brand] || null };
}
