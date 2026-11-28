# 构建文件溯源

交付的游戏画面之所以能与原版逐帧一致，是因为 `game/Build/` 里的四个文件与 Poki 正在分发的文件**逐字节相同**。本文记录溯源方式与结果。

## 采集方式

`tools/provenance.mjs` 用无头 Chrome 打开 <https://poki.com/zh/g/country-balls-world-war>，点 Play，监听网络请求找到当前生效的 `gdn.poki.com` 构建目录，然后直接下载四个文件、计算 SHA-256，与本地 `reference/Build/` 比对。

```bash
npm run provenance
```

## 结果（2026-11-28）

| 文件 | 字节 | SHA-256 | 与本地一致 |
| --- | ---: | --- | --- |
| `3d41b0c2c07432d60a3a995a064cacec.framework.js` | 430,756 | `237f503a9024ad543ab30f4322045dafe41b0e17c650c9e18639f413124fccde` | ✅ |
| `66c3c6a58cc64ef6a2c69c8c4c8fcd65.loader.js` | 26,982 | `c5154bcc7b9fc056791f87010bbe6bcada82afeb167f8a9ecf7fcafcbe012fa6` | ✅ |
| `81538ec33d7f7011d64f5e305888f7a9.data` | 27,845,389 | `81b2e482b4b317fd2658548db29150d06fb9344a36972f802511431855a102dd` | ✅ |
| `e6aff2532ab869c99db8c6bf5e66fa02.wasm` | 26,019,597 | `7db8f6e00c1b0f2bf19a3d0b2b41de9681336a0b1787fe2b3e83e129453dc838` | ✅ |

当次构建目录：

```
https://e3b80b37-f5d4-4b1f-8c87-dd2645db8a64.gdn.poki.com/ed122028-0a51-4d01-805e-824643ba58f4/Build/
```

完整机器可读结果见 [`reports/provenance.json`](../reports/provenance.json)；交付清单见 [`game/manifest.json`](../game/manifest.json)。

> Poki 会随版本更新轮换构建目录与文件哈希。如果之后重新跑 `npm run provenance` 发现不一致，说明上游发布了新版本；本仓库交付的是 **0.4.25（Unity 6000.3.10f1）** 这一版，逐帧报告对应的也是这一版。

## 构建元信息

摘自原版 `poki-index.html` 的 `window.config`：

| 字段 | 值 |
| --- | --- |
| product | Country Balls World War |
| version | 0.4.25 |
| company | koro.games |
| Unity | 6000.3.10f1 |
| 舞台 | 960 × 600 |
| 图形 | WebGL2，无线程（`use_threads: false`） |
| 数据缓存 | `use_data_caching: true` |

## 宿主层做了什么

Unity 构建本身依赖 Poki 的播放器外壳提供三件事：

1. `createUnityInstance` 的启动参数（data / framework / code / 产品信息）；
2. `window.PokiSDK` 对象（加载进度、广告、语言、设备信息等）；
3. `window.initPokiBridge(goName)` 与 `window.commercialBreak()` 等全局函数，以及把 `ready` 通过 `SendMessage` 回传给游戏的流程。

`game/js/boot.js` 与 `game/js/poki-bridge.js` 逐项实现了这些契约，全部本地化：不请求 Poki 域名、不加载广告脚本、不做任何网络上报。原生构建因此认为自己在正常的 Poki 环境中运行，行为与线上完全一致。
