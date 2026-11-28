# 源码复刻：现状、发现与路线

## 结论先行

原版是 Unity 6（6000.3.10f1）+ IL2CPP + WebGL2 的商业游戏，菜单一帧就有 **1,042 次 draw call**、**7,425 个 GameObject**、**2,919 个 SpriteRenderer**、**225 个 TMP 文本**、**174 个 Animation**、**75 个粒子系统**。地图不是一张贴图，而是由**按地区拆分的矢量网格**逐块绘制，每块带独立的 `ObjectToWorld` / `MatrixVP` / 颜色 / 贴图。把这一切用源码重写到"逐帧像素一致"，等价于重写 Unity 的 2D 渲染管线和游戏逻辑，不是一两个里程碑能完成的。

本仓库已开始按"解包 → 场景回放 → 逐步替换为自有逻辑"的路线推进。

## 证据图

| 图 | 说明 |
| --- | --- |
| ![region meshes](img/region-meshes.png) | 从一帧中导出的部分网格（按各自包围盒归一化显示），可见国家/地区轮廓 |
| ![replay](img/replay-partial.png) | 用捕获的 `ObjectToWorld × MatrixVP` 回放这些网格：北美、澳洲、印尼落在与菜单截图一致的位置 |
| ![engine](img/engine-mesh.png) | 自写 WebGL2 引擎渲染导出的网格批次（M1） |

## 已经验证的事实

| 发现 | 证据 |
| --- | --- |
| 地图由矢量网格拼成 | `tools/research/probe_uniforms.mjs` 捕获到每块网格的 `ObjectToWorld`、`MatrixVP`、`_Color`、`_RendererColor`；按矩阵回放后，北美、澳洲、印尼等板块落在与截图一致的位置 |
| 菜单一帧约 1,042 draw call | 同一帧捕获，含 UI、文字、国旗球、地图分区 |
| 地图网格顶点格式 | 位置 `float3` + 颜色 `ubyte4` + UV `float2`（stride 24），或 Unity 内部 76 字节交错格式 |
| 地图素材不是单张纹理 | 纹理清单 363 张，无世界地图；`World-01..15` 精灵的纹理指针为空，实际由矢量网格绘制 |
| 文字是 TMP SDF | 225 个 TextMeshProUGUI、字体图集 1024×1024、`Anton SDF`/`Bangers SDF` 材质 |
| 逻辑在 wasm 里 | IL2CPP 元数据有 1,019 个脚本名（`GameInstance`、`Region`、`ProvinceBase` 等），但方法体只在 26MB wasm 中 |

## M2 进展：整帧场景回放（2026-11-28）

已把菜单一帧完整导出为可回放场景：

| 数据 | 数量 |
| --- | ---: |
| draw call | 1,042 |
| 顶点/索引缓冲 | 663 个（4.2 MB） |
| 贴图（含 DXT5/DXT1 解压） | 255 张（11 MB） |
| Shader program（原版 GLSL 300 es 源码） | 7 个 |

自写 WebGL2 引擎 `src/ts/replay/` 用原版 shader、原版矩阵/颜色 uniform 和贴图回放该帧，结果见
[replay-menu.png](img/replay-menu.png)：世界地图、国家配色、国旗球、标题文字、搜索框、国家列表、START 均已出现。

与原版 `00_menu` 帧的差异：**17.38% 像素不同，MAD 7.59**（本轮从 31.32% 降下来）。已修复：

- TMP 字体图集（Alpha8，1024×1024）按原始 GL 行序导出，文字不再错位；
- 顶点/索引缓冲改为在帧结束后用 `getBufferSubData` 直接读回，文本/UI 的动态 buffer 不再缺失；
- `_ClipRect` 的 Infinity 统一钳制，避免文字被整体裁掉。

剩余缺口（按差异热力图）：

