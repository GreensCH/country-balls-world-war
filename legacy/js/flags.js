// Countryball flags — drawn procedurally, no image assets.
// Each flag is painted into the unit square [-r,r]² and clipped to a circle.

export const COUNTRIES = [
  { id: 'us', name: '美国', en: 'USA', color: '#3d7bf0', flag: { kind: 'us' } },
  { id: 'ca', name: '加拿大', en: 'Canada', color: '#e8413f', flag: { kind: 'ca' } },
  { id: 'mx', name: '墨西哥', en: 'Mexico', color: '#1fa86a', flag: { kind: 'mx' } },
  { id: 'br', name: '巴西', en: 'Brazil', color: '#efb320', flag: { kind: 'br' } },
  { id: 'ar', name: '阿根廷', en: 'Argentina', color: '#57b8e8', flag: { kind: 'ar' } },
  { id: 'gb', name: '英国', en: 'UK', color: '#5446c8', flag: { kind: 'uk' } },
  { id: 'fr', name: '法国', en: 'France', color: '#3d7bf0', flag: { kind: 'vb', colors: ['#1b3fa8', '#ffffff', '#e5323c'] } },
  { id: 'de', name: '德国', en: 'Germany', color: '#4b4f5a', flag: { kind: 'hb', colors: ['#111111', '#d21f26', '#ffcf1f'] } },
  { id: 'it', name: '意大利', en: 'Italy', color: '#1fa86a', flag: { kind: 'vb', colors: ['#00914a', '#ffffff', '#cf2b36'] } },
  { id: 'es', name: '西班牙', en: 'Spain', color: '#e07a2a', flag: { kind: 'es' } },
  { id: 'pl', name: '波兰', en: 'Poland', color: '#b45ad6', flag: { kind: 'hb', colors: ['#ffffff', '#dc143c'] } },
  { id: 'se', name: '瑞典', en: 'Sweden', color: '#22a89b', flag: { kind: 'nordic', bg: '#0065bd', cross: '#fecb00' } },
  { id: 'tr', name: '土耳其', en: 'Türkiye', color: '#b0492e', flag: { kind: 'tr' } },
  { id: 'ru', name: '俄罗斯', en: 'Russia', color: '#9c3148', flag: { kind: 'hb', colors: ['#ffffff', '#0039a6', '#d52b1e'] } },
  { id: 'eg', name: '埃及', en: 'Egypt', color: '#efb320', flag: { kind: 'eg' } },
  { id: 'ng', name: '尼日利亚', en: 'Nigeria', color: '#1fa86a', flag: { kind: 'vb', colors: ['#008751', '#ffffff', '#008751'] } },
  { id: 'za', name: '南非', en: 'S. Africa', color: '#e07a2a', flag: { kind: 'za' } },
  { id: 'cn', name: '中国', en: 'China', color: '#d63b2f', flag: { kind: 'cn' } },
  { id: 'in', name: '印度', en: 'India', color: '#f0a020', flag: { kind: 'in' } },
  { id: 'jp', name: '日本', en: 'Japan', color: '#e9e9ef', flag: { kind: 'jp' } },
  { id: 'id', name: '印尼', en: 'Indonesia', color: '#4aa3df', flag: { kind: 'hb', colors: ['#d42b2b', '#ffffff'] } },
  { id: 'au', name: '澳大利亚', en: 'Australia', color: '#3fa86b', flag: { kind: 'au' } },
];

export const BY_ID = Object.fromEntries(COUNTRIES.map((c) => [c.id, c]));

/* ---------- primitives ---------- */

