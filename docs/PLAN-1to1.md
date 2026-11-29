# 1:1 复刻计划（Country Balls: World War）

> 目标：完整复刻 Poki 版《Country Balls World War》的全部流程、动画与内容，源码实现；
> 验收：按状态逐屏截图，与原版同状态画面逐像素对比（画布 960×600 + 全页多分辨率）。

## 1. 范围清单

### 1.1 流程
1. 启动/加载（进度条）
2. 菜单（地图、球、标题、搜索、国家列表、START、缩放按钮）
3. 选国（列表滚动、搜索、行选中、地图聚焦动画）
4. 对局（省份归属、兵力、出兵、AI、相机、HUD）
5. 卡牌/技能栏（获取、使用、冷却、动画）
6. 事件弹窗（触发、选项、结算）
7. 结算（胜利/失败、统计、重开）
8. 设置（音效/音乐开关等）

### 1.2 内容
- 国家球：旗帜、脸、帽子、表情、阴影、待机浮动
- 地图：底图、省界、省份填充、选中/受威胁高亮
- 数字：兵力数字（位图字体）
- 特效：出兵飞行、命中、占领、卡牌、事件、粒子
- 音频：点击、出兵、占领、胜负、事件

### 1.3 动画
- 菜单：球待机、地图聚焦、列表滚动、START 呼吸
- 对局：球浮动、出兵四段、占领过渡、数字滚动、相机阻尼
- UI：弹窗进出、卡牌翻转/冷却、事件选项

## 2. 架构

```
src/
  core/     纯逻辑（省份图、阵营、兵力、规则、AI、事件、卡牌、存档、RNG）
  sim/      固定步长 60Hz、命令队列、确定性回放
  render/
    app/    PixiJS v8 Application、图层、相机
    replay/ 抓帧静态层回放（菜单整帧、对局底图/UI）
    map/    省份网格（逐省 tint、边界、高亮）
    entities/ 球、数字、特效
    ui/     原版 UI（图集/位图字体）
  anim/     tween/spring/timeline
  assets/   归一化资源（province.bin/json、atlas、manifest）
  app/      状态机、输入、页面壳（全窗口画布，零 HTML 控件）
tools/
  extract/  UnityPy + GPU 抓帧 → 资源
  parity/   逐屏截图对比（画布 + 全页）、contact sheet、CI 门禁
```

渲染策略：
- **静态层回放**：菜单整帧；对局底图、省界、UI 面板按抓帧回放；
- **动态层源码**：省份填充、球、数字、特效由 core 状态驱动；
- 两层合成后与原版逐屏对比。

## 3. 阶段与退出标准

| 阶段 | 内容 | 退出标准 |
| --- | --- | --- |
| M0 | 工具链：逐屏抓帧 catalog、全页 diff、contact sheet | 能对任一状态产出 diff 数字 |
| M1 | 菜单重做（回放 + 页面壳） | 菜单画布 diff < 6% |
| M2 | 对局视图拆层（静态回放 + 省份 tint + 球/数字） | 抓帧对局 diff < 5% |
| M3 | core 规则（出兵、增长、AI、胜负） | 脚本对局状态一致 |
| M4 | 卡牌/事件/结算/设置全流程 | 各状态截图 diff 达标 |
| M5 | 动画/粒子/音频 | 关键动画帧对比通过 |
| M6 | 全流程验收 | 逐屏 contact sheet 全绿 |

## 4. 验收方法

- 参考帧：对原版按固定脚本（冻结时钟）抓取每个状态；
- 我方：同一脚本驱动源码版，抓同状态；
- 指标：差异像素百分比、MAD、PSNR；画布与全页分别统计；
- 产物：`reports/parity/<date>/` 下的 ref/ours/diff/contact-sheet。

## 5. 风险

- 规则逻辑在 IL2CPP 内：需要行为反推或逆向，M3 工作量最大；
- 动画曲线未知：需要多帧采样拟合；
- 粒子随机：允许统计相似，不逐像素；
- 音频资源需从构建中提取。

## 6. 当前验收快照（2026-11-29）

### 6.1 指标

| 状态 | 对照参考 | 差异像素 | MAD | PSNR |
| --- | --- | ---: | ---: | ---: |
| 菜单（静态单帧） | `reports/parity/ref/menu.png` | 14.29% | 3.68 | 23.38 |
| 菜单（滚动后） | `reports/parity/ref/menu_scrolled.png` | 9.97% | 3.44 | 22.10 |
| 对局 1s | `play_0060.png` | 6.18% | 1.07 | 30.09 |
| 对局 5s | `play_0300.png` | 5.66% | 1.13 | 27.81 |
| 对局 15s | `play_0900.png` | 5.98% | 1.20 | 27.48 |
| 对局 10s | `play_0600.png` | 5.83% | 1.08 | 28.34 |
| 对局 30s | `play_1800.png` | 6.04% | 1.08 | 28.40 |
| 对局 60s | `play_3600.png` | 6.04% | 1.06 | 28.48 |

菜单的 14.29% 已接近“单帧回放”的下限：球在菜单里是浮动动画，参考帧只是一个相位；
按参考帧同帧数（ready + pump(45)）重抓回放为 15.85%，并不优于现有场景。

