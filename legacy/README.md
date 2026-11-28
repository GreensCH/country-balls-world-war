# Country Balls: World War — 同款玩法复刻

一个纯前端、零构建、零外部素材的世界征服小游戏：22 个国旗球分踞世界地图，拖拽出兵、吞并邻国、升级经济，把整张地图涂成自己的颜色。

美术**全部由代码程序化绘制**（国旗、球面、表情、地图、音效），仓库里不含任何第三方素材。

![gameplay](docs/screenshot-game.png)

<p align="center"><img src="docs/screenshot-menu.png" width="620" alt="menu"></p>

---

## 跑起来

```bash
python3 -m http.server 8099
# 打开 http://127.0.0.1:8099/
```

不需要 npm、不需要打包，ES Modules 直接跑。也可以用任意静态服务器（`npx serve`、nginx 皆可）。

## 玩法

| 操作 | 效果 |
|---|---|
| 从**己方领土**拖到**相邻国家** | 出兵进攻（派出 80% 兵力） |
| 拖到**己方相邻领土** | 调兵增援 |
| 底部三个按钮 | 花金币升级：经济（产兵更快）/ 兵营（兵上限更高）/ 攻势（攻击力 +16%/级）|
| 开局菜单点国旗 | 选国家 |
| 滚轮 / 双指捏合 | 缩放（1×–2.6×），欧洲靠这个才点得准 |
| 缩放后拖动海面 | 平移地图 |
| `+` `-` `0` `C` | 缩放 / 复位 / 跳回本土 |
| 双击海面 | 回到全球视角 |

- 每个领土按自身产能持续产兵，上限受「兵营」等级限制
- 战斗是数值对撞：`攻方兵力 × 攻势加成 ≥ 守方兵力` 即易主，剩余兵力驻守
- AI 会互相打，也会联手吞你；随着时间推移 AI 兵力上限会爬升，拖不得
- 占领 22 块领土即统一世界；丢光则出局

## 结构

```
index.html            页面骨架（HUD / 升级栏 / 菜单 / 结算）
css/style.css         视觉系统，960×600 舞台按窗口等比缩放
js/main.js            启动、缩放、菜单与 HUD 接线、主循环
js/game.js            核心：世界构建、锚点排版、战斗解算、AI、渲染
js/flags.js           22 面国旗的程序化绘制（含 13 条纹、米字旗、枫叶等）
js/ball.js            国旗球：球面着色 + 卡通表情
js/audio.js           WebAudio 合成音效（无音频文件）
js/assets.js          可选的贴图覆盖层
js/data/world.js      投影后的国界多边形（由脚本生成，勿手改）
js/selftest.js        无头自检（26 项）
tools/build_geo.py    从 Natural Earth 生成 world.js
test.html             自检入口
```

### 地图数据

`js/data/world.js` 由 `tools/build_geo.py` 从 [Natural Earth 1:110m](https://www.naturalearthdata.com/)（公有领域）生成：等距圆柱投影 → 屏幕坐标 → Douglas-Peucker 简化（容差 0.55px），22 国共约 2500 个顶点，37 KB。

```bash
curl -o /tmp/ne110.geojson https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson
python3 tools/build_geo.py /tmp/ne110.geojson
```

邻接关系是**手工维护**的地理表（见脚本里的 `NEIGHBORS`），不是几何探测——几何判邻会漏掉岛国和海峡，导致图不连通。

### 球的位置怎么排的

地图只有 960px 宽，欧洲被压到 ~110px，8 个球必然打架。`Game.layout()` 用了一个贪心 max-min 布局：

1. 每个国家从 Natural Earth 的 `LABEL_X/Y` 取一个**落在国境内**的锚点；
2. 按国土面积从小到大排序（小国先挑，位置最紧张）；
3. 在锚点周围 56–78px 内取候选格点，优先选「离已放置的球最远、且在自己国境内」的点，同时用 `-1.15 × 离家距离` 抑制漂移；
4. 结果保证任意两球间距 ≥ 46px，被挤走的球会画一条细引线指回本土。

自检里对这条不变量有断言。

## 自检

```bash
# 无头跑 26 项断言（世界数据、排版、战斗、经济、终局、渲染、180 秒模拟）
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --disable-gpu --user-data-dir=/tmp/cp \
  --virtual-time-budget=20000 --dump-dom \
  http://127.0.0.1:8099/test.html | grep -o '<title>[^<]*'
```

或直接在浏览器打开 `/test.html`。

> 注意：`--virtual-time-budget` 不会真正驱动 `requestAnimationFrame`，所以自检里推演用的是固定步长 `game.update(1/60)`，而不是等 rAF。

## 素材与权利

- 代码、地图渲染、国旗绘制、球体表情、音效：本项目原创，程序化生成。
- 国界几何：Natural Earth，公有领域。
- 国旗图案：各国国旗本身属于公共领域符号（多数司法辖区），此处为几何简化重绘，非官方规范稿。
- 参考对象是 Poki 上的《Country Balls World War》（koro.games 开发，Unity 6 + IL2CPP 构建）。本仓库**不包含**该游戏的任何代码、贴图、音频或关卡数据，也不属于其衍生品。

如果你确实持有原素材的授权并希望完全一致，把贴图放进 `assets/` 并在 `assets/manifest.json` 里登记即可覆盖球面，详见 [assets/README.md](assets/README.md)。

## 已知差距

- 原作为 Unity 3D（WebGL2）构建，这里的 2D Canvas 是重实现，不是反编译还原，逐像素不可能一致；
- 数值手感按可观测行为调校（出兵比例、产兵速度、AI 节奏），并非原作真实数值；
- 没有原作的美术资源，因此球体造型、地图配色是「同风格」而非「同图」。
