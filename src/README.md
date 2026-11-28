# Source rebuild (TypeScript + WebGL2)

这是《Country Balls: World War》的**源码复刻工程**，不依赖原版 wasm/framework，用解包素材与自写渲染器重建。

## 运行

```bash
node src/build.mjs          # 编译 TS -> src/dist/main.js
node tools/serve.mjs 8788 . # 起静态服务
# 打开 http://127.0.0.1:8788/src/
```

URL 参数可用于对齐实验：`?fit=contain|cover|width|height&zoom=1.2&ox=0&oy=0&bg=d8dcdd&land=ffffff&flipY=1`。

## 当前状态（M1 + M2 场景回放）

`?scene=menu` 会加载 `assets/scene/menu/` 的场景数据（1,042 draw call、663 个缓冲、258 张贴图、7 个原版 shader），
用自写 WebGL2 引擎回放菜单帧。效果见 [docs/img/replay-menu.png](../docs/img/replay-menu.png)。

当前与原版 `00_menu` 的差异：**16.05% 像素不同，MAD 4.80**（首版为 31.32%）。文字、搜索框、列表、START 已能正确渲染；
剩余差异集中在国旗球脸部/阴影、白色国界线、列表遮罩与左上角缩放按钮图标。

## M1：渲染骨架

- WebGL2 上下文、可复用 shader program、正交相机（`ts/engine/`）；
- 三角网格渲染器（`ts/render/map-renderer.ts`）；
- 一份从原版 GPU 顶点缓冲导出的矢量网格（`assets/extracted/vector-batch-1.json`，7,043 顶点 / 6,921 三角形）；
- 页面 `src/index.html` 渲染该网格，并显示相机/网格统计。

**尚未实现**：菜单 UI、文字、国旗球、地图分区着色、游戏逻辑、帧对比。当前页面只是渲染管线的验证切片，不是可玩的游戏。

## 结构

```
src/
  index.html
  css/app.css
  build.mjs                 esbuild 打包
  ts/
    main.ts                 启动、URL 参数、渲染循环
    engine/gl.ts            WebGL2 上下文与 program
    engine/camera.ts        正交相机（世界 <-> 屏幕）
    render/map-renderer.ts  网格渲染
  assets/extracted/         从原版导出的几何数据
```

## 路线图

1. **M1 渲染骨架**（已完成）：WebGL2、相机、网格、构建流程。
2. **M2 场景回放**：把原版一帧的 draw list（网格 + ObjectToWorld/MatrixVP + 颜色 + 贴图）导出为场景数据，用本引擎复现，作为视觉基准。
3. **M3 UI/文字**：TMP SDF 文字、九宫格面板、按钮、列表。
4. **M4 玩法**：地图分区、兵力、拖拽出兵、AI、镜头。
5. **M5 验证**：确定性采集 + 逐帧差异报告（与原版帧对比）。

详见 [docs/REBUILD.md](../docs/REBUILD.md)。
