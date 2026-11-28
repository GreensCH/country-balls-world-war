import { createGL } from "./engine/gl";
import { Camera2D } from "./engine/camera";
import { MapRenderer, type MapMesh } from "./render/map-renderer";
import { loadScene } from "./replay/loader";
import { SceneReplay } from "./replay/renderer";
import { OverlayRenderer } from "./replay/overlay-renderer";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const hud = document.getElementById("hud") as HTMLDivElement;
const gl = createGL(canvas);

const params = new URLSearchParams(location.search);
const fit = (params.get("fit") as "contain" | "cover" | "width" | "height" | null) ?? "contain";
const zoom = Number(params.get("zoom") ?? 1);
const offsetX = Number(params.get("ox") ?? 0);
const offsetY = Number(params.get("oy") ?? 0);
const bg = (params.get("bg") ?? "d8dcdd").match(/../g)!.map((h) => parseInt(h, 16) / 255);
const flipY = params.get("flipY") === "1";
const land = (params.get("land") ?? "ffffff").match(/../g)!.map((h) => parseInt(h, 16) / 255);

async function loadMesh(url: string): Promise<MapMesh> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`mesh load failed: ${response.status} ${url}`);
  return (await response.json()) as MapMesh;
}

const sceneName = params.get("scene");
if (sceneName) {
  const base = `assets/scene/${sceneName}`;
  const assets = await loadScene(base);
  const replay = new SceneReplay(gl, assets, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil"), overlayFaces: params.has("faces"), debugErrors: params.has("glerr"), samplerFix: params.has("samplerfix") });
  await replay.loadTextures(base);
  const only = params.get("only");
  const from = params.get("from"), to = params.get("to");
  const texFilter = params.get("tex");
  const skip = (params.get("skip") || "").split(",").filter(Boolean).map(Number);
  const front = (params.get("front") || "").split(",").filter(Boolean).map(Number);
  replay.draw(only == null ? undefined : Number(only), from == null ? undefined : Number(from), to == null ? undefined : Number(to), texFilter == null ? undefined : Number(texFilter), false, skip, front);
  if (!only && !from && !to && !texFilter) {
    const overlays = new OverlayRenderer(gl);
    await overlays.load(base);
    const renderFull = (skipList: number[]) => {
      replay.draw(undefined, undefined, undefined, undefined, false, skipList);
      overlays.draw();
    };
    renderFull(skip);
    (window as unknown as { __RENDER__: (skipList: number[]) => string }).__RENDER__ = (skipList: number[]) => {
      renderFull(skipList);
      return canvas.toDataURL("image/png");
    };
    (window as unknown as { __DRAW_ONLY__: (index: number) => string }).__DRAW_ONLY__ = (index: number) => {
      replay.draw(index);
      return canvas.toDataURL("image/png");
    };
  }
  (window as unknown as { __REDRAW__: (n?: number) => void }).__REDRAW__ = (n?: number) => replay.draw(n);
  hud.textContent = `scene ${sceneName}: ${assets.scene.draws.length} draws · ${Object.keys(assets.textures).length} textures · ${Object.keys(assets.scene.programs).length} programs`;
  (window as unknown as { __READY__: boolean }).__READY__ = true;
  (window as unknown as { __REPLAY__: SceneReplay }).__REPLAY__ = replay;
  (window as unknown as { __PROBE__: (x: number, y: number, w: number, h: number) => unknown }).__PROBE__ = (x, y, w, h) => { replay.setUseStencil(false); return replay.probeRegion(x, y, w, h); };
} else {
const mesh = await loadMesh("assets/extracted/vector-batch-1.json");
if (flipY) for (let i = 1; i < mesh.verts.length; i += 2) mesh.verts[i] = -mesh.verts[i];
const renderer = new MapRenderer(gl, mesh);
const camera = new Camera2D({
  viewWidth: canvas.width,
  viewHeight: canvas.height,
  bbox: mesh.bbox,
  fit,
  zoom,
  offsetX,
  offsetY,
});

function frame(): void {
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(bg[0], bg[1], bg[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  renderer.draw(camera, [land[0], land[1], land[2], 1]);
  const stats = renderer.stats();
  hud.textContent = `${mesh.name} · ${stats.vertices} verts · ${stats.triangles} tris · ${camera.scale.toFixed(1)} px/unit · fit=${fit} zoom=${zoom}`;
}

frame();
(window as unknown as { __READY__: boolean }).__READY__ = true;
}
