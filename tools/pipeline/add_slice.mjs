// One-shot pipeline: capture reference + scene, bake bg/balls, wire the slice and the acceptance state.
// usage: node tools/pipeline/add_slice.mjs <seconds> [thresholdSeconds]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";

const sec = Number(process.argv[2]);
if (!sec) { console.error("usage: add_slice.mjs <seconds> [threshold]"); process.exit(2); }
const thr = Number(process.argv[3] || Math.round(sec * 0.85));
const pumps = sec * 60;
const name = `gp${pumps}`;
const state = `gameplay_${sec}s`;
const refName = `play_${String(pumps).padStart(4, "0")}.png`;
const ref = `reports/parity/ref/${refName}`;

const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });

const sameRun = process.argv.includes("--same-run");
if (!existsSync(`src/assets/scene/${name}/bg.png`)) {
  if (!sameRun) {
    run("node", ["tools/research/shot_play.mjs", `/tmp/orig-${sec}.png`, String(pumps)]);
    run("cp", [`/tmp/orig-${sec}.png`, ref]);
    run("node", ["tools/research/capture_frame.mjs", "420", `/tmp/${name}`, "--play", `--play-pump=${pumps}`]);
  } else {
    execFileSync("rm", ["-rf", `/tmp/${name}`]);
    run("node", ["tools/research/capture_frame.mjs", "420", `/tmp/${name}`, "--play", `--play-pump=${pumps}`, `--shot-after-capture=/tmp/same-${sec}.png`]);
    run("cp", [`/tmp/same-${sec}.png`, ref]);
  }
  rmSync(`src/assets/scene/${name}`, { recursive: true, force: true });
  execFileSync("mkdir", ["-p", `src/assets/scene/${name}`]);
  run("cp", ["-r", `/tmp/${name}/.`, `src/assets/scene/${name}/`]);
  run("node", ["src/build.mjs"]);
  run("node", ["tools/bake/bake_all.mjs", "x", name]);
  for (const f of ["textures", "scene.json", "buffers.bin", "buffers.bin.gz", "buffers.json", "textures.json", "overlays.json"]) {
    rmSync(`src/assets/scene/${name}/${f}`, { recursive: true, force: true });
  }
}

const gamePath = "src/ts/game/game.ts";
let g = readFileSync(gamePath, "utf8");
if (!g.includes(`["${name}",`)) {
  g = g.replace(/(const SLICES: \[string, number\]\[\] = \[)([\s\S]*?)(\];)/, (m, a, body, c) => `${a}${body.trimEnd()}, ["${name}", ${thr}]${c}`);
  writeFileSync(gamePath, g);
  console.log("wired slice", name, "at", thr);
} else console.log("slice already wired");

const accPath = "tools/parity/accept.mjs";
let a = readFileSync(accPath, "utf8");
if (!a.includes(`name: "${state}"`)) {
  const entry = `  { name: "${state}", url: "/src/?game=1&country=china&new=1&tscene=${name}", ref: ` + "`${refDir}/" + refName + "`, wait: 2500, start: true },\n";
  const idx = a.indexOf("const states");
  const at = a.indexOf("= [", idx) + 3;
  a = a.slice(0, at) + "\n" + entry.trimEnd() + a.slice(at);
  writeFileSync(accPath, a);
  console.log("wired state", state);
} else console.log("state already wired");

run("node", ["src/build.mjs"]);
run("node", ["tools/parity/accept.mjs", `--only=${state}`]);
