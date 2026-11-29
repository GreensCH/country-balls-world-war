import { loadProvinces, type ProvinceMap } from "./provinces";
import { MapRenderer } from "./map-renderer";
import { loadScene } from "../replay/loader";
import { GameAudio } from "./audio";
import { SceneReplay } from "../replay/renderer";
import { BackgroundImage, loadBackground } from "../replay/blit";
import { BallRenderer } from "./ball-renderer";
import { EdgeRenderer } from "./edge-renderer";

const NEUTRAL = [1, 1, 1];
const BLUE = [0.27, 0.49, 0.75];
const RED = [0.85, 0.34, 0.32];
const SELECT = [1.0, 0.83, 0.32];
const THIRD = [0.55, 0.42, 0.72];

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let sfxMuted = false;
try { sfxMuted = localStorage.getItem("cbww.mute") === "1"; } catch { /* ignore */ }
const gameAudio = new GameAudio("assets");
function sfx(kind: "click" | "attack" | "capture" | "warn") {
  if (sfxMuted) return;
  if (kind === "click") gameAudio.play("click", 0.4);
  else if (kind === "attack") gameAudio.play(["attack1", "attack2", "attack3"][Math.floor(Math.random() * 3)], 0.45);
  else if (kind === "capture") gameAudio.play("get", 0.5);
  else gameAudio.play("damage1", 0.4);
}

const SHOW_EDGES = new URLSearchParams(location.search).get("edges") === "1";
const BALL_SHADE = false;
const BALL_OUTLINE = true;
const BALL_SCALE = Number(new URLSearchParams(location.search).get("bs") || 1);
const NY_OFF = Number(new URLSearchParams(location.search).get("ny") || 6);
const NUM_ALL = new URLSearchParams(location.search).get("nums") === "1";
const FACE_REPLAY = new URLSearchParams(location.search).get("face") === "1";
const FACE_MASKS = new URLSearchParams(location.search).get("fm") === "1";

