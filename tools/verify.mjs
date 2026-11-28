/*
 * One-command fidelity verification.
 *
 *   node tools/verify.mjs [--port 8899]
 *
 * 1. checks the shipped runtime is byte-identical to reference/Build
 * 2. captures the baseline scenario twice (determinism control)
 * 3. captures the delivery build
 * 4. compares every frame pixel by pixel
 * 5. writes reports/verify-<timestamp>/{report.json,report.md,index.html,...}
 *
 * Exit code 0 only if all three conditions hold:
 *   baseline A == baseline B   (harness is deterministic)
 *   baseline A == delivery     (delivery renders the original frames)
 *   all build hashes match     (same runtime + assets)
 */
import { spawn } from "node:child_process";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, readFileSync, copyFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { compareDirectories } from "./diff.mjs";
import { captureScenario } from "./capture_frames.mjs";
import { contactSheet } from "./contact_sheet.mjs";
import { manifest } from "./hash_manifest.mjs";

const args = process.argv.slice(2);
const portIndex = args.indexOf("--port");
const PORT = Number(portIndex === -1 ? 8899 : args[portIndex + 1]);
const BASE = `http://127.0.0.1:${PORT}`;

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outRoot = `reports/verify-${stamp}`;
mkdirSync(outRoot, { recursive: true });