function star(ctx, cx, cy, r, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.382;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function bandH(ctx, r, colors, ratios) {
  const rs = ratios || colors.map(() => 1);
  const total = rs.reduce((a, b) => a + b, 0);
  let y = -r;
  colors.forEach((c, i) => {
    const h = (rs[i] / total) * r * 2;
    ctx.fillStyle = c;
    ctx.fillRect(-r, y, r * 2, h + 0.6);
    y += h;
  });
}

function bandV(ctx, r, colors, ratios) {
  const rs = ratios || colors.map(() => 1);
  const total = rs.reduce((a, b) => a + b, 0);
  let x = -r;
  colors.forEach((c, i) => {
    const w = (rs[i] / total) * r * 2;
    ctx.fillStyle = c;
    ctx.fillRect(x, -r, w + 0.6, r * 2);
    x += w;
  });
}

function nordic(ctx, r, bg, cross, inner = null) {
  ctx.fillStyle = bg;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  const w = r * 0.28;            // cross half-width
  const cx = -r * 0.22;
  ctx.fillStyle = cross;
  ctx.fillRect(cx - w, -r, w * 2, r * 2);
  ctx.fillRect(-r, -w, r * 2, w * 2);
  if (inner) {
    ctx.fillStyle = inner;
    const w2 = w * 0.42;
    ctx.fillRect(cx - w2, -r, w2 * 2, r * 2);
    ctx.fillRect(-r, -w2, r * 2, w2 * 2);
  }
}

function miniUnion(ctx, x, y, size) {
  // simplified union jack for the Australian canton
  ctx.fillStyle = '#0b2a72';
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = size * 0.11;
  ctx.beginPath();
  ctx.moveTo(x, y); ctx.lineTo(x + size, y + size);
  ctx.moveTo(x + size, y); ctx.lineTo(x, y + size);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + size / 2, y); ctx.lineTo(x + size / 2, y + size);
  ctx.moveTo(x, y + size / 2); ctx.lineTo(x + size, y + size / 2);
  ctx.stroke();
  ctx.strokeStyle = '#d2232a';
  ctx.lineWidth = size * 0.055;
  ctx.beginPath();
  ctx.moveTo(x, y); ctx.lineTo(x + size, y + size);
  ctx.moveTo(x + size, y); ctx.lineTo(x, y + size);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + size / 2, y); ctx.lineTo(x + size / 2, y + size);
  ctx.moveTo(x, y + size / 2); ctx.lineTo(x + size, y + size / 2);
  ctx.stroke();
}

/* ---------- flags ---------- */

