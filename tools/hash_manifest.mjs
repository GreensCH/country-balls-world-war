/*
 * Build a hash manifest for the shipped runtime and compare it with:
 *   1. the local reference copy (reference/Build)
 *   2. the live Poki CDN build recorded in reports/provenance.json
 *
 *   node tools/hash_manifest.mjs [--write]
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const GAME = "game";
const REF = "reference";
const PROVENANCE = "reports/provenance.json";

function hashFile(file) {
  const buf = readFileSync(file);
  return { bytes: buf.length, sha256: createHash("sha256").update(buf).digest("hex") };
}

function buildEntries(dir) {
  const buildDir = join(dir, "Build");
  if (!existsSync(buildDir)) return {};
  const entries = {};
  for (const name of readdirSync(buildDir).sort()) {
    const file = join(buildDir, name);
    if (!statSync(file).isFile()) continue;
    entries[name] = hashFile(file);
  }
  return entries;
}

export function manifest() {
  const origin = existsSync(PROVENANCE) ? JSON.parse(readFileSync(PROVENANCE, "utf8")) : null;
  const gameFiles = buildEntries(GAME);
  const refFiles = buildEntries(REF);
  const originFiles = origin?.files || {};
  const files = Object.entries(gameFiles).map(([name, info]) => {
    const ref = refFiles[name];
    const remote = originFiles[name];
    return {
      path: `Build/${name}`,
      bytes: info.bytes,
      sha256: info.sha256,
      matchesReference: !!ref && ref.sha256 === info.sha256,
      matchesPokiCdn: !!remote && remote.sha256 === info.sha256,
      pokiUrl: remote?.url || null,
    };
  });
  const allMatchReference = files.every((f) => f.matchesReference);
  const allMatchPoki = files.every((f) => f.matchesPokiCdn);
  return {
    product: "Country Balls World War",
    version: "0.4.25",
    unityVersion: "6000.3.10f1",
    stage: { width: 960, height: 600 },
    files,
    allMatchReference,
    allMatchPokiCdn: origin ? allMatchPoki : null,
    generatedAt: new Date().toISOString(),
  };
}

const isMain = process.argv[1] && process.argv[1].endsWith("hash_manifest.mjs");
if (isMain) {
  const data = manifest();
  if (process.argv.includes("--write")) {
    writeFileSync(join(GAME, "manifest.json"), JSON.stringify(data, null, 2) + "\n");
  }
  for (const file of data.files) {
    console.log(
      `${file.path} ${file.bytes} ${file.sha256.slice(0, 16)} ref=${file.matchesReference ? "ok" : "MISMATCH"} ` +
        `poki=${file.matchesPokiCdn ? "ok" : "MISMATCH"}`
    );
  }
  console.log(`allMatchReference=${data.allMatchReference} allMatchPokiCdn=${data.allMatchPokiCdn}`);
  process.exit(data.allMatchReference && (data.allMatchPokiCdn === null || data.allMatchPokiCdn) ? 0 : 1);
}
