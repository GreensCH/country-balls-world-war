// One-command release: local acceptance + regressions + optional live gate, then deploy.
// usage: node tools/release.mjs [--no-live] [--dry-run] [-m "message"]
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const live = !args.includes("--no-live");
const dry = args.includes("--dry-run");
const mi = args.indexOf("-m");
const msg = mi >= 0 ? args[mi + 1] : undefined;

const step = (name, cmd, cmdArgs) => {
  console.log(`\n=== ${name} ===`);
  execFileSync(cmd, cmdArgs, { stdio: "inherit" });
};

step("local acceptance", "node", ["tools/parity/accept.mjs"]);
step("game", "node", ["tools/test_game.mjs"]);
step("rules", "node", ["tools/test_rules.mjs"]);
step("ui", "node", ["tools/test_ui.mjs"]);
step("play", "node", ["tools/test_play.mjs"]);
step("arch", "node", ["tools/test_arch.mjs"]);
if (live) step("live gate", "node", ["tools/parity/live_gate.mjs"]);

if (dry) { console.log("\n[dry-run] skipped deploy"); process.exit(0); }
const deployArgs = ["run", "deploy", "--", "--skip-check"];
if (msg) deployArgs.push("-m", msg);
step("deploy", "npm", deployArgs);
