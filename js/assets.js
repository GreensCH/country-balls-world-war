// Optional art overrides.
//
// If you own the rights to a commercial build and want the exact original
// sprites, drop them in assets/ and describe them in assets/manifest.json:
//
//   { "balls": { "us": "us.png", "cn": "cn.png" } }
//
// Each file is used as the "flag skin" of that countryball (a square image is
// clipped to the sphere; the face, rim light and shadow are still drawn on
// top). Leave the manifest empty to keep the procedural art.

const overrides = new Map();

export async function loadOverrides() {
  try {
    const res = await fetch('assets/manifest.json', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const entries = Object.entries(data.balls || {});
    await Promise.all(
      entries.map(async ([id, file]) => {
        const img = new Image();
        img.src = `assets/${file}`;
        try {
          await img.decode();
          overrides.set(id, img);
        } catch {
          /* keep procedural art for this one */
        }
      })
    );
  } catch {
    /* no manifest — procedural art only */
  }
}

export function ballOverride(id) {
  return overrides.get(id) || null;
}

export function overrideCount() {
  return overrides.size;
}
