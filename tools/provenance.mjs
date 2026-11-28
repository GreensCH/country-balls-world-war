/*
 * Confirm the shipped runtime is byte-identical to what Poki serves today.
 *
 *   node tools/provenance.mjs
 *
 * Discovers the live game build URL through the Poki page, downloads all four
 * player files, hashes them and compares against reference/Build.
 * Writes reports/provenance.json.
 */
import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";

const GAME_PAGE = "https://poki.com/zh/g/country-balls-world-war";
const REF_DIR = "reference/Build";

mkdirSync("reports", { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required", "--mute-audio"],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "zh-CN" });
const page = await context.newPage();

const buildUrls = new Set();
page.on("request", (request) => {
  const url = request.url();
  if (/gdn\.poki\.com/.test(url) && /\/Build\/[^/]+\.(data|wasm|js)(\?|$)/.test(url)) {
    buildUrls.add(url.split("?")[0]);
  }
});

console.log("opening", GAME_PAGE);
await page.goto(GAME_PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForTimeout(4000);
for (const selector of ["text=开始游戏", "text=Play", "button:has-text('开始')"]) {
  try {
    const locator = page.locator(selector).first();
    if (await locator.count()) {
      await locator.click({ timeout: 3000 });
      console.log("clicked", selector);
      break;
    }
  } catch (e) {
    /* keep trying */
  }
}
// Wait until all four build files have been requested.
const deadline = Date.now() + 60000;
while (Date.now() < deadline && buildUrls.size < 4) await page.waitForTimeout(1000);
await browser.close();

if (buildUrls.size === 0) throw new Error("no build URLs observed on the Poki page");

const base = [...buildUrls][0].replace(/\/Build\/.*$/, "") + "/Build/";
const names = ["3d41b0c2c07432d60a3a995a064cacec.framework.js", "66c3c6a58cc64ef6a2c69c8c4c8fcd65.loader.js", "81538ec33d7f7011d64f5e305888f7a9.data", "e6aff2532ab869c99db8c6bf5e66fa02.wasm"];

const files = {};
for (const name of names) {
  const url = base + name;
  process.stdout.write(`fetch ${name} … `);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const buf = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const refPath = `${REF_DIR}/${name}`;
  const refHash = existsSync(refPath) ? createHash("sha256").update(readFileSync(refPath)).digest("hex") : null;
  files[name] = { url, bytes: buf.length, sha256, matchesReference: refHash === sha256 };
  console.log(`${buf.length} bytes, ref=${refHash === sha256 ? "identical" : "DIFFERS"}`);
}

const allMatch = Object.values(files).every((f) => f.matchesReference);
const report = {
  capturedAt: new Date().toISOString(),
  page: GAME_PAGE,
  baseUrl: base,
  files,
  allMatchReference: allMatch,
};
writeFileSync("reports/provenance.json", JSON.stringify(report, null, 2));
console.log(`\nall four files identical to reference/Build: ${allMatch}`);
process.exit(allMatch ? 0 : 1);
