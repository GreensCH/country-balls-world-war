# Country Balls: World War — 本地完全一致版

把 Poki 上的 **Country Balls World War**（koro.games，Unity 6 / IL2CPP WebGL2）完整搬进本仓库：离线可玩、无广告、无 Poki 依赖，渲染帧与原版**逐帧像素一致**。

> 验收口径：同一场景脚本、三路独立运行（原版基线 A、原版基线 B、交付版），**5,367 帧连续指纹全部相同**，11 个采样帧 PNG **0 像素差异 / PSNR = ∞**。
>
> 最近一次完整验证：[`reports/latest/index.html`](reports/latest/index.html)（2026-11-28）

![验证采样](reports/latest/contact-sheet.png)

---

## 源码版玩法（`src/`，TypeScript + WebGL2，可二次开发）

`src/` 现在不止是菜单帧回放，还包含一个**可玩的源码复刻版**：地图分区、兵力、拖拽出兵、三阵营 AI、事件/卡牌、存档与结算，全部是本地源码，不依赖 Unity 运行时。

| 入口 | 说明 |
| --- | --- |
| `/src/?scene=menu` | 菜单帧回放（当前 14.49% 像素差异，MAD 3.77，接受视觉近似） |
| `/src/?game=1&country=china` | 直接开局（可换 `country` / `ai` / `mode` / `map`） |

玩法：

- 按住自己的红色省份拖到相邻省份松开出兵；也可先点自己再点目标；
- 兵力每秒增长，占领有连击奖励；受威胁省份球上方会闪红色 `!`；
- 右下角三张卡：征兵 / 突袭 / 增长，有冷却和等级；
- 随机事件二选一（加兵或攻击加成）；
- 左上角可切国家、AI 难度（easy/normal/hard）、模式（conquest/timed）、区域地图；
- `?ai=` 三档、`?mode=timed&limit=60` 限时、`?map=brazil` 指定地图；
- 自动存档在 `localStorage`，`重开` 清档。

区域地图（8 张，全部从原版抓帧 + 导出省份几何）：

```
china(138) brazil(83) canada(86) russia(128) australia(75) usa(134) afghanistan(146) algeria(169)
```

## 源码版回归测试

```bash
node tools/test_game.mjs     # 8 项端到端检查：菜单选国 → 引导 → 事件 → 卡牌 → 拖拽占领 → 结算 → 重开
```


---

## 在线试玩（GitHub Pages）

| 页面 | 地址 |
| --- | --- |
| **源码复刻版场景回放**（`src/`，TypeScript + WebGL2，即本地 `8788/src/?scene=menu`） | <https://blog.yourenlv.top/country-balls-world-war/src/?scene=menu> |
| 站点入口（自动跳转到上面那一页） | <https://blog.yourenlv.top/country-balls-world-war/> |
| `github.io` 入口（301 到上面的账号自定义域名） | <https://greensch.github.io/country-balls-world-war/> |

> 仓库：<https://github.com/GreensCH/country-balls-world-war>。账号级 Pages 自定义域名是 `blog.yourenlv.top`，所以 project pages 也落在这个域名下。

线上验收（真浏览器打开、等页面自报 ready、截图 + 失败请求清单）：

```
scene menu: 1045 draws · 259 textures · 7 programs
finalUrl   https://blog.yourenlv.top/country-balls-world-war/src/?scene=menu
ready      true   6.5s   0 失败请求
```

发布由 [`.github/workflows/pages.yml`](.github/workflows/pages.yml) 完成：`main` 分支一动，Actions 用 `tools/pages_stage.mjs` 生成 `dist/pages/`（站点根 = 落地页 + `src/` 全量静态文件，含 `assets/scene/menu/` 的 259 张贴图与场景数据），再部署到 Pages。CI 不跑 `npm install`：`src/dist/main.js` 已随仓库提交，构建可复现。

---

## 一键发布

```bash
npm run deploy                                  # 编译 → 打包 → 自检 → 提交推送 → 等部署 → 线上验收
npm run deploy -- -m "feat: 国家选择 + 游玩模式"   # 自定义提交信息
./deploy.sh                                     # 同一个脚本的快捷方式
```

