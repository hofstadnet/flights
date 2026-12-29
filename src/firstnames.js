// Forslag til figuren i 3D ut fra fornavnet, for vanlige norske og nordiske fornavn. Bare navn som nesten alltid er
// kvinnenavn eller mannsnavn står her. Navn som brukes om begge (Kim, Robin, Eli i noen land) og ukjente navn gir den
// nøytrale figuren. Oppslaget gjøres lokalt, og svaret brukes bare til figuren i 3D. Et valg piloten eller eieren har
// gjort, går alltid foran (src/worker.js, /wings/shapes).
const F = `anne inger kari marit ingrid liv eva berit astrid bjørg hilde anna solveig marianne randi ida nina maria
elisabeth kristin bente heidi silje hanne gunn tone else ellen wenche turid camilla grethe gerd cecilie mona hege ragnhild
kristine monica laila sissel aud linda karin lene ann siri unni torill tove guro julie emma nora sara sofie ingeborg
thea maja hanna mari vilde tuva frida amalie oda ella leah ellinor selma live sunniva synne sigrid tiril vilja mathilde
jenny kaja helene karoline marte martine mia ingvild ragnhild kjersti kjerstine lise tonje stine therese trine vibeke
åse aslaug gudrun jorunn margrethe margit oddny reidun sigrun solfrid synnøve torunn vigdis brit britt birgit eli
ane benedikte charlotte christine elin elise elsa emilie ester hedda henriette idun irene janne johanne josefine
katrine kine lena line linn lisa malin mathea mette miriam nathalie pernille rebekka ronja ruth sandra stina susanne
tina veronica victoria yvonne agnes alma alva aurora eirin hennie hedvig inga iselin jorid kamilla karen kathrine lill
lillian louise lovise madeleine marion marlene merete nanna oline ottilie petra rakel rikke runa signe sofia tale trude
una ylva åshild øydis annette annika eline helga hildur johanna kristina liva maiken matilde oline ragna tilde turi`;
const M = `jan per bjørn ole lars kjell knut hans arne svein thomas geir tor terje morten john martin andreas odd erik
rune trond anders tore jon nils harald stian kristian olav gunnar kristoffer espen magnus jonas daniel einar marius
øyvind fredrik tom helge petter frode steinar sverre aage alf arild asbjørn audun bård bjarne dag egil eirik eivind
endre erlend even finn frank gaute gisle gustav halvard halvor helge henrik ivar jakob jens jo jostein kai kenneth
kjetil kåre leif lasse mads mathias mikkel nikolai njål ola oskar paal pål reidar roar robert roger ronny rolf runar
sigurd simen sindre sondre stein steffen sturla sveinung sigve tarjei teodor thor torbjørn tord torgeir torstein trygve
truls vegard vidar vebjørn william øystein ørjan åsmund aksel albert alexander anton aron arvid atle axel benjamin
birger bror carl christian christoffer david edvard elias emil erling filip georg gudmund guttorm hallvard haakon håkon
harry herman ingvar isak jacob johan johannes jonathan jørgen jørn karl kevin kim-andre kolbjørn kristen lucas ludvig
markus mats max michael noah oddvar olaf oliver oscar peder peter philip rasmus richard sebastian sigmund snorre stig
sune svend sølve theodor tobias tommy torleif tormod torvald ulrik viktor vemund vetle yngve åge øivind ådne`;
const set = (s) => new Set(s.split(/\s+/).filter(Boolean));
const FEMALE = set(F), MALE = set(M);

/** 'f', 'm' eller '' for et fulltnavn («Kari Nordmann», «Bjørn-Tore Wik»): første del av fornavnet slås opp. */
export function figureFromName(name) {
  const first = String(name || '').trim().toLowerCase().split(/[\s,]+/)[0] || '';
  const part = first.split('-')[0];
  for (const k of [first, part]) {
    if (FEMALE.has(k) && !MALE.has(k)) return 'f';
    if (MALE.has(k) && !FEMALE.has(k)) return 'm';
  }
  return '';
}
