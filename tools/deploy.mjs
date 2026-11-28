#!/usr/bin/env node
/*
 * 一键发布到 GitHub Pages。
 *
 *   npm run deploy
 *   npm run deploy -- -m "feat: 国家选择 + 游玩模式"
 *   node tools/deploy.mjs --skip-build --no-verify
 *
 * 流程：编译 TS → 打包 dist/pages → 本地 Pages 同构自检 → commit → push
 *       → 等 Actions 部署 → 用 build.json 的 commit 对齐 HEAD → 真浏览器验收线上页面。
 *
 * 任何一个门禁失败就停下，不推半成品。
 * 不需要 GitHub token：推送走 SSH，线上校验走公开 HTTP。
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SITE = process.env.PAGES_SITE || "https://blog.yourenlv.top/country-balls-world-war/";
const WAIT_MS = Number(process.env.PAGES_WAIT_MS || 8 * 60 * 1000);
const argv = process.argv.slice(2);
const has = (...flags) => flags.some((f) => argv.includes(f));
const value = (...flags) => {
  for (const f of flags) {
    const i = argv.indexOf(f);
    if (i >= 0 && argv[i + 1]) return argv[i + 1];
  }
  return null;
};

const skipBuild = has("--skip-build");
const skipCheck = has("--skip-check");
const noPush = has("--no-push");
const noVerify = has("--no-verify");
const shots = mkdtempSync(join(tmpdir(), "pages-deploy-"));

const t0 = Date.now();
const stamp = () => `${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s`;
let stepNo = 0;
const STEP_TOTAL = 6;
function step(name) {
  stepNo += 1;
  console.log(`\n[${stamp()}] ▶ ${stepNo}/${STEP_TOTAL} ${name}`);
}
function ok(msg) {
  console.log(`[${stamp()}]   ✓ ${msg}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sh(cmd, cmdArgs, { capture = false } = {}) {
  const res = spawnSync(cmd, cmdArgs, {
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    const tail = `${res.stderr || ""}${res.stdout || ""}`.trim().split("\n").slice(-12).join("\n");
    throw new Error(`\`${cmd} ${cmdArgs.join(" ")}\` 失败（退出码 ${res.status}）\n${tail}`);
  }
  return res.stdout || "";
}
const node = (script, scriptArgs = [], opts = { capture: true }) => sh(process.execPath, [script, ...scriptArgs], opts);
const git = (gitArgs) => sh("git", ["-c", "user.name=chang", "-c", "user.email=greenschan@foxmail.com", ...gitArgs], { capture: true }).trim();

function parseJson(output) {
  // 子脚本可能先打一行日志（"[pages-check] serving …"），也可能直接就是 JSON
  const i = output.indexOf("{");
  if (i < 0) throw new Error(`没有从输出里找到 JSON：\n${output.slice(-800)}`);
  return JSON.parse(output.slice(i));
}

function httpGet(url) {
  const res = spawnSync("curl", ["-sk", "--max-time", "25", "-w", "\n%{http_code}", url], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const out = res.stdout || "";
  const cut = out.lastIndexOf("\n");
  return { status: Number(out.slice(cut + 1).trim()), body: out.slice(0, cut) };
}

process.chdir(sh("git", ["rev-parse", "--show-toplevel"], { capture: true }).trim());
const remote = (() => {
  try {
    return sh("git", ["remote", "get-url", "origin"], { capture: true }).trim();
  } catch {
    return "";
  }
})();
if (!remote) {
  console.error("✗ 没有 origin 远端。首次发布请先跑 `GH_TOKEN=... node tools/publish_pages.mjs`。");
  process.exit(1);
}

try {
  // 1. 编译 ---------------------------------------------------------------
  step("编译 TypeScript → src/dist/main.js");
  if (skipBuild) {
    ok("按 --skip-build 跳过");
  } else {
    try {
      node("src/build.mjs", [], { capture: false });
    } catch (error) {
      if (!existsSync("node_modules/esbuild")) {
        throw new Error("缺 esbuild：先在仓库根执行 `npm install`，再重新 `npm run deploy`。");
      }
      throw error;
    }
    ok("esbuild 完成");
  }
  // 快照：构建完成时的脏文件清单。提交前再拍一次做对比，
  // 防止把另一路会话正在写入的半成品一起发上去。
  const snapshot = sh("git", ["status", "--porcelain"], { capture: true });

  // 2. 打包站点 -----------------------------------------------------------
  step("打包站点 dist/pages");
  const stageOut = node("tools/pages_stage.mjs");
  ok(stageOut.trim().split("\n").filter(Boolean).slice(-2).join(" · "));

  // 3. 本地 Pages 同构自检 ------------------------------------------------
  step("本地 Pages 同构自检（子路径 / 不压缩 / 正确 MIME）");
  if (skipCheck) {
    ok("按 --skip-check 跳过");
  } else {
    const report = parseJson(node("tools/pages_check.mjs", ["dist/pages", "/country-balls-world-war/", "8899", join(shots, "local.png")]));
    if (!report.ok) {
      console.error(`✗ 本地自检失败：${JSON.stringify({ missing: report.missing, wrongType: report.wrongType, fatal: report.fatal }, null, 2)}`);
      process.exit(1);
    }
    ok(`ready in ${report.elapsedSeconds}s · ${report.requests} 请求 / ${report.totalMB}MB · 0 缺失 · hud: ${report.hud}`);
  }

  // 4. 提交并推送 ---------------------------------------------------------
  step("提交并推送 main");
  let pushed = false;
  let head = "";
  if (noPush) {
    ok("按 --no-push 跳过（只做构建与自检）");
  } else {
    if (!has("--allow-race")) {
      const now = sh("git", ["status", "--porcelain"], { capture: true });
      if (now !== snapshot) {
        const added = now.split("\n").filter((l) => l && !snapshot.split("\n").includes(l));
        throw new Error(
          `工作区在构建期间被改动（可能有另一个会话在写代码），已停在推送之前。新增/变化的行：\n  ${added.slice(0, 8).join("\n  ")}\n` +
            "等那边写完再重跑，或确认无碍后加 --allow-race。",
        );
      }
    }
    sh("git", ["add", "-A"]);
    const staged = sh("git", ["diff", "--cached", "--name-only"], { capture: true }).trim();
    if (staged) {
      const files = staged.split("\n");
      const message = value("-m", "--message") || `deploy: ${new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" })} (${files.length} files)`;
      git(["commit", "-m", message]);
      ok(`commit ${git(["rev-parse", "--short", "HEAD"])} · ${files.length} 个文件 · "${message}"`);
    } else {
      ok("工作区干净，没有需要提交的改动");
    }
    try {
      git(["push", "origin", "main"]);
    } catch (error) {
      if (/rejected|non-fast-forward|fetch first/i.test(error.message)) {
        console.log(`[${stamp()}]   远端有新提交，先 rebase 再重试推送`);
        sh("git", ["pull", "--rebase", "--autostash", "origin", "main"], { capture: false });
        git(["push", "origin", "main"]);
      } else {
        throw error;
      }
    }
    pushed = Boolean(staged);
    head = git(["rev-parse", "HEAD"]);
    ok(`origin/main → ${head.slice(0, 7)}${pushed ? "（已推送，触发部署）" : "（无新提交，不触发部署）"}`);
  }

  // 5. 等 Actions 把这次的 commit 发上去 ----------------------------------
  step("等 GitHub Pages 部署完成（对齐 build.json 的 commit）");
  if (noPush || !pushed) {
    ok("没有新提交，跳过等待");
  } else {
    const deadline = Date.now() + WAIT_MS;
    let matched = null;
    let lastSeen = null;
    while (Date.now() < deadline) {
      const { status, body } = httpGet(`${SITE}build.json?probe=${head.slice(0, 7)}-${Date.now()}`);
      if (status === 200) {
        try {
          const info = JSON.parse(body);
          lastSeen = info;
          if (info.commit === head) {
            matched = info;
            break;
          }
        } catch {
          /* 正在部署中，站点可能还是旧版本 */
        }
      }
      process.stdout.write(`\r[${stamp()}]   等待中… 线上当前 ${lastSeen ? lastSeen.short : "?"} → 目标 ${head.slice(0, 7)}   `);
      await sleep(5000);
    }
    process.stdout.write("\n");
    if (!matched) {
      throw new Error(
        `等待 ${Math.round(WAIT_MS / 1000)}s 仍未看到 ${head.slice(0, 7)} 上线（最近一次线上是 ${lastSeen ? lastSeen.short : "未知"}）。` +
          `\n检查 Actions：${remote.replace(/^git@([^:]+):/, "https://$1/").replace(/\.git$/, "")}/actions`,
      );
    }
    ok(`线上已是 ${matched.short} · ${matched.files} 文件 · 由 ${matched.origin} 构建`);
  }

  // 6. 真浏览器验收 -------------------------------------------------------
  step("真浏览器验收线上页面");
  if (noVerify || noPush) {
    ok("按 --no-verify 跳过");
  } else {
    const targets = [
      { name: "菜单回放", url: `${SITE}src/?scene=menu`, file: "menu.png" },
      { name: "游玩模式", url: `${SITE}src/?game=1&country=china`, file: "game.png", optional: true },
    ];
    for (const target of targets) {
      const report = parseJson(node("tools/live_check.mjs", [target.url, join(shots, target.file)]));
      if (report.ok) {
        ok(`${target.name} ready in ${report.elapsedSeconds}s · hud: ${report.hud || "-"}`);
      } else if (target.optional) {
        console.log(`[${stamp()}]   ! ${target.name} 未通过（可选目标，不影响发布）：${report.failed?.slice(0, 2).join(" | ") || report.logs?.[0] || "未知原因"}`);
      } else {
        throw new Error(`${target.name} 线上验收失败：${JSON.stringify({ failed: report.failed, logs: report.logs?.slice(0, 3) }, null, 2)}`);
      }
    }
    ok(`截图：${shots}`);
  }

  console.log(`\n[${stamp()}] ✅ 发布完成 → ${SITE}src/?scene=menu`);
  console.log(`        仓库 ${remote} · commit ${git(["rev-parse", "--short", "HEAD"])} · 用时 ${Math.round((Date.now() - t0) / 1000)}s`);
} catch (error) {
  console.error(`\n[${stamp()}] ✗ 发布中断：${error.message}`);
  process.exit(1);
}