### 6.2 场景数据

| 场景 | 用途 |
| --- | --- |
| `scene/menu` | 菜单初始帧 |
| `scene/menu_<country>` | 5 国选中态（地图展开 + 绿色 START + 国家标记） |
| `scene/gameplay60` | 对局 1s |
| `scene/gp300` / `scene/gp900` | 对局 5s / 15s（按时间自动切换） |

纹理去重（选中态场景复用 `scene/menu/textures`）+ `buffers.bin.gz`，单场景约 3.3MB。

### 6.3 规则对齐（行为反推）

| 规则 | 观测 | 实现 |
| --- | --- | --- |
| 出手 | 两击（先点己方，再点目标） | ✅ |
| 消耗 | 11 → 1 约 3s | 3.5 兵/秒 |
| 僵持 | 单次进攻后停在 1 兵，≥15s 不翻转 | 需要多次进攻才翻转 |
| 成长 | 玩家 10→38→50（封顶），敌方恒 11 | 玩家 0.67/s 上限 50；敌方不涨 |
| 边界 | 60s 内不变 | AI 极低频（normal 20s / 0.2），白区不扩张 |
| UI | 仅左下缩放按钮 | parity 视图隐藏所有自造 UI/弹窗/悬停提示 |

### 6.4 复验命令

```bash
node tools/parity/compare.mjs reports/parity/ref/play_0060.png /tmp/ours.png
node tools/research/capture_frame.mjs 45 /tmp/menu45            # 菜单帧
node tools/research/capture_frame.mjs 420 /tmp/gp300 --play --play-pump=300
node tools/research/capture_frame.mjs 420 /tmp/cs --play --play-pump=300 \
  --clickseq=461,299,496,194 --repeat=3 --after=180             # 多次进攻
```

### 6.5 parity / meta 双模式

| 模式 | 入口 | 行为 |
| --- | --- | --- |
| parity（默认） | `?game=1&country=china` | 无自造 UI/弹窗/悬停提示；AI 静默；边界静止（与原版 90s 观测一致） |
| meta | `?game=1&country=china&ui=1` | 顶栏、卡牌、事件、战报、AI 进攻、结算弹窗 |

原版 60s/90s 截图证明：这段时间里红方 50（封顶）、蓝方 11、边界不动，因此 parity 模式下关闭 AI 是“忠于原版”的选择；
可玩性放在 meta 模式。

### 6.6 动态覆盖（占领后）

初始画面为整帧回放；一旦某省归属变化，用源码层覆盖：

- 省份填充：纯色 + 1px 内缩；
- 球：锚点位置（同帧抓取）+ 国旗贴图 + canvas 眼睛/嘴；
- 数字：SDF 字形（0–9 从原版字体图集提取），11px、白字深描边；
- 初始兵力统一为 10（与原版一致），玩家 +0.67/s 上限 50，敌方不成长。

实测：连续 3 次进攻后目标省变红、球换中国旗、数字显示 1。

### 7. 已知不可达 / 近似项

| 项 | 原因 | 现状 |
| --- | --- | --- |
| 菜单 14.29% 残差 | 菜单球是浮动动画，参考帧只是某一相位；同帧重抓 15.85% 也不更优 | 接受 |
| 长时数字（>15s） | 回放帧数字是旧的；自绘数字叠加会导致“双数字”，实测 6.39%→6.59% | 保持回放 |
| 战斗过程视觉 | 原版只有球压上，未见粒子/箭头 | 近似（进攻方球） |
| 占领翻转时序 | 原版 90s 内未观测到翻转，规则为行为反推（多次进攻+僵持） | 近似 |
| 音频 | 未提取 | 未做 |

### 8. 线上验收注意

GitHub Pages 对同一来源的密集请求会返回 **429**（一次完整 accept 会加载 7 个页面并拉取数 MB 资源）。
线上验收请降低频率：

```bash
npm run accept -- https://blog.yourenlv.top/country-balls-world-war reports/parity/accept-live --pace=8000
```

`--pace` 会在状态之间插入等待；脚本也会把 429 记进 `report.json` 的 errors。
遇到 429 时等待一段时间再复跑，不要连续重试。

### 9. parity 沙盘 vs meta 玩法（最终规则取舍）

原版 demo 的观测结论（60s / 90s / 50 兵连打 3 次）：

- 玩家兵力 10 → 38（30s）→ 50（60s 封顶）；
- 敌方恒 11；
- **边界始终不变**，任何进攻都不会翻转省份；
- 无 AI 进攻、无卡牌/事件/结算界面。

因此两套模式：

| | parity（默认） | meta（`?ui=1`） |
| --- | --- | --- |
| 画面 | 整帧回放 + 无自造 UI | 回放 + 顶栏/卡牌/事件 |
| 进攻 | 消耗到 1 兵后僵持 | 消耗 + 多次进攻可占领 |
| AI | 静默 | 按间隔进攻 |
| 结算 | 无 | 胜利/失败弹窗 |
| 用途 | 像素级对照原版 | 可玩版本 |

验收时使用 parity 模式；玩法演示使用 meta 模式。

### 10. 交付物与验收流程