macOS 也可以直接双击仓库根目录的 `deploy.command`。

`tools/deploy.mjs` 的六步，任一步失败就停下、不推半成品：

| # | 步骤 | 门禁 |
| --- | --- | --- |
| 1 | `node src/build.mjs` | esbuild 打包 `src/dist/main.js` |
| 2 | `node tools/pages_stage.mjs` | 生成 `dist/pages/`（含 `build.json`：commit / 文件数 / 构建来源） |
| 3 | `node tools/pages_check.mjs` | 本地 Pages 同构服务器 + Chrome：必须 `ready`、0 个 404、MIME 正确 |
| 4 | `git add -A && commit && push origin main` | 无改动则跳过提交，只做验收 |
| 5 | 轮询线上 `build.json` | 线上 commit **等于** 本地 `HEAD` 才算部署完成 |
| 6 | `node tools/live_check.mjs` | 真浏览器打开菜单页与 `?game=1&country=china` 游玩页 |

参数：`-m "消息"`、`--skip-build`、`--skip-check`、`--no-push`、`--no-verify`。日常发布不需要任何 GitHub token（推送走 SSH，验收走公开 HTTP）。

> 「大改动后跑 `npm run deploy`」这条规则也写进了 [`AGENTS.md`](AGENTS.md)，后续 agent 接手时自动生效。

本地也可以只预演、不发布：

```bash
npm run pages:stage   # 生成 dist/pages/（站点根目录）
npm run pages:check   # 起一个"像 Pages"的服务器：子路径、不压缩、.wasm 正确 MIME，再让 Chrome 真跑
npm run pages:live    # 直接对线上地址做同样的事（截图落在 reports/pages-live.png）
```

---

## 三步跑起来

```bash
npm install            # 只有验证工具需要依赖；游戏本身零依赖
npm run serve          # http://127.0.0.1:8787/game/
```

macOS 也可以直接双击仓库根目录的 `start.command`（Linux 用 `start.sh`），它会起服务并自动打开浏览器。

浏览器打开 <http://127.0.0.1:8787/game/>。也可以用任意静态服务器从仓库根目录起服务：

```bash
python3 -m http.server 8787
# http://127.0.0.1:8787/game/
```

要求：支持 **WebGL2** 的浏览器（Chrome / Edge / Safari 16+ / Firefox）。游戏舞台固定 960×600，自动等比缩放并居中，右下角可切全屏（快捷键 `F`）。必须通过 HTTP 打开，`file://` 下浏览器会拦截 wasm 与数据文件。

---

## 交付物

| 路径 | 内容 |
| --- | --- |
| `game/` | **完整可部署游戏**：`index.html` + 自写宿主壳 + 离线 Poki 桥 + 原版构建文件（`Build/`，4 个文件，SHA-256 与 Poki CDN 完全一致） |
| `game/manifest.json` | 运行时清单：字节数、SHA-256、与 `reference/Build` 及 Poki CDN 的比对结果 |
| `tools/` | 确定性采集器、逐帧指纹比对、验证流水线、静态服务器、溯源脚本 |
| `reports/` | 验证报告（HTML / Markdown / JSON）、三组帧、采样对照图、与 CDN 的哈希对照；`reports/latest/` 永远指向最近一次 |
| `reference/` | 原版基线宿主（验证时的对照组，保留以便复现） |
| `docs/` | 方法学与溯源说明 |
| `legacy/` | 早期 2D 复刻实验，**不属于交付物**，仅作过程存档 |

`game/` 目录可以单独拷走部署：只要保证 `Build/` 与 `game/` 同级，任何静态服务器都能跑。

---

## 验证（一条命令）

```bash
npm run verify
```

约 6 分钟（三路采集 + 全帧哈希）。流水线会：

1. 校验 `game/Build/*` 与 `reference/Build/*`、与 Poki CDN 的 SHA-256 全部一致；
2. 用**冻结时钟 + 手动泵帧**的确定性采集器，分别在 `reference` 宿主和 `game` 宿主上跑同一套 5,367 帧场景（主菜单 → 选中国 → START → 12s 发展 → 拖拽出兵 → 88s 战局）；
3. 每帧渲染完成后 `readPixels` 取默认帧缓冲，计算 64 位指纹；
4. 再做 11 个关键帧的 PNG 逐像素比较（差异像素、最大通道差、MAD、PSNR）；
5. 输出 `reports/verify-<时间戳>/index.html` 可视化报告，并把 `reports/latest` 指向它。