export function drawFlag(ctx, flag, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  switch (flag.kind) {
    case 'hb':
      bandH(ctx, r, flag.colors);
      break;
    case 'vb':
      bandV(ctx, r, flag.colors);
      break;
    case 'nordic':
      nordic(ctx, r, flag.bg, flag.cross);
      break;

    case 'us': {
      bandH(ctx, r, ['#c8102e', '#ffffff'], Array(13).fill(1));
      ctx.fillStyle = '#2a3691';
      ctx.fillRect(-r, -r, r * 0.78, r * 2 * (7 / 13));
      ctx.fillStyle = '#ffffff';
      const cw = (r * 0.78) / 6;
      const ch = (r * 2 * (7 / 13)) / 5;
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 6; col++) {
          const off = row % 2 ? cw / 2 : 0;
          star(ctx, -r + cw * (col + 0.5) + off, -r + ch * (row + 0.5), r * 0.062);
        }
      }
      break;
    }

    case 'uk': {
      ctx.fillStyle = '#0b2a72';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = r * 0.34;
      ctx.beginPath();
      ctx.moveTo(-r, -r); ctx.lineTo(r, r);
      ctx.moveTo(r, -r); ctx.lineTo(-r, r);
      ctx.stroke();
      ctx.strokeStyle = '#d2232a';
      ctx.lineWidth = r * 0.17;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-r, -r * 0.42, r * 2, r * 0.84);
      ctx.fillRect(-r * 0.42, -r, r * 0.84, r * 2);
      ctx.fillStyle = '#d2232a';
      ctx.fillRect(-r, -r * 0.24, r * 2, r * 0.48);
      ctx.fillRect(-r * 0.24, -r, r * 0.48, r * 2);
      break;
    }

    case 'ca': {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = '#e01b24';
      ctx.fillRect(-r, -r, r * 0.52, r * 2);
      ctx.fillRect(r * 0.48, -r, r * 0.52, r * 2);
      // stylised maple leaf
      ctx.beginPath();
      const L = r * 0.84;
      ctx.moveTo(0, -L * 0.55);
      ctx.lineTo(L * 0.16, -L * 0.2);
      ctx.lineTo(L * 0.4, -L * 0.28);
      ctx.lineTo(L * 0.3, -L * 0.02);
      ctx.lineTo(L * 0.5, L * 0.08);
      ctx.lineTo(L * 0.2, L * 0.24);
      ctx.lineTo(L * 0.26, L * 0.46);
      ctx.lineTo(0, L * 0.32);
      ctx.lineTo(-L * 0.26, L * 0.46);
      ctx.lineTo(-L * 0.2, L * 0.24);
      ctx.lineTo(-L * 0.5, L * 0.08);
      ctx.lineTo(-L * 0.3, -L * 0.02);
      ctx.lineTo(-L * 0.4, -L * 0.28);
      ctx.lineTo(-L * 0.16, -L * 0.2);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'br': {
      ctx.fillStyle = '#009b3a';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = '#fedf00';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.72);
      ctx.lineTo(r * 0.86, 0);
      ctx.lineTo(0, r * 0.72);
      ctx.lineTo(-r * 0.86, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#002776';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = r * 0.05;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.38, Math.PI * 0.75, Math.PI * 1.95);
      ctx.stroke();
      break;
    }

    case 'mx': {
      bandV(ctx, r, ['#006847', '#ffffff', '#ce1126']);
      ctx.fillStyle = '#7a5230';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4a6b3a';
      ctx.lineWidth = r * 0.035;
      ctx.beginPath();
      ctx.arc(0, r * 0.02, r * 0.22, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      break;
    }

    case 'ar': {
      bandH(ctx, r, ['#75aadb', '#ffffff', '#75aadb']);
      ctx.fillStyle = '#f6b40e';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f6b40e';
      ctx.lineWidth = r * 0.03;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.17, Math.sin(a) * r * 0.17);
        ctx.lineTo(Math.cos(a) * r * 0.25, Math.sin(a) * r * 0.25);
        ctx.stroke();
      }
      break;
    }

    case 'au': {
      ctx.fillStyle = '#012169';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      miniUnion(ctx, -r, -r, r * 1.0);
      ctx.fillStyle = '#ffffff';
      star(ctx, 0, 0, r * 0.1);
      star(ctx, 0, -r * 0.62, r * 0.13);
      star(ctx, r * 0.6, -r * 0.2, r * 0.11);
      star(ctx, r * 0.55, r * 0.4, r * 0.1);
      star(ctx, r * 0.1, r * 0.62, r * 0.11);
      star(ctx, r * 0.9, r * 0.72, r * 0.07);
      break;
    }

    case 'za': {
      ctx.fillStyle = '#e03c31';
      ctx.fillRect(-r, -r, r * 2, r);
      ctx.fillStyle = '#002395';
      ctx.fillRect(-r, 0, r * 2, r);
      // black triangle + gold/green Y
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-r, -r * 0.86);
      ctx.lineTo(r * 0.22, 0);
      ctx.lineTo(-r, r * 0.86);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffb612';
      ctx.lineWidth = r * 0.5;
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      ctx.moveTo(-r, -r * 0.62);
      ctx.lineTo(r * 0.1, 0);
      ctx.lineTo(-r, r * 0.62);
      ctx.stroke();
      ctx.strokeStyle = '#007749';
      ctx.lineWidth = r * 0.34;
      ctx.stroke();
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.moveTo(-r, -r * 0.42);
      ctx.lineTo(-r * 0.36, 0);
      ctx.lineTo(-r, r * 0.42);
      ctx.closePath();
      ctx.fill();
      // Y arms to the right edge
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = r * 0.5;
      ctx.beginPath();
      ctx.moveTo(-r * 0.1, 0); ctx.lineTo(r, -r * 0.5);
      ctx.moveTo(-r * 0.1, 0); ctx.lineTo(r, r * 0.5);
      ctx.stroke();
      ctx.strokeStyle = '#007749';
      ctx.lineWidth = r * 0.34;
      ctx.stroke();
      break;
    }

    case 'cn': {
      ctx.fillStyle = '#de2910';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = '#ffde00';
      star(ctx, -r * 0.52, -r * 0.5, r * 0.28);
      const small = [[-0.2, -0.72], [-0.06, -0.5], [-0.06, -0.28], [-0.2, -0.08]];
      for (const [x, y] of small) star(ctx, r * x, r * y, r * 0.1);
      break;
    }

    case 'in': {
      bandH(ctx, r, ['#ff9933', '#ffffff', '#138808']);
      ctx.strokeStyle = '#000080';
      ctx.lineWidth = r * 0.05;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.19, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.05, Math.sin(a) * r * 0.05);
        ctx.lineTo(Math.cos(a) * r * 0.17, Math.sin(a) * r * 0.17);
        ctx.stroke();
      }
      break;
    }

    case 'jp': {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = '#bc002d';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'tr': {
      ctx.fillStyle = '#e30a17';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-r * 0.16, 0, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e30a17';
      ctx.beginPath();
      ctx.arc(-r * 0.04, 0, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      star(ctx, r * 0.34, 0, r * 0.19, Math.PI / 2);
      break;
    }

    case 'eg': {
      bandH(ctx, r, ['#ce1126', '#ffffff', '#000000']);
      ctx.fillStyle = '#c09300';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'es': {
      bandH(ctx, r, ['#aa151b', '#f1bf00', '#aa151b'], [1, 2, 1]);
      ctx.fillStyle = '#aa151b';
      ctx.beginPath();
      ctx.ellipse(-r * 0.34, 0, r * 0.1, r * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    default:
      ctx.fillStyle = '#888';
      ctx.fillRect(-r, -r, r * 2, r * 2);
  }

  // sphere shading: rim darkening + specular highlight
  const shade = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.02);
  shade.addColorStop(0, 'rgba(255,255,255,.30)');
  shade.addColorStop(0.42, 'rgba(255,255,255,0)');
  shade.addColorStop(0.78, 'rgba(0,0,0,.10)');
  shade.addColorStop(1, 'rgba(0,0,0,.42)');
  ctx.fillStyle = shade;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  ctx.restore();
}
