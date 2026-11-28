// Bootstrap: stage scaling, menus, HUD wiring, main loop.
import { Game, CFG } from './game.js';
import { COUNTRIES, BY_ID } from './flags.js';
import { paintBallCanvas, drawBall } from './ball.js';
import { sfx, unlockAudio } from './audio.js';
import { loadOverrides, overrideCount } from './assets.js';

const stage = document.getElementById('stage');
const canvas = document.getElementById('game');
const hud = document.getElementById('hud');
const dock = document.getElementById('dock');
const menu = document.getElementById('menu');
const over = document.getElementById('over');

const game = new Game(canvas);
window.game = game;

const params = new URLSearchParams(location.search);
const DEV = params.has('dev');
game.debugLabels = params.has('labels');

if (params.has('shot')) {
  const st = document.createElement('style');
  st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
  document.head.appendChild(st);
}

/* ---------------- stage scaling ---------------- */

function fit() {
  const s = Math.min(window.innerWidth / 960, window.innerHeight / 600);
  document.documentElement.style.setProperty('--scale', String(s));
}
window.addEventListener('resize', fit);
fit();

function mmss(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const toStage = (e) => {
  const r = stage.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * 960, ((e.clientY - r.top) / r.height) * 600];
};

/* ---------------- menu ---------------- */

const pickGrid = document.getElementById('pickGrid');
for (const c of COUNTRIES) {
  const b = document.createElement('button');
  b.className = 'pick-cell';
  b.title = `${c.name} · ${c.en}`;
  b.dataset.id = c.id;
  const cv = document.createElement('canvas');
  cv.width = 88; cv.height = 88;
  b.appendChild(cv);
  b.addEventListener('click', () => {
    unlockAudio();
    sfx.click();
    startGame(c.id);
  });
  pickGrid.appendChild(b);
  paintBallCanvas(cv, c, { face: 'idle' });
}

const logoL = document.getElementById('logoL');
const logoR = document.getElementById('logoR');
paintBallCanvas(logoL, BY_ID.us, { face: 'angry' });
paintBallCanvas(logoR, BY_ID.ru, { face: 'angry' });

/* ---------------- start / end ---------------- */

function startGame(id) {
  game.reset(id);
  game.mapDirty = true;
  menu.classList.add('is-hidden');
  over.classList.add('is-hidden');
  hud.classList.remove('is-hidden');
  dock.classList.remove('is-hidden');
  paintBallCanvas(document.querySelector('#playerBadge canvas'), BY_ID[id], { face: 'happy' });
  syncHud(true);
}

game.onEnd = (won) => {
  setTimeout(() => {
    const card = over.querySelector('.over-card');
    card.classList.toggle('lost', !won);
    document.getElementById('overTitle').textContent = won ? '世界统一' : '全线失守';
    document.getElementById('overSub').textContent = won
      ? `${BY_ID[game.player].name} 的旗帜插满了整张地图`
      : `${BY_ID[game.player].name} 被从地图上抹掉了`;
    document.getElementById('ovLand').textContent = `${game.ownedBy(game.player)}/22`;
    document.getElementById('ovTime').textContent = mmss(game.time);
    document.getElementById('ovPeak').textContent = Math.floor(game.peak);

    const holder = document.getElementById('overBall');
    holder.innerHTML = '';
    const cv = document.createElement('canvas');
    cv.width = 184; cv.height = 184;
    painter(cv, BY_ID[game.player], won ? 'happy' : 'hurt');
    holder.appendChild(cv);

    over.classList.remove('is-hidden');
    hud.classList.add('is-hidden');
    dock.classList.add('is-hidden');
  }, 620);
};

function painter(cv, country, face) {
  const ctx = cv.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const s = 92 * dpr;
  cv.width = s; cv.height = s;
  cv.style.width = '92px'; cv.style.height = '92px';
  ctx.translate(s / 2, s / 2);
  drawBall(ctx, country, s * 0.44, { face, shadow: false });
}

document.getElementById('againBtn').addEventListener('click', () => {
  sfx.click();
  over.classList.add('is-hidden');
  menu.classList.remove('is-hidden');
  game.phase = 'menu';
  syncHud(true);
});

/* ---------------- input ---------------- */

const touches = new Map();
let pinch = null;

canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  canvas.setPointerCapture(e.pointerId);
  touches.set(e.pointerId, toStage(e));
  if (touches.size === 2) {
    const [a, b] = [...touches.values()];
    pinch = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom: game.cam.zoom };
    game.aim = null;
    game.pan = null;
    return;
  }
  if (game.phase !== 'playing') return;
  const [x, y] = toStage(e);
  game.pointerDown(x, y);
  canvas.style.cursor = game.aim ? 'grabbing' : game.pan ? 'move' : 'crosshair';
});