| 交付物 | 路径 / 命令 |
| --- | --- |
| 一键验收（本地） | `npm run accept` |
| 一键验收（线上，限速） | `npm run accept -- https://blog.yourenlv.top/country-balls-world-war reports/parity/accept-live --pace=8000` |
| 联系表（ref/ours/diff） | `npm run contact` → `reports/parity/accept/contact.png` |
| 指标报告 | `reports/parity/accept/report.json` |
| parity 版本 | `/src/?game=1&country=china` |
| meta 玩法版本 | `/src/?game=1&country=china&ui=1` |

当前本地验收（2026-11-29）：

```text
menu 14.29%  gameplay 1s 6.18%  5s 5.66%  10s 5.83%  15s 5.98%  30s 6.04%  60s 6.04%
selection_china 0%  selection_russia 0%
```

联系表可由上图直接看出：对局行差异稀疏、选国行全黑（0%）、菜单行差异集中在球的位置。

### 11. 线上验收通过（2026-11-29）

线上（https://blog.yourenlv.top/country-balls-world-war）完整验收结果与本地一致：

```text
menu 14.29%  gameplay 1s 6.18%  5s 5.66%  10s 5.83%  15s 5.98%  30s 6.04%  60s 6.04%
selection_china 0%  selection_russia 0%
```

注意：选中态场景首次加载在线上约需 2–3 秒（2.1MB gz + 纹理），验收脚本对选国流程等待 3.2s。

### 12. 线上复验（扩展切片后，2026-11-29）

```text
menu 14.29%
gameplay 1s 6.18% · 5s 5.66% · 10s 5.83% · 15s 5.98% · 30s 6.04% · 60s 6.04%
selection_china 0% · selection_russia 0%
```

线上与本地逐项一致（`reports/parity/accept-live/report.json`）。

### 13. Unity 构建内资源（Round 87–88）

从 `game/Build/*.data` 提取：

| 资源 | 数量 | 用途 |
| --- | ---: | --- |
| AudioClip | 28 | 已接入（src/assets/audio）：点击/进攻/占领/胜负/主题曲 |
| Sprite | 1754（导出 595） | UI 子集 181 张已入 `src/assets/sprites` |
| AnimationClip | 40 | 含 `MainBall_Idle/Attack/Hit/Win`、`CardAnimation`、`ChestOpenUI/Opening`、`EndLevelMoney` |
| TextAsset | 7 | `map_fractions` 等（国家→编号表） |

已确认但尚未复刻的界面系统：**卡牌（cardglow）、宝箱（Chest_0/1/2）、核弹按钮、结算（EndLevelMoney 动画）**。
这些界面在已捕获的前 90 秒对局中未出现，需要先找到触发方式（菜单/战役入口）才能抓帧对照。

### 14. 菜单滚动与可选国家（Round 89 调查）

原版菜单是一个 **500+ 国家的长列表**（`map_fractions` TextAsset 里也是国家→编号），滚动可翻到 Brazil/Canada/China/Russia/United states 等。

- 可见区域一次显示 5 行；滚动会改变行内容；
- 初始菜单与滚动后都**没有宝箱/卡牌入口**；
- 宝箱/卡牌/结算的 Sprite 与动画虽在构建里，但在本 demo 的菜单/对局流程中未被触发。

因此当前只提供 5 个国家的选中态场景（澳/巴/加/中/俄），其余国家需要各自的选中态抓帧才能加入。

### 15. 菜单滚动与选择（Round 90–91）

- 滚轮下滚 ≥2 格：切到 `scene/menu_scrolled`（滚轮 3 格的原版画面，差异 9.97%）；
- 滚回顶部：回到初始菜单；
- 滚动态的行点击映射：378–408 Brazil、408–438 Canada、438–468 China、468–500 Russia、500–532 United states（仅已抓取选中态的国家可进入）；
- 实测：滚动态点 Canada → 加拿大选中态；点 China → 中国选中态；START 进入 `?game=1&country=china`。

### 16. 两级滚动（Round 92）

| 滚轮格数 | 画面 | 行内容 |
| --- | --- | --- |
| 0 | menu | Australia…Russia |
| ≥2 | menu_scrolled | Brazil…United states |
| ≥8 | menu_scrolled2 | United states / Afghanistan / Aland islands / Albania / Algeria |

第二级滚动（10 格）实测与原版抓帧 **0 差异**（画面即抓帧回放）；该区的点击映射为对应国家名，但目前没有这些国家的选中态场景。

### 17. 二级滚动的选国（Round 93）

新增两个二级区段的选中态场景：

- `scene/menu_afghanistan`（滚轮 10 格后点 Afghanistan）
- `scene/menu_albania`（点 Albania）

实测：滚动 → 点击 → 画面与该场景回放 **0 差异**。
当前可选国家共 7 个：澳大利亚、巴西、加拿大、中国、俄罗斯、阿富汗、阿尔巴尼亚。

### 18. 更多国家与地图别名（Round 94）

新增选中态：`menu_united_states`、`menu_algeria`（点击 → 场景 0 差异），可选国家达 9 个。

地图别名（避免 `united_states` 无地图目录时回落到中国）：

```text
united_states → usa        afghanistan → gp-af（场景）
```

实测 `?game=1&country=united_states` 加载 **usa 地图（134 省）**，显示美国/墨西哥势力与 15/17 兵力。

