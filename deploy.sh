#!/usr/bin/env bash
# 一键发布到 GitHub Pages：编译 → 打包 → 本地自检 → 提交推送 → 等部署 → 线上验收
#
#   ./deploy.sh
#   ./deploy.sh -m "feat: 国家选择 + 游玩模式"
#   ./deploy.sh --skip-build --no-verify
#
# 等价于 npm run deploy -- <args>
set -euo pipefail
cd "$(dirname "$0")"
exec npm run deploy -- "$@"
