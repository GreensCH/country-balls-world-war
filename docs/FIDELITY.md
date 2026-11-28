# 逐帧一致性方法学

验收要求是"用原版渲染帧逐帧比对一致"。难点不在让画面看起来一样，而在**让两路运行在任意帧号上产出一模一样的像素**：Unity 的动画、粒子、AI 都按 `Time.deltaTime` 推进，而 `Time.deltaTime` 来自真实时钟。只要两路运行的帧时刻相差几毫秒，画面就会错开。

本文件记录我们如何把这件事变成可复现的工程流程，以及踩过的坑。

---

## 1. 确定性采集器

`tools/lib_frames.mjs` 在页面任何脚本执行之前注入以下覆写（Playwright `addInitScript`）：

| 目标 | 处理 |
| --- | --- |
| `performance.now()` | 返回虚拟时钟 `vt`，每次泵帧 `+1000/60 ms` |
| `Date` / `Date.now()` | 固定纪元 `2025-01-01T00:00:00Z + vt` |
| `Math.random()` | mulberry32，固定种子 `0x2f6e2b1` |
| `crypto.getRandomValues()` | 确定性填充 |
| `requestAnimationFrame` | 回调进队列，不自动执行；由 `__cg.pump(n)` 逐帧取出并调用 |

游戏启动、加载、场景切换全部在这套时钟下完成：**加载期间虚拟时间不前进**，`__UNITY_READY__` 之后才开始泵帧，因此第一帧的游戏时间恒为 `1/60 s`，与机器快慢、磁盘缓存、网络无关。

`pump(n)` 每次只做一件事：虚拟时间 +16.6667ms，执行当前队列里的 rAF 回调（Unity 的主循环），收集下一帧回调。帧号 = 游戏时间 × 60，一一对应。

### 踩坑记录：只冻结 `performance.now` 不够

第一版只覆写了 `performance.now()`，两次运行在菜单第 30 帧的差异像素达到 **99.4%**（背景色 207,211,212 vs 216,220,221，整屏淡入进度不同）。补上 `Date`、`Math.random`、`crypto.getRandomValues` 之后，同一批帧的差异全部归零。原因是工程的随机种子与部分补间读取了 `DateTime`/JS 随机数，未冻结时两路运行从第一帧起就分叉。

---

## 2. 逐帧指纹

截一张 PNG 要几十毫秒，无法覆盖 5,367 帧。改为在**每帧渲染完成的同一个 JS 任务里**直接读帧缓冲：

```js
const gl = canvas.getContext("webgl2");   // Unity 已创建的上下文
gl.readPixels(0, 0, 960, 600, gl.RGBA, gl.UNSIGNED_BYTE, buf);
// FNV-1a 32 位 ⊕ 加权校验和 ⊕ 非零字节数 → 64 位指纹
```

同一任务内读，绘制缓冲尚未被合成器交换，读到的一定是刚渲染完的那一帧。指纹由三部分组成，避免单一位翻转被碰撞掩盖：

```
fnv1a32(0x811c9dc5 over 2,304,000 bytes)
  + Σ byte[i]*(i&255) mod 2^32
  + 非零字节数
```

校验方式：对同一帧同时取 `readPixels` 指纹与 PNG 截图，把 PNG 按 WebGL 的下上式翻转后重算指纹，两者完全相等（见 `tools/validate_pixel_hash.mjs` 的实验），证明指纹与实际可见画面严格对应。

---

## 3. 场景脚本

`tools/scenarios.mjs` 用"帧号 + 输入事件"描述整局：

| 步 | 输入 | 泵帧 | 采样点 |
| --- | --- | --- | --- |
| 1 | — | 45 | `00_menu` 主菜单淡入完成 |
| 2 | 悬停 (480,300) | 15 | `01_menu_hover` |
| 3 | 点击列表 China (425,483) | 45 | `02_select_china` |
| 4 | 点击 START (480,551) | 90 | `03_game_start` |
| 5 | — | 600 | `04_play_12s` |
| 6 | 拖拽 (505,410)→(480,280) 出兵 | 12 | `05_attack_launch` |
| 7 | — | 60 | `06_attack_resolve` |
| 8 | — | 900 | `07_play_28s` |
| 9 | — | 1800 | `08_play_58s` |
| 10 | — | 1800 | `09_play_88s` |
| 11 | — | 0 | `10_repeat` 同帧二次截图 |

泵帧按 300 帧一批下发，避免单次 CDP 调用过长；对帧序无影响。合计 **5,367 帧 / 89.45 秒游戏时间**，覆盖：菜单补间、列表选中、镜头推进、征兵、拖拽出兵、战斗结算、AI 扩张。

输入用 CDP 真实鼠标事件（`mouse.move/down/up`），路径固定；Unity 的输入处理只依赖指针位置，不依赖事件时间戳，因此同样确定。

---

## 4. 判定

`tools/verify.mjs` 一次跑三路**独立浏览器进程**：

```
baseline A  ┐
baseline B  ├─ 同一 reference 宿主，证明采集器自身确定
delivery    ┘─ game/ 宿主，证明交付版与原版一致
```

| 判定项 | 阈值 |
| --- | --- |
| 逐帧指纹 | 5,367 帧全部相等 |
| 采样帧 PNG | 差异像素 = 0；最大通道差 = 0；MAD = 0；PSNR = ∞ |
| 构建哈希 | 4 个文件与 `reference/Build`、Poki CDN 全等 |
| 同帧重复截图 | `10_repeat` 与 `09_play_88s` SHA-256 相同 |

任何一项不满足，`npm run verify` 以非 0 退出，并在 `reports/verify-*/diff-*/` 输出差异热力图。

---

## 5. 复现

```bash
npm install
npm run provenance   # 可选：从 Poki CDN 重新拉取 4 个文件比对哈希（约 54MB 下载）
npm run verify       # 约 6 分钟，输出 reports/verify-<时间戳>/
```

报告里的 `index.html` 可直接打开：左侧原版帧、右侧交付帧、逐帧指标与环境信息；`reports/latest` 指向最近一次。

---

## 6. 边界

- 一致性验证在**同一台机器、同一 Chrome、同一渲染后端（SwiftShader）**下完成，这是"同机逐帧一致"的严格定义。
- 换到独显/不同驱动，抗锯齿采样可能存在 ±1 LSB 差异；此时把 `reference` 与 `delivery` 放在同一环境下重跑 `npm run verify`，仍然是同一套判定。
- 虚拟时钟会改变游戏体感速度（每帧固定 16.67ms），仅用于离线验证；正常游玩走 `game/index.html` 的真实时钟。