最近一次结果（2026-11-28，Chrome 158 headless + SwiftShader，完整报告见 [`reports/latest/index.html`](reports/latest/index.html)）：

| 检查 | 结果 |
| --- | --- |
| 4 个构建文件 vs `reference/Build` | ✅ SHA-256 全等 |
| 4 个构建文件 vs Poki CDN 线上文件 | ✅ SHA-256 全等 |
| 采集器确定性（基线 A vs 基线 B） | ✅ 5,367 / 5,367 帧指纹一致 |
| 交付版 vs 原版（基线 A vs 交付版） | ✅ 5,367 / 5,367 帧指纹一致 |
| 采样帧 PNG 像素比较 | ✅ 11 / 11 帧 0 差异，PSNR = ∞ |
| 同帧重复截图 | ✅ `10_repeat` 与 `09_play_88s` SHA-256 相同 |

---

## 为什么能做到"像素级一致"

原版的画面由四个文件决定：`framework.js`、`loader.js`、`.data`（资源与场景）、`.wasm`（逻辑）。我们交付的 `game/Build/` 与 Poki CDN 上正在分发的文件**逐字节相同**（见 `game/manifest.json`、`reports/provenance.json`），因此渲染管线、着色器、贴图、动画、AI、数值全部是原版本身。仓库自写的是宿主层：

- `game/js/boot.js`：960×600 舞台缩放、加载进度、全屏、错误恢复；
- `game/js/poki-bridge.js`：Poki Unity 消息契约的离线实现（`initPokiBridge` / `ready` / `commercialBreak` / `rewardedBreak` / `shareableURL`），不联网、不弹广告；
- `game/css/app.css`：加载页与控件样式。

这也解释了为什么不用"重写一遍"的路线：早期 `legacy/` 里的 2D Canvas 复刻能玩、手感接近，但它不是同一套渲染管线，**不可能**逐像素一致。要满足验收口径，只有让原版运行时在本地完整跑起来这一条路。

---

## 目录结构

```
game/
  index.html            游戏入口
  css/app.css           舞台、加载页、控件
  js/boot.js            启动与宿主 UI
  js/poki-bridge.js     离线 Poki 桥
  Build/                原版构建（4 文件，哈希见 manifest.json）
  manifest.json
tools/
  lib_frames.mjs        确定性浏览器会话（冻结时钟 / rAF 泵 / 帧指纹）
  scenarios.mjs         场景脚本（按帧号驱动）
  capture_frames.mjs    采集一组帧 + 逐帧指纹
  diff.mjs              PNG 逐像素比较
  verify.mjs            一键验证流水线
  serve.mjs             静态服务器（wasm/data MIME、Range、gzip）
  provenance.mjs        从 Poki CDN 拉取并比对哈希
  hash_manifest.mjs     运行时哈希清单
  contact_sheet.mjs     采样拼图
reference/              原版基线宿主（对照组）
reports/                验证产物
docs/FIDELITY.md        验证方法学
docs/PROVENANCE.md      构建文件溯源
```

---

## 已知边界

- **必须走 HTTP**：Unity WebGL 的 wasm/data 加载受 `file://` 限制。
- **需要 WebGL2**：原版只提供 WebGL2 构建（`use_webgl_1_0: false`），无 WebGL2 的环境原版同样起不来。
- **验证环境**：Chrome headless + ANGLE/SwiftShader 软件渲染，保证同机可复现。换 GPU/驱动后抗锯齿可能有 ±1 LSB 级差异；游戏逻辑、资源、动画时间轴不受影响。
- **广告/内购**：Poki SDK 被替换为本地空实现，`commercialBreak`/`rewardedBreak` 立即返回，不加载任何第三方脚本。
- `reference/`、`assets/`、`captures/` 是开发期产物，不影响 `game/` 独立运行。
