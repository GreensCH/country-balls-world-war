// Deterministic headless self-test. Open test.html (or run tools/selftest.sh).
import { Game, CFG } from './game.js';
import { COUNTRIES } from './flags.js';

const canvas = document.getElementById('game');
const results = [];
const out = document.getElementById('out');

function check(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail });
  } catch (e) {
    results.push({ name, ok: false, detail: e && e.message });
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function step(game, seconds, hz = 60) {
  const n = Math.max(1, Math.round(seconds * hz));
  for (let i = 0; i < n; i++) game.update(1 / hz);
}

const game = new Game(canvas);
game.phase = 'menu';

/* ---- world data ---- */
check('world: 22 regions + ids match country list', () => {
  assert(game.regions.size === 22, `regions=${game.regions.size}`);
  for (const c of COUNTRIES) assert(game.regions.has(c.id), `missing ${c.id}`);
  return '22 regions';
});

check('world: every region is connected to the graph', () => {
  const seen = new Set(['us']);
  const stack = ['us'];
  while (stack.length) {
    const cur = stack.pop();
    for (const n of game.regions.get(cur).nb) if (!seen.has(n)) { seen.add(n); stack.push(n); }
  }
  assert(seen.size === 22, `reachable=${seen.size}/22`);
  return 'connected';
});

check('layout: anchors never closer than 40px', () => {
  const list = [...game.regions.values()];
  let min = 1e9, pair = '';
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const d = Math.hypot(list[i].anchor[0] - list[j].anchor[0], list[i].anchor[1] - list[j].anchor[1]);
      if (d < min) { min = d; pair = `${list[i].id}/${list[j].id}`; }
    }
  }
  assert(min >= 40, `${pair} = ${min.toFixed(1)}px`);
  return `min ${min.toFixed(1)}px (${pair})`;
});

check('layout: anchors stay inside the map band', () => {
  for (const r of game.regions.values()) {
    assert(r.anchor[0] > 20 && r.anchor[0] < 940, `${r.id} x=${r.anchor[0]}`);
    assert(r.anchor[1] > 80 && r.anchor[1] < 520, `${r.id} y=${r.anchor[1]}`);
  }
  return 'ok';
});

check('hit-test: every home point resolves to its own region', () => {
  const bad = [];
  for (const r of game.regions.values()) {
    const h = game.hit(r.home[0], r.home[1]);
    if (!h || h.id !== r.id) bad.push(`${r.id}->${h && h.id}`);
  }
  assert(bad.length === 0, bad.join(', '));
  return '22/22';
});

/* ---- combat ---- */
function fresh(player = 'us') {
  game.reset(player);
  game.phase = 'playing';
  return game;
}

check('combat: overwhelming attack flips ownership', () => {
  const g = fresh('us');
  g.regions.get('us').troops = 40;
  g.regions.get('mx').troops = 10;
  const ok = g.launch('us', 'mx');
  assert(ok, 'launch rejected');
  const expect = 40 - Math.floor(40 * CFG.sendRatio);
  assert(Math.abs(g.regions.get('us').troops - expect) < 0.01, `source left ${g.regions.get('us').troops}, want ${expect}`);
  step(g, 1.2);
  const mx = g.regions.get('mx');
  assert(mx.owner === 'us', `owner=${mx.owner}`);
  const remain = Math.floor(40 * CFG.sendRatio) - 10;
  assert(Math.abs(mx.troops - remain) < 1.5, `troops=${mx.troops.toFixed(2)}, want ~${remain}`);
  return `owner=us troops=${mx.troops.toFixed(1)}`;
});

check('combat: weak attack is repelled, defender weakened', () => {
  const g = fresh('us');
  g.regions.get('us').troops = 4;
  g.regions.get('mx').troops = 30;
  g.launch('us', 'mx');
  step(g, 1.2);
  const mx = g.regions.get('mx');
  assert(mx.owner === 'mx', `owner=${mx.owner}`);
  assert(mx.troops < 30 && mx.troops > 26, `troops=${mx.troops}`);
  return `defender ${mx.troops.toFixed(1)}`;
});

check('combat: non-adjacent attack is rejected', () => {
  const g = fresh('us');
  g.regions.get('us').troops = 40;
  assert(!g.launch('us', 'br'), 'us->br should be rejected');
  assert(!g.launch('us', 'us'), 'self attack should be rejected');
  return 'rejected';
});

