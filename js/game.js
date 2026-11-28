// Core simulation + renderer for the world-war map.
import { WORLD } from './data/world.js';
import { COUNTRIES, BY_ID } from './flags.js';
import { drawBall } from './ball.js';
import { sfx } from './audio.js';

const MAP_TOP = WORLD.map.top;
const MAP_BOTTOM = WORLD.map.bottom;

export const CFG = {
  capBase: 40,
  capPerArmy: 6,
  growthBase: 0.55,
  growthPerEcon: 0.13,
  aiCap: 30,
  aiGrowth: 0.48,
  sendRatio: 0.8,
  atkPerLevel: 0.16,
  startTroops: 40,
  maxLevel: 6,
  costs: { econ: [55, 85, 130, 195, 290, 430], army: [70, 105, 160, 240, 355, 520], atk: [95, 140, 210, 310, 455, 660] },
};

// Europe is tiny on a 960px world map — shrink those balls a touch.
const DENSE = new Set(['gb', 'fr', 'de', 'it', 'es', 'pl', 'se', 'tr', 'eg', 'ng']);

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = 960 * this.dpr;
    canvas.height = 600 * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.regions = new Map();
    this.buildWorld();

    this.mapCache = document.createElement('canvas');
    this.mapCache.width = 960 * this.dpr;
    this.mapCache.height = 600 * this.dpr;
    this.mapDirty = true;

    this.cam = { x: 480, y: 300, zoom: 1 };
    this.pan = null;

    this.phase = 'menu';
    this.time = 0;
    this.streams = [];
    this.particles = [];
    this.floats = [];
    this.shake = 0;
    this.aim = null;
    this.hover = null;
    this.peek = null;
    this.ticker = '';
    this.tickerT = 0;
    this.onEvent = () => {};
    this.onEnd = () => {};
  }

  /* ---------------- setup ---------------- */

  buildWorld() {
    for (const c of WORLD.countries) {
      const path = new Path2D();
      let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      const rings = [];
      for (const ring of c.rings) {
        path.moveTo(ring[0][0], ring[0][1]);
        for (let i = 1; i < ring.length; i++) path.lineTo(ring[i][0], ring[i][1]);
        path.closePath();
        rings.push(ring);
        for (const [x, y] of ring) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
      const base = c.label;
      const rScale = DENSE.has(c.id) ? 0.86 : 1;
      this.regions.set(c.id, {
        id: c.id,
        country: BY_ID[c.id],
        path,
        rings,
        bbox: { minX, minY, maxX, maxY },
        area: c.area,
        home: [base[0], base[1]],
        anchor: [base[0], base[1]],
        rScale,
        displaced: false,
        nb: c.nb,
        owner: c.id,
        troops: 0,
        dots: [],
      });
    }
    this.layout();
  }

  /**
   * Pick ball anchors: greedy max-min spacing, biased toward each homeland.
   * Small countries pick first, so they get the closest free spots.
   */
  layout() {
    const list = [...this.regions.values()];
    const placed = [];
    const order = [...list].sort((a, b) => {
      const sa = (a.bbox.maxX - a.bbox.minX) * (a.bbox.maxY - a.bbox.minY);
      const sb = (b.bbox.maxX - b.bbox.minX) * (b.bbox.maxY - b.bbox.minY);
      return sa - sb;
    });

    const MIN = 46;
    for (const r of order) {
      const [hx, hy] = r.home;
      const cands = [];
      const R = DENSE.has(r.id) ? 78 : 56;
      for (let dy = -R; dy <= R; dy += 6) {
        for (let dx = -R; dx <= R; dx += 6) {
          const x = hx + dx;
          const y = hy + dy;
          if (x < 26 || x > 934 || y < MAP_TOP + 26 || y > MAP_BOTTOM - 26) continue;
          const dHome = Math.hypot(dx, dy);
          if (dHome > R) continue;
          cands.push([x, y, dHome]);
        }
      }
      cands.push([hx, hy, 0]);

      let best = [hx, hy];
      let bestScore = -Infinity;
      for (const [x, y, dHome] of cands) {
        let dmin = 999;
        for (const p of placed) {
          const d = Math.hypot(p[0] - x, p[1] - y);
          if (d < dmin) dmin = d;
        }
        const own = inRings(x, y, r.rings);
        const feasible = dmin >= MIN;
        const s = feasible
          ? 600 + (own ? 45 : 0) - dHome
          : dmin * 5 - dHome * 1.15;
        if (s > bestScore) { bestScore = s; best = [x, y]; }
      }
      r.anchor[0] = clamp(best[0], 26, 934);
      r.anchor[1] = clamp(best[1], MAP_TOP + 26, MAP_BOTTOM - 26);
      placed.push([r.anchor[0], r.anchor[1]]);
    }

    for (const r of list) {
      r.displaced = Math.hypot(r.anchor[0] - r.home[0], r.anchor[1] - r.home[1]) > 12;
    }
  }

  insideOther(x, y, selfId) {
    for (const o of this.regions.values()) {
      if (o.id === selfId) continue;
      if (x < o.bbox.minX || x > o.bbox.maxX || y < o.bbox.minY || y > o.bbox.maxY) continue;
      if (inRings(x, y, o.rings)) return true;
    }
    return false;
  }

  reset(playerId) {
    this.player = playerId;
    this.phase = 'playing';
    this.time = 0;
    this.gold = 40;
    this.up = { econ: 0, army: 0, atk: 0 };
    this.peak = 0;
    this.won = false;
    this.streams = [];
    this.particles = [];
    this.floats = [];
    this.aim = null;
    this.hover = null;
    this.shake = 0;
    this.hasAttacked = false;
    this.aiCooldown = 1.2;
    this.cam.x = 480; this.cam.y = 300; this.cam.zoom = 1;
    this.pan = null;
    this.mapDirty = true;

    for (const r of this.regions.values()) {
      r.owner = r.id;
      const isPlayer = r.id === playerId;
      r.troops = isPlayer ? CFG.startTroops : Math.round(rand(8, 16));
      r.aiTimer = rand(2.4, 5.6);
      r.flash = 0;
      r.shakeT = 0;
      r.dots = makeDots(r, r.rings);
      r.pulse = Math.random() * Math.PI * 2;
    }
    this.peak = this.playerTroops();
  }

  /* ---------------- helpers ---------------- */

  region(id) { return this.regions.get(id); }

  ownedBy(id) {
    let n = 0;
    for (const r of this.regions.values()) if (r.owner === id) n++;
    return n;
  }

  playerRegions() { return [...this.regions.values()].filter((r) => r.owner === this.player); }

  playerTroops() {
    let t = 0;
    for (const r of this.regions.values()) if (r.owner === this.player) t += r.troops;
    return t;
  }

  cap(owner) {
    if (owner === this.player) return CFG.capBase + CFG.capPerArmy * this.up.army;
    // AI stacks grow as the war drags on, so idling is not a winning strategy
    return CFG.aiCap + Math.min(26, Math.floor(this.time / 55) * 5);
  }

  growth(owner) {
    if (owner === this.player) return CFG.growthBase + CFG.growthPerEcon * this.up.econ;
    return CFG.aiGrowth;
  }

  power(owner) {
    return owner === this.player ? 1 + CFG.atkPerLevel * this.up.atk : 1;
  }

  cost(kind) {
    const lv = this.up[kind];
    return lv >= CFG.maxLevel ? null : CFG.costs[kind][lv];
  }

  buy(kind) {
    if (this.phase !== 'playing') return false;
    const c = this.cost(kind);
    if (c == null || this.gold < c) return false;
    this.gold -= c;
    this.up[kind]++;
    sfx.upgrade();
    this.floatAt(this.region(this.player).anchor[0], this.region(this.player).anchor[1] - 30, 'UPGRADE!', '#ffd35e');
    return true;
  }

  /* ---------------- combat ---------------- */

  launch(fromId, toId, ratio = CFG.sendRatio) {
    const from = this.regions.get(fromId);
    const to = this.regions.get(toId);
    if (!from || !to) return false;
    if (!from.nb.includes(toId)) return false;
    if (from.troops < 2) return false;
    const amount = Math.min(Math.max(1, Math.floor(from.troops * ratio)), Math.max(1, Math.floor(from.troops - 1)));
    from.troops -= amount;
    const dist = Math.hypot(to.anchor[0] - from.anchor[0], to.anchor[1] - from.anchor[1]);
    this.streams.push({
      from: fromId,
      to: toId,
      owner: from.owner,
      amount,
      power: this.power(from.owner),
      t: 0,
      dur: clamp(dist / 420, 0.42, 1.15),
      arc: clamp(dist * 0.08, 6, 34),
      sx: from.anchor[0], sy: from.anchor[1],
      tx: to.anchor[0], ty: to.anchor[1],
    });
    from.flash = 0.5;
    if (from.owner === this.player) this.hasAttacked = true;
    sfx.launch();
    return true;
  }

  resolve(s) {
    const r = this.regions.get(s.to);
    if (!r) return;
    if (r.owner === s.owner) {
      r.troops = Math.min(this.cap(r.owner), r.troops + s.amount);
      r.flash = 0.6;
      return;
    }
    let def = r.troops;
    if (r.owner === this.player && this.ownedBy(this.player) <= 2) def *= 1.25; // last stand
    const att = s.amount * s.power;
    if (att >= def) {
      const remain = (att - def) / s.power;
      r.owner = s.owner;
      r.troops = remain;
      r.flash = 1;
      this.onCapture(r, s.owner, def);
    } else {
      r.troops = def - att;
      r.flash = 0.9;
      this.shake = Math.max(this.shake, 4);
      this.burst(r.anchor[0], r.anchor[1], r.country.color, 8, 0.7);
      sfx.land();
      if (r.owner === this.player) this.floatAt(r.anchor[0], r.anchor[1] - 18, `-${Math.round(att)}`, '#ff8a8a');
      else if (s.owner === this.player) this.floatAt(r.anchor[0], r.anchor[1] - 18, `-${Math.round(att)}`, '#ff8a8a');
    }
  }

  onCapture(r, owner, lost) {
    this.mapDirty = true;
    const took = r.id === this.player ? false : owner === this.player;
    this.shake = Math.max(this.shake, took ? 9 : 5);
    this.burst(r.anchor[0], r.anchor[1], BY_ID[owner].color, 18, 1.2);
    this.burst(r.anchor[0], r.anchor[1], '#ffffff', 8, 0.9);

    if (owner === this.player) {
      const bonus = 22 + Math.round(r.area / 400);
      this.gold += bonus;
      sfx.capture();
      this.setTicker(`占领 ${r.country.name}  +${bonus}金`);
      this.floatAt(r.anchor[0], r.anchor[1] - 26, `+${bonus}`, '#ffd35e');
      this.peak = Math.max(this.peak, this.playerTroops());
    } else if (r.id === this.player) {
      sfx.lost();
      this.setTicker(`${r.country.name} 失守`);
    } else if (lost > 0) {
      this.setTicker(`${BY_ID[owner].name} 吞并了 ${r.country.name}`);
    }
    this.checkEnd();
  }

  checkEnd() {
    const mine = this.ownedBy(this.player);
    if (mine === 0) {
      this.phase = 'over';
      this.won = false;
      sfx.lose();
      this.onEnd(false);
    } else if (mine === this.regions.size) {
      this.phase = 'over';
      this.won = true;
      sfx.win();
      this.onEnd(true);
    }
  }

  setTicker(text) {
    this.ticker = text;
    this.tickerT = 2.6;
    this.onEvent(text);
  }

  floatAt(x, y, text, color) {
    this.floats.push({ x, y, text, color, life: 1.1, max: 1.1 });
  }

  burst(x, y, color, n, scale) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(40, 210) * scale;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40 * scale,
        life: rand(0.35, 0.8),
        max: 0.8,
        r: rand(1.8, 4.6) * scale,
        color,
      });
    }
  }

  /* ---------------- AI ---------------- */

  aiThink(r, dt) {
    if (r.owner === this.player) return;
    r.aiTimer -= dt;
    if (r.aiTimer > 0) return;
    r.aiTimer = rand(3.2, 6.4);
    // one AI move at a time across the whole board, otherwise 21 factions
    // chew through the map in under a minute
    if (this.aiCooldown > 0) return;

    if (r.troops < 16) return;
    const enemies = r.nb.map((id) => this.regions.get(id));
    let best = null;
    let bestScore = -1e9;
    for (const e of enemies) {
      if (e.owner === r.owner) continue;
      const my = r.troops * (e.owner === this.player ? 0.92 : 1);
      const diff = my - e.troops;
      if (diff <= 3) continue;
      let score = diff - e.troops * 0.35;
      if (e.owner === this.player) score += 6;      // the player is a juicy target
      if (score > bestScore) { bestScore = score; best = e; }
    }
    if (best) {
      this.launch(r.id, best.id, rand(0.55, 0.8));
      this.aiCooldown = rand(0.65, 1.25);
    } else {
      // consolidate: feed the weakest friendly neighbour
      const friends = enemies.filter((e) => e.owner === r.owner && e.id !== r.id);
      friends.sort((a, b) => a.troops - b.troops);
      const f = friends[0];
      if (f && r.troops > this.cap(r.owner) * 0.85) {
        this.launch(r.id, f.id, 0.45);
        this.aiCooldown = rand(0.5, 1.0);
      }
    }
  }

  /* ---------------- update ---------------- */

  update(dt) {
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 46);
    this.tickerT = Math.max(0, this.tickerT - dt);
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      p.vx *= 1 - 1.6 * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const f of this.floats) {
      f.life -= dt;
      f.y -= 34 * dt;
    }
    this.floats = this.floats.filter((f) => f.life > 0);

    if (this.phase !== 'playing') return;

    this.time += dt;

    // income
    const mine = this.ownedBy(this.player);
    this.gold += dt * (1.5 + 0.5 * mine) * (1 + 0.04 * this.up.econ);

    // troop growth
    for (const r of this.regions.values()) {
      r.flash = Math.max(0, r.flash - dt * 3.2);
      r.pulse += dt * 2;
      const cap = this.cap(r.owner);
      if (r.troops < cap) r.troops = Math.min(cap, r.troops + this.growth(r.owner) * dt);
      this.aiThink(r, dt);
    }

    if (this.aiCooldown > 0) this.aiCooldown -= dt;

    // streams
    for (const s of this.streams) {
      s.t += dt / s.dur;
      if (s.t >= 1) {
        s.done = true;
        this.resolve(s);
      }
    }
    this.streams = this.streams.filter((s) => !s.done);

    this.peak = Math.max(this.peak, this.playerTroops());
  }

  /* ---------------- rendering ---------------- */

  /* ---------------- camera ---------------- */

  screenToWorld(sx, sy) {
    const { x, y, zoom } = this.cam;
    return { x: (sx - 480) / zoom + x, y: (sy - 300) / zoom + y };
  }

  worldToScreen(wx, wy) {
    const { x, y, zoom } = this.cam;
    return { x: (wx - x) * zoom + 480, y: (wy - y) * zoom + 300 };
  }

  clampCam() {
    const { zoom } = this.cam;
    const hw = 480 / zoom;
    const hh = 300 / zoom;
    this.cam.x = hw >= 480 ? 480 : clamp(this.cam.x, hw, 960 - hw);
    this.cam.y = hh >= 300 ? 300 : clamp(this.cam.y, hh, 600 - hh);
  }

  /** Zoom while keeping the world point under (sx, sy) pinned to that pixel. */
  zoomAt(sx, sy, factor) {
    const before = this.screenToWorld(sx, sy);
    this.cam.zoom = clamp(this.cam.zoom * factor, 1, 2.6);
    const { zoom } = this.cam;
    this.cam.x = before.x - (sx - 480) / zoom;
    this.cam.y = before.y - (sy - 300) / zoom;
    this.clampCam();
  }

  panBy(sx, sy) {
    const { zoom } = this.cam;
    this.cam.x -= sx / zoom;
    this.cam.y -= sy / zoom;
    this.clampCam();
  }

  centerOn(wx, wy) {
    this.cam.x = wx;
    this.cam.y = wy;
    this.clampCam();
  }

  render() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, 960, 600);

    if (this.mapDirty) this.paintMap();

    ctx.save();
    if (this.shake > 0) {
      ctx.translate(rand(-1, 1) * this.shake * 0.4, rand(-1, 1) * this.shake * 0.4);
    }
    const z = this.cam.zoom;
    ctx.translate(480 - this.cam.x * z, 300 - this.cam.y * z);
    ctx.scale(z, z);
    ctx.drawImage(this.mapCache, 0, 0, 960, 600);

    this.paintHighlights(ctx);
    this.paintDots(ctx);
    this.paintStreams(ctx);
    this.paintBalls(ctx);
    this.paintAim(ctx);
    this.paintParticles(ctx);
    this.paintFloats(ctx);
    ctx.restore();

    this.paintVignette(ctx);
  }

  paintMap() {
    const c = this.mapCache.getContext('2d');
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, 960, 600);

    // ocean
    const g = c.createLinearGradient(0, 0, 0, 600);
    g.addColorStop(0, '#091626');
    g.addColorStop(0.55, '#0c1f33');
    g.addColorStop(1, '#08131f');
    c.fillStyle = g;
    c.fillRect(0, 0, 960, 600);

    // faint graticule
    c.strokeStyle = 'rgba(120,180,255,.05)';
    c.lineWidth = 1;
    for (let x = 0; x < 960; x += 48) {
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 600); c.stroke();
    }
    for (let y = 0; y < 600; y += 48) {
      c.beginPath(); c.moveTo(0, y); c.lineTo(960, y); c.stroke();
    }

    const player = this.player;
    const regions = [...this.regions.values()];

    // land shadow
    c.save();
    c.shadowColor = 'rgba(0,0,0,.55)';
    c.shadowBlur = 14;
    c.shadowOffsetY = 5;
    for (const r of regions) {
      c.fillStyle = 'rgba(0,0,0,.001)';
      c.fill(r.path);
    }
    c.restore();

    // fills
    for (const r of regions) {
      const col = BY_ID[r.owner].color;
      c.fillStyle = col;
      c.fill(r.path);
      // top-lit gradient
      const b = r.bbox;
      const lg = c.createLinearGradient(0, b.minY, 0, b.maxY);
      lg.addColorStop(0, 'rgba(255,255,255,.16)');
      lg.addColorStop(0.5, 'rgba(255,255,255,0)');
      lg.addColorStop(1, 'rgba(0,0,0,.22)');
      c.save();
      c.clip(r.path);
      c.fillStyle = lg;
      c.fill(r.path);
      c.restore();
    }

    // dark seams
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(4,10,18,.85)';
    c.lineWidth = 4.2;
    for (const r of regions) c.stroke(r.path);

    // white borders
    c.strokeStyle = 'rgba(240,248,255,.72)';
    c.lineWidth = 2.4;
    for (const r of regions) c.stroke(r.path);

    // player territory edge glow
    c.save();
    c.strokeStyle = 'rgba(255,255,255,.34)';
    c.lineWidth = 8;
    c.filter = 'blur(5px)';
    for (const r of regions) if (r.owner === player) c.stroke(r.path);
    c.restore();

    this.mapDirty = false;
  }

  paintHighlights(ctx) {
    if (this.phase !== 'playing') return;
    if (this.aim) {
      const from = this.regions.get(this.aim.fromId);
      if (!from) return;
      ctx.save();
      ctx.lineJoin = 'round';
      for (const id of from.nb) {
        const r = this.regions.get(id);
        if (!r) continue;
        const isTarget = this.aim.targetId === id;
        const friendly = r.owner === this.player;
        ctx.fillStyle = isTarget ? 'rgba(255,255,255,.17)' : 'rgba(255,255,255,.06)';
        ctx.fill(r.path);
        ctx.strokeStyle = isTarget
          ? friendly ? 'rgba(150,220,255,.95)' : 'rgba(255,120,120,.95)'
          : 'rgba(255,255,255,.28)';
        ctx.lineWidth = isTarget ? 2.8 : 1.4;
        ctx.stroke(r.path);
      }
      ctx.restore();
    } else if (!this.hasAttacked && this.time > 2.2) {
      const cap = this.regions.get(this.player);
      const pulse = 0.45 + Math.sin(performance.now() / 320) * 0.25;
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      for (const id of cap.nb) {
        ctx.strokeStyle = `rgba(255,225,140,${pulse.toFixed(2)})`;
        ctx.stroke(this.regions.get(id).path);
      }
      ctx.restore();
    } else if (this.hover) {
      const r = this.regions.get(this.hover);
      if (r) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,.7)';
        ctx.lineWidth = 2;
        ctx.stroke(r.path);
        ctx.restore();
      }
    }
  }

  paintDots(ctx) {
    for (const r of this.regions.values()) {
      const slots = r.dots;
      if (!slots.length) continue;
      const n = clamp(Math.ceil(r.troops / 2.6), 0, slots.length);
      const col = BY_ID[r.owner].color;
      ctx.save();
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.5;
      for (let i = 0; i < n; i++) {
        const [x, y] = slots[i];
        const ph = r.pulse + i * 0.7;
        ctx.beginPath();
        ctx.arc(x, y + Math.sin(ph) * 1.2, 2.5 + Math.sin(ph * 1.3) * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (let i = 0; i < n; i += 3) {
        const [x, y] = slots[i];
        ctx.beginPath();
        ctx.arc(x, y, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  streamPoint(s) {
    const t = clamp(s.t, 0, 1);
    const x = s.sx + (s.tx - s.sx) * t;
    const y = s.sy + (s.ty - s.sy) * t - Math.sin(t * Math.PI) * s.arc;
    return [x, y, t];
  }

  paintStreams(ctx) {
    for (const s of this.streams) {
      const col = BY_ID[s.owner].color;
      const [hx, hy] = this.streamPoint(s);
      const trail = Math.min(10, Math.max(3, Math.round(s.amount / 3)));
      ctx.save();
      // trail dots
      for (let i = 1; i <= trail; i++) {
        const back = { ...s, t: s.t - i * 0.018 };
        if (back.t < 0) break;
        const [x, y] = this.streamPoint(back);
        const k = 1 - i / (trail + 2);
        ctx.globalAlpha = 0.28 * k + 0.08;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(x, y, 3.4 * k + 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // head
      ctx.globalAlpha = 1;
      ctx.shadowColor = col;
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(hx, hy, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(hx, hy, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ballRadius(r) {
    const troops = typeof r === 'number' ? r : r.troops;
    const scale = typeof r === 'number' ? 1 : r.rScale;
    return clamp(9.5 + Math.sqrt(Math.max(troops, 1)) * 1.55, 10, 21) * scale;
  }

  paintBalls(ctx) {
    const list = [...this.regions.values()].sort((a, b) => a.anchor[1] - b.anchor[1]);
    const aimTarget = this.aim ? this.aim.targetId : null;
    for (const r of list) {
      const [x, y] = r.anchor;
      const rr = this.ballRadius(r);
      const bob = Math.sin(r.pulse * 0.9 + r.anchor[0] * 0.1) * 1.2;
      const isPlayer = r.owner === this.player;
      let face = 'idle';
      if (isPlayer) face = this.aim ? 'angry' : 'happy';
      if (r.flash > 0.5) face = 'hurt';
      else if (r.flash > 0) face = 'angry';
      const look = { x: 0, y: 0 };
      if (this.aim && r.id === this.aim.fromId) {
        look.x = Math.sign(this.aim.x - x);
        look.y = Math.sign(this.aim.y - y) * 0.6;
      } else if (r.nb.includes(this.player) && r.owner !== this.player) {
        look.x = Math.sign(this.playerAnchor()[0] - x) * 0.8;
      }

      // tethers for balls pushed away from home by the layout pass
      if (r.displaced) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,.24)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(r.home[0], r.home[1]);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.34)';
        ctx.beginPath();
        ctx.arc(r.home[0], r.home[1], 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(x, y + bob);
      if (aimTarget === r.id) {
        const pulse = 1 + Math.sin(performance.now() / 120) * 0.08;
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, (rr + 9) * pulse, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawBall(ctx, BY_ID[r.owner], rr, {
        face,
        look,
        ring: isPlayer ? 'rgba(140,210,255,.95)' : null,
        flash: r.flash,
        squash: r.flash > 0.6 ? 0.12 : 0,
      });
      ctx.restore();

      // troop badge, tucked onto the ball's chin so it never crowds a neighbour
      const txt = fmt(Math.floor(r.troops));
      ctx.save();
      ctx.font = '800 11px "PingFang SC",system-ui,sans-serif';
      const tw = ctx.measureText(txt).width;
      const w = Math.max(23, tw + 13);
      const h = 15.5;
      const py = y + rr - 2;
      const pill = new Path2D();
      rr2(pill, x - w / 2, py, w, h, h / 2);
      ctx.fillStyle = 'rgba(5,11,19,.9)';
      ctx.fill(pill);
      ctx.fillStyle = hexA(BY_ID[r.owner].color, 0.42);
      ctx.fill(pill);
      ctx.strokeStyle = isPlayer ? 'rgba(150,215,255,.85)' : hexA(BY_ID[r.owner].color, 0.95);
      ctx.lineWidth = 1.2;
      ctx.stroke(pill);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, x, py + h / 2 + 0.4);
      ctx.restore();

      if (this.debugLabels) {
        ctx.save();
        ctx.font = '700 9px monospace';
        ctx.fillStyle = '#7ef0ff';
        ctx.textAlign = 'center';
        ctx.fillText(r.id, x, y - rr - 4);
        ctx.fillStyle = 'rgba(126,240,255,.5)';
        ctx.beginPath(); ctx.arc(r.home[0], r.home[1], 1.8, 0, 7); ctx.fill();
        ctx.restore();
      }
    }
  }

  playerAnchor() {
    const p = this.regions.get(this.player);
    return p ? p.anchor : [480, 300];
  }

  paintAim(ctx) {
    const a = this.aim;
    if (!a) return;
    const from = this.regions.get(a.fromId);
    const [x0, y0] = from.anchor;
    const x1 = a.x, y1 = a.y;
    const valid = !!a.targetId && a.valid;
    const col = valid ? (this.regions.get(a.targetId).owner === this.player ? '#7fd4ff' : '#ff6b6b') : 'rgba(255,255,255,.45)';

    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.setLineDash([11, 9]);
    ctx.lineDashOffset = -performance.now() / 26;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);

    // arrow head
    const ang = Math.atan2(y1 - y0, x1 - x0);
    ctx.translate(x1, y1);
    ctx.rotate(ang);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-12, 8);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-12, -8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // amount badge
    const amt = Math.max(1, Math.floor(from.troops * CFG.sendRatio));
    ctx.save();
    ctx.font = '800 13px system-ui';
    const label = `×${amt}`;
    const w = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(8,16,26,.9)';
    roundRect(ctx, x0 + 14, y0 - 34, w, 20, 10);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x0 + 14 + w / 2, y0 - 24);
    ctx.restore();
  }

  paintParticles(ctx) {
    for (const p of this.particles) {
      const k = clamp(p.life / p.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = k;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  paintFloats(ctx) {
    for (const f of this.floats) {
      const k = clamp(f.life / f.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = k;
      ctx.font = '900 15px "PingFang SC",system-ui,sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,.65)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  paintVignette(ctx) {
    const g = ctx.createRadialGradient(480, 300, 210, 480, 300, 640);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 960, 600);
  }

  /* ---------------- input ---------------- */

  hit(x, y) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    let found = null;
    for (const r of this.regions.values()) {
      if (x < r.bbox.minX - 2 || x > r.bbox.maxX + 2 || y < r.bbox.minY - 2 || y > r.bbox.maxY + 2) continue;
      if (ctx.isPointInPath(r.path, x, y)) { found = r; break; }
    }
    ctx.restore();
    return found;
  }

  nearest(x, y, max = 34) {
    let best = null, bd = max;
    for (const r of this.regions.values()) {
      const d = Math.hypot(r.anchor[0] - x, r.anchor[1] - y) - this.ballRadius(r);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  pointerDown(sx, sy) {
    if (this.phase !== 'playing') return;
    const w = this.screenToWorld(sx, sy);
    const r = this.hit(w.x, w.y) || this.nearest(w.x, w.y, 14 / this.cam.zoom);
    if (!r) {
      if (this.cam.zoom > 1) this.pan = { sx, sy, camX: this.cam.x, camY: this.cam.y };
      return;
    }
    if (r.owner === this.player && r.troops >= 2) {
      this.aim = { fromId: r.id, x: w.x, y: w.y, targetId: null, valid: false };
      sfx.select();
    } else {
      this.peek = r.id;
    }
  }

  pointerMove(sx, sy) {
    if (this.pan) {
      this.cam.x = this.pan.camX - (sx - this.pan.sx) / this.cam.zoom;
      this.cam.y = this.pan.camY - (sy - this.pan.sy) / this.cam.zoom;
      this.clampCam();
      return;
    }
    this.hover = null;
    if (this.phase !== 'playing') return;
    const w = this.screenToWorld(sx, sy);
    if (this.aim) {
      const from = this.regions.get(this.aim.fromId);
      const t = this.hit(w.x, w.y) || this.nearest(w.x, w.y, 28 / this.cam.zoom);
      this.aim.x = w.x;
      this.aim.y = w.y;
      this.aim.targetId = t ? t.id : null;
      this.aim.valid = !!t && t.id !== from.id && from.nb.includes(t.id) && from.troops >= 2;
      return;
    }
    const h = this.hit(w.x, w.y);
    if (h) this.hover = h.id;
  }

  pointerUp(x, y) {
    if (this.pan) { this.pan = null; return; }
    if (!this.aim) { this.peek = null; return; }
    const a = this.aim;
    this.aim = null;
    if (!a.valid) return;
    this.launch(a.fromId, a.targetId);
  }

  hoverInfo() {
    const id = this.aim ? this.aim.targetId : this.hover;
    return id ? this.regions.get(id) : null;
  }
}

function fmt(n) {
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}

function rr2(p, x, y, w, h, r) {
  p.moveTo(x + r, y);
  p.arcTo(x + w, y, x + w, y + h, r);
  p.arcTo(x + w, y + h, x, y + h, r);
  p.arcTo(x, y + h, x, y, r);
  p.arcTo(x, y, x + w, y, r);
  p.closePath();
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Precompute scattered "troop dot" slots inside a region. */
function makeDots(region, rings) {
  const b = region.bbox;
  const out = [];
  const step = 15;
  let row = 0;
  for (let y = b.minY + 6; y < b.maxY - 4; y += step, row++) {
    for (let x = b.minX + 6; x < b.maxX - 4; x += step) {
      const px = x + ((row % 2) * step) / 2 + rand(-3.2, 3.2);
      const py = y + rand(-3.2, 3.2);
      if (Math.hypot(px - region.anchor[0], py - region.anchor[1]) < 26) continue;
      if (!inRings(px, py, rings)) continue;
      out.push([px, py]);
      if (out.length >= 64) return out;
    }
  }
  return out;
}

function inRings(x, y, rings) {
  for (const ring of rings) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

export { MAP_TOP, MAP_BOTTOM };