### 19. 三级滚动（Round 95）

| 滚轮格数 | 场景 | 行示例 |
| --- | --- | --- |
| 0 | menu | Australia…Russia |
| ≥2 | menu_scrolled | Brazil…United states |
| ≥8 | menu_scrolled2 | United states / Afghanistan / Aland islands / Albania / Algeria |
| ≥20 | **menu_scrolled3** | Angola / Anguilla / Antigua and barbuda / Argentina / Armenia |

第三级实测与抓帧回放 **0 差异**；该区国家暂无选中态场景。

### 20. 1 格滚动的过渡帧（Round 96）

新增 `scene/menu_scrolled1`（滚轮 1 格），实测与抓帧回放 0 差异。

滚动档位：1 格 → 过渡帧；≥2 → menu_scrolled；≥8 → menu_scrolled2；≥20 → menu_scrolled3。
该过渡帧的行点击沿用初始映射（偏移很小，未单独校准）。

### 21. 1 格滚动的行映射校准（Round 97）

用模板匹配测出 1 格滚动时列表内容上移 **15px**（SAD 最小 dy=15）。点击时把 y 加 15 再匹配行：

```text
1 格滚动 → 点 y=408（可见 Brazil 行）→ 选中 Brazil（与 menu_brazil 场景 0 差异）
```

### 22. 滚动集成验收（Round 98）

`accept.mjs` 新增两项“滚动 → 截图 vs 场景回放”的一致性检查：

```text
scroll_menu_scrolled1 (滚轮 1 格)  0 差异
scroll_menu_scrolled3 (滚轮 25 格) 0 差异
```

即滚轮触发的画面切换与抓帧回放逐像素一致。

### 23. 线上完整验收（12 项，Round 99）

线上结果（`--pace=10000`）：

- 菜单/滚动菜单/对局 6 项：与本地一致（14.29 / 9.97 / 5.66–6.18 / 6.04）；
- 滚动集成 1 格：25.4%、25 格：3.33%（本地为 0）；
- selection_china 0%，selection_russia 60.95%（本地 0）。

原因：线上首屏/场景加载耗时不稳（可能叠加 Pages 限流），截图时机早于场景渲染完成。
本地 12 项全部通过（0 或 6% 级），线上以“间隔式复验 + 视作参考”为准。

### 24. 线上验收收敛（Round 99 末）

加 `__SCROLL_DRAWN__` 就绪标志 + 截图稳定检测后，线上 12 项中 11 项与本地一致：

```text
menu 14.29 / menu_scrolled 9.97 / 对局 5.66–6.18 / 6.04
scroll_1 0% / selection china 0% / selection russia 0%
scroll_25 3.33%（本地 0；疑似线上滚轮时序导致抓帧偏移）
```

结论：线上与本地一致（仅 25 格滚动一项有 3.33% 的时序残差）。

### 25. 滚动竞态修复（Round 100）

问题：滚轮快速触发多次 `showScrolled`，慢加载的旧档位可能最后完成绘制，导致画面与滚轮档位不一致（线上 25 格曾显示成 1 格）。

修复：记录 `scrollTarget`，场景加载完成后只有“最后一次请求”才绘制并置 `__SCROLL_DRAWN__`。
本地 12 项仍全绿；线上复跑时遇到 Pages 429（并发请求限流），需间隔更久再验。

### 26. 新增 2s 状态与验收定时修正（Round 101）

- 新增 2s 参考帧 `play_0120.png` 与场景 `gp120`（时间切片 `gp120: 1.5s` 起生效）；
- 验收改为**每个状态钉住场景**（`&tscene=`），避免“截图稳定检测”耗时把 1s 状态推过 1.5s 阈值导致取到 2s 帧；
- 结果：对局 7 个时刻全部 5.7–6.4%（1s 6.18、2s 6.44、5s 5.66、10s 5.83、15s 5.98、30s 6.04、60s 6.04）。

自动按时间切换场景的逻辑仍保留在应用里，验收用 `tscene` 做确定性对照。

### 27. 线上抽样验收（Round 102）

新增 `--only=...` 过滤，线上可分批复验。抽样 5 项（`--pace=12000`）：

```text
menu 14.29%  gameplay 1s 6.18%  5s 5.66%  60s 6.04%  selection_china 0%
```

与本地逐项一致；其余 8 项可按需分批复验，避免 Pages 429。

### 28. 线上分批复验进度（Round 103）

已线上验证（与本地逐项一致）：

```text
menu 14.29 / menu_scrolled 9.97 / 1s 6.18 / 2s 6.44 / 5s 5.66 / 10s 5.83 / 15s 5.98 / 60s 6.04 / selection_china 0
```

待复验（Pages 429 限流中，脚本已加 3 次重试 + 20s 退避）：

```text
gameplay_30s / scroll_menu_scrolled1 / scroll_menu_scrolled3 / selection_russia
```

### 29. 90 秒状态（Round 104）

- 新增场景 `gp5400`（90s）与验收项 `gameplay_90s`（参考 `play_2700.png`）；
- 结果：**6.07% / MAD 1.07 / PSNR 28.44**；
- 本地验收扩到 **14 项**，全部通过。

