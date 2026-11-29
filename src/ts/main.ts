import { createGL } from "./engine/gl";
import { Camera2D } from "./engine/camera";
import { MapRenderer, type MapMesh } from "./render/map-renderer";
import { loadScene } from "./replay/loader";
import { SceneReplay } from "./replay/renderer";
import { BackgroundImage, loadBackground } from "./replay/blit";
import { OverlayRenderer } from "./replay/overlay-renderer";
import { startGame } from "./game/game";
import { GameAudio } from "./game/audio";
import { loadProvinces } from "./game/provinces";
import { MapRenderer as ProvMapRenderer } from "./game/map-renderer";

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

if (params.get("game") === "1") {
  await startGame(gl, canvas, "assets", params.get("country") || "china");
  (window as unknown as { __READY__: boolean }).__READY__ = true;
  setInterval(() => { /* keep page alive */ }, 1000);
} else {
const sceneName = params.get("scene");
if (sceneName) {
  const base = `assets/scene/${sceneName}`;
  const baked = (params.has("replay") || sceneName === "menu") ? null : await loadBackground(gl, base);
  if (baked) {
    baked.draw();
    (window as unknown as { __REPLAY__: unknown }).__REPLAY__ = { setPan() {}, draw() { baked.draw(); }, probeRegion() { return []; } };
    (window as unknown as { __READY__: boolean }).__READY__ = true;
  } else {
  const menuBaked = sceneName === "menu" ? await loadBackground(gl, base) : null;
  const assets = menuBaked ? { scene: { draws: [] as unknown[] }, textures: {}, bufferIndex: {}, buffers: new Uint8Array() } as unknown as Awaited<ReturnType<typeof loadScene>> : await loadScene(base);
  const replay = menuBaked
    ? ({ draw() { menuBaked.draw(); }, setPan() {}, setUseStencil() {}, probeRegion() { return []; } } as unknown as import("./replay/renderer").SceneReplay)
    : new SceneReplay(gl, assets, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil"), overlayFaces: params.has("faces"), debugErrors: params.has("glerr"), samplerFix: params.has("samplerfix") });
  if (!menuBaked) await replay.loadTextures(base);
  if (menuBaked) menuBaked.draw();
  const only = params.get("only");
  const from = params.get("from"), to = params.get("to");
  const texFilter = params.get("tex");
  const skip = (params.get("skip") || "").split(",").filter(Boolean).map(Number);
  const front = (params.get("front") || "").split(",").filter(Boolean).map(Number);
  if (sceneName === "gameplay" && params.has("tint") && !menuBaked) {
    const draws = assets.scene.draws;
    let split = draws.findIndex((d) => d.program === 3471 || d.program === 3474 || d.program === 80 || d.program === 83);
    if (split < 0) split = draws.length;
    replay.draw(undefined, 0, split - 1);
    const map = await loadProvinces("assets", "china");
    const mr = new ProvMapRenderer(gl, map);
    const colors = new Float32Array(map.provinces.length * 3);
    map.provinces.forEach((p, i) => { colors[i * 3] = p.color[0]; colors[i * 3 + 1] = p.color[1]; colors[i * 3 + 2] = p.color[2]; });
    mr.draw(colors);
    replay.draw(undefined, split, draws.length - 1);
  } else {
    replay.draw(only == null ? undefined : Number(only), from == null ? undefined : Number(from), to == null ? undefined : Number(to), texFilter == null ? undefined : Number(texFilter), false, skip, front);
  }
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
  hud.textContent = "";
  (window as unknown as { __READY__: boolean }).__READY__ = true;
  (window as unknown as { __REPLAY__: SceneReplay }).__REPLAY__ = replay;
  if (sceneName === "menu") {
    const menuAudio = new GameAudio("assets");
    let themeStarted = false;
    canvas.addEventListener("pointerdown", () => { if (!themeStarted) { themeStarted = true; menuAudio.playTheme(); } }, { once: false });
    let selectedCountry = "china";
    let showingSelection = false;
    let scrolledReplay: SceneReplay | null = null;
    let scrolled2Replay: SceneReplay | null = null;
    let scrolled3Replay: SceneReplay | null = null;
    let scrolled1Replay: SceneReplay | null = null;
    let scrollNotches = 0;
    let scrolled = false;
    let scrollTarget = -1;
    let zoomedReplay: SceneReplay | null = null;
    let zoomed = false;
    const bgs = new Map<string, BackgroundImage>();
    const bgPending = new Map<string, Promise<BackgroundImage | null>>();
    const keyOf = (n: string) => n.replace(/^assets\/scene\//, "");
    const bgFor = (name: string): Promise<BackgroundImage | null> => {
      const key = keyOf(name);
      if (bgs.has(key)) return Promise.resolve(bgs.get(key)!);
      const inflight = bgPending.get(key);
      if (inflight) return inflight;
      const p = loadBackground(gl, `assets/scene/${key}`).then((img) => {
        if (img) bgs.set(key, img);
        bgPending.delete(key);
        return img;
      });
      bgPending.set(key, p);
      return p;
    };
    const paint = (name: string, fallback?: { draw(): void } | null) => {
      const img = bgs.get(keyOf(name));
      if (img) img.draw();
      else fallback?.draw();
    };
    void bgFor("menu");
    for (const n of ["menu_scrolled1", "menu_scrolled", "menu_scrolled2", "menu_scrolled3", "menu_zoomed"]) void bgFor(n);
    const staticMode = params.has("static");
    const animFrames: SceneReplay[] = [];
    const animNames: string[] = [];
    let animIdx = 0;
    if (!staticMode) {
      void (async () => {
        for (const n of ["menu_f104", "menu_f108", "menu_f112", "menu_f116", "menu_f120", "menu_f124", "menu_f128"]) {
          const img = await bgFor(n);
          if (img) { animNames.push(n); (window as any).__ANIM_N__ = animNames.length; continue; }
          try {
            const ab = `assets/scene/${n}`;
            const a = await loadScene(ab);
            const r = new SceneReplay(gl, a, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil") });
            await r.loadTextures(ab);
            animFrames.push(r);
            (window as any).__ANIM_N__ = animFrames.length;
          } catch { /* optional animation frame */ }
        }
      })();
      window.setInterval(() => {
        if (zoomed || scrolled || showingSelection || (!animFrames.length && !animNames.length)) return;
        if (animNames.length) paint(animNames[animIdx % animNames.length]);
        else paint("__none__", animFrames[animIdx % animFrames.length]);
        animIdx++;
        (window as any).__ANIM_TICK__ = ((window as any).__ANIM_TICK__ || 0) + 1;
      }, 120);
    }
    const loadReplay = async (base: string, slot: "s0" | "s1" | "s2" | "s3"): Promise<SceneReplay | null> => {
      try {
        if (slot === "s0" && scrolled1Replay) return scrolled1Replay;
        if (slot === "s1" && scrolledReplay) return scrolledReplay;
        if (slot === "s2" && scrolled2Replay) return scrolled2Replay;
        if (slot === "s3" && scrolled3Replay) return scrolled3Replay;
        const a = await loadScene(base);
        const r = new SceneReplay(gl, a, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil") });
        await r.loadTextures(base);
        if (slot === "s0") scrolled1Replay = r; else if (slot === "s1") scrolledReplay = r; else if (slot === "s2") scrolled2Replay = r; else scrolled3Replay = r;
        return r;
      } catch { return null; }
    };
    const showScrolled = async (which: 0 | 1 | 2 | 3) => {
      scrollTarget = which;
      const nm = which === 0 ? "menu_scrolled1" : which === 3 ? "menu_scrolled3" : which === 2 ? "menu_scrolled2" : "menu_scrolled";
      const sImg = await bgFor(nm);
      if (sImg) {
        if (scrollTarget !== which) return;
        sImg.draw();
        (window as unknown as { __SCROLL_DRAWN__?: number }).__SCROLL_DRAWN__ = which;
        return;
      }
      const r = which === 0
        ? await loadReplay("assets/scene/menu_scrolled1", "s0")
        : which === 3
        ? await loadReplay("assets/scene/menu_scrolled3", "s3")
        : which === 2
        ? await loadReplay("assets/scene/menu_scrolled2", "s2")
        : await loadReplay("assets/scene/menu_scrolled", "s1");
      if (scrollTarget !== which) return;
      const name = which === 0 ? "menu_scrolled1" : which === 3 ? "menu_scrolled3" : which === 2 ? "menu_scrolled2" : "menu_scrolled";
      await bgFor(name);
      paint(name, r);
      (window as unknown as { __SCROLL_DRAWN__?: number }).__SCROLL_DRAWN__ = which;
    };
    const showZoomed = async () => {
      const zImg = await bgFor("menu_zoomed");
      if (zImg) {
        zImg.draw();
        (window as unknown as { __ZOOM_DRAWN__?: boolean }).__ZOOM_DRAWN__ = true;
        return;
      }
      try {
        if (!zoomedReplay) {
          const zb = "assets/scene/menu_zoomed";
          const a = await loadScene(zb);
          zoomedReplay = new SceneReplay(gl, a, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil") });
          await zoomedReplay.loadTextures(zb);
        }
        await bgFor("menu_zoomed");
        paint("menu_zoomed", zoomedReplay);
        (window as unknown as { __ZOOM_DRAWN__?: boolean }).__ZOOM_DRAWN__ = true;
      } catch { /* no zoomed scene */ }
    };
    canvas.addEventListener("wheel", (e) => {
      scrollNotches = Math.max(0, scrollNotches + (e.deltaY > 0 ? 1 : -1));
      scrolled = scrollNotches >= 2;
      if (scrollNotches >= 20) void showScrolled(3);
      else if (scrollNotches === 1) void showScrolled(0);
      else if (scrollNotches >= 8) void showScrolled(2);
      else if (scrolled) void showScrolled(1);
      else if (scrollNotches === 0) paint("menu", replay);
    }, { passive: true });
    const selCache = new Map<string, SceneReplay>();
    const drawSelected = async (name: string) => {
      const selBase = `assets/scene/menu_${name}`;
      showingSelection = true;
      const img = await bgFor(selBase);
      if (img) { img.draw(); return; }
      try {
        let r = selCache.get(name);
        if (!r) {
          const a = await loadScene(selBase);
          r = new SceneReplay(gl, a, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil") });
          await r.loadTextures(selBase);
          selCache.set(name, r);
        }
        showingSelection = true;
        (window as any).__SEL_BG__ = !!(bgs.get(keyOf(selBase)));
        await bgFor(selBase);
        (window as any).__SEL_BG2__ = !!(bgs.get(keyOf(selBase)));
        paint(selBase, r);
      } catch { /* no captured selection scene for this country */ }
    };
    const rows: [number, number, string][] = [[378, 408, "australia"], [408, 438, "brazil"], [438, 468, "canada"], [468, 500, "china"], [500, 532, "russia"]];
    const BALL_HITS: { x: number; y: number; name: string }[] = [
      { x: 209, y: 151, name: "canada" },
      { x: 741, y: 161, name: "russia" },
      { x: 208, y: 213, name: "united_states" },
      { x: 729, y: 258, name: "china" },
      { x: 340, y: 385, name: "brazil" },
      { x: 821, y: 435, name: "australia" },
    ];
    const ZOOM_BALL_HITS: { x: number; y: number; name: string }[] = [
      { x: 193, y: 473, name: "brazil" },
      { x: 441, y: 267, name: "algeria" },
    ];
    document.getElementById("zin")?.addEventListener("click", () => { zoomed = true; void showZoomed(); });
    document.getElementById("zout")?.addEventListener("click", () => { zoomed = false; showingSelection = false; paint("menu", replay); });
    canvas.addEventListener("pointerdown", (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left) * (960 / rect.width);
      const y = (e.clientY - rect.top) * (600 / rect.height);
      const activeRows: [number, number, string][] = scrollNotches >= 20
        ? [[378, 408, "angola"], [408, 438, "anguilla"], [438, 468, "antigua"], [468, 500, "argentina"], [500, 532, "armenia"]]
        : scrollNotches >= 8
        ? [[378, 408, "united_states"], [408, 438, "afghanistan"], [438, 468, "aland_islands"], [468, 500, "albania"], [500, 532, "algeria"]]
        : scrolled
        ? [[378, 408, "brazil"], [408, 438, "canada"], [438, 468, "china"], [468, 500, "russia"], [500, 532, "united_states"]]
        : rows;
      if (x > 22 && x < 50 && y > 68 && y < 104) { zoomed = true; void showZoomed(); return; }
      if (x > 22 && x < 50 && y > 110 && y < 146) { zoomed = false; paint("menu", replay); return; }
      if (zoomed) {
        for (const b of ZOOM_BALL_HITS) {
          if ((x - b.x) ** 2 + (y - b.y) ** 2 < 26 * 26) { selectedCountry = b.name; void drawSelected(b.name); return; }
        }
        return;
      }
      for (const b of BALL_HITS) {
        if ((x - b.x) ** 2 + (y - b.y) ** 2 < 22 * 22) { selectedCountry = b.name; void drawSelected(b.name); return; }
      }
      const ry = scrollNotches === 1 ? y + 15 : y;
      for (const [y0, y1, name] of activeRows) {
        if (x > 338 && x < 632 && ry >= y0 && ry <= y1) { (window as any).__SEL_CLICK__ = name; selectedCountry = name; void drawSelected(name); return; }
      }
      if (y < 330 && x > 60 && x < 940) { zoomed = true; void showZoomed(); return; }
      if (x > 330 && x < 632 && y > 520 && y < 582) { const ui = new URLSearchParams(location.search).get("ui"); location.href = `?game=1&country=${selectedCountry}${ui ? `&ui=${ui}` : ""}`; }
    });
  }
  (window as unknown as { __PROBE__: (x: number, y: number, w: number, h: number) => unknown }).__PROBE__ = (x, y, w, h) => { replay.setUseStencil(false); return replay.probeRegion(x, y, w, h); };
  }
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
}
