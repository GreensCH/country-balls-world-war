import type { BufferIndexEntry, SceneData, TextureIndexEntry } from "./types";

export interface SceneAssets {
  scene: SceneData;
  buffers: Uint8Array;
  bufferIndex: Record<string, BufferIndexEntry>;
  textures: Record<string, TextureIndexEntry>;
}

async function fetchRetry(url: string, attempts = 3): Promise<Response> {
  let last: Response | null = null;
  for (let i = 0; i < attempts; i++) {
    const r = await fetch(url, i === attempts - 1 ? { cache: "reload" } : undefined);
    if (r.ok) return r;
    last = r;
    if (r.status !== 429 && r.status < 500) return r;
    await new Promise((res) => setTimeout(res, 800 * (i + 1)));
  }
  return last!;
}

export async function loadScene(base: string): Promise<SceneAssets> {
  const [scene, bufferIndex, textureIndex, buffers] = await Promise.all([
    (async () => {
      const gz = await fetchRetry(`${base}/scene.json.gz`);
      if (gz.ok && typeof DecompressionStream !== "undefined") {
        const stream = gz.body!.pipeThrough(new DecompressionStream("gzip"));
        return JSON.parse(await new Response(stream).text()) as SceneData;
      }
      return fetch(`${base}/scene.json`).then((r) => r.json() as Promise<SceneData>);
    })(),
    fetchRetry(`${base}/buffers.json`).then((r) => r.json() as Promise<Record<string, BufferIndexEntry>>),
    fetchRetry(`${base}/textures.json`).then((r) => r.json() as Promise<Record<string, TextureIndexEntry>>),
    (async () => {
      const gz = await fetchRetry(`${base}/buffers.bin.gz`);
      if (gz.ok && typeof DecompressionStream !== "undefined") {
        const stream = gz.body!.pipeThrough(new DecompressionStream("gzip"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      }
      return fetch(`${base}/buffers.bin`).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b));
    })(),
  ]);
  return { scene, buffers, bufferIndex, textures: textureIndex };
}
