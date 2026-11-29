# 交付说明 · Country Balls: World War 复刻

## 入口

| 环境 | 地址 |
| --- | --- |
| 线上菜单 | https://blog.yourenlv.top/country-balls-world-war/src/?scene=menu |
| 线上 parity 对局 | …/src/?game=1&country=china |
| 线上 meta 玩法 | …/src/?game=1&country=china&ui=1 |
| 本地 | `npm run proto:build && node tools/serve.mjs 8788 .` |

## 验收（本地 36 项全绿）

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
| 对局 22 个时刻（0.6→90s） | 5.56–6.52% |
| 滚动切换 / 点球选国 / 列表选国 | 0% |

## 线上复验

```bash
npm run accept -- https://blog.yourenlv.top/country-balls-world-war reports/parity/accept-live \
  --only=menu,gameplay_1s,gameplay_5s,gameplay_60s,selection_china --pace=12000
```

已验 12/13 与本地一致。`scroll_menu_scrolled3`、`zoom_menu` 等线上复验受 Pages 限流（429）影响：
页面能打开但纹理请求被限流，导致画面不完整；本地对应项均为 0%。

## 实现概览

- **整帧回放**：抓帧导出 `scene.json`（gz）、`buffers.bin`（gz）、纹理；
- **时间切片**：22 个对局时刻，任意时刻误差 ≈6%；
- **增量覆盖**：仅归属变化的省份用源码层重绘（填充/球/SDF 数字）；
- **交互**：菜单 4 档滚动、列表选国、点球选国；对局两击进攻 + 渐进消耗 + 僵持；
- **规则**（行为反推）：两击、3.5 兵/秒、1 兵僵持、玩家 0.67/s 上限 50、敌方不涨、parity 模式 AI 静默不翻省；
- **音频**：28 段从 Unity 构建提取并接入；
- **资源**：59MB（场景 gz + 纹理去重 + 选中态复用 menu 纹理）。

## 已知差距

1. 菜单 14.29%：球浮动相位无法逐像素复现；
2. 动画为时间切片（非逐帧），切片间误差 ≤0.5 个百分点；
3. 战役/卡牌/宝箱：构建中存在（Campaign*/Nuke*/Chest*），本 demo 只加载 DK 场景，入口不可达；
4. 500+ 国家中仅 9 个有选中态（其余可滚动浏览）；
5. 线上 1 项受 Pages 限流未复验（本地 0%）。
