export interface CameraOptions {
  viewWidth: number;
  viewHeight: number;
  bbox: [number, number, number, number];
  zoom?: number;
  offsetX?: number;
  offsetY?: number;
  fit?: "contain" | "cover" | "width" | "height";
}

/** Orthographic camera matching Unity's 2D convention (y up, world units). */
export class Camera2D {
  readonly viewWidth: number;
  readonly viewHeight: number;
  readonly scale: number;
  readonly centerX: number;
  readonly centerY: number;

  constructor(options: CameraOptions) {
    const [minX, minY, maxX, maxY] = options.bbox;
    const bw = maxX - minX;
    const bh = maxY - minY;
    const fit = options.fit ?? "contain";
    const fitScale =
      fit === "width" ? options.viewWidth / bw :
      fit === "height" ? options.viewHeight / bh :
      fit === "cover" ? Math.max(options.viewWidth / bw, options.viewHeight / bh) :
      Math.min(options.viewWidth / bw, options.viewHeight / bh);
    this.scale = fitScale * (options.zoom ?? 1);
    this.centerX = (minX + maxX) / 2 + (options.offsetX ?? 0);
    this.centerY = (minY + maxY) / 2 + (options.offsetY ?? 0);
    this.viewWidth = options.viewWidth;
    this.viewHeight = options.viewHeight;
  }

  /** Column-major matrix for WebGL (z passthrough). */
  matrix(): Float32Array {
    const sx = (2 * this.scale) / this.viewWidth;
    const sy = (2 * this.scale) / this.viewHeight;
    const tx = -this.centerX * sx;
    const ty = -this.centerY * sy;
    return new Float32Array([
      sx, 0, 0, 0,
      0, sy, 0, 0,
      0, 0, 1, 0,
      tx, ty, 0, 1,
    ]);
  }

  screenToWorld(x: number, y: number): [number, number] {
    const wx = (x - this.viewWidth / 2) / this.scale + this.centerX;
    const wy = -(y - this.viewHeight / 2) / this.scale + this.centerY;
    return [wx, wy];
  }
}
