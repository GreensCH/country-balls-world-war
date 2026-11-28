/*
 * 一把梭发布到 GitHub Pages。
 *
 *   GH_TOKEN=<有 repo 权限的 token> node tools/publish_pages.mjs [repoName]
 *
 * 做四件事：
 *   1. 用 API 建仓库（已存在则跳过）；
 *   2. 走 SSH 推送 main（本机 ~/.ssh 已验证可用）；
 *   3. 打开 Pages（build_type=workflow），让 .github/workflows/pages.yml 接管；
 *   4. 等 Actions 跑完，再 HEAD 一遍线上页面与关键静态资源。
 *
 * 不需要任何本地密钥：token 只从环境变量读，不落盘。
 */
import { execFileSync } from "node:child_process";

const TOKEN = process.env.GH_TOKEN;
const REPO = process.argv[2] || "country-balls-world-war";
if (!TOKEN) {
  console.error("缺少 GH_TOKEN");
  process.exit(2);
}

const API = "https://api.github.com";
const headers = {
  authorization: `Bearer ${TOKEN}`,
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
  "user-agent": "pages-publish",
};

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: body ? { ...headers, "content-type": "application/json" } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

const me = await api("GET", "/user");
if (me.status !== 200) {
  console.error(`[publish] token 无效: ${me.status} ${JSON.stringify(me.data)}`);
  process.exit(1);
}
const owner = me.data.login;
const slug = `${owner}/${REPO}`;
console.log(`[publish] account: ${owner}, repo: ${slug}`);

let repo = await api("GET", `/repos/${slug}`);
if (repo.status === 404) {
  const created = await api("POST", "/user/repos", {
    name: REPO,
    description: "Country Balls: World War — TypeScript/WebGL2 source rebuild + offline build",
    homepage: `https://${owner.toLowerCase()}.github.io/${REPO}/`,
    private: false,
    has_issues: true,
    has_wiki: false,
    auto_init: false,
  });
  if (created.status !== 201) {
    console.error(`[publish] 建仓失败: ${created.status} ${JSON.stringify(created.data)}`);
    process.exit(1);
  }
  repo = created;
  console.log(`[publish] created ${repo.data.html_url}`);
} else if (repo.status === 200) {
  console.log(`[publish] repo exists: ${repo.data.html_url}`);
} else {
  console.error(`[publish] 读取仓库失败: ${repo.status} ${JSON.stringify(repo.data)}`);
  process.exit(1);
}

const sshUrl = `git@github.com:${slug}.git`;
const run = (args) => execFileSync("git", args, { stdio: "inherit" });
try {
  run(["remote", "get-url", "origin"]);
  run(["remote", "set-url", "origin", sshUrl]);
} catch {
  run(["remote", "add", "origin", sshUrl]);
}
run(["push", "-u", "origin", "main"]);

const pages = await api("GET", `/repos/${slug}/pages`);
if (pages.status === 404) {
  const enabled = await api("POST", `/repos/${slug}/pages`, { build_type: "workflow" });
  console.log(`[publish] enable Pages: ${enabled.status}`);
  if (![201, 202, 409].includes(enabled.status)) {
    console.log(JSON.stringify(enabled.data));
  }
} else {
  console.log(`[publish] Pages already configured (${pages.data.build_type || pages.data.source?.branch || "?"})`);
}

// 仓库建好后 workflow 需要一次触发（首次 push 若早于仓库创建则不会触发）
const dispatch = await api("POST", `/repos/${slug}/actions/workflows/pages.yml/dispatches`, { ref: "main" });
console.log(`[publish] dispatch workflow: ${dispatch.status}`);

const deadline = Date.now() + 12 * 60 * 1000;
let runInfo = null;
while (Date.now() < deadline) {
  const runs = await api("GET", `/repos/${slug}/actions/runs?per_page=5`);
  runInfo = (runs.data?.workflow_runs || []).find((r) => r.name?.includes("GitHub Pages"));
  if (runInfo && ["completed", "failure", "cancelled"].includes(runInfo.status)) break;
  await new Promise((r) => setTimeout(r, 8000));
}
if (runInfo) {
  console.log(`[publish] workflow: ${runInfo.status}/${runInfo.conclusion} ${runInfo.html_url}`);
}

const site = `https://${owner.toLowerCase()}.github.io/${REPO}/`;
const probes = [`${site}`, `${site}src/`, `${site}src/?scene=menu`, `${site}src/dist/main.js`, `${site}src/assets/scene/menu/scene.json`];
for (const url of probes) {
  let status = 0, type = "";
  try {
    const res = await fetch(url, { redirect: "follow" });
    status = res.status;
    type = res.headers.get("content-type") || "";
  } catch (error) {
    type = String(error.message || error);
  }
  console.log(`[publish] ${status} ${url} ${type}`);
}
console.log(`[publish] done -> ${site}src/?scene=menu`);
