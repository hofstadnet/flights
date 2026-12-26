// Brukes bare av .github/workflows/flytting.yml når repoet flyttes til et nytt repo (operations: scripts/move-repo.mjs).
// Krypterer hemmelighetene i ett miljø med den offentlige nøkkelen til miljøet i det nye repoet (sealed box, som GitHub
// krever), så verdiene aldri finnes i klartekst utenfor Actions. Bare GitHub kan dekryptere dem, og bare i det nye
// repoet. Verdiene kommer som miljøvariabler med samme navn, satt én og én i arbeidsflyten. Loggen viser bare navnene
// (de står også i github.json), aldri verdiene.
//
//   node seal.mjs <miljø> <utfil>     med PLAN (fra move-repo.mjs) og hemmelighetene i miljøvariablene
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Navnene og nøkkelen for miljøet, og hvilke navn som har en verdi. */
export function pick(plan, env, vars) {
  const e = plan.envs?.[env];
  if (!e?.key_id || !e?.key) throw new Error(`planen har ingen nøkkel for miljøet ${env}`);
  const names = (e.names || []).filter((n) => /^[A-Z0-9_]+$/.test(n));
  return { key: e, have: names.filter((n) => vars[n]), missing: names.filter((n) => !vars[n]) };
}

export async function seal(value, key, sodium) {
  await sodium.ready;
  const pk = sodium.from_base64(key, sodium.base64_variants.ORIGINAL);
  return sodium.to_base64(sodium.crypto_box_seal(sodium.from_string(value), pk), sodium.base64_variants.ORIGINAL);
}

async function main([env, file]) {
  const plan = JSON.parse(process.env.PLAN || "{}");
  const { key, have, missing } = pick(plan, env, process.env);
  const sodium = (await import("libsodium-wrappers")).default;
  const out = [];
  for (const name of have) out.push({ env, name, key_id: key.key_id, encrypted_value: await seal(process.env[name], key.key, sodium) });
  writeFileSync(file, JSON.stringify(out));
  console.log(`${env}: kryptert ${have.join(", ") || "ingen"}.`);
  if (missing.length) console.log(`${env}: mangler ${missing.join(", ")}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