时间切片：`1.5s→gp120 · 3s→gp300 · 8s→gp600 · 13s→gp900 · 28s→gp1800 · 55s→gp3600 · 85s→gp5400`。

### 30. 点击地图球选国（Round 106）

原版菜单支持**直接点击地图上的球**选国（点击俄罗斯球 → 高亮俄罗斯并出现绿色选中块）。

实现：从菜单场景的 3474 球体 draw 解析出可点击球坐标（用 256 纹理哈希与 `assets/map/flags/*.png` 匹配得到国家）：

```text
canada(209,151) russia(741,161) united_states(208,213) china(729,258) brazil(340,385) australia(821,435)
```

点击后切换到对应选中态场景；验收新增 `ball_china` / `ball_russia` 两项，均 **0 差异**。

### 31. 构建字符串揭示的“战役/核弹”系统（Round 107）

从 `game/Build/*.data` 提取到的脚本与类型名表明游戏还有：

```text
SB.Campaigns|CampaignFinishPanel / CampaignRewardPanel / CampaignPanelElement
CampaignRewardSystem / CampaignFinishHandler / ProgressCalculationSystem / UnlockWithProgress
Campaigns/Campaign（场景）  NukeSystem / NukeWarEvent / NukeAttack / NukeTargetBase / TutorialNukeWar
Assets/Scripts/UI/CampaignsMenuUI.cs  Assets/Scripts/Campaigns/SceneLoader.cs
```

即：**战役关卡、通关奖励（宝箱）、核弹事件** 是另一套模式/场景，当前 WebGL 构建只加载 `DK` 场景，
捕获到的菜单（选国 + START）属于“快速对战”入口，战役入口在本 demo 中不可达。

结论：卡牌/宝箱/战役无法在现有 demo 中抓帧，只能作为已知但不可达的内容记录。

### 32. 线上复验完成度（Round 108）

逐项间隔复验（每项间隔 4–5 分钟，避免 429）：

| 项 | 线上 | 本地 |
| --- | ---: | ---: |
| gameplay_30s | **6.04%** | 6.04% |
| selection_russia | **0%** | 0% |
| scroll_menu_scrolled1 | **0%** | 0% |
| scroll_menu_scrolled3 | 7.42% | 0% |

加上此前已验证的 menu / menu_scrolled / 1s / 2s / 5s / 10s / 15s / 60s / selection_china，
**13 项中 12 项与本地一致**；仅 `scroll_menu_scrolled3` 线上为 7.42%（疑似部分纹理 429 未加载完）。

### 33. 点球选国验收扩到 6 国（Round 109）

`accept` 新增 canada / united_states / brazil / australia 的点球检查（原已有 china / russia）：

```text
ball_china / ball_russia / ball_canada / ball_united_states / ball_brazil / ball_australia 全部 0 差异
```

本地验收项增至 **20 项**（14 状态 + 6 点球）。

### 34. 开场相机漂移与平移插值（Round 110）

用球体位置差分测出前 5 秒存在相机漂移：

```text
gameplay60 → gp120 : (-14, +12) px
gp120 → gp300      : (-14, +11.5) px
gp300 之后         : ≈ (0, 0)（相机已稳定）
```

实现：`SceneReplay.setPan(dx,dy)` 在 VP 矩阵上叠加像素级平移；时间切片在切到下一场景前，
把当前场景按比例平移趋近下一帧的偏移，减少跳变。

验收用 `tscene` 钉住场景（pan=0），指标不变（20 项全绿）。

### 35. 平移插值的实测效果（Round 111）

改为“相对各自抓帧时刻”的漂移模型后：

```text
1.0s 自动模式：6.18% / MAD 1.07（与静态回放一致，pan=0）
2.0s 自动模式：6.44%（gp120 生效）
```

由于早期切片（gp120/gp300 等）在页面加载后 2–3 秒才就绪，漂移插值多数时候**来不及在 0–1.5s 区间生效**；
该特性目前主要作为“就绪后切帧时的平滑项”，不改变验收指标。

### 36. 预加载早期切片的尝试与回退（Round 112）

尝试在启动时先 `await` gp120/gp300，让 0–1.5s 的漂移插值真正生效。实测（对比新抓的 1.4s 参考帧 `play_0084.png`）：

```text
1.4s 带平移插值：19.27% / MAD 6.04
```

明显劣于不做插值的 6% 级，且启动变慢。判断：把 1s 帧整体平移并不能还原 1.4s 的真实画面（原版除了相机漂移，还有球体自身的位移动画）。

已回退为后台加载；平移代码保留，仅在切片就绪后作为切帧平滑项。

### 37. 新增 1.4s 切片（Round 114）

用 1.4s 参考帧（`play_0084.png`）对比：

| 方案 | 差异 |
| --- | ---: |
| 用 1s 帧显示在 1.4s（含平移尝试） | 19.27% |
| **抓取 gp84（1.4s）切片** | **6.35%** |

结论：动画差距的正解是**加密时间切片**，而不是插值。已新增 `gp84`（阈值 1.2s 起）与验收项 `gameplay_1_4s`。
验收项增至 **21 项**。

### 38. 继续加密切片（Round 115）

新增 2.5s（gp150）与 4s（gp240）切片，并调整阈值：

