// Lar Workeren bruke den samme analysekoden som nettleseren (public/js/parsers.js, analysis.js og extstats.js). De
// legger seg på window, og KML leses med DOM-metoder. Her er window selve globalThis, og XML leses med xmldom i stedet
// for DOMParser, som ikke finnes i Workers. Må importeres før de filene.
import { DOMParser } from '@xmldom/xmldom';

const w = globalThis;
if (!w.window) w.window = w;
if (!w.Safe) w.Safe = { parseXML: (text) => new DOMParser({ onError: () => {} }).parseFromString(text, 'application/xml') };
