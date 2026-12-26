// Leser kroppen i en forespørsel med en hard grense på antall byte. Grensen gjelder det som faktisk leses, så den
// virker også når Content-Length mangler eller er feil. Lesingen stopper når grensen er nådd.

const fail = (status, message) => Object.assign(new Error(message), { status });

export async function readBytes(req, max, message = 'For stor') {
  if (+(req.headers.get('Content-Length') || 0) > max) throw fail(413, message);
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader(), chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw fail(413, message);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

// JSON-kroppen, som alltid er et objekt eller en liste. Alt annet gir 400. Elementene i en liste sjekkes av ruten.
export async function readBody(req, max) {
  const text = new TextDecoder().decode(await readBytes(req, max));
  let v;
  try { v = JSON.parse(text); } catch { throw fail(400, 'Ugyldig JSON'); }
  if (!v || typeof v !== 'object') throw fail(400, 'Ugyldig JSON');
  return v;
}
