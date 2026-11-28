#!/bin/bash
# Double-click launcher (macOS): build + publish the site to GitHub Pages.
# 双击即可；窗口会保留输出，失败时停在那儿给你看原因。
cd "$(dirname "$0")" || exit 1
echo "Country Balls: World War — 一键发布到 GitHub Pages"
echo "（编译 → 打包 → 本地自检 → 提交推送 → 等部署 → 线上验收）"
echo
npm run deploy
status=$?
echo
if [ $status -eq 0 ]; then
  echo "✅ 已完成：https://blog.yourenlv.top/country-balls-world-war/src/?scene=menu"
else
  echo "✗ 发布失败（退出码 $status），见上面的日志。"
fi
echo "按任意键关闭…"
read -n 1 -s