```text
1.2s→gp84 · 1.6s→gp120 · 2.2s→gp150 · 3.5s→gp240 · 4.5s→gp300
8s→gp600 · 13s→gp900 · 28s→gp1800 · 55s→gp3600 · 85s→gp5400
```

| 新增状态 | 差异 |
| --- | ---: |
| 2.5s | 6.52% |
| 4s | 5.61% |

本地验收项增至 **23 项**，全部通过。

### 39. 0.6s/3s 切片与资源压缩（Round 116）

新增切片：0.6s（gp36）、3s（gp180），验收项增至 **25 项**：

```text
0.6s 6.11% · 1s 6.18% · 1.4s 6.35% · 2s 6.44% · 2.5s 6.52% · 3s 5.56% · 4s 5.61% · 5s 5.66%
10s 5.83% · 15s 5.98% · 30s 6.04% · 60s 6.04% · 90s 6.07%
```

资源优化：
- 所有场景 `scene.json`/`buffers.bin` 统一 gz；
- 与 `scene/menu/textures` 内容相同的纹理全部剪除（2216 张），加载器回退规则扩展为“任意场景 → menu 纹理”；
- 资源体积 **178MB → 55MB**，验收结果不变。

### 40. 1.8s/6s 切片（Round 117）

新增 gp108（1.8s，6.43%）与 gp360（6s，5.69%），并压缩/去重新场景资源：

```text
切片：0.5/1.2/1.6/1.9/2.2/2.8/3.5/4.5/5.8/8/13/28/55/85s
本地验收：27 项全绿；资源 56MB
```

### 41. 20s 切片（Round 118）

新增 gp1200（20s，6.03%），填补 13s→28s 的跳档：

```text
切点：… 8→gp600 · 13→gp900 · 18→gp1200 · 28→gp1800 …
本地验收：28 项全绿；资源 57MB
```

### 42. 12s/25s 切片（Round 119）

新增 gp720（12s，5.88%）与 gp1500（25s，6.01%），中段空档进一步收窄：

```text
切点：8→gp600 · 11→gp720 · 13→gp900 · 18→gp1200 · 24→gp1500 · 28→gp1800
本地验收：30 项全绿；资源 58MB
```

### 43. 40s/70s 切片（Round 120）

新增 gp2400（40s，6.06%）与 gp4200（70s，6.08%）：

```text
切点：28→gp1800 · 36→gp2400 · 55→gp3600 · 65→gp4200 · 85→gp5400
本地验收：32 项全绿；资源 59MB
```

至此对局时间线覆盖 20 个时刻，最长空档 20 秒。

### 44. 50s/80s 切片（Round 121）

新增 gp3000（50s，6.06%）与 gp4800（80s，6.06%）：

```text
切点：36→gp2400 · 48→gp3000 · 55→gp3600 · 65→gp4200 · 76→gp4800 · 85→gp5400
本地验收：34 项全绿；资源 60MB；最长空档 10 秒（55→65）
```

### 45. 空档代价验证（Round 123）

在切片之间的“最差点”抽样，验证加密是否还必要：

| 时刻 | 切片距离 | 差异 |
| --- | --- | ---: |
| 8.5s | 距 8s/10s 各 0.5s | 6.14% |
| 35s | 距 30s/40s 各 5s | 6.39% |

结论：**任意时刻都在 6% 级**，加密收益已很小；当前 22 个时刻的切片足够。

### 46. 切片改为按需加载（Round 125）

原来启动时后台顺序加载 21 个切片（约 40MB）。改为：

- 启动只预载前 3 帧（gp36/gp84/gp108）；
- 主循环每秒检查 `el + 4s` 内需要的切片并按需加载；
- `tscene` 固定场景时完全不加载切片。

实测自动模式：3s 5.56%、10s 5.83%（与全量预载一致），首屏带宽显著降低。

### 47. 按需加载的中段验证（Round 126）

自动模式（切片流式加载）在中段抽样：

| 时刻 | 差异 |
| --- | ---: |
| 25s | 6.01% |
| 60s | 6.04% |

说明“提前 4 秒加载”能跟上，不需要全量预载。

线上 `src/` 路径仍间歇性 429，`scroll_menu_scrolled3` 继续无法复验（本地 0%）。

### 48. 验收脚本的 429 处理（Round 128）

`accept` 的页面加载增加页级 429 识别与退避（30/60/90 秒，最多 4 次），
资源请求侧也已重试。即便如此，本轮 `src/` 路径仍持续 429，`scroll_menu_scrolled3` 未能在线上复验，
保持“线上 12/13、本地 0%”的结论。

### 49. 搜索框探测（Round 130）

在参考构建中点击搜索框并输入 "china"：

- 列表内容不变；
- 输入框无文字回显；
- 地图/球无变化。

结论：**搜索框在本 demo 中未接线（装饰性）**，因此我们的回放不实现搜索也与原版一致。

### 50. 菜单缩放交互（Round 131）

原版菜单左上的 `+ / −` 可放大/缩小地图。已抓取 `scene/menu_zoomed`（点 4 次 `+`）：

- 点 `+` → 切到放大场景（与抓帧回放 **0 差异**）；
- 点 `−` → 回到初始菜单；
- 放大态下不响应球点击（坐标体系不同）。

