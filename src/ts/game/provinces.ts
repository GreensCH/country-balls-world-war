export interface ProvinceData {
  id: number;
  color: [number, number, number];
  centroid: [number, number];
  bbox: [number, number, number, number];
  vertexOffset: number;
  vertexCount: number;
  indexOffset: number;
  indexCount: number;
  tris: number;
}

export interface ProvinceMap {
  vp: number[];
  screenSpace?: boolean;
  provinces: ProvinceData[];
  positions: Float32Array;
  indices: Uint16Array;
  adjacency: number[][];
}

export function worldToScreen(vp: number[], x: number, y: number): [number, number] {
  const cx = vp[0] * x + vp[4] * y + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[13];
  const cw = vp[3] * x + vp[7] * y + vp[15] || 1;
  return [((cx / cw) * 0.5 + 0.5) * 960, (1 - ((cy / cw) * 0.5 + 0.5)) * 600];
}

export async function loadProvinces(base: string, mapName = "china"): Promise<ProvinceMap> {
  const meta = await fetch(`${base}/map/${mapName}/provinces.json`).then((r) => r.json());
  const bin = await fetch(`${base}/map/${mapName}/provinces.bin`).then((r) => r.arrayBuffer());
  const positions = new Float32Array(bin, 0, meta.vertexFloatCount);
  const indices = new Uint16Array(bin, meta.vertexFloatCount * 4, meta.indexCount);
  const provinces: ProvinceData[] = meta.provinces;

  // Adjacency: vertex-level spatial hash, two provinces touch when boundary vertices are within 0.03 world units.
  const cell = 0.03;
  const vertexHash = new Map<string, { pid: number; x: number; y: number }[]>();
  for (const p of provinces) {
    for (let i = p.vertexOffset; i < p.vertexOffset + p.vertexCount; i++) {
      const x = positions[i * 2], y = positions[i * 2 + 1];
      const k = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      let arr = vertexHash.get(k);
      if (!arr) { arr = []; vertexHash.set(k, arr); }
      arr.push({ pid: p.id, x, y });
    }
  }
  const adj: Set<number>[] = provinces.map(() => new Set<number>());
  for (const p of provinces) {
    for (let i = p.vertexOffset; i < p.vertexOffset + p.vertexCount; i++) {
      const x = positions[i * 2], y = positions[i * 2 + 1];
      const bx = Math.floor(x / cell), by = Math.floor(y / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const arr = vertexHash.get(`${bx + dx},${by + dy}`);
        if (!arr) continue;
        for (const v of arr) {
          if (v.pid === p.id) continue;
          if (Math.abs(v.x - x) <= 0.025 && Math.abs(v.y - y) <= 0.025) { adj[p.id].add(v.pid); adj[v.pid].add(p.id); }
        }
      }
    }
  }
  return { vp: meta.vp, screenSpace: meta.screenSpace === true, provinces, positions, indices, adjacency: adj.map((s) => [...s]) };
}
