// Flylogg: bildene på klubbturene og startstedene fra kilden. Bokmerket sender bildet slik kilden har det, og siden tegner det på nytt i
// to størrelser før det lagres (src/extphotos.js): stort (høyst 1600 px) til fullskjerm og lite (høyst 480 px) på
// tursiden. Å tegne på nytt fjerner all metadata, og Workeren vasker bildet i tillegg.
// Del av appen (js/app.js), som modul.
export const PHOTO_BIG = 1600, PHOTO_SMALL = 480;

// Bildet i en mindre størrelse som JPEG. Er bildet alt mindre enn grensen, beholdes målene.
async function scaled(bmp, max, quality) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  return { blob, w, h };
}

/** De to størrelsene av et bilde fra kilden, eller null når det ikke er et bilde som kan leses. */
export async function photoSizes(buf) {
  if (!buf || !buf.byteLength) return null;
  let bmp;
  try { bmp = await createImageBitmap(new Blob([buf])); } catch { return null; }
  try {
    if (!bmp.width || !bmp.height) return null;
    const big = await scaled(bmp, PHOTO_BIG, 0.85), small = await scaled(bmp, PHOTO_SMALL, 0.8);
    return big.blob && small.blob ? { big, small } : null;
  } finally { bmp.close?.(); }
}

/** Lagrer bildet til en tur (eller et startsted med site): det lille først, så det store. Er det ikke noe bilde, merkes
 * turen så den ikke hentes igjen. */
export async function savePhoto(id, buf, site = false) {
  const to = site ? Store.flSites : Store.ext;
  const s = await photoSizes(buf);
  if (!s) { await to.noPhoto(id); return false; }
  await to.putPhoto(id, s.small.blob, true);
  await to.putPhoto(id, s.big.blob, false, { w: s.big.w, h: s.big.h });
  return true;
}