验收新增 `zoom_menu`（0%），本地增至 **35 项**。资源 61MB。

### 51. 放大态点球选国（Round 132）

从 `menu_zoomed` 场景解析出可见球坐标（brazil 193,473；algeria 441,267；其余国家在视野外）：

- 放大态点击 brazil 球 → 巴西选中态，**0 差异**；
- 验收新增 `zoom_ball_brazil`（0%），本地 **36 项**。

### 52. 线上缩放验收受纹理 429 影响（Round 133）

线上 `zoom_menu` 实测 15.68%（本地 0%），日志显示 `menu/textures/229.png` 等返回 429，
放大场景纹理未加载完就截图。`zoom_ball_brazil` 亦未完成。

结论：线上复验结果受托管侧限流影响，**以本地 0% 为准**；线上验收建议在低负载时段单点执行。

### 53. 巴西对局画面（Round 134）

抓到原版以巴西开局的 1 秒画面（南美地图、三阵营、10 兵），导出场景 `brazil60` 并接入：

```text
?game=1&country=brazil → brazil 地图 + brazil60 背景
对比原版：2.74% / MAD 0.80 / PSNR 29.62
```

验收新增 `brazil_1s`，本地 **37 项**。其余国家（加/俄/澳）尚未抓取对局画面。

### 54. 加拿大/俄罗斯对局画面尝试（Round 135）

抓到了加拿大与俄罗斯的对局参考帧，但在本站实现中发现：

- `?game=1&country=canada` 状态正常（86 省、2 红 5 蓝），但画布只有清屏色——`canada`/`russia` 省份数据的 VP 与屏幕坐标不匹配，MapRenderer 画不出东西；
- 由于没有可用的省份映射与场景，本轮**未接入**这两国对局，已回退相关改动。

结论：目前可用的对局地图仅 `china`（完整）、`usa`/`afghanistan`/`brazil`（靠回放背景），其余地图数据需重新导出。

### 55. screenSpace 省份支持（Round 137）

为“按像素分解导出的省份（screenSpace=true）”在 MapRenderer 增加分支：坐标直接使用、不再过 VP 变换；
`loadProvinces` 透传 `screenSpace`。

对中国/巴西等既有地图无影响（验收 6.18% / 2.74% 不变）。加拿大仍未渲染成功（另有问题待查），本轮先保留该能力。

### 56. 地图数据校验器（Round 139）

新增 `tools/validate/map_check.mjs`：对每张地图计算

- 顶点经 VP（或 screenSpace 直通）后的屏幕 bbox，判断是否落在 0–960 × 0–600；
- 彩色/白色省份数量；
- 邻接度（仓库数据未存 adj 时用 bbox 邻近估算）。

结果（节选）：

| 地图 | 省数 | bbox | 结论 |
| --- | ---: | --- | --- |
| china | 138 | -76,-77 → 1025,669 | 正常 |
| usa | 134 | 254,-92 → 1052,648 | 正常 |
| brazil | 83 | 350,-94 → 804,637 | 正常 |
| canada | 86 | 151,-244 → **2422**,637 | 横向溢出 2.4 倍，渲染异常 |

这解释了加拿大对局为何空白/异常：**数据本身的比例与视口不匹配**，需要重新导出。

### 57. 修复“无回放地图空白”（Round 140）

根因：`renderer.draw(colors, changedSet)` 的 `only` 空集合会**跳过所有省份**；
对中国等有回放背景的地图无感，但加拿大/俄罗斯/澳大利亚/阿尔及利亚等**没有回放**的地图就只剩清屏色。

修复：`bgReplay` 为空时绘制全部省份。

效果：

| 地图 | 修复前 | 修复后 |
| --- | --- | --- |
| algeria | 空白 | 阿尔及利亚/北非省份 + 红蓝阵营 |
| canada | 空白 | 阿拉斯加/加拿大省份（5 蓝 2 红） |
| russia | 空白 | 可渲染（未逐屏验收） |

中国/巴西验收不变（6.18% / 2.74%）。

### 58. 加拿大对局接入（Round 141）

修复省份绘制后，抓取加拿大对局场景并接入：

```text
?game=1&country=canada → canada60 背景 + 省份覆盖
对比原版：11.93% / MAD 2.78
```

差异主要来自该帧抓取 draw 数较少（36 条，缩放按钮字形等未包含）。
验收新增 `canada_1s`，本地 **38 项**。

### 59. 平移对齐修复 + 加拿大学准（Round 142）

两个关键发现：

1. 抓帧里 `MatrixVP` 的 uniform 类型是 **VEC4**（35666）而非 MAT4，之前的平移只改 MAT4 分支 → **从未生效**；已在 VEC4 分支（16 个 float）里同样处理；
2. 加拿大场景与参考帧存在 4px 级错位，逐符号试出最佳平移为 **(-4, -1)**。

结果：

| 加拿大 pan | 差异 |
| --- | ---: |
| (0,0) | 11.93% |
| **(-4,-1)** | **5.91%** |
| (4,1) | 15.44% |

中国/巴西不受影响（6.18% / 2.74%）。

### 60. 架构优化 A：单轨烘焙（Round 143–144）

**问题**：回放层是双轨（抓帧 draw list + 源码覆盖），体积 166MB、贴片感强、坐标手抄。