check('combat: reinforcing your own neighbour adds troops', () => {
  const g = fresh('us');
  g.regions.get('us').troops = 40;
  g.regions.get('mx').troops = 2;
  g.regions.get('mx').owner = 'us';
  const before = g.regions.get('mx').troops;
  g.launch('us', 'mx');
  step(g, 1.2);
  assert(g.regions.get('mx').troops > before + 15, `troops=${g.regions.get('mx').troops}`);
  return 'reinforced';
});

check('combat: attack needs at least 2 troops', () => {
  const g = fresh('us');
  g.regions.get('us').troops = 1;
  assert(!g.launch('us', 'mx'), 'should need >=2 troops');
  return 'blocked';
});

check('growth: troops never exceed the cap', () => {
  const g = fresh('us');
  step(g, 200);
  for (const r of g.regions.values()) assert(r.troops <= g.cap(r.owner) + 0.001, `${r.id} ${r.troops}`);
  return `cap ${g.cap('us')}`;
});

/* ---- input ---- */
check('input: drag from own region onto a neighbour launches an attack', () => {
  const g = fresh('us');
  g.regions.get('us').troops = 40;
  const [ax, ay] = g.regions.get('us').anchor;
  const [bx, by] = g.regions.get('mx').anchor;
  g.pointerDown(ax, ay);
  assert(g.aim && g.aim.fromId === 'us', 'aim not started');
  g.pointerMove(bx, by);
  assert(g.aim.valid === true, 'target not marked valid');
  g.pointerUp(bx, by);
  assert(g.aim === null, 'aim not cleared');
  assert(g.streams.length === 1 && g.streams[0].to === 'mx', 'no stream');
  return `stream us->mx ${g.streams[0].amount}`;
});

check('input: drag onto a non-neighbour is refused', () => {
  const g = fresh('us');
  g.regions.get('us').troops = 40;
  const [ax, ay] = g.regions.get('us').anchor;
  const [bx, by] = g.regions.get('br').anchor;
  g.pointerDown(ax, ay);
  g.pointerMove(bx, by);
  g.pointerUp(bx, by);
  assert(g.streams.length === 0, 'illegal stream created');
  return 'refused';
});

check('input: dragging from an enemy region starts no aim', () => {
  const g = fresh('us');
  const [bx, by] = g.regions.get('mx').anchor;
  g.pointerDown(bx, by);
  assert(g.aim === null, 'should not aim from enemy land');
  return 'ignored';
});

/* ---- camera ---- */
check('camera: screen<->world round-trips', () => {
  const g = fresh('us');
  g.cam.zoom = 1.8;
  g.centerOn(500, 280);
  for (const [sx, sy] of [[100, 120], [480, 300], [860, 540]]) {
    const w = g.screenToWorld(sx, sy);
    const b = g.worldToScreen(w.x, w.y);
    assert(Math.abs(b.x - sx) < 1e-6 && Math.abs(b.y - sy) < 1e-6, `${sx},${sy} -> ${b.x},${b.y}`);
  }
  return 'exact';
});

check('camera: zoom keeps the point under the cursor pinned', () => {
  const g = fresh('us');
  g.centerOn(480, 300);
  const before = g.screenToWorld(300, 200);
  g.zoomAt(300, 200, 1.9);
  const after = g.screenToWorld(300, 200);
  assert(Math.abs(before.x - after.x) < 0.01 && Math.abs(before.y - after.y) < 0.01,
    `drift ${(after.x - before.x).toFixed(3)},${(after.y - before.y).toFixed(3)}`);
  return `zoom ${g.cam.zoom.toFixed(2)}`;
});

check('camera: view never leaves the map', () => {
  const g = fresh('us');
  g.cam.zoom = 2.4;
  for (const [x, y] of [[-9999, -9999], [9999, 9999], [0, 0], [960, 600]]) {
    g.centerOn(x, y);
    assert(g.cam.x - 480 / g.cam.zoom >= -0.01, `left overflow at ${x},${y}`);
    assert(g.cam.x + 480 / g.cam.zoom <= 960.01, `right overflow at ${x},${y}`);
    assert(g.cam.y - 300 / g.cam.zoom >= -0.01, `top overflow at ${x},${y}`);
    assert(g.cam.y + 300 / g.cam.zoom <= 600.01, `bottom overflow at ${x},${y}`);
  }
  return 'clamped';
});

