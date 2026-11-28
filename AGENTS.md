# 项目记忆 · Country Balls: World War

给后续在这里干活的 agent（也包括我自己）看的操作契约。内容只写"怎么做、什么时候做"，不写背景故事。

## 这是什么

- `game/` = 原版 Unity 6 / IL2CPP WebGL2 构建 + 自写宿主壳，离线可玩，逐帧像素一致（验证见 `npm run verify`）。
- `src/` = **线上发布的内容**：TypeScript + WebGL2 源码复刻，`?scene=menu` 是菜单帧回放，`?game=1&country=china` 是游玩模式。
- `tools/` = 发布与验证工具链；`dist/` 是本地产物（gitignored）。

## 发布规则（已获默认授权，不必再问）

**做完一次较大的代码更新，直接执行 `npm run deploy`（或 `./deploy.sh`），不要停下来问要不要发。**

脚本会自己跑完六步，任何一步失败就停，不会推半成品：

1. `node src/build.mjs` — esbuild 打包 `src/dist/main.js`（这个文件随仓库提交，CI 不装依赖）；
2. `node tools/pages_stage.mjs` — 生成 `dist/pages/`（落地页 + `src/` 全量 + `.nojekyll` + `build.json`）；
3. `node tools/pages_check.mjs` — 本地 Pages 同构服务器（子路径 / 不压缩 / 正确 MIME）+ Chrome 真启动，必须 `ready` 且 0 缺失；
4. `git add -A && git commit && git push origin main`；
5. 轮询线上 `build.json`，直到它的 `commit` 等于本地 `HEAD`（证明这次推送真的部署完了）；
6. `node tools/live_check.mjs` — 线上真浏览器验收菜单页与游玩页。

常用参数：`-m "消息"`、`--skip-build`、`--skip-check`、`--no-push`、`--no-verify`、`--allow-race`。
线上地址：`https://blog.yourenlv.top/country-balls-world-war/`；入口 `…/src/?scene=menu`。

### 什么时候必须 deploy

- `src/ts/**`、`src/assets/**`、`src/index.html`、`src/css/**` 有任何功能性改动；
- 改了 `tools/pages_stage.mjs`、`tools/pages_check.mjs`、`tools/live_check.mjs`、`.github/workflows/pages.yml`；
- 用户说"发布 / 上线 / 更新线上 / 让网页也变"。

### 什么时候不用

- 只写文档（`README.md`、`docs/**`、`reports/**`）、只跑研究脚本、只改 `tools/research/**`。
- 这时普通 `git commit && git push` 即可（push 仍会触发一次部署，但内容不变，无害）。

## 硬约束

- **不要手工编辑 `dist/`**，它每次由脚本重建；也不要为了"快"跳过 `pages_check` 直接推。
- **不要在 CI 里加 `npm install`**：发布链路故意零依赖，`src/dist/main.js` 必须随仓库提交。
- 发布只走 `main` 分支 + Actions 的 `deploy-pages`，不要另建 `gh-pages` 分支。
- 提交信息默认由脚本生成（`deploy: <本地时间> (<文件数>)`），有意义的改动请用 `-m` 覆盖。

## 并发编辑（这个仓库很常见）

- 可能同时有另一个会话在改 `src/`（资源目录被增删、`maps.json` 被重写）。`deploy.mjs` 在构建后拍一次 `git status` 快照，提交前再比对；两次不一致就停手并列出变化的文件，避免把半成品发上线。确认无碍再加 `--allow-race`。
- 远端被别人推过时，脚本会自动 `git pull --rebase --autostash` 后重试一次 push；仍有冲突就停在本地，别强推。
- 6 步里只有第 3 步是发布前的门禁；第 6 步（线上验收）在部署之后，失败说明线上已经变了，要立刻修并重新 deploy。

## 环境备忘

- 远端：`git@github.com:GreensCH/country-balls-world-war.git`，**SSH key 可用**。
- `gh` CLI 的 token 已失效（`gh auth status` 报 invalid），别依赖 `gh` 命令；需要 API 时用一次性 device flow + `tools/publish_pages.mjs`。
- 账号级 Pages 自定义域名是 `blog.yourenlv.top`，所以 `greensch.github.io/…` 会 301 到它。
- 本机 DNS 走 fake-IP 代理，Chrome 打开该域名会报证书不匹配；`live_check.mjs` 会自动带 `--ignore-certificate-errors` 重试，**别把证书错误当成部署失败**。
- 首次建仓/开 Pages 用 `GH_TOKEN=… node tools/publish_pages.mjs`；日常发布不需要 token。
- 本地预览：`npm run proto:build && node tools/serve.mjs 8788 .` → `http://127.0.0.1:8788/src/?scene=menu`。
