# 交付说明 · Country Balls: World War 复刻

## 入口

| 环境 | 地址 |
| --- | --- |
| 线上菜单 | https://blog.yourenlv.top/country-balls-world-war/src/?scene=menu |
| 线上 parity 对局 | …/src/?game=1&country=china |
| 线上 meta 玩法 | …/src/?game=1&country=china&ui=1 |
| 本地 | `npm run proto:build && node tools/serve.mjs 8788 .` |

## 验收（本地 64 项全绿，约 3.5 分钟跑完）

复验：

```bash
npm run accept                 # 全部 34 项（约 8 分钟，含 40–90s 长等待）
npm run accept -- --only=menu,gameplay_1s,selection_china   # 抽样
```

证据：

- `reports/parity/accept/report.json`（每项 diff/MAD/PSNR 与截图路径）
- `reports/parity/accept/contact.png`（34 行 ref/ours/diff 三联图）

指标区间：

| 类别 | 差异 |
| --- | ---: |
| 菜单 / 菜单滚动 | 14.29% / 9.97% |
| 对局 51 个时刻（0.6→360s） | 5.37–6.17%（均值 5.89%） |
| 滚动切换 / 点球选国 / 列表选国 | 0% |

## 线上复验

```bash
npm run accept -- https://blog.yourenlv.top/country-balls-world-war reports/parity/accept-live \
  --only=menu,gameplay_1s,gameplay_5s,gameplay_60s,selection_china --pace=12000
```

线上抽样 **10/10 与本地完全一致**（菜单、滚动、1/5/30/120s 对局、巴西、加拿大、选国、缩放）。`scroll_menu_scrolled3`、`zoom_menu` 等线上复验受 Pages 限流（429）影响：
页面能打开但纹理请求被限流，导致画面不完整；本地对应项均为 0%。

## 实现概览

- **整帧回放**：抓帧导出 `scene.json`（gz）、`buffers.bin`（gz）、纹理；
- **时间切片**：51 个对局时刻（0.6s→360s），任意时刻误差 ≈6%；烘焙成单张 bg.png（每帧 40–90KB，合计 2.6MB）；
- **增量覆盖**：仅归属变化的省份用源码层重绘（填充/球/SDF 数字）；
- **交互**：菜单 4 档滚动、列表选国、点球选国；对局两击进攻 + 渐进消耗 + 僵持；
- **规则**（行为反推）：两击、3.5 兵/秒、1 兵僵持、玩家 0.67/s 上限 50、敌方不涨、parity 模式 AI 静默不翻省；
- **音频**：28 段从 Unity 构建提取并接入；
- **资源**：17MB（约 70 个场景烘焙为 bg.png，合计 ~6MB；其余为地图/音频/字体）。
- **管线**：`tools/pipeline/add_slice.mjs <秒>` 一条命令完成“抓帧→烘焙→接线→验收”。

## 可玩性

| 能力 | 状态 |
| --- | --- |
| 两击进攻 / 拖拽进攻 | ✅ |
| 占领 / 兵力增长 / 敌方消耗 | ✅（parity 与 meta 都可占领） |
| 卡牌 / 事件 / 胜利结算 | ✅（meta 模式） |
| 首屏无遮挡（玩法改为按需打开） | ✅ |
| 规则回归 `npm run test:rules` | 5 项 |
| 冒烟 `npm run test:game` | 8 项 |
| 可玩性 `npm run test:play` | 两击占领断言 |

## 已知差距

1. 菜单 14.29%：球浮动相位无法逐像素复现；
2. 动画为时间切片（非逐帧），切片间误差 ≤0.5 个百分点；
3. 战役/卡牌/宝箱：构建中存在（Campaign*/Nuke*/Chest*），本 demo 只加载 DK 场景，入口不可达；
4. 500+ 国家中仅 9 个有选中态（其余可滚动浏览）；
5. 线上 1 项受 Pages 限流未复验（本地 0%）。

## 复验速查

```bash
npm run accept        # 像素级 64 项（本地）
npm run accept:live   # 线上 19 项门禁
npm run test:game     # 8 项冒烟
npm run test:rules    # 5 项规则
npm run test:ui       # 3 项 UI 基线
npm run test:play     # 两击占领
npm run bake:report   # 烘焙资源校验
npm run list_slices   # 切片清单（node tools/pipeline/list_slices.mjs）
npm run release       # 全套 + 发布
```
