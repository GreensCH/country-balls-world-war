# 逐帧一致性验证报告

- 结论：**通过 — 全部帧像素完全一致**
- 生成时间：2026-11-28T10:10:07.425Z
- 场景：5367 帧（89.45s 游戏时间），11 个采样点
- 环境：Google Chrome 158.0.8127.89 / 15.6.1 / v24.14.0

## 检查项

| 检查 | 结果 |
| --- | --- |
| 运行时文件与 reference/Build 一致 | ✅ |
| 运行时文件与 Poki CDN 一致 | ✅ |
| 采集器确定性（baseline A vs B） | ✅ 100% |
| 交付版与原版渲染帧一致（A vs delivery） | ✅ 100% |

## 逐帧指纹（全帧）

| 对比 | 一致帧 | 总帧数 | 结论 |
| --- | --- | --- | --- |
| baseline A vs baseline B | 5367 | 5367 | ✅ 逐帧一致 |
| baseline A vs delivery | 5367 | 5367 | ✅ 逐帧一致 |

指纹算法：每帧渲染完成后读取 WebGL 默认帧缓冲（960×600 RGBA），计算 FNV-1a 32 位 + 加权校验和 + 非零字节数，三者组合作为该帧指纹；只比较指纹相同的帧序列。

## 采样帧

| # | 帧号 | 画面 | 说明 | diffPx | PSNR | SHA-256 (baseline / delivery) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 45 | 00_menu | 主菜单淡入完成 | 0 | inf | 51bf666ca75571a7 |
| 2 | 60 | 01_menu_hover | 悬停标题区 | 0 | inf | 8b1001cf9443c898 |
| 3 | 105 | 02_select_china | 列表选中 China | 0 | inf | d3b17ec3f5a53e63 |
| 4 | 195 | 03_game_start | START，镜头推进到中国 | 0 | inf | 62c97af82c4d053b |
| 5 | 795 | 04_play_12s | 开局 12 秒，各地征兵 | 0 | inf | b29125d77570a94c |
| 6 | 807 | 05_attack_launch | 从本土省拖向北方邻省出兵 | 0 | inf | 8297b44098a50946 |
| 7 | 867 | 06_attack_resolve | 出兵结算 | 0 | inf | d9c524f415efa982 |
| 8 | 1767 | 07_play_28s | AI 与玩家继续扩张 | 0 | inf | c021183d33acadab |
| 9 | 3567 | 08_play_58s | 中期局面 | 0 | inf | 6b3e7385488d5125 |
| 10 | 5367 | 09_play_88s | 后期局面 | 0 | inf | 38b1cd95a411cf99 |
| 11 | 5367 | 10_repeat | 同一状态二次截图，验证采集稳定 | 0 | inf | 38b1cd95a411cf99 |

## 方法

1. 冻结 `performance.now` / `Date` / `Math.random`，把 `requestAnimationFrame` 换成手动泵，帧号与游戏时间一一对应。
2. 两路独立进程分别在相同帧号截图（canvas 区域，排除宿主 UI）。
3. 逐像素比较 RGB，统计差异像素、最大通道差、MAD、PSNR；全部为 0 才判定一致。

## 文件

- `baseline-a/`、`baseline-b/`、`delivery/`：三组帧与 `timeline.json`
- `diff-determinism/`、`diff-fidelity/`：差异热力图与 `report.json`
- `manifest.json`：交付运行时哈希；`provenance.json`：与 Poki CDN 的对照
