// Sporfiler lagres som de opprinnelige bytene. De fleste er UTF-8 (eller ren ASCII), men noen instrumenter skriver
// Latin-1, for eksempel æøå i pilotnavnet. Slike filer merkes enc: 'latin1' og lagres byte for byte, så filen som
// lastes ned er lik den som ble lastet opp, og signaturen i en IGC-fil fortsatt stemmer.
// Latin-1 her betyr ett tegn per byte (U+0000–U+00FF), som går fram og tilbake uten tap.

export function latin1Decode(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return s;
}

// null hvis teksten har tegn som ikke finnes i Latin-1
export function latin1Encode(text) {
  const b = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 0xff) return null;
    b[i] = c;
  }
  return b;
}

// Et lagret spor som tekst, med tegnsettet filen hadde
export async function readTrack(obj) {
  if (obj.customMetadata?.enc === 'latin1') return { text: latin1Decode(await obj.arrayBuffer()), enc: 'latin1' };
  return { text: await obj.text(), enc: 'utf-8' };
}