export async function startGame(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement, base: string, country = "china"): Promise<void> {
  const hideUi = new URLSearchParams(location.search).get("ui") !== "1";
  const noBg = new URLSearchParams(location.search).get("nobg") === "1";
  const replayMode = new URLSearchParams(location.search).get("mode") === "replay" || new URLSearchParams(location.search).has("tscene");
  const noEvents = new URLSearchParams(location.search).has("noevents");
  const aiLevel = (new URLSearchParams(location.search).get("ai") || "normal") as "easy" | "normal" | "hard";
  const mode = (new URLSearchParams(location.search).get("mode") || "conquest") as "conquest" | "timed";
  const timeLimit = Math.max(10, Number(new URLSearchParams(location.search).get("limit") || 180));
  const AI = {
    easy: { interval: 30.0, chance: 0.15, growth: 0.4 },
    normal: { interval: 20.0, chance: 0.2, growth: 0.5 },
    hard: { interval: 10.0, chance: 0.4, growth: 0.7 },
  }[aiLevel];
  const MAP_ALIAS: Record<string, string> = { united_states: "usa", us: "usa", uk: "china" };
  const wantedMap = new URLSearchParams(location.search).get("map") || MAP_ALIAS[country] || country;
  let mapName = wantedMap;
  let map: ProvinceMap;
  try {
    map = await loadProvinces(base, wantedMap);
  } catch {
    mapName = "china";
    map = await loadProvinces(base, "china");
  }
  let palette: { player: number[]; enemy: number[]; enemyFlag?: string; third?: number[]; thirdFlag?: string } = { player: [0.85, 0.34, 0.32], enemy: [0.27, 0.49, 0.75] };
  try {
    const maps = await fetch(`${base}/map/maps.json`).then((r) => r.json());
    if (maps[mapName]) palette = maps[mapName];
  } catch { /* defaults */ }
  const renderer = new MapRenderer(gl, map);
  // Static background layer from the captured gameplay frame (white land + gray borders only).
  let bgReplay: SceneReplay | null = null;
  let bgImage: BackgroundImage | null = null;
  let bgSceneName = "";
  const SCENE_PAN: Record<string, [number, number]> = { canada60: [0, 0], russia60: [0, 0], australia60: [0, 0] };
  let bgSkip: number[] = [];
  const bgExtra: { replay?: SceneReplay; img?: BackgroundImage; skip?: number[]; at: number }[] = [];
  let bgStart = 0;
  const ballAnchors = new Map<number, { x: number; y: number; size: number }>();
  let anchorsLoaded = false;
  try {
    const anchorData = await fetch(`${base}/map/${mapName}/anchors.json`).then((r) => r.ok ? r.json() : null);
    if (anchorData) {
      for (const [k, v] of Object.entries(anchorData)) ballAnchors.set(Number(k), v as { x: number; y: number; size: number });
      anchorsLoaded = ballAnchors.size > 0;
    }
  } catch { /* no anchors for this map */ }
  try {
    const SCENE_ALIAS: Record<string, string> = { usa: "usa60", afghanistan: "gp-af", brazil: "brazil60", canada: "canada60", russia: "russia60", australia: "australia60" };
    const bgScene = new URLSearchParams(location.search).get("tscene") || (mapName === "china" ? "gameplay60" : SCENE_ALIAS[mapName] || mapName);
    bgImage = (!replayMode || noBg) ? null : await loadBackground(gl, `${base}/scene/${bgScene}`);
    const sceneAssets = (bgImage || noBg || !replayMode) ? null : await loadScene(`${base}/scene/${bgScene}`);
    bgSceneName = bgScene;
    if (sceneAssets) {
      bgReplay = new SceneReplay(gl, sceneAssets, { skipClear: true });
      await bgReplay.loadTextures(`${base}/scene/${bgScene}`);
      const keep = new Set<number>();
      sceneAssets.scene.draws.forEach((_, i) => keep.add(i));
      bgSkip = sceneAssets.scene.draws.map((_, i) => i).filter((i) => !keep.has(i));
      (window as any).__BGINFO__ = { total: sceneAssets.scene.draws.length, skip: bgSkip.length };
    } else {
      (window as any).__BGINFO__ = { total: 0, skip: 0, baked: true };
    }
    if (replayMode && !new URLSearchParams(location.search).get("tscene") && mapName === "china") {
      const SLICES: [string, number][] = [["gp36", 0.5], ["gp84", 1.2], ["gp108", 1.6], ["gp120", 1.9], ["gp150", 2.2], ["gp180", 2.8], ["gp240", 3.5], ["gp300", 4.5], ["gp360", 5.8], ["gp600", 8], ["gp720", 11], ["gp900", 13], ["gp1200", 18], ["gp1500", 24], ["gp1800", 28], ["gp2400", 36], ["gp3000", 48], ["gp3600", 55], ["gp4200", 65], ["gp4800", 76], ["gp5400", 85], ["gp7200", 110], ["gp10800", 150], ["gp14400", 200], ["gp18000", 260], ["gp21600", 320], ["gp420", 6], ["gp1020", 14], ["gp1620", 23], ["gp2520", 36], ["gp5700", 81], ["gp1980", 28], ["gp5100", 72], ["gp10500", 149], ["gp13800", 196], ["gp5880", 90], ["gp7800", 120], ["gp10380", 160], ["gp17400", 275], ["gp12900", 202], ["gp14700", 232], ["gp16500", 262], ["gp18300", 292], ["gp9000", 135], ["gp12000", 190], ["gp15600", 248], ["gp19200", 305], ["gp20400", 322], ["gp9600", 148], ["gp6600", 100], ["gp9660", 152], ["gp11400", 182], ["gp8400", 132], ["gp19800", 315], ["gp21000", 342]];
      const loading = new Set<string>();
      const loadSlice = async (n: string, at: number) => {
        loading.add(n);
        try {
          const img = await loadBackground(gl, `${base}/scene/${n}`);
          if (img) { bgExtra.push({ img, at }); return; }
          const a = await loadScene(`${base}/scene/${n}`);
          const r = new SceneReplay(gl, a, { skipClear: true });
          await r.loadTextures(`${base}/scene/${n}`);
          bgExtra.push({ replay: r, skip: [], at });
        } catch { /* optional time-slice */ }
      };
      // eagerly load the first few frames so the opening animation is smooth, then stream on demand
      for (const [n, at] of SLICES.slice(0, 3)) void loadSlice(n, at);
      (window as any).__SLICE_KICK__ = (el: number) => {
        for (const [n, at] of SLICES) {
          if (at <= el + 4 && !loading.has(n) && !bgExtra.some((e) => e.at === at)) void loadSlice(n, at);
        }
      };
    }
    // Ball anchors from the captured frame: exact original positions/sizes.
    const mul4 = (a: number[], b: number[]) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
    const xf4 = (m: number[], x: number, y: number, z: number) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w]; };
    if (!anchorsLoaded && sceneAssets) for (const d of sceneAssets.scene.draws) {
      if (d.kind === "clear" || d.program !== 3474) continue;
      const flag = (d.textures || []).find((t) => t.target === 3553 && sceneAssets.textures[t.id]?.w === 256);
      if (!flag || d.count < 20 || d.count > 400) continue;
      const pos = d.attrs.find((a) => a.size === 3 && a.type === 5126);
      const bi2 = pos ? sceneAssets.bufferIndex[pos.buffer] : null;
      const pb = bi2 ? sceneAssets.buffers.subarray(bi2.offset, bi2.offset + bi2.length) : null;
      const o2w = d.uniforms["hlslcc_mtx4x4unity_ObjectToWorld[0]"]?.value;
      const vp = d.uniforms["hlslcc_mtx4x4unity_MatrixVP[0]"]?.value;
      if (!pb || !o2w || !vp || !pos) continue;
      const dv = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
      const m = mul4(vp, o2w);
      const stride = pos.stride || 12, off = pos.offset || 0, n = Math.min(80, Math.floor((pb.length - off) / stride));
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i < n; i++) { const o = off + i * stride; if (o + 12 > pb.length) break; const [x, y] = xf4(m, dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)); const sx = (x * 0.5 + 0.5) * 960, sy = (1 - (y * 0.5 + 0.5)) * 600; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
      if (x1 - x0 < 8 || y1 - y0 < 8) continue;
      const cxs = (x0 + x1) / 2, cys = (y0 + y1) / 2, sz = Math.max(x1 - x0, y1 - y0);
      let best = -1, bd = 1e9;
      for (const p of map.provinces) {
        const sc = renderer.screenOf(p.id);
        const dist = (sc[0] - cxs) ** 2 + (sc[1] - cys) ** 2;
        if (dist < bd) { bd = dist; best = p.id; }
      }
      if (best >= 0 && bd < 3600) ballAnchors.set(best, { x: cxs, y: cys, size: sz });
    }
  } catch { bgReplay = null; }
  const edges = new EdgeRenderer(gl, map, renderer.screenCoords());
  const balls = new BallRenderer(gl);
  const FLAGS = ["china", "russia", "usa", "mongolia", "canada", "brazil", "australia", "turkey", "france", "southkorea", "afghanistan", "algeria"];
  for (const f of FLAGS) await balls.loadTexture(f, `${base}/map/flags/${f}.png`);
  const enemyFlag = palette.enemyFlag || "mongolia";
  if (!FLAGS.includes(enemyFlag)) await balls.loadTexture(enemyFlag, `${base}/map/flags/${enemyFlag}.png`);
  const thirdFlag = palette.thirdFlag || enemyFlag;
  if (!FLAGS.includes(thirdFlag)) await balls.loadTexture(thirdFlag, `${base}/map/flags/${thirdFlag}.png`);
  await balls.loadTexture("eyes", `${base}/map/ui/eyes.png`);
  await balls.loadTexture("mouth", `${base}/map/ui/mouth.png`);
  const owner = new Uint8Array(map.provinces.length);
  const troops = new Float32Array(map.provinces.length);
  const rnd = mulberry(1337);
  const close = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 0.12;
  for (const p of map.provinces) {
    owner[p.id] = close(p.color, palette.player) ? 2
      : close(p.color, palette.enemy) ? 1
      : palette.third && close(p.color, palette.third) ? 3 : 0;
    troops[p.id] = owner[p.id] === 0 ? 0 : 10;
  }
  let selected = -1;
  const SAVE_KEY = `cbww.save.v2.${mapName}`;
  let savedCardLevels: number[] | null = null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw && !location.search.includes("new=1")) {
      const data = JSON.parse(raw) as { owner: number[]; troops: number[]; country: string; cards?: number[] };
      if (data.owner?.length === owner.length && data.country === country) {
        for (let i = 0; i < owner.length; i++) { owner[i] = data.owner[i]; troops[i] = data.troops[i]; }
        if (data.cards) savedCardLevels = data.cards;
      }
    }
  } catch { /* ignore corrupt save */ }
  let drag: { from: number; x: number; y: number; moved: boolean } | null = null;
  let hover: [number, number] | null = null;
  let bonusUntil = 0;
  let eventOpen = false;
  const events: { kind: string; from?: number; to?: number; province?: number; owner?: number; at: number }[] = [];
  let nextEventAt = 20;
  let startedAt = performance.now();
  let gameOver = false;
  let growthUntil = 0;
  let streak = 0;
  let lastThreat = 0;
  let lastThreatSfx = 0;
  let streakUntil = 0;
  let nextAttackUntil = 0;
  const flights: { from: number; to: number; t0: number; tex: string }[] = [];
  const battles: { from: number; to: number; rate: number; hold?: number; press?: number }[] = [];
  const floats: { x: number; y: number; text: string; color: string; t0: number }[] = [];
  const flashes: { id: number; until: number }[] = [];
  const shakes: { id: number; until: number }[] = [];

  const colors = new Float32Array(map.provinces.length * 3);
  const initialOwner = new Uint8Array(map.provinces.length);
  const save = () => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ owner: [...owner], troops: [...troops].map((t) => +t.toFixed(1)), country, cards: cards.map((c) => c.level) })); } catch { /* quota */ }
  };
  initialOwner.set(owner);
  const changed = () => {
    const s = new Set<number>();
    for (let i = 0; i < owner.length; i++) if (owner[i] !== initialOwner[i]) s.add(i);
    return s;
  };
  const refresh = () => {
    for (const p of map.provinces) {
      const c = owner[p.id] === 2 ? RED : owner[p.id] === 1 ? BLUE : owner[p.id] === 3 ? THIRD : NEUTRAL;
      colors[p.id * 3] = c[0]; colors[p.id * 3 + 1] = c[1]; colors[p.id * 3 + 2] = c[2];
    }
    if (selected >= 0) { colors[selected * 3] = SELECT[0]; colors[selected * 3 + 1] = SELECT[1]; colors[selected * 3 + 2] = SELECT[2]; }
  };
  refresh();

  let faceQuads: { x: number; y: number; w: number; h: number; u0: number; v0: number; u1: number; v1: number; color: number[] }[] = [];
  let faceSprite: HTMLCanvasElement[] = [];
  try {
    faceQuads = await fetch(`${base}/map/${mapName}/face_quads.json`).then((r) => r.ok ? r.json() : []);
  } catch { faceQuads = []; }
  if (faceQuads.length && FACE_MASKS) {
    const img = new Image();
    img.src = `${base}/scene/gameplay/textures/357.png`;
    try { await img.decode(); } catch { faceQuads = []; }
    faceSprite = faceQuads.map((q) => {
      const w = Math.max(1, Math.round(q.w)), h = Math.max(1, Math.round(q.h));
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const g = c.getContext("2d")!;
      g.drawImage(img, q.u0 * img.width, q.v0 * img.height, (q.u1 - q.u0) * img.width, (q.v1 - q.v0) * img.height, 0, 0, w, h);
      g.globalCompositeOperation = "source-in";
      g.fillStyle = `rgba(${Math.round(q.color[0] * 255)},${Math.round(q.color[1] * 255)},${Math.round(q.color[2] * 255)},${q.color[3] ?? 1})`;
      g.fillRect(0, 0, w, h);
      return c;
    });
  }

  const NUM_H = 11;
  const digitSprites = new Map<string, HTMLCanvasElement>();
  for (const d of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
    const img = new Image();
    img.src = `${base}/map/ui/num_${d}.png`;
    try { await img.decode(); } catch { continue; }
    const w = Math.max(3, Math.round(NUM_H * img.width / img.height));
    const S = 4;
    const tw = w * S, th = NUM_H * S;
    const tmp = document.createElement("canvas");
    tmp.width = tw; tmp.height = th;
    const tg = tmp.getContext("2d")!;
    tg.imageSmoothingEnabled = true;
    tg.drawImage(img, 0, 0, tw, th);
    const src = tg.getImageData(0, 0, tw, th);
    const dst = tg.createImageData(tw, th);
    for (let i = 0; i < src.data.length; i += 4) {
      const a = src.data[i + 3];
      if (a >= 150) { dst.data[i] = 255; dst.data[i + 1] = 255; dst.data[i + 2] = 255; dst.data[i + 3] = 255; }
      else if (a >= 60) { dst.data[i] = 38; dst.data[i + 1] = 38; dst.data[i + 2] = 42; dst.data[i + 3] = 255; }
      else { dst.data[i + 3] = 0; }
    }
    tg.putImageData(dst, 0, 0);
    const c = document.createElement("canvas");
    c.width = w; c.height = NUM_H;
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = true;
    g.drawImage(tmp, 0, 0, w, NUM_H);
    digitSprites.set(d, c);
  }

  const overlay = document.createElement("canvas");
  overlay.width = 960; overlay.height = 600;
  overlay.style.cssText = "position:absolute;inset:0;pointer-events:none";
  canvas.parentElement?.appendChild(overlay);
  const ctx2d = overlay.getContext("2d")!;

  const topbar = document.createElement("div");
  topbar.style.cssText = "position:absolute;left:10px;top:8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;z-index:6;max-width:calc(100% - 120px)";
  canvas.parentElement?.appendChild(topbar);

  const picker = document.createElement("select");
  picker.title = "国家旗帜";
  picker.style.cssText = "font:12px ui-monospace,monospace;padding:4px 6px;border-radius:6px;border:1px solid #bbb;background:#fff";
  for (const f of FLAGS) {
    const o = document.createElement("option");
    o.value = f; o.textContent = f; o.selected = f === country;
    picker.appendChild(o);
  }
  picker.addEventListener("change", () => { location.search = `?game=1&country=${picker.value}`; });
  topbar.appendChild(picker);
  const aiPicker = document.createElement("select");
  aiPicker.title = "AI 难度";
  aiPicker.style.cssText = "font:12px ui-monospace,monospace;padding:4px 6px;border-radius:6px;border:1px solid #bbb;background:#fff";
  for (const lvl of ["easy", "normal", "hard"]) {
    const o = document.createElement("option");
    o.value = lvl; o.textContent = lvl; o.selected = lvl === aiLevel;
    aiPicker.appendChild(o);
  }
  aiPicker.addEventListener("change", () => { location.search = `?game=1&country=${country}&ai=${aiPicker.value}`; });
  topbar.appendChild(aiPicker);

  const modePicker = document.createElement("select");
  modePicker.title = "游戏模式";
  modePicker.style.cssText = "font:12px ui-monospace,monospace;padding:4px 6px;border-radius:6px;border:1px solid #bbb;background:#fff";
  for (const m of ["conquest", "timed"]) {
    const o = document.createElement("option");
    o.value = m; o.textContent = m; o.selected = m === mode;
    modePicker.appendChild(o);
  }
  modePicker.addEventListener("change", () => { location.search = `?game=1&country=${country}&ai=${aiLevel}&mode=${modePicker.value}`; });
  topbar.appendChild(modePicker);

  const MAPS = ["china", "brazil", "canada", "russia", "australia", "usa", "afghanistan", "algeria"];
  const mapPicker = document.createElement("select");
  mapPicker.title = "区域地图";
  mapPicker.style.cssText = "font:12px ui-monospace,monospace;padding:4px 6px;border-radius:6px;border:1px solid #bbb;background:#fff";
  for (const m of MAPS) {
    const o = document.createElement("option");
    o.value = m; o.textContent = m; o.selected = m === mapName;
    mapPicker.appendChild(o);
  }
  mapPicker.addEventListener("change", () => {
    const nextCountry = FLAGS.includes(mapPicker.value) ? mapPicker.value : country;
    location.search = `?game=1&country=${nextCountry}&map=${mapPicker.value}`;
  });
  topbar.appendChild(mapPicker);

  const muteBtn = document.createElement("button");
  muteBtn.textContent = sfxMuted ? "🔇" : "🔊";
  muteBtn.style.cssText = "position:absolute;right:12px;top:10px;font:14px system-ui;padding:3px 7px;border-radius:6px;border:1px solid #bbb;background:#fff;cursor:pointer;z-index:5";
  muteBtn.addEventListener("click", () => {
    sfxMuted = !sfxMuted;
    try { localStorage.setItem("cbww.mute", sfxMuted ? "1" : "0"); } catch { /* ignore */ }
    muteBtn.textContent = sfxMuted ? "🔇" : "🔊";
  });
  canvas.parentElement?.appendChild(muteBtn);
  if (hideUi) muteBtn.style.display = "none";

  const resetBtn = document.createElement("button");
  resetBtn.textContent = "重开";
  resetBtn.title = "清档重开";
  resetBtn.style.cssText = "font:12px ui-monospace,monospace;padding:4px 8px;border-radius:6px;border:1px solid #bbb;background:#fff;cursor:pointer";
  resetBtn.addEventListener("click", () => { try { localStorage.removeItem("cbww.save.v1"); } catch { /* ignore */ } location.search = `?game=1&country=${country}&new=1`; });
  topbar.appendChild(resetBtn);

  const helpBtn = document.createElement("button");
  helpBtn.textContent = "?";
  helpBtn.title = "玩法说明";
  helpBtn.style.cssText = "font:12px ui-monospace,monospace;padding:4px 8px;border-radius:6px;border:1px solid #bbb;background:#fff;cursor:pointer";
  helpBtn.addEventListener("click", () => { tutorial.style.display = "block"; eventOpen = true; });
  topbar.appendChild(helpBtn);

  const cardBar = document.createElement("div");
  cardBar.style.cssText = "position:absolute;right:12px;bottom:10px;display:flex;gap:8px;z-index:6";
  canvas.parentElement?.appendChild(cardBar);
  if (hideUi) cardBar.style.display = "none";
  const cards: { name: string; cd: number; last: number; icon: string; invert: boolean; level: number; run: () => void }[] = [
    { name: "征兵", cd: 20000, last: -1e9, icon: "assets/map/ui/plus.png", invert: true, level: 1, run: () => applyAll(2 + 2 * cards[0].level) },
    { name: "突袭", cd: 25000, last: -1e9, icon: "assets/map/ui/arrow.png", invert: false, level: 1, run: () => { nextAttackUntil = performance.now() + (8000 + 4000 * cards[1].level); } },
    { name: "增长", cd: 30000, last: -1e9, icon: "assets/map/ui/star.png", invert: true, level: 1, run: () => { growthUntil = simTime + (12000 + 8000 * cards[2].level) / 1000; } },
  ];
  if (savedCardLevels) cards.forEach((c, i) => { c.level = Math.max(1, Math.min(3, savedCardLevels![i] ?? 1)); });
  const cardLabels: HTMLSpanElement[] = [];
  const cardButtons: HTMLButtonElement[] = cards.map((c) => {
    const b = document.createElement("button");
    b.style.cssText = "min-width:96px;padding:8px 10px;border-radius:10px;border:1px solid #b8c0c2;background:url('assets/map/ui/card.png') center/100% 100% no-repeat,#fff;cursor:pointer;font:600 12px system-ui;line-height:1.2;color:#333;display:flex;align-items:center;justify-content:center;gap:4px";
    const img = document.createElement("img");
    img.src = c.icon;
    img.style.cssText = "width:16px;height:16px;display:block" + (c.invert ? ";filter:invert(1)" : "");
    const span = document.createElement("span");
    span.textContent = c.name;
    b.appendChild(img); b.appendChild(span);
    cardLabels.push(span);
    b.addEventListener("click", () => {
      const now = performance.now();
      if (now - c.last < c.cd || gameOver) return;
      c.last = now;
      c.run();
      c.level = Math.min(3, c.level + 1);
      logEvent(`使用 ${c.name}`, "#555");
      sfx("capture");
    });
    cardBar.appendChild(b);
    return b;
  });

  const hud = document.createElement("div");
  hud.style.cssText = "position:absolute;left:12px;bottom:10px;font:13px/1.4 ui-monospace,monospace;color:#333;background:rgba(255,255,255,.75);padding:6px 8px;border-radius:6px";
  canvas.parentElement?.appendChild(hud);
  if (hideUi) { topbar.style.display = "none"; hud.style.display = "none"; }

  const logBox = document.createElement("div");
  logBox.style.cssText = "position:absolute;right:12px;top:48px;width:220px;max-height:132px;overflow:hidden;font:12px/1.5 ui-monospace,monospace;color:#333;background:rgba(255,255,255,.78);border-radius:8px;padding:6px 8px;display:flex;flex-direction:column-reverse;gap:2px;z-index:5";
  canvas.parentElement?.appendChild(logBox);
  if (hideUi) logBox.style.display = "none";
  const logEvent = (text: string, color = "#333") => {
    const line = document.createElement("div");
    line.textContent = text;
    line.style.color = color;
    logBox.prepend(line);
    while (logBox.childElementCount > 5) logBox.lastElementChild?.remove();
  };

  const modal = document.createElement("div");
  modal.style.cssText = "position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);width:320px;background:rgba(255,255,255,.97);border:1px solid #cfd4d6;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.25);padding:16px;font:14px/1.5 system-ui,sans-serif;display:none;z-index:10;text-align:center";
  canvas.parentElement?.appendChild(modal);
  const applyAll = (n: number) => {
    for (const p of map.provinces) if (owner[p.id] === 2) troops[p.id] = Math.min(80, troops[p.id] + n);
    refresh();
  };
  const endModal = document.createElement("div");
  endModal.style.cssText = "position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);width:300px;background:rgba(255,255,255,.97);border:1px solid #cfd4d6;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.3);padding:18px;font:14px/1.6 system-ui,sans-serif;display:none;z-index:11;text-align:center";
  canvas.parentElement?.appendChild(endModal);
  const showEnd = (win: boolean, reason = "") => {
    if (gameOver) return;
    gameOver = true;
    const secs = Math.round((performance.now() - startedAt) / 1000);
    let mine = 0;
    for (let i = 0; i < owner.length; i++) if (owner[i] === 2) mine++;
    endModal.innerHTML = "";
    const t = document.createElement("div");
    t.textContent = win ? "胜利" : "失败";
    t.style.cssText = "font-weight:800;font-size:26px;margin-bottom:6px;color:" + (win ? "#2e7d32" : "#b3261e");
    const info = document.createElement("div");
    info.textContent = `${reason ? reason + " · " : ""}用时 ${secs} 秒 · 占领 ${mine} 省`;
    info.style.cssText = "color:#555;margin-bottom:12px";
    const again = document.createElement("button");
    again.textContent = "再来一局";
    again.style.cssText = "display:block;width:100%;padding:9px;border-radius:8px;border:1px solid #b8c0c2;background:#f3f6f2;cursor:pointer;font:14px system-ui";
    again.addEventListener("click", () => { try { localStorage.removeItem("cbww.save.v1"); } catch { /* ignore */ } location.search = `?game=1&country=${country}&new=1`; });
    endModal.appendChild(t); endModal.appendChild(info); endModal.appendChild(again);
    endModal.style.display = hideUi ? "none" : "block";
    try {
      if (!sfxMuted) gameAudio.play(win ? "cheer" : "youLose", 0.6);
    } catch { /* audio */ }
  };

  const tutorial = document.createElement("div");
  tutorial.style.cssText = "position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);width:340px;background:rgba(255,255,255,.97);border:1px solid #cfd4d6;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.3);padding:18px;font:13px/1.7 system-ui,sans-serif;display:none;z-index:12";
  canvas.parentElement?.appendChild(tutorial);
  tutorial.innerHTML = `<div style="font-weight:800;font-size:17px;margin-bottom:6px">玩法</div>
      按住自己的红色省份，拖到相邻省份松开即可出兵；也可以先点自己的省，再点目标省。<br/>
      兵力每秒增长，右键拖动地图，滚轮缩放。<br/>
      右下角三张卡：征兵、突袭、增长，有冷却。<br/>
      消灭全部蓝色省份即胜利。`;
  {
    const ok = document.createElement("button");
    ok.textContent = "开始";
    ok.style.cssText = "display:block;width:100%;margin-top:10px;padding:8px;border-radius:8px;border:1px solid #b8c0c2;background:#f3f6f2;cursor:pointer;font:13px system-ui";
    ok.addEventListener("click", () => { tutorial.style.display = "none"; eventOpen = false; try { localStorage.setItem("cbww.seen", "1"); } catch { /* ignore */ } });
    tutorial.appendChild(ok);
  }
  // no auto-modal: the map must stay clickable on first load; 玩法 opens it on demand

  const hint = document.createElement("div");
  hint.textContent = "点自己的省份 → 点相邻敌方省份（连点两下）进攻；右上“玩法”看完整说明";
  hint.style.cssText = "position:absolute;left:50%;bottom:14px;transform:translateX(-50%);padding:6px 12px;border-radius:999px;background:rgba(20,22,26,.82);color:#fff;font:12px/1.5 system-ui;pointer-events:none;opacity:0;transition:opacity .4s;z-index:9";
  canvas.parentElement?.appendChild(hint);
  if (!hideUi) {
    requestAnimationFrame(() => { hint.style.opacity = "1"; });
    window.setTimeout(() => { hint.style.opacity = "0"; }, 7000);
  }

  const openEvent = () => {
    if (eventOpen) return;
    eventOpen = true;
    const events = [
      { title: "征兵令", a: { label: "全国 +3 兵", run: () => applyAll(3) }, b: { label: "攻击 +50%（12 秒）", run: () => { bonusUntil = performance.now() + 12000; } } },
      { title: "补给车队", a: { label: "全国 +5 兵", run: () => applyAll(5) }, b: { label: "攻击 +50%（10 秒）", run: () => { bonusUntil = performance.now() + 10000; } } },
      { title: "士气高涨", a: { label: "攻击 +50%（15 秒）", run: () => { bonusUntil = performance.now() + 15000; } }, b: { label: "全国 +4 兵", run: () => applyAll(4) } },
    ];
    const ev = events[Math.floor(rnd() * events.length)];
    modal.innerHTML = "";
    const h = document.createElement("div");
    h.textContent = ev.title;
    h.style.cssText = "font-weight:700;font-size:16px;margin-bottom:4px";
    modal.appendChild(h);
    const sub = document.createElement("div");
    sub.textContent = "选择一项增益";
    sub.style.cssText = "color:#666;margin-bottom:10px";
    modal.appendChild(sub);
    for (const opt of [ev.a, ev.b]) {
      const btn = document.createElement("button");
      btn.textContent = opt.label;
      btn.style.cssText = "display:block;width:100%;margin:6px 0;padding:8px;border-radius:8px;border:1px solid #b8c0c2;background:#f3f6f2;cursor:pointer;font:13px system-ui";
      btn.addEventListener("click", () => { opt.run(); modal.style.display = "none"; eventOpen = false; sfx("click"); });
      modal.appendChild(btn);
    }
    modal.style.display = "block";
  };

  const attack = (from: number, to: number) => {
    if (owner[from] !== 2 || owner[to] === 2) return;
    if (!map.adjacency[from].includes(to)) return;
    if (troops[from] <= 1) return;
    const now = performance.now();
    const existing = battles.find((b) => b.from === from && b.to === to);
    if (existing) existing.press = (existing.press || 0) + 1;
    else {
      const mult = (now < bonusUntil ? 1.5 : 1) * (now < nextAttackUntil ? 2 : 1);
      battles.push({ from, to, rate: 3.5 * mult, press: 0 });
    }
    if (now < nextAttackUntil) nextAttackUntil = 0;
    flights.push({ from, to, t0: now, tex: owner[from] === 2 ? country : owner[from] === 3 ? thirdFlag : enemyFlag });
    shakes.push({ id: from, until: now + 260 }, { id: to, until: now + 320 });
    const [sx, sy] = renderer.screenOf(to);
    const [px, py] = renderer.project(sx, sy);
    floats.push({ x: px, y: py - 16, text: "进攻", color: "#b3261e", t0: now });
    refresh();
  };

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  const toCanvas = (e: PointerEvent | MouseEvent): [number, number] => {
    const rect = canvas.getBoundingClientRect();
    return [(e.clientX - rect.left) * (960 / rect.width), (e.clientY - rect.top) * (600 / rect.height)];
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (gameOver) return;
    if (e.button === 2) {
      const start = { x: e.clientX, y: e.clientY, pan: [...renderer.pan] as [number, number] };
      const move = (ev: PointerEvent) => { renderer.pan = [start.pan[0] + ev.clientX - start.x, start.pan[1] + ev.clientY - start.y]; };
      const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      return;
    }
    const [x, y] = toCanvas(e);
    const hit = renderer.pick(x, y);
    if (hit >= 0 && owner[hit] === 2) {
      drag = { from: hit, x, y, moved: false };
      selected = hit; refresh(); sfx("click");
      return;
    }
    if (selected >= 0 && hit >= 0 && hit !== selected) {
      attack(selected, hit);
      sfx(owner[hit] === 2 ? "capture" : "attack");
      selected = owner[hit] === 2 ? hit : -1;
      refresh();
      return;
    }
    selected = hit >= 0 && owner[hit] === 2 ? hit : -1;
    refresh();
  });
  canvas.addEventListener("pointermove", (e) => {
    const [hx, hy] = toCanvas(e);
    hover = [hx, hy];
    if (!drag) return;
    const [x, y] = toCanvas(e);
    if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 5) drag.moved = true;
    drag.x = x; drag.y = y;
  });
  canvas.addEventListener("pointerleave", () => { hover = null; });
  canvas.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const [x, y] = toCanvas(e);
    const target = renderer.pick(x, y);
    const from = drag.from;
    const moved = drag.moved;
    drag = null;
    if (moved && target >= 0 && target !== from && owner[target] !== 2) {
      attack(from, target);
      sfx(owner[target] === 2 ? "capture" : "attack");
      selected = owner[target] === 2 ? target : -1;
    } else if (!moved) {
      selected = from;
    }
    refresh();
  });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (960 / rect.width);
    const my = (e.clientY - rect.top) * (600 / rect.height);
    const z0 = renderer.zoom;
    const z1 = Math.min(4, Math.max(0.6, z0 * (e.deltaY < 0 ? 1.1 : 0.9)));
    // keep the map point under the cursor fixed while zooming
    const sx = (mx - renderer.center[0] - renderer.pan[0]) / z0 + renderer.center[0];
    const sy = (my - renderer.center[1] - renderer.pan[1]) / z0 + renderer.center[1];
    renderer.zoom = z1;
    renderer.pan = [mx - renderer.center[0] - (sx - renderer.center[0]) * z1, my - renderer.center[1] - (sy - renderer.center[1]) * z1];
  }, { passive: false });

  let simTime = 0;
  let paused = new URLSearchParams(location.search).has("autopause");
  let aiTimer = 0;
  let saveTimer = 0;
  const simStep = (dtSim: number) => {
    simTime += dtSim;
    if (eventOpen || gameOver) return;
    saveTimer += dtSim;
    if (saveTimer >= 1) { saveTimer -= 1; save(); }
    const rate = simTime < growthUntil ? 1.2 : 0.67;
    for (const p of map.provinces) if (owner[p.id] === 2) troops[p.id] = Math.min(50, troops[p.id] + rate * dtSim);
    for (let i = battles.length - 1; i >= 0; i--) {
      const b = battles[i];
      if (owner[b.from] === 0 || owner[b.to] === owner[b.from]) { battles.splice(i, 1); continue; }
      const step = b.rate * dtSim;
      if (troops[b.to] > 1.05) troops[b.to] = Math.max(1, troops[b.to] - step);
      else {
        b.hold = (b.hold || 0) + dtSim;
        if ((b.press || 0) < 2) continue;
      }
      if (troops[b.to] <= 1.05 && (b.press || 0) >= 2) {
        owner[b.to] = owner[b.from];
        troops[b.to] = 1;
        troops[b.from] = Math.max(1, troops[b.from] - 1);
        battles.splice(i, 1);
        events.push({ kind: "capture", province: b.to, owner: owner[b.to], at: simTime });
        if (!hideUi) {
          const [sx2, sy2] = renderer.screenOf(b.to);
          const [px2, py2] = renderer.project(sx2, sy2);
          floats.push({ x: px2, y: py2 - 16, text: "占领", color: "#2e7d32", t0: performance.now() });
          logEvent(`占领 #${b.to}`, "#2e7d32");
        }
        flashes.push({ id: b.to, until: performance.now() + 260 });
        refresh();
      }
    }
    if (!replayMode) {
      aiTimer += dtSim;
      if (aiTimer >= AI.interval && !eventOpen) {
        aiTimer = 0;
        for (const p of map.provinces) {
          const me = owner[p.id];
          if (me !== 1 && me !== 3) continue;
          const targets = map.adjacency[p.id].filter((q) => owner[q] !== me && owner[q] !== 0);
          if (!targets.length) continue;
          const t = aiLevel === "hard"
            ? targets.reduce((a, b) => (troops[a] <= troops[b] ? a : b))
            : targets[Math.floor(rnd() * targets.length)];
          if (rnd() < AI.chance) {
            const eb = battles.find((b) => b.from === p.id && b.to === t);
            if (eb) eb.press = (eb.press || 0) + 1;
            else {
              battles.push({ from: p.id, to: t, rate: 3.5, press: 1 });
              events.push({ kind: "order", from: p.id, to: t, at: simTime });
              if (owner[t] === 2) {
                const [sx3, sy3] = renderer.screenOf(t);
                const [px3, py3] = renderer.project(sx3, sy3);
                floats.push({ x: px3, y: py3 - 16, text: "遭到进攻", color: "#b3261e", t0: performance.now() });
                logEvent(`#${t} 遭到进攻`, "#b3261e");
                sfx("attack");
              }
            }
            refresh();
          }
        }
      }
      for (const q of map.provinces) {
        const me = owner[q.id];
        if ((me !== 1 && me !== 3) || troops[q.id] < 12) continue;
        const touchesEnemy = map.adjacency[q.id].some((r) => owner[r] !== me);
        if (touchesEnemy) continue;
        const front = map.adjacency[q.id].find((r) => owner[r] === me && map.adjacency[r].some((x) => owner[x] !== me));
        if (front === undefined) continue;
        const ratio = aiLevel === "easy" ? 0 : aiLevel === "hard" ? 0.55 : 0.4;
        const send = Math.floor((troops[q.id] - 1) * ratio);
        if (send <= 0) continue;
        troops[q.id] -= send;
        troops[front] += send;
        if (!hideUi) {
          const [fsx, fsy] = renderer.screenOf(front);
          const [fpx, fpy] = renderer.project(fsx, fsy);
          floats.push({ x: fpx, y: fpy - 14, text: `+${send}`, color: "#285a9c", t0: performance.now() });
        }
      }
      if (!noEvents && simTime > nextEventAt && !eventOpen) { nextEventAt = simTime + 25000 + rnd() * 15000; openEvent(); }
    }
  };
  let last = performance.now();
  let acc = 0;
  let aiAcc = 0;
  const loop = (now: number) => {
    if (document.hidden) { last = now; requestAnimationFrame(loop); return; }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const tNow = performance.now();
    acc += dt;
    const FIXED = 1 / 60;
    let guard = 0;
    if (!paused) while (acc >= FIXED && guard++ < 240) { acc -= FIXED; simStep(FIXED); }
    for (let i = shakes.length - 1; i >= 0; i--) if (tNow > shakes[i].until) shakes.splice(i, 1);
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      if (tNow > f.until) { flashes.splice(i, 1); refresh(); continue; }
      const k = 0.55 * (1 - (tNow - (f.until - 260)) / 260);
      colors[f.id * 3] = Math.min(1, colors[f.id * 3] * (1 - k) + k);
      colors[f.id * 3 + 1] = Math.min(1, colors[f.id * 3 + 1] * (1 - k) + k);
      colors[f.id * 3 + 2] = Math.min(1, colors[f.id * 3 + 2] * (1 - k) + k);
    }
    gl.clearColor(bgReplay ? 1 : 0.847, bgReplay ? 1 : 0.863, bgReplay ? 1 : 0.867, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const changedSet = changed();
    if (bgStart === 0) bgStart = performance.now();
    let activeReplay = bgReplay;
    let activeImage = bgImage;
    let activeSkip = bgSkip ?? [];
    let panX = 0, panY = 0;
    if (bgExtra.length) {
      const el = (performance.now() - bgStart) / 1000;
      (window as any).__SLICE_KICK__?.(el);
      const list = [{ name: "gameplay60", at: 0, replay: bgReplay, img: bgImage, skip: bgSkip }, ...bgExtra.map((e, i) => ({ name: ["gp120", "gp300", "gp600", "gp900", "gp1800", "gp2400", "gp3000", "gp3600", "gp4200", "gp4800", "gp5400"][i] || `x${i}`, at: e.at, replay: e.replay, img: e.img, skip: e.skip }))];
      list.sort((a, b) => a.at - b.at);
      let idx = 0;
      for (let i = 0; i < list.length; i++) if (el >= list[i].at) idx = i;
      const cur = list[idx];
      if (cur.img) { activeImage = cur.img; activeReplay = null; }
      else if (cur.replay) { activeImage = null; activeReplay = cur.replay; activeSkip = cur.skip ?? []; }
      const next = list[idx + 1];
      // drift measured between consecutive captured frames (px), applied relative to each frame's own time
      const DELTA: Record<string, [number, number]> = { gameplay60: [-14, 12], gp120: [-14, 11.5] };
      const CAPTURE: Record<string, number> = { gameplay60: 1, gp120: 2, gp300: 5, gp600: 10, gp900: 15, gp1800: 30, gp3600: 60, gp5400: 90 };
      if (next && cur.replay) {
        const d = DELTA[cur.name];
        if (d) {
          const c = CAPTURE[cur.name] ?? cur.at;
          const n = CAPTURE[next.name] ?? next.at;
          const k = (el - c) / Math.max(0.1, n - c);
          panX = d[0] * k; panY = d[1] * k;
        }
      }
      if (activeReplay && !bgExtra.length && SCENE_PAN[bgSceneName]) {
        panX = SCENE_PAN[bgSceneName][0]; panY = SCENE_PAN[bgSceneName][1];
      }
      if (activeReplay) activeReplay.setPan(panX, panY);
      if (activeImage) activeImage.setPan(panX, panY);
    } else {
      if (activeReplay && SCENE_PAN[bgSceneName]) activeReplay.setPan(SCENE_PAN[bgSceneName][0], SCENE_PAN[bgSceneName][1]);
      if (activeImage && SCENE_PAN[bgSceneName]) activeImage.setPan(SCENE_PAN[bgSceneName][0], SCENE_PAN[bgSceneName][1]);
    }
    (window as any).__PAN__ = [panX, panY];
    if (!noBg) {
      if (activeImage) { if (bgImage === null || activeImage !== bgImage) { /* slice */ } activeImage.draw(); (window as any).__BG_DRAWN__ = true; }
      else if (activeReplay) { activeReplay.draw(undefined, undefined, undefined, undefined, false, activeSkip, []); (window as any).__BG_DRAWN__ = true; }
    }
    renderer.draw(colors, replayMode && (bgReplay || bgImage) ? changedSet : undefined);
    if (SHOW_EDGES) edges.draw(0.55);
    const ballsList: { x: number; y: number; size: number; tex: string }[] = [];
    for (const p of map.provinces) {
      if (owner[p.id] === 0) continue;
      if (replayMode && !changedSet.has(p.id)) continue;
      const anchor = ballAnchors.get(p.id);
      const [sx, sy] = anchor ? [anchor.x, anchor.y] : renderer.screenOf(p.id);
      const [px, py] = renderer.project(sx, sy);
      const size = (anchor ? anchor.size : Math.min(34, Math.max(16, Math.sqrt(p.tris) * 3.0))) * BALL_SCALE;
      const shaking = shakes.some((sh) => sh.id === p.id && tNow < sh.until);
      const sx2 = shaking ? Math.sin((tNow % 80) / 80 * Math.PI * 2) * 3 : 0;
      ballsList.push({ x: px + sx2, y: py, size, tex: owner[p.id] === 2 ? country : owner[p.id] === 3 ? thirdFlag : enemyFlag });
    }
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i];
      const k = Math.min(1, (tNow - f.t0) / 420);
      const a = renderer.screenOf(f.from), b = renderer.screenOf(f.to);
      const [ax, ay] = renderer.project(a[0], a[1]);
      const [bx, by] = renderer.project(b[0], b[1]);
      ballsList.push({ x: ax + (bx - ax) * k, y: ay + (by - ay) * k - Math.sin(Math.PI * k) * 14, size: 20, tex: f.tex });
      if (k >= 1) flights.splice(i, 1);
    }
    for (const b of battles) {
      const base = map.provinces[b.to];
      if (base && base.color[0] > 0.99 && base.color[1] > 0.99 && base.color[2] > 0.99) continue;
      const anchor = ballAnchors.get(b.to);
      const [sx, sy] = anchor ? [anchor.x, anchor.y] : renderer.screenOf(b.to);
      const [px, py] = renderer.project(sx, sy);
      const k = 1 - Math.min(1, troops[b.to] / 20);
      ballsList.push({ x: px - 6 - 3 * k, y: py + 1, size: 18 + 4 * k, tex: country });
    }
    balls.drawShadows(ballsList);
    balls.draw(ballsList);
    if (BALL_SHADE) balls.drawShade(ballsList);
    const threatened: number[] = [];
    for (const p of map.provinces) {
      if (owner[p.id] !== 2) continue;
      const danger = map.adjacency[p.id].some((q) => owner[q] !== 2 && owner[q] !== 0 && troops[q] > troops[p.id] * 1.2);
      if (danger) threatened.push(p.id);
    }
    if (threatened.length > lastThreat && tNow - lastThreatSfx > 3000) { lastThreatSfx = tNow; sfx("warn"); }
    lastThreat = threatened.length;
    ctx2d.clearRect(0, 0, 960, 600);
    for (let i = 0; i < faceSprite.length; i++) {
      const q = faceQuads[i];
      ctx2d.drawImage(faceSprite[i], q.x, q.y);
    }
    if (false) {
    ctx2d.save();
    for (const b of ballsList) {
      const r = b.size * 0.5;
      if (BALL_OUTLINE) {
        ctx2d.beginPath();
        ctx2d.arc(b.x, b.y, r - 0.5, 0, Math.PI * 2);
        ctx2d.lineWidth = 1;
        ctx2d.strokeStyle = "rgba(30,30,30,0.55)";
        ctx2d.stroke();
      }
      const ex = r * 0.34, ey = -r * 0.10, er = r * 0.20, pr = r * 0.095;
      for (const sx of [-1, 1]) {
        ctx2d.beginPath();
        ctx2d.ellipse(b.x + sx * ex, b.y + ey, er, er * 1.15, 0, 0, Math.PI * 2);
        ctx2d.fillStyle = "#fff"; ctx2d.fill();
        ctx2d.lineWidth = Math.max(1, r * 0.10); ctx2d.strokeStyle = "#1b1b1b"; ctx2d.stroke();
        ctx2d.beginPath();
        ctx2d.arc(b.x + sx * ex, b.y + ey + er * 0.15, pr, 0, Math.PI * 2);
        ctx2d.fillStyle = "#1b1b1b"; ctx2d.fill();
      }
      ctx2d.beginPath();
      ctx2d.arc(b.x, b.y + r * 0.16, r * 0.26, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx2d.lineWidth = Math.max(1.2, r * 0.11); ctx2d.strokeStyle = "#1b1b1b"; ctx2d.stroke();
    }
    ctx2d.restore();
    }
    if (bgReplay && FACE_REPLAY) bgReplay.draw(undefined, undefined, undefined, 357, false, [], []);

    if (!hideUi && hover && !drag && !gameOver) {
      const id = renderer.pick(hover[0], hover[1]);
      if (id >= 0) {
        const team = owner[id] === 2 ? "我方" : owner[id] === 1 ? "敌方" : "中立";
        const text = `${team} #${id} · ${Math.round(troops[id])}兵 · ${map.adjacency[id].length}邻`;
        ctx2d.font = "12px system-ui, sans-serif";
        const w = ctx2d.measureText(text).width + 12;
        ctx2d.fillStyle = "rgba(255,255,255,.92)";
        ctx2d.fillRect(hover[0] + 12, hover[1] - 26, w, 20);
        ctx2d.strokeStyle = "rgba(150,160,165,.8)";
        ctx2d.strokeRect(hover[0] + 12, hover[1] - 26, w, 20);
        ctx2d.fillStyle = "#222";
        ctx2d.fillText(text, hover[0] + 18, hover[1] - 12);
      }
    }
    ctx2d.font = "bold 11px system-ui, sans-serif";
    ctx2d.textAlign = "center";
    ctx2d.lineWidth = 3;
    for (const p of map.provinces) {
      if (owner[p.id] === 0) continue;
      const [sx, sy] = renderer.screenOf(p.id);
      const [px, py] = renderer.project(sx, sy);
      if (px < -20 || py < -20 || px > 980 || py > 620) continue;
      if (replayMode && !changedSet.has(p.id) && !NUM_ALL) continue;
      const label = String(Math.round(troops[p.id]));
      const size = Math.min(34, Math.max(16, Math.sqrt(p.tris) * 3.0));
      const ny = py + size * 0.95 + NY_OFF;
      let nx = px;
      const widths: number[] = [];
      for (const ch of label) { const sp = digitSprites.get(ch); widths.push(sp ? sp.width : 7); }
      const total = widths.reduce((a, b) => a + b, 0);
      nx = px - total / 2;
      for (let ci = 0; ci < label.length; ci++) {
        const sp = digitSprites.get(label[ci]);
        if (sp) ctx2d.drawImage(sp, nx, ny - sp.height / 2);
        else {
          ctx2d.font = "bold 11px system-ui, sans-serif";
          ctx2d.strokeStyle = "rgba(255,255,255,.9)";
          ctx2d.strokeText(label[ci], nx + 3, ny + 4);
          ctx2d.fillStyle = "#222";
          ctx2d.fillText(label[ci], nx + 3, ny + 4);
        }
        nx += widths[ci];
      }
    }
    ctx2d.font = "bold 13px system-ui, sans-serif";
    if (!hideUi) for (const id of threatened) {
      const [tsx, tsy] = renderer.screenOf(id);
      const [tpx, tpy] = renderer.project(tsx, tsy);
      const pulse = 0.6 + 0.4 * Math.sin(tNow / 180);
      ctx2d.fillStyle = `rgba(211,47,47,${pulse.toFixed(2)})`;
      ctx2d.beginPath();
      ctx2d.arc(tpx, tpy - 22, 7, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.fillStyle = "#fff";
      ctx2d.fillText("!", tpx - 2, tpy - 17);
    }
    if (!hideUi && drag && drag.moved) {
      const [sx, sy] = renderer.screenOf(drag.from);
      const [px, py] = renderer.project(sx, sy);
      ctx2d.strokeStyle = "rgba(40,90,160,.85)";
      ctx2d.lineWidth = 3;
      ctx2d.setLineDash([8, 6]);
      ctx2d.beginPath(); ctx2d.moveTo(px, py); ctx2d.lineTo(drag.x, drag.y); ctx2d.stroke();
      ctx2d.setLineDash([]);
      ctx2d.fillStyle = "rgba(40,90,160,.85)";
      ctx2d.beginPath(); ctx2d.arc(drag.x, drag.y, 5, 0, Math.PI * 2); ctx2d.fill();
      const target = renderer.pick(drag.x, drag.y);
      if (target >= 0 && target !== drag.from && owner[target] !== 2 && map.adjacency[drag.from].includes(target)) {
        const mult = (performance.now() < bonusUntil ? 1.5 : 1) * (performance.now() < nextAttackUntil ? 2 : 1);
        const send = Math.floor((troops[drag.from] - 1) * mult);
        const win = send > troops[target];
        const text = win ? `胜 · 余 ${Math.floor(send - troops[target])}` : `差 ${Math.ceil(troops[target] - send)}`;
        ctx2d.font = "bold 13px system-ui, sans-serif";
        ctx2d.fillStyle = win ? "#2e7d32" : "#b3261e";
        ctx2d.strokeStyle = "rgba(255,255,255,.95)";
        ctx2d.lineWidth = 3;
        ctx2d.strokeText(text, drag.x + 10, drag.y - 8);
        ctx2d.fillText(text, drag.x + 10, drag.y - 8);
      }
    }
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      const age = (tNow - f.t0) / 900;
      if (age > 1) { floats.splice(i, 1); continue; }
      if (hideUi) continue;
      ctx2d.globalAlpha = 1 - age;
      ctx2d.font = "bold 15px system-ui, sans-serif";
      ctx2d.fillStyle = f.color;
      ctx2d.strokeStyle = "rgba(255,255,255,.9)";
      ctx2d.lineWidth = 3;
      ctx2d.strokeText(f.text, f.x, f.y - age * 22);
      ctx2d.fillText(f.text, f.x, f.y - age * 22);
      ctx2d.globalAlpha = 1;
    }
    let red = 0, blue = 0, third = 0;
    for (const p of map.provinces) { if (owner[p.id] === 2) red++; else if (owner[p.id] === 1) blue++; else if (owner[p.id] === 3) third++; }
    cards.forEach((c, i) => {
      const left = Math.max(0, c.cd - (tNow - c.last)) / 1000;
      cardLabels[i].textContent = left > 0 ? `${c.name} Lv${c.level} ${left.toFixed(0)}s` : `${c.name} Lv${c.level}`;
      cardButtons[i].disabled = left > 0 || gameOver;
    });
    const bonusLeft = Math.max(0, bonusUntil - tNow) / 1000;
    const comboLeft = Math.max(0, streakUntil - tNow) / 1000;
    const comboStr = streak > 1 && comboLeft > 0 ? ` · 连击 x${streak}` : "";
    const timeLeft = mode === "timed" ? Math.max(0, timeLimit - (tNow - startedAt) / 1000) : 0;
    const timeStr = mode === "timed" ? ` · ⏱ ${Math.floor(timeLeft / 60)}:${String(Math.floor(timeLeft % 60)).padStart(2, "0")}` : "";
    const selInfo = selected >= 0 ? ` · 选中 #${selected} ${Math.round(troops[selected])}兵/${map.adjacency[selected].length}邻` : "";
    hud.textContent = `play · ${country} · AI ${aiLevel}${timeStr}${comboStr} · player ${red}${threatened.length ? ` ⚠${threatened.length}` : ""} · enemy ${blue}${third ? ` · third ${third}` : ""}${bonusLeft > 0 ? ` · 攻击+50% ${bonusLeft.toFixed(0)}s` : ""}${selInfo} · 拖拽出兵 · 右键拖动 · 滚轮缩放`;
    if (!gameOver && (red === 0 || (blue === 0 && third === 0))) showEnd(red > 0);
    if (mode === "timed" && !gameOver) {
      const left = timeLimit - (performance.now() - startedAt) / 1000;
      if (left <= 0) showEnd(red >= blue + third, "时间到");
    }
    requestAnimationFrame(loop);
  };
  (window as unknown as { __GAME__: unknown }).__GAME__ = {
    owner, troops, adjacency: map.adjacency, renderer, map,
    select: (i: number) => { selected = i; refresh(); },
    battles,
    initialOwner,
    events,
    simTime: () => simTime,
    advance: (sec: number) => { for (let i = 0; i < Math.round(sec * 60); i++) simStep(1 / 60); },
    setPaused: (v: boolean) => { paused = v; },
    ai: AI,
    aiAcc: () => aiAcc,
    eventOpen: () => eventOpen,
    attack,
    triggerEvent: openEvent,
    reset: () => { localStorage.removeItem(SAVE_KEY); location.reload(); },
    info: () => ({
      mode, timeLimit, startedAt, now: performance.now(), gameOver, drag: drag ? { from: drag.from, x: drag.x, y: drag.y, moved: drag.moved } : null, selected, red: [...owner].filter((o) => o === 2).length, blue: [...owner].filter((o) => o === 1).length, third: [...owner].filter((o) => o === 3).length }),
  };
  requestAnimationFrame(loop);
}