- 国旗球的“脸”与阴影层（部分贴图/遮罩未回放）；
- 白色国界线与部分陆地块；
- UI 列表的 RectMask2D/滚动裁剪（回放里多出几行、START 位置偏低）；
- 左上角缩放按钮的图标。

## 模板（stencil）与遮罩：本轮定位到的问题

菜单帧里 **476 个 draw 开启模板测试**，模式很清晰：

- mask 写入：`stencilFunc(ALWAYS, 0, 255)` + `stencilOp(KEEP, KEEP, INCR)` + `colorMask(false,false,false,false)`；
- 内容测试：`stencilFunc(EQUAL, 1, 127)` + `stencilMask(0)`；
- 3 次 `clear`：首帧清 color+depth+stencil、列表中段清 depth+stencil、帧尾清 color。

问题已定位：把 `stencilFuncSeparate(GL_BACK, …)` / `stencilOpSeparate(GL_BACK, …)` 换成非 separate 的 `stencilFunc` / `stencilOp` 后，`INVALID_OPERATION` 全部消失（ANGLE/SwiftShader 对 back-face separate 状态 + MSAA 的组合报错）。列表裁剪随之恢复，差异从 **17.38% 降到 16.05%，MAD 从 7.59 降到 4.80**。

剩余缺口：部分国旗球的脸/帽子层、白色国界线、左上角缩放按钮图标。

## 已交付的源码骨架（M1）

- `src/ts/engine/gl.ts`：WebGL2 上下文、shader 编译、uniform 查询；
- `src/ts/engine/camera.ts`：正交相机，世界坐标 ↔ 屏幕坐标；
- `src/ts/render/map-renderer.ts`：索引三角网格渲染；
- `src/assets/extracted/vector-batch-1.json`：从 GPU 顶点缓冲导出的 7,043 顶点网格；
- `src/build.mjs` + esbuild 构建，`src/index.html` 可直接跑。

验证：`node src/build.mjs && node tools/serve.mjs 8788 .`，打开 `http://127.0.0.1:8788/src/`，页面渲染网格并显示统计。

## 研究工具（tools/research）

| 脚本 | 用途 |
| --- | --- |
| `probe_gl5.mjs` | 捕获菜单帧的 draw call、顶点缓冲、纹理绑定 |
| `probe_uniforms.mjs` | 捕获每个 draw 的 `ObjectToWorld` / `MatrixVP` / 颜色，导出 `/tmp/gl-uni.json` |
| `probe_tex.mjs` | 枚举并回读当前帧使用的纹理 |
| `debug_gl*.mjs` | 渲染循环 / GL 调用计数诊断 |

这些脚本依赖 `tools/lib_frames.mjs` 的确定性时钟（冻结 `performance.now` / `Date` / `Math.random`，手动泵 `requestAnimationFrame`）。

## 下一步（按优先级）

1. **场景回放（M2）**：把一帧的 draw list 导出为 `scene.json`（网格、矩阵、颜色、贴图、混合模式），用本引擎复现菜单画面；这是后续所有对比的视觉基准。
2. **贴图提取**：当前纹理回读返回黑色，需要改为在 `texSubImage2D` 时直接复制像素数据，或修正 FBO 回读格式。
3. **UI 与文字（M3）**：用原版 TMP 图集与字形表重建文字；九宫格面板与按钮。
4. **玩法（M4）**：分区数据、兵力、出兵、AI、镜头推进；参考原版可观测行为，而不是反编译逻辑。
5. **验证（M5）**：沿用 `tools/verify.mjs` 的确定性采集与逐帧比对，量化源码版与原版的差异。

## 诚实的预期

即使完成 M2–M5，源码版与原版的动态帧也不可能 100% 一致：Unity 的粒子、动画曲线、TMP 排版、浮点与更新顺序都会被替换。M2 的静态回放可以做到接近像素级，但那是"场景回放"，不是"游戏逻辑复刻"。若目标是**可二次开发**，这条路线成立；若目标是**逐帧 100% 一致**，只有保留原版运行时才能做到。