// --- server -----------------------------------------------------------------
const server = spawn(process.execPath, ["tools/serve.mjs", String(PORT), "."], {
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/game/index.html`);
      if (response.ok) return;
    } catch (e) {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`server did not start:\n${serverLog}`);
}

function stopServer() {
  try {
    server.kill("SIGTERM");
  } catch (e) {
    /* ignore */
  }
}

// --- environment ------------------------------------------------------------
function chromeVersion() {
  try {
    return execSync('"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --version', {
      encoding: "utf8",
    }).trim();
  } catch (e) {
    return "unknown";
  }
}

const environment = {
  platform: `${process.platform} ${process.arch}`,
  node: process.version,
  chrome: chromeVersion(),
  macos: (() => {
    try {
      return execSync("sw_vers -productVersion", { encoding: "utf8" }).trim();
    } catch (e) {
      return "unknown";
    }
  })(),
};

// --- run --------------------------------------------------------------------
let exitCode = 0;
try {
  await waitForServer();
  console.log(`verification workspace: ${outRoot}\n`);

  const runtime = manifest();
  console.log("runtime hashes:");
  for (const file of runtime.files) {
    console.log(
      `  ${file.path} ${file.bytes} ${file.sha256.slice(0, 16)} ref=${file.matchesReference ? "ok" : "MISMATCH"} ` +
        `poki=${file.matchesPokiCdn ? "ok" : "MISMATCH"}`
    );
  }
  const hashesOk = runtime.allMatchReference && runtime.allMatchPokiCdn !== false;
  writeFileSync(join(outRoot, "manifest.json"), JSON.stringify(runtime, null, 2));
  if (existsSync("reports/provenance.json")) copyFileSync("reports/provenance.json", join(outRoot, "provenance.json"));

  console.log("\n[capture 1/3] baseline A (reference host)");
  const timelineA = await captureScenario(`${BASE}/reference/index.html`, join(outRoot, "baseline-a"), { quiet: false });
  console.log("\n[capture 2/3] baseline B (reference host, independent run)");
  await captureScenario(`${BASE}/reference/index.html`, join(outRoot, "baseline-b"), { quiet: false });
  console.log("\n[capture 3/3] delivery (game/ shell)");
  const timelineDelivery = await captureScenario(`${BASE}/game/index.html`, join(outRoot, "delivery"), { quiet: false });

  console.log("\n[diff] determinism control: baseline A vs baseline B");
  const determinism = compareDirectories(join(outRoot, "baseline-a"), join(outRoot, "baseline-b"), join(outRoot, "diff-determinism"));
  for (const row of determinism.frames) {
    console.log(`  ${row.identical ? "PASS" : "FAIL"} ${row.frame} diffPx=${row.diffPixels} PSNR=${row.psnr}`);
  }
  console.log(
    `  ${determinism.identicalFrames}/${determinism.totalFrames} identical` +
      (determinism.allIdentical ? " — harness deterministic" : " — HARNESS NONDETERMINISTIC")
  );

  console.log("\n[diff] fidelity: baseline A vs delivery");
  const fidelity = compareDirectories(join(outRoot, "baseline-a"), join(outRoot, "delivery"), join(outRoot, "diff-fidelity"));
  for (const row of fidelity.frames) {
    console.log(`  ${row.identical ? "PASS" : "FAIL"} ${row.frame} diffPx=${row.diffPixels} PSNR=${row.psnr}`);
  }
  console.log(
    `  ${fidelity.identicalFrames}/${fidelity.totalFrames} identical` +
      (fidelity.allIdentical ? " — delivery matches original frames" : " — MISMATCH")
  );

  console.log("\n[frames] dense per-frame fingerprint comparison");
  const denseDeterminism = compareHashes(join(outRoot, "baseline-a"), join(outRoot, "baseline-b"));
  const denseFidelity = compareHashes(join(outRoot, "baseline-a"), join(outRoot, "delivery"));
  for (const [label, result] of [
    ["baseline A vs baseline B", denseDeterminism],
    ["baseline A vs delivery", denseFidelity],
  ]) {
    console.log(
      `  ${label}: ${result.identical ? "PASS" : "FAIL"} ${result.total - (result.mismatchCount || 0)}/${result.total} frames identical` +
        (result.mismatchCount ? ` (first mismatch at frame ${result.mismatches[0]?.frame})` : "")
    );
  }

  // contact sheet of the delivery frames
  const shotNames = timelineDelivery.shots.map((s) => s.name);
  const sheetNames = ["00_menu", "02_select_china", "03_game_start", "05_attack_launch", "07_play_28s", "09_play_88s"].filter((n) =>
    shotNames.includes(n)
  );
  const sheet = join(outRoot, "contact-sheet.png");
  try {
    contactSheet(join(outRoot, "delivery"), sheet, sheetNames);
  } catch (e) {
    console.warn("contact sheet failed:", e.message);
  }

  const passed = hashesOk && determinism.allIdentical && fidelity.allIdentical &&
    denseDeterminism.identical && denseFidelity.identical && baseTimelineSane(timelineA, timelineDelivery);
  exitCode = passed ? 0 : 1;

  const report = {
    generatedAt: new Date().toISOString(),
    objective: "Country Balls: World War — pixel-identical delivery verified frame by frame against the original runtime",
    passed,
    checks: {
      runtimeHashesMatchReference: runtime.allMatchReference,
      runtimeHashesMatchPokiCdn: runtime.allMatchPokiCdn,
      harnessDeterministic: determinism.allIdentical && denseDeterminism.identical,
      deliveryMatchesOriginalFrames: fidelity.allIdentical && denseFidelity.identical,
      sampledFrames: {
        determinism: `${determinism.identicalFrames}/${determinism.totalFrames}`,
        fidelity: `${fidelity.identicalFrames}/${fidelity.totalFrames}`,
      },
      denseFrames: {
        determinism: denseDeterminism,
        fidelity: denseFidelity,
      },
      scenarioCoverage: {
        totalFrames: timelineDelivery.totalFrames,
        totalSeconds: Number((timelineDelivery.totalFrames / 60).toFixed(2)),
        shots: timelineDelivery.shots.length,
      },
    },
    environment,
    scenario: timelineDelivery.shots.map((s) => ({ name: s.name, note: s.note, frame: s.frame, sha256: s.sha256 })),
    determinism: stripFrames(determinism),
    fidelity: stripFrames(fidelity),
    dense: { determinism: denseDeterminism, fidelity: denseFidelity },
    runtime,
    contactSheet: existsSync(sheet) ? "contact-sheet.png" : null,
  };
  writeFileSync(join(outRoot, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(outRoot, "report.md"), renderMarkdown(report, timelineDelivery));
  writeFileSync(join(outRoot, "index.html"), renderHtml(report, timelineDelivery));

  // stable entry point for docs and eyeballs
  try {
    rmSync("reports/latest", { force: true });
    symlinkSync(outRoot.replace(/^reports\//, ""), "reports/latest", "dir");
  } catch (e) {
    console.warn("could not update reports/latest symlink:", e.message);
  }

  console.log(`\n${passed ? "VERIFICATION PASSED" : "VERIFICATION FAILED"} — report: ${outRoot}/index.html`);
  process.exitCode = exitCode;
} catch (error) {
  console.error("\nverification error:", error);
  process.exitCode = 1;
} finally {
  stopServer();
}


function loadHashes(dir) {
  const file = join(dir, "hashes.json");
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8"));
}

function compareHashes(dirA, dirB) {
  const a = loadHashes(dirA);
  const b = loadHashes(dirB);
  if (!a || !b) return { available: false, identical: false, total: 0, mismatches: [] };
  const total = Math.min(a.hashes.length, b.hashes.length);
  const mismatches = [];
  for (let i = 0; i < total; i++) {
    if (a.hashes[i].hash !== b.hashes[i].hash) {
      mismatches.push({ index: i + 1, frame: a.hashes[i].frame, a: a.hashes[i].hash, b: b.hashes[i].hash });
    }
  }
  return {
    available: true,
    identical: a.hashes.length === b.hashes.length && mismatches.length === 0,
    total: a.hashes.length,
    compared: total,
    mismatches: mismatches.slice(0, 40),
    mismatchCount: mismatches.length,
  };
}

function baseTimelineSane(a, b) {
  return a.totalFrames === b.totalFrames && a.shots.length === b.shots.length;
}

function stripFrames(report) {
  return {
    allIdentical: report.allIdentical,
    identicalFrames: report.identicalFrames,
    totalFrames: report.totalFrames,
    frames: report.frames.map((f) => ({
      frame: f.frame,
      identical: f.identical,
      diffPixels: f.diffPixels,
      diffPercent: f.diffPercent,
      maxDelta: f.maxDelta,
      meanAbsDelta: f.meanAbsDelta,
      psnr: f.psnr,
      sha256A: f.sha256A,
      sha256B: f.sha256B,
    })),
  };
}

function renderMarkdown(report, timeline) {
  const lines = [];
  lines.push("# 逐帧一致性验证报告");
  lines.push("");
  lines.push(`- 结论：**${report.passed ? "通过 — 全部帧像素完全一致" : "未通过"}**`);
  lines.push(`- 生成时间：${report.generatedAt}`);
  lines.push(`- 场景：${report.checks.scenarioCoverage.totalFrames} 帧（${report.checks.scenarioCoverage.totalSeconds}s 游戏时间），${report.checks.scenarioCoverage.shots} 个采样点`);
  lines.push(`- 环境：${report.environment.chrome} / ${report.environment.macos} / ${report.environment.node}`);
  lines.push("");
  lines.push("## 检查项");
  lines.push("");
  lines.push("| 检查 | 结果 |");
  lines.push("| --- | --- |");
  lines.push(`| 运行时文件与 reference/Build 一致 | ${report.checks.runtimeHashesMatchReference ? "✅" : "❌"} |`);
  lines.push(`| 运行时文件与 Poki CDN 一致 | ${report.checks.runtimeHashesMatchPokiCdn === null ? "—" : report.checks.runtimeHashesMatchPokiCdn ? "✅" : "❌"} |`);
  lines.push(`| 采集器确定性（baseline A vs B） | ${report.checks.harnessDeterministic ? "✅ 100%" : "❌"} |`);
  lines.push(`| 交付版与原版渲染帧一致（A vs delivery） | ${report.checks.deliveryMatchesOriginalFrames ? "✅ 100%" : "❌"} |`);
  lines.push("");
  lines.push("## 逐帧指纹（全帧）");
  lines.push("");
  lines.push("| 对比 | 一致帧 | 总帧数 | 结论 |");
  lines.push("| --- | --- | --- | --- |");
  for (const [label, key] of [["baseline A vs baseline B", "determinism"], ["baseline A vs delivery", "fidelity"]]) {
    const d = report.checks.denseFrames[key];
    lines.push(`| ${label} | ${d.total - (d.mismatchCount || 0)} | ${d.total} | ${d.identical ? "✅ 逐帧一致" : "❌"} |`);
  }
  lines.push("");
  lines.push("指纹算法：每帧渲染完成后读取 WebGL 默认帧缓冲（960×600 RGBA），计算 FNV-1a 32 位 + 加权校验和 + 非零字节数，三者组合作为该帧指纹；只比较指纹相同的帧序列。");
  lines.push("");
  lines.push("## 采样帧");
  lines.push("");
  lines.push("| # | 帧号 | 画面 | 说明 | diffPx | PSNR | SHA-256 (baseline / delivery) |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  const fidelityByFrame = new Map(report.fidelity.frames.map((f) => [f.frame, f]));
  timeline.shots.forEach((shot, index) => {
    const f = fidelityByFrame.get(`${shot.name}.png`);
    lines.push(
      `| ${index + 1} | ${shot.frame} | ${shot.name} | ${shot.note} | ${f ? f.diffPixels : "-"} | ${f ? f.psnr : "-"} | ${shot.sha256.slice(0, 16)} |`
    );
  });
  lines.push("");
  lines.push("## 方法");
  lines.push("");
  lines.push("1. 冻结 `performance.now` / `Date` / `Math.random`，把 `requestAnimationFrame` 换成手动泵，帧号与游戏时间一一对应。");
  lines.push("2. 两路独立进程分别在相同帧号截图（canvas 区域，排除宿主 UI）。");
  lines.push("3. 逐像素比较 RGB，统计差异像素、最大通道差、MAD、PSNR；全部为 0 才判定一致。");
  lines.push("");
  lines.push("## 文件");
  lines.push("");
  lines.push("- `baseline-a/`、`baseline-b/`、`delivery/`：三组帧与 `timeline.json`");
  lines.push("- `diff-determinism/`、`diff-fidelity/`：差异热力图与 `report.json`");
  lines.push("- `manifest.json`：交付运行时哈希；`provenance.json`：与 Poki CDN 的对照");
  return lines.join("\n") + "\n";
}

function renderHtml(report, timeline) {
  const rows = timeline.shots
    .map((shot, index) => {
      const f = report.fidelity.frames.find((x) => x.frame === `${shot.name}.png`);
      const badge = f?.identical ? `<span class="ok">一致</span>` : `<span class="bad">差异 ${f?.diffPixels ?? "?"} px</span>`;
      return `<tr>
        <td class="idx">${index + 1}</td>
        <td><div class="name">${shot.name}</div><div class="note">${shot.note}</div>
          <div class="meta">frame ${shot.frame} · sha256 ${shot.sha256.slice(0, 16)}… · ${badge}</div></td>
        <td><img src="baseline-a/${shot.file}" alt="baseline" loading="lazy"></td>
        <td><img src="delivery/${shot.file}" alt="delivery" loading="lazy"></td>
      </tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>逐帧一致性验证 · Country Balls World War</title>
<style>
  :root{--bg:#141414;--panel:#1d1d1d;--line:#2e2e2e;--ink:#eee;--dim:#9a9a9a;--ok:#9ee22b;--bad:#ff5f8f}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 system-ui,-apple-system,"PingFang SC",sans-serif}
  header{padding:36px 40px 10px}
  h1{margin:0 0 8px;font-size:26px;letter-spacing:.5px}
  .sub{color:var(--dim)}
  .verdict{display:inline-block;margin-top:14px;padding:6px 14px;border-radius:999px;font-weight:700;
    background:${report.passed ? "rgba(158,226,43,.15)" : "rgba(255,95,143,.15)"};color:${report.passed ? "var(--ok)" : "var(--bad)"};
    border:1px solid ${report.passed ? "rgba(158,226,43,.45)" : "rgba(255,95,143,.45)"}}
  .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;padding:20px 40px}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
  .card b{display:block;font-size:12px;color:var(--dim);font-weight:600;letter-spacing:.6px;text-transform:uppercase}
  .card span{font-size:17px}
  table{width:100%;border-collapse:collapse;margin:10px 0 40px}
  th,td{padding:14px 12px;border-top:1px solid var(--line);vertical-align:top;text-align:left}
  th{color:var(--dim);font-weight:600;font-size:12px;letter-spacing:.6px;text-transform:uppercase}
  td.idx{color:var(--dim);width:34px}
  .name{font-weight:700;margin-bottom:2px}
  .note,.meta{color:var(--dim);font-size:12px}
  .ok{color:var(--ok);font-weight:700}
  .bad{color:var(--bad);font-weight:700}
  img{display:block;width:100%;border-radius:8px;border:1px solid var(--line);background:#000}
  .wrap{padding:0 40px 40px}
  code{background:#000;padding:2px 6px;border-radius:5px}
  footer{color:var(--dim);padding:0 40px 40px;font-size:12px}
</style></head><body>
<header>
  <h1>Country Balls: World War · 逐帧一致性验证</h1>
  <div class="sub">${report.generatedAt} · ${report.environment.chrome} · ${report.environment.macos}</div>
  <div class="verdict">${report.passed ? `通过：${report.checks.denseFrames.fidelity.total.toLocaleString()} 帧逐帧指纹一致，采样帧像素 0 差异` : "未通过：存在差异"}</div>
</header>
<section class="grid">
  <div class="card"><b>采集确定性</b><span>${report.checks.harnessDeterministic ? "100% 一致" : "不一致"}</span></div>
  <div class="card"><b>交付版 vs 原版</b><span>${report.checks.deliveryMatchesOriginalFrames ? "100% 一致" : "不一致"}</span></div>
  <div class="card"><b>逐帧指纹</b><span>${report.checks.denseFrames.fidelity.total - (report.checks.denseFrames.fidelity.mismatchCount || 0)} / ${report.checks.denseFrames.fidelity.total} 帧</span></div>
  <div class="card"><b>场景时长</b><span>${report.checks.scenarioCoverage.totalSeconds}s 游戏时间</span></div>
</section>
<div class="wrap">
  <table>
    <thead><tr><th>#</th><th>采样点</th><th>原版渲染帧</th><th>交付版渲染帧</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p>判定方法：冻结时钟与随机源后，两路独立进程在相同帧号截取 canvas；逐像素比较 RGB，差异像素为 0、PSNR 为 inf 才计为一致。详见 <a href="report.md" style="color:#9ee22b">report.md</a> 与 <a href="report.json" style="color:#9ee22b">report.json</a>。</p>
</div>
<footer>运行时哈希、Poki CDN 对照见 manifest.json / provenance.json。Canvas 960×600，Chrome headless + SwiftShader 软件渲染。</footer>
</body></html>`;
}