canvas.addEventListener('pointermove', (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, toStage(e));
  if (pinch && touches.size === 2) {
    const [a, b] = [...touches.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (d > 0) {
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      game.cam.zoom = game.cam.zoom;
      const target = Math.max(1, Math.min(2.6, (pinch.zoom * d) / Math.max(1, pinch.dist)));
      game.zoomAt(mid[0], mid[1], target / game.cam.zoom);
    }
    return;
  }
  const [x, y] = toStage(e);
  game.pointerMove(x, y);
  canvas.style.cursor = game.pan ? 'move' : game.aim ? 'grabbing' : game.hover ? 'pointer' : 'crosshair';
});

canvas.addEventListener('pointerup', (e) => {
  touches.delete(e.pointerId);
  if (pinch && touches.size < 2) pinch = null;
  const [x, y] = toStage(e);
  game.pointerUp(x, y);
  canvas.style.cursor = 'crosshair';
});

canvas.addEventListener('pointercancel', (e) => {
  touches.delete(e.pointerId);
  pinch = null;
  game.aim = null;
  game.pan = null;
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [x, y] = toStage(e);
  game.zoomAt(x, y, Math.exp(-e.deltaY * 0.0016));
  syncHud(true);
}, { passive: false });

canvas.addEventListener('dblclick', () => {
  game.cam.zoom = 1;
  game.centerOn(480, 300);
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { game.aim = null; game.pan = null; }
  if (e.key === '+' || e.key === '=') game.zoomAt(480, 300, 1.25);
  if (e.key === '-' || e.key === '_') game.zoomAt(480, 300, 0.8);
  if (e.key === '0') { game.cam.zoom = 1; game.centerOn(480, 300); }
  if (e.key === 'c' || e.key === 'C') {
    const p = game.regions.get(game.player);
    if (p) { game.cam.zoom = Math.max(game.cam.zoom, 1.6); game.centerOn(p.anchor[0], p.anchor[1]); }
  }
});

/* ---------------- dock ---------------- */

for (const btn of dock.querySelectorAll('.up')) {
  btn.addEventListener('click', () => {
    unlockAudio();
    const kind = btn.dataset.up;
    if (game.buy(kind)) syncHud(true);
    else sfx.click();
  });
}

/* ---------------- HUD ---------------- */

const el = {
  gold: document.getElementById('goldVal'),
  land: document.getElementById('landVal'),
  ticker: document.getElementById('ticker'),
  econLv: document.getElementById('econLv'),
  armyLv: document.getElementById('armyLv'),
  atkLv: document.getElementById('atkLv'),
  econCost: document.getElementById('econCost'),
  armyCost: document.getElementById('armyCost'),
  atkCost: document.getElementById('atkCost'),
};
const btnByKind = {
  econ: dock.querySelector('[data-up="econ"]'),
  army: dock.querySelector('[data-up="army"]'),
  atk: dock.querySelector('[data-up="atk"]'),
};

let lastHud = '';
function syncHud(force = false) {
  const gold = Math.floor(game.gold || 0);
  const land = game.player ? game.ownedBy(game.player) : 0;
  const key = `${gold}|${land}|${game.up?.econ}|${game.up?.army}|${game.up?.atk}`;
  if (!force && key === lastHud) return;
  lastHud = key;

  el.gold.textContent = gold;
  el.land.textContent = land;

  for (const kind of ['econ', 'army', 'atk']) {
    const lv = game.up[kind];
    const c = game.cost(kind);
    const btn = btnByKind[kind];
    document.getElementById(`${kind}Lv`).textContent = `Lv.${lv}`;
    const costEl = document.getElementById(`${kind}Cost`);
    if (c == null) {
      costEl.textContent = 'MAX';
      btn.classList.add('maxed');
      btn.classList.remove('ready');
    } else {
      costEl.textContent = c;
      btn.classList.toggle('maxed', false);
      btn.classList.toggle('ready', gold >= c);
    }
  }
}

game.onEvent = (text) => {
  el.ticker.textContent = text;
  el.ticker.classList.add('show');
  clearTimeout(game._tickTimer);
  game._tickTimer = setTimeout(() => el.ticker.classList.remove('show'), 2400);
};

/* ---------------- loop ---------------- */

let last = performance.now();
let acc = 0;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  acc += dt;

  game.update(dt);
  game.render();
  if (game.phase === 'playing') syncHud();

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------------- dev hooks ---------------- */

window.__dc = {
  start: (id = 'us') => startGame(id),
  state: () => ({
    phase: game.phase,
    player: game.player,
    gold: Math.floor(game.gold || 0),
    land: game.player ? game.ownedBy(game.player) : 0,
    troops: [...game.regions.values()].map((r) => [r.id, r.owner, Math.floor(r.troops)]),
    anchors: [...game.regions.values()].map((r) => [r.id, Math.round(r.anchor[0]), Math.round(r.anchor[1])]),
  }),
  attack: (a, b) => game.launch(a, b),
  win: () => {
    for (const r of game.regions.values()) {
      r.owner = game.player;
      r.troops = 30;
    }
    game.mapDirty = true;
    game.checkEnd();
  },
};