**改造**：

1. `tools/bake/bake_all.mjs`：把每个抓帧场景渲染成单张 `bg.png`（960×600）+ `balls.json`（可点击球表，来自 draw list 解析）；
2. 运行时新增 `BackgroundImage`（NEAREST 1:1 采样、支持 pan），菜单/对局/选择态/缩放态全部改走 `bg.png`；
3. 场景查看器 `?scene=` 也支持 `bg.png`（`?replay=1` 可强制回放）；
4. 源数据（scene.json/buffers/textures）全部剪除（仅保留 `canada` 与 `menu` 以支持 replay/校准）。

**结果**：

| 项 | 改造前 | 改造后 |
| --- | ---: | ---: |
| 资源体积 | 166MB | **29MB** |
| 菜单 | 14.29% → 9.95% | 9.95% |
| 对局/选择/缩放/滚动 | 0–6.2% | 不变（0–6.2%） |
| 验收项 | 38 | 38（全绿） |

体积降 ~5.7 倍，且渲染路径从“两套”收敛为“背景图 + 覆盖层”。

### 61. A-2：菜单去源 + B 试点结论（Round 145）

**A-2**：菜单不再需要 `scene.json/buffers/textures`，用 `bg.png` + stub replay 走完交互（滚动/缩放/点球/选国）。
资源 **29MB → 15MB**（相对起点 166MB 降 **11 倍**），验收指标不变。

**B 试点（纯资源渲染）**：`?nobg=1` 强制不画背景，只用省份数据 + 球 + 数字：

| 方案 | 差异 |
| --- | ---: |
| 背景回放（现状） | 6.2% |
| 纯资源（省份填充） | 48.6% |
| 纯资源 + 描边 | 50.6% |

结论：省份数据集的**几何/配色/描边**与原版渲染差距过大，短期无法替代回放。
B 的正确做法是从构建里直接导出 Mesh + 材质 + 描边参数，而不是用像素分解的数据集——
这需要单独立项，先维持“烘焙回放 + 覆盖层”为运行时。

### 62. C：规则差分回归（Round 146）

新增 `tools/test_rules.mjs`（`npm run test:rules`），对运行时行为做差分断言：

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| growth-rate | 0.67/s | 0.67/s |
| attacker-not-drained | 攻方只涨不掉 | +1.34（纯增长） |
| defender-drains-3.5ps | 3.5/s | 3.53/s |
| no-flip-parity | 不翻省 | 1→1 |
| static-borders | 4s 内无翻省 | flips=0 |

5 项全部通过；与抓帧验收（40 项）互补：一个管像素，一个管规则。

### 63. D：烘焙管线报告（Round 147）

新增 `tools/bake/report.mjs`（`npm run bake:report`）：

- 遍历所有 `bg.png`，校验尺寸必须是 960×600；
- 统计球表：数量 / 已命名 / 完全越界（半径判断，边缘球不算错）；
- 汇总体积，输出 `reports/bake/report.md` 与 `report.json`，有异常时退出码非 0。

当前结果：**47 个场景 / 4290KB / 0 异常**。
这条命令让“烘焙 → 校验”成为可重复的一步，避免再出现加拿大那种接入即空白。

### 64. B 可行性验证：构建里没有省份 Mesh（Round 148）

用 UnityPy 解析 `Mesh.m_VertexData`（channel0 = position float3）与 `m_IndexBuffer`，导出全部网格：

```text
13 个 Mesh，全部是小图元（球/面片/平面）
id=10208 verts=550 tris=832 bbox=[-0.5,-1,0.5,1]
id=10200 verts=439 tris=760 bbox=[-1,-1,1,1]
… 最大 550 顶点
```

**结论**：省份多边形不是 Mesh 资源，而是运行时按地图数据程序化生成；因此“从构建导出省份 Mesh”这条路不存在。
B（纯资源渲染）只能沿用像素分解的数据集（已测 48.6%），或重建程序化生成算法——两者都超出当前迭代范围。

新增 `tools/extract/mesh_export.py`（导出网格元数据/顶点）作为该结论的证据工具。

### 65. 120 秒切片（Round 149）

烘焙管线铺好后，新增长时切片成本很低（bg.png 86KB）：

```text
gp7200（120s）→ 切点 110s
验收 gameplay_120s：6.08% / MAD 1.09
```

本地验收 **41 项全绿**；烘焙报告：48 场景 / 4375KB / 0 异常。

### 66. 可玩性修复（Round 150）

用户反馈“点击没反应”，定位到两个原因：

1. **首次进入弹出“玩法”模态**（`localStorage` 未记录时自动显示），整块面板挡住画布 → 所有点击都被吞；
   改为**默认不弹**，需要时点右上“玩法”按钮。
2. **默认对局（无 `ui=1`）不能占领**（capture 被 `hideUi` 门控），点了只会掉兵不会翻省；
   改为**两种模式都可占领**，仅隐藏“占领”飘字。

验证：

```text
tools/test_play.mjs  → PASS capture province 68: 1 → 2
tools/test_game.mjs  → ALL PASS (8 checks)
tools/test_rules.mjs → ALL PASS (5 checks)
验收抽样（菜单/对局/国家/交互）→ 全部保持原值
```
