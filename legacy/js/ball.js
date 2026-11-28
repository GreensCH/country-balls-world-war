// Countryball renderer: flag sphere + cartoon face.
import { drawFlag } from './flags.js';
import { ballOverride } from './assets.js';

const INK = '#14171c';

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{flag:object}} country
 * @param {number} r radius in px
 * @param {object} o { face, look, ring, glow, alpha, squash, flash }
 */
export function drawBall(ctx, country, r, o = {}) {
  const {
    face = 'idle',
    look = { x: 0, y: 0 },
    ring = null,
    alpha = 1,
    squash = 0,
    flash = 0,
    shadow = true,
  } = o;

  ctx.save();
  ctx.globalAlpha *= alpha;

  if (shadow) {
    ctx.save();
    ctx.globalAlpha *= 0.34;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.98, r * 0.82, r * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (squash) {
    ctx.scale(1 + squash, 1 - squash * 1.6);
  }

  // glow ring (player / selected)
  if (ring) {
    ctx.save();
    ctx.shadowColor = ring;
    ctx.shadowBlur = r * 0.55;
    ctx.strokeStyle = ring;
    ctx.lineWidth = Math.max(2, r * 0.09);
    ctx.beginPath();
    ctx.arc(0, 0, r + Math.max(2, r * 0.06), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const tex = ballOverride(country.id);
  if (tex) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(tex, -r, -r, r * 2, r * 2);
    ctx.restore();
    // shading + rim stay procedural so overridden balls still sit in the scene
    const shade = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.02);
    shade.addColorStop(0, 'rgba(255,255,255,.30)');
    shade.addColorStop(0.42, 'rgba(255,255,255,0)');
    shade.addColorStop(0.78, 'rgba(0,0,0,.10)');
    shade.addColorStop(1, 'rgba(0,0,0,.42)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawFlag(ctx, country.flag, r);
  }

  // outline
  ctx.lineWidth = Math.max(1.4, r * 0.075);
  ctx.strokeStyle = 'rgba(12,16,22,.82)';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // specular dot
  ctx.save();
  ctx.globalAlpha *= 0.5;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(-r * 0.34, -r * 0.44, r * 0.19, r * 0.12, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawFace(ctx, r, face, look);

  if (flash > 0) {
    ctx.globalAlpha *= flash * 0.75;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawFace(ctx, r, face, look) {
  const ex = 0.31 * r;
  const ey = -0.04 * r;
  const rx = 0.205 * r;
  const ry = 0.235 * r;

  // eye whites
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * ex, ey, rx, ry, s * 0.06, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.045);
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  // pupils track the aim target
  const lx = Math.max(-1, Math.min(1, look.x)) * rx * 0.42;
  const ly = Math.max(-1, Math.min(1, look.y)) * ry * 0.38;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * ex + lx, ey + ly, r * 0.095, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
  }

  // brows / lids
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';

  if (face === 'angry') {
    ctx.lineWidth = r * 0.085;
    ctx.beginPath();
    ctx.moveTo(-0.56 * r, -0.44 * r);
    ctx.lineTo(-0.16 * r, -0.24 * r);
    ctx.moveTo(0.56 * r, -0.44 * r);
    ctx.lineTo(0.16 * r, -0.24 * r);
    ctx.stroke();
  } else if (face === 'hurt') {
    ctx.lineWidth = r * 0.07;
    ctx.beginPath();
    ctx.moveTo(-0.54 * r, -0.30 * r);
    ctx.lineTo(-0.14 * r, -0.40 * r);
    ctx.moveTo(0.54 * r, -0.30 * r);
    ctx.lineTo(0.14 * r, -0.40 * r);
    ctx.stroke();
  } else if (face === 'happy') {
    ctx.lineWidth = r * 0.07;
    ctx.beginPath();
    ctx.arc(-ex, ey - ry * 0.15, rx * 1.02, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex, ey - ry * 0.15, rx * 1.02, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  } else {
    ctx.lineWidth = r * 0.06;
    ctx.beginPath();
    ctx.moveTo(-0.52 * r, -0.36 * r);
    ctx.lineTo(-0.18 * r, -0.30 * r);
    ctx.moveTo(0.52 * r, -0.36 * r);
    ctx.lineTo(0.18 * r, -0.30 * r);
    ctx.stroke();
  }

  // mouth
  ctx.strokeStyle = INK;
  ctx.lineWidth = r * 0.055;
  ctx.beginPath();
  if (face === 'angry') {
    ctx.arc(0, r * 0.52, r * 0.17, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
  } else if (face === 'hurt') {
    ctx.ellipse(0, r * 0.52, r * 0.12, r * 0.15, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30,10,10,.55)';
    ctx.fill();
    ctx.stroke();
  } else if (face === 'happy') {
    ctx.arc(0, r * 0.30, r * 0.20, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();
  } else {
    ctx.moveTo(-r * 0.13, r * 0.46);
    ctx.lineTo(r * 0.13, r * 0.46);
    ctx.stroke();
  }
}

/** Draw a countryball into an arbitrary DOM canvas (menu / HUD). */
export function paintBallCanvas(canvas, country, opts = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = canvas.clientWidth || canvas.width;
  const size = Math.max(24, Math.round(w * dpr));
  if (canvas.width !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  drawBall(ctx, country, size * 0.44, { ...opts, shadow: false });
}