loadOverrides().then(() => {
  if (overrideCount()) {
    console.info(`[assets] ${overrideCount()} ball(s) overridden from assets/manifest.json`);
    // repaint static canvases with the new textures
    document.querySelectorAll('.pick-cell canvas').forEach((cv, i) => {
      paintBallCanvas(cv, COUNTRIES[i], { face: 'idle' });
    });
    paintBallCanvas(logoL, BY_ID.us, { face: 'angry' });
    paintBallCanvas(logoR, BY_ID.ru, { face: 'angry' });
    if (game.player) paintBallCanvas(document.querySelector('#playerBadge canvas'), BY_ID[game.player], { face: 'happy' });
  }
});

if (params.has('dump')) {
  const st = window.__dc.state();
  const boxes = [...game.regions.values()].map((r) => [r.id, Math.round(r.bbox.minX), Math.round(r.bbox.minY), Math.round(r.bbox.maxX), Math.round(r.bbox.maxY)]);
  const pts = st.anchors.map((a) => [a[1], a[2]]);
  let mind = 999, pair = null;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
    if (d < mind) { mind = d; pair = [st.anchors[i][0], st.anchors[j][0]]; }
  }
  const cs = getComputedStyle(document.getElementById('hud'));
  document.title = JSON.stringify({ anchors: st.anchors, boxes, hudOpacity: cs.opacity, hudDisplay: cs.display, canvasZ: getComputedStyle(canvas).zIndex, minDist: Math.round(mind), pair });
}
if (params.has('auto')) startGame(params.get('auto') || 'us');
// A greedy demo player, used by ?sim= to produce realistic screenshots.
function botPlay(seconds) {
  const hz = 30;
  const steps = Math.round(seconds * hz);
  for (let i = 0; i < steps; i++) {
    game.update(1 / hz);
    if (i % 15) continue;
    for (const k of ['army', 'econ', 'atk']) {
      const c = game.cost(k);
      if (c != null && game.gold > c + 20) game.buy(k);
    }
    let best = null;
    for (const r of game.playerRegions()) {
      if (r.troops < 5) continue;
      const send = Math.floor(r.troops * 0.8);
      for (const id of r.nb) {
        const t = game.regions.get(id);
        if (t.owner === game.player) continue;
        if (send > t.troops + 1 && (!best || t.troops < best.def)) best = { from: r.id, to: id, def: t.troops };
      }
    }
    if (best) game.launch(best.from, best.to);
  }
  game.render();
}

if (params.has('sim')) {
  startGame(params.get('who') || 'us');
  const secs = parseFloat(params.get('sim')) || 30;
  botPlay(secs);
  syncHud(true);
  const foes = [...game.regions.values()].filter((r) => r.owner !== game.player && game.regions.get(game.player).nb.includes(r.id));
  foes.slice(0, 3).forEach((f) => game.launch(game.player, f.id));
  for (let i = 0; i < 10; i++) game.update(1 / 60);
  game.render();
  if (params.has('dump')) {
    document.title = JSON.stringify({
      land: game.ownedBy(game.player),
      gold: Math.floor(game.gold),
      time: Math.round(game.time),
      owners: [...game.regions.values()].map((r) => r.owner),
    });
  }
}
if (params.has('zoom')) {
  startGame(params.get('who') || 'us');
  botPlay(parseFloat(params.get('sim')) || 30);
  game.cam.zoom = parseFloat(params.get('zoom'));
  game.centerOn(parseFloat(params.get('cx') || 520), parseFloat(params.get('cy') || 200));
  game.render();
}
if (params.has('over')) {
  startGame('us');
  for (let i = 0; i < 60 * 20; i++) game.update(1 / 60);
  if (params.get('over') === 'win') {
    for (const r of game.regions.values()) { r.owner = 'us'; r.troops = 32; }
    game.mapDirty = true;
  } else {
    for (const r of game.regions.values()) r.owner = 'ru';
  }
  game.time = 214;
  game.peak = 318;
  game.checkEnd();
}
if (params.has('demo')) {
  startGame('us');
  setTimeout(() => { game.launch('us', 'mx'); game.launch('us', 'ca', 0.35); }, 1100);
  setTimeout(() => { game.launch('mx', 'br'); }, 1600);
}
if (params.has('start')) {
  // skip the menu for deterministic screenshots
  menu.classList.add('is-hidden');
}
if (DEV) {
  console.log('dev mode: window.__dc available');
}
