import type { BufferIndexEntry, SceneData, TextureIndexEntry } from "./types";

export interface SceneAssets {
  scene: SceneData;
  buffers: Uint8Array;
  bufferIndex: Record<string, BufferIndexEntry>;
  textures: Record<string, TextureIndexEntry>;
}

export async function loadScene(base: string): Promise<SceneAssets> {
  const [scene, bufferIndex, textureIndex, buffers] = await Promise.all([
    (async () => {
      const gz = await fetch(`${base}/scene.json.gz`);
      if (gz.ok && typeof DecompressionStream !== "undefined") {
        const stream = gz.body!.pipeThrough(new DecompressionStream("gzip"));
        return JSON.parse(await new Response(stream).text()) as SceneData;
      }
      return fetch(`${base}/scene.json`).then((r) => r.json() as Promise<SceneData>);
    })(),
    fetch(`${base}/buffers.json`).then((r) => r.json() as Promise<Record<string, BufferIndexEntry>>),
    fetch(`${base}/textures.json`).then((r) => r.json() as Promise<Record<string, TextureIndexEntry>>),
    (async () => {
      const gz = await fetch(`${base}/buffers.bin.gz`);
      if (gz.ok && typeof DecompressionStream !== "undefined") {
        const stream = gz.body!.pipeThrough(new DecompressionStream("gzip"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      }
      return fetch(`${base}/buffers.bin`).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b));
    })(),
  ]);
  return { scene, buffers, bufferIndex, textures: textureIndex };
}
