/*
 * 生成 GitHub Pages 站点目录：dist/pages/
 *
 *   node tools/pages_stage.mjs            # 只打包（线上 CI 用这条）
 *   node tools/pages_stage.mjs --build    # 先 esbuild 重编译 src/dist/main.js 再打包
 *
 * 产物结构（Pages 之后挂在这个目录上）：
 *
 *   dist/pages/
 *     index.html     -> 立即跳转到 src/?scene=menu（干净入口）
 *     404.html       -> 深链接 404 也回到入口
 *     src/           -> 源码复刻页面原文（index.html + dist/main.js + assets/scene/menu）
 *     build.json     -> 本次发布对应的 commit（线上验收靠它对齐）
 *     .nojekyll      -> 关掉 Jekyll，保证 assets/ 下的文件原样发布
 */
import { cp, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

const ROOT = resolve(".");
const SRC = join(ROOT, "src");
const OUT = join(ROOT, "dist", "pages");
const ENTRY = "src/?scene=menu";

if (process.argv.includes("--build")) {
  // 动态引入：CI 上不装 node_modules，也必须能直接打包已提交的 src/dist/main.js
  const { build } = await import("esbuild");
  await build({
    entryPoints: ["src/ts/main.ts"],
    bundle: true,
    format: "esm",
    target: "es2022",
    outfile: "src/dist/main.js",
    sourcemap: true,
    logLevel: "info",
  });
} else if (!existsSync(join(SRC, "dist", "main.js"))) {
  console.error("[pages] 缺少 src/dist/main.js，先跑 node src/build.mjs");
  process.exit(1);
}

const page = (title, note) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<style>
  :root { color-scheme: dark; }
  html, body { height: 100%; margin: 0; }
  body {
    display: grid; place-items: center; background: #1b1d21; color: #e8eaed;
    font: 15px/1.6 -apple-system, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  main { text-align: center; padding: 24px; }
  h1 { margin: 0 0 6px; font-size: 18px; font-weight: 600; letter-spacing: .02em; }
  p { margin: 0 0 18px; color: #9aa0a6; font-size: 13px; }
  a {
    display: inline-block; padding: 10px 22px; border-radius: 999px; text-decoration: none;
    background: #c1272d; color: #fff; font-weight: 600;
  }
  a:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
  a.ghost { background: transparent; color: #cfd4d6; border: 1px solid #3a3f45; margin-left: 10px; }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <p>${note}</p>
  <a href="./src/?game=1&country=china">直接开打</a>
  <a class="ghost" href="./${ENTRY}">进入菜单</a>
</main>
</body>
</html>
`;

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp(SRC, join(OUT, "src"), { recursive: true });
await writeFile(join(OUT, "index.html"), page("Country Balls: World War — 源码复刻", "正在进入场景回放…（原版菜单帧，WebGL2 重建）"), "utf8");
await writeFile(join(OUT, "404.html"), page("Country Balls: World War — 源码复刻", "页面不存在，回到入口"), "utf8");
await writeFile(join(OUT, ".nojekyll"), "", "utf8");
// 一个红白国球图标，省得浏览器去要 /favicon.ico
await writeFile(
  join(OUT, "favicon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<circle cx="32" cy="32" r="30" fill="#c1272d"/>
<path d="M32 2a30 30 0 0 1 0 60z" fill="#f7f7f7"/>
<circle cx="23" cy="26" r="6" fill="#fff"/><circle cx="41" cy="26" r="6" fill="#fff"/>
<circle cx="24" cy="27" r="2.6" fill="#111"/><circle cx="42" cy="27" r="2.6" fill="#111"/>
<path d="M22 42q10 8 20 0" stroke="#111" stroke-width="3.4" fill="none" stroke-linecap="round"/>
</svg>
`,
  "utf8",
);

async function walk(dir) {
  let files = 0, bytes = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = await walk(full);
      files += sub.files; bytes += sub.bytes;
    } else {
      files += 1; bytes += (await stat(full)).size;
    }
  }
  return { files, bytes };
}

const totals = await walk(OUT);

// 构建指纹：线上 /build.json 的 commit 与本机 HEAD 一致，就说明这次推送真的部署完了
const git = (args) => {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};
const commit = process.env.GITHUB_SHA || git(["rev-parse", "HEAD"]) || "unknown";
await writeFile(
  join(OUT, "build.json"),
  JSON.stringify(
    {
      commit,
      short: commit.slice(0, 7),
      branch: process.env.GITHUB_REF_NAME || git(["rev-parse", "--abbrev-ref", "HEAD"]) || "main",
      builtAt: new Date().toISOString(),
      origin: process.env.GITHUB_ACTIONS ? "github-actions" : "local",
      files: totals.files,
      bytes: totals.bytes,
    },
    null,
    2,
  ) + "\n",
  "utf8",
);

console.log(`[pages] staged ${OUT}`);
console.log(`[pages] ${totals.files} files, ${(totals.bytes / 1048576).toFixed(1)} MB`);
console.log(`[pages] entry: ./${ENTRY}`);
