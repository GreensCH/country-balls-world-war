export interface SceneAttr {
  index: number;
  buffer: number;
  size: number;
  type: number;
  normalized: boolean;
  stride: number;
  offset: number;
}

export interface SceneTextureRef {
  unit: number;
  id: number;
  target?: number;
}

export interface SceneUniform {
  type: number;
  size: number;
  value: number[];
}

export interface SceneState {
  blendEnabled?: boolean;
  blend?: number[] | null;
  blendEquation?: number;
  viewport?: number[] | null;
  scissor?: number[] | null;
  scissorTest?: boolean;
  colorMask?: number[] | null;
  stencilTest?: boolean;
  stencilFunc?: number[] | null;
  stencilOp?: number[] | null;
  stencilMask?: number | null;
  clearStencilValue?: number;
  depthTest?: boolean;
  depthFunc?: number | null;
  depthMask?: boolean | null;
  cull?: boolean;
  framebuffer?: string;
  clearColor?: number[] | null;
  clearDepthValue?: number | null;
}

export interface SceneDraw {
  kind: "elements" | "arrays" | "clear";
  mask?: number;
  hidden?: boolean;
  mode: number;
  count: number;
  offset?: number;
  first?: number;
  type?: number;
  program: number;
  attrs: SceneAttr[];
  element: number | null;
  textures: SceneTextureRef[];
  uniforms: Record<string, SceneUniform>;
  attribBindings: Record<string, number>;
  state: SceneState;
}

export interface SceneShader {
  type?: number;
  source?: string;
}

export interface SceneProgram {
  id: number;
  shaders: SceneShader[];
}

export interface SceneData {
  draws: SceneDraw[];
  programs: SceneProgram[];
}

export interface BufferIndexEntry {
  target: number;
  bytes: number;
  offset: number;
  length: number;
}

export interface TextureIndexEntry {
  w: number;
  h: number;
  file: string;
}