check('camera: zoom range is bounded to 1..2.6', () => {
  const g = fresh('us');
  for (let i = 0; i < 30; i++) g.zoomAt(480, 300, 1.3);
  assert(Math.abs(g.cam.zoom - 2.6) < 1e-6, `max ${g.cam.zoom}`);
  for (let i = 0; i < 40; i++) g.zoomAt(480, 300, 0.8);
  assert(Math.abs(g.cam.zoom - 1) < 1e-6, `min ${g.cam.zoom}`);
  return '1..2.6';
});

check('camera: drag still hits the right region while zoomed', () => {
  const g = fresh('us');
  g.cam.zoom = 2.2;
  const mx = g.regions.get('mx');
  g.centerOn(mx.anchor[0], mx.anchor[1]);
  const s = g.worldToScreen(mx.anchor[0], mx.anchor[1]);
  const h = g.hit(g.screenToWorld(s.x, s.y).x, g.screenToWorld(s.x, s.y).y);
  assert(h && h.id === 'mx', `hit ${h && h.id}`);
  const us = g.regions.get('us');
  const su = g.worldToScreen(us.anchor[0], us.anchor[1]);
  g.regions.get('us').troops = 40;
  g.pointerDown(su.x, su.y);
  assert(g.aim && g.aim.fromId === 'us', 'aim failed while zoomed');
  g.pointerMove(s.x, s.y);
  g.pointerUp(s.x, s.y);
  assert(g.streams.length === 1 && g.streams[0].to === 'mx', 'attack failed while zoomed');
  return 'us->mx at 2.2x';
});

/* ---- economy ---- */
check('economy: gold accrues and upgrades cost gold', () => {
  const g = fresh('us');
  g.gold = 500;
  const cost = g.cost('econ');
  const before = g.gold;
  assert(g.buy('econ'), 'buy failed');
  assert(g.up.econ === 1, 'level');
  assert(g.gold === before - cost, 'gold deducted');
  assert(g.cost('econ') > cost, 'price should rise');
  return `lv1 cost ${cost}`;
});

check('economy: cannot buy without gold', () => {
  const g = fresh('us');
  g.gold = 0;
  assert(!g.buy('army'), 'should fail');
  return 'blocked';
});

/* ---- endgame ---- */
check('endgame: losing the last region ends the game', () => {
  const g = fresh('us');
  for (const r of g.regions.values()) r.owner = 'mx';
  g.regions.get('us').owner = 'mx';
  g.checkEnd();
  assert(g.phase === 'over' && g.won === false, `phase=${g.phase} won=${g.won}`);
  return 'defeat';
});

check('endgame: owning everything wins', () => {
  const g = fresh('us');
  for (const r of g.regions.values()) r.owner = 'us';
  g.checkEnd();
  assert(g.phase === 'over' && g.won === true, `phase=${g.phase} won=${g.won}`);
  return 'victory';
});

/* ---- render + long sim ---- */
check('render: full frame paints without throwing', () => {
  const g = fresh('us');
  g.launch('us', 'mx');
  step(g, 0.2);
  g.render();
  assert(g.mapDirty === false, 'map cache not marked clean');
  return 'painted';
});

check('sim: 180s of battle keeps state finite', () => {
  const g = fresh('us');
  for (let i = 0; i < 180 * 30; i++) {
    g.update(1 / 30);
    if (i % 900 === 0) g.render();
  }
  for (const r of g.regions.values()) {
    assert(Number.isFinite(r.troops) && r.troops >= 0, `${r.id} troops=${r.troops}`);
    assert(g.regions.has(r.owner), `${r.id} owner=${r.owner}`);
  }
  assert(g.regions.size === 22, 'region count changed');
  return `t=${g.time.toFixed(0)}s gold=${Math.floor(g.gold)} land=${g.ownedBy('us')}`;
});

check('sim: AI actually fights (map changes hands)', () => {
  const g = fresh('us');
  const start = [...g.regions.values()].map((r) => r.owner).join(',');
  step(g, 90);
  const end = [...g.regions.values()].map((r) => r.owner).join(',');
  assert(start !== end, 'no ownership changes in 90s');
  return 'owners changed';
});

/* ---- report ---- */
const pass = results.filter((r) => r.ok).length;
const fail = results.length - pass;
out.innerHTML = results
  .map((r) => `<div class="${r.ok ? 'pass' : 'fail'}">${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  — ${r.detail}` : ''}</div>`)
  .join('') + `\n\n${pass}/${results.length} passed`;

document.title = `SELFTEST ${pass}/${results.length} ${fail === 0 ? 'OK' : 'FAILED'}`;
window.__results = results;
