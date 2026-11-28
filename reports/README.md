# 验证产物

`npm run verify` 每次生成一个 `verify-<UTC 时间戳>/` 目录，并让 `latest` 指向它。

```
verify-*/
  baseline-a/          原版基线，第 1 次独立采集
  baseline-b/          原版基线，第 2 次独立采集（确定性对照）
  delivery/            交付版 game/ 的采集
    *.png              11 个采样帧（canvas 区域，960x600）
    timeline.json      帧号、SHA-256、环境、console
    hashes.json        5,367 帧的逐帧指纹
  diff-determinism/    A vs B 的差异热力图（全等时为空）与 report.json
  diff-fidelity/       A vs delivery 的差异热力图（全等时为空）与 report.json
  manifest.json        交付运行时哈希（对照 reference 与 Poki CDN）
  provenance.json      Poki CDN 溯源结果
  contact-sheet.png    采样帧拼图
  report.json          完整机器可读结果
  report.md            结论与逐帧表格
  index.html           可视化报告（推荐先看这个）
```

判定标准：逐帧指纹 5,367/5,367 相同、采样帧差异像素 0、PSNR = ∞、四个构建文件哈希与
`reference/Build` 及 Poki CDN 全等。任何一项不满足，`npm run verify` 以非 0 退出。
