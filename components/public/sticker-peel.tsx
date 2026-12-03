/**
 * Adapted from React Bits StickerPeel (TypeScript + Tailwind).
 * https://reactbits.dev/animations/sticker-peel
 * Upstream source: DavidHDev/react-bits src/ts-tailwind/Animations/StickerPeel/StickerPeel.tsx
 * Copyright (c) 2026 David Haz. See react-bits.LICENSE.md.
 */
"use client";

import Image from "next/image";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
} from "react";
import { cn } from "@/lib/utils";

export type StickerFinish = "gloss" | "matte" | "holo";

export interface StickerPeelProps
  extends Omit<
    HTMLAttributes<HTMLDivElement>,
    "style" | "draggable" | "onDragStart" | "onDragEnd"
  > {
  imageSrc: string;
  width?: number;
  rotate?: number;
  peelDirection?: number;
  peelBackHoverPct?: number;
  peelBackActivePct?: number;
  curlRadius?: number;
  finish?: StickerFinish;
  backColor?: string;
  lightingIntensity?: number;
  shadowIntensity?: number;
  followPointer?: boolean;
  draggable?: boolean;
  swing?: number;
  friction?: number;
  bounce?: number;
  intro?: boolean;
  initialPosition?: "center" | { x: number; y: number };
  onDragStart?: () => void;
  onDragEnd?: () => void;
  dpr?: number;
  style?: CSSProperties;
}

type Settings = {
  imageSrc: string;
  width: number;
  rotate: number;
  peelDirection: number;
  hoverPeel: number;
  activePeel: number;
  curlRadius: number;
  finish: number;
  backColor: string;
  lighting: number;
  shadow: number;
  followPointer: boolean;
  draggable: boolean;
  swing: number;
  friction: number;
  bounce: number;
  intro: boolean;
  initialPosition: "center" | { x: number; y: number };
  onDragStart?: () => void;
  onDragEnd?: () => void;
  dpr?: number;
};

type Point = { x: number; y: number };
type SpringState = Record<
  "swing" | "swingV" | "peel" | "peelV" | "lift" | "liftV",
  number
>;
type Press = {
  id: number;
  grab: Point;
  origin: Point;
  pointer: Point;
  pivot: Point;
  moving: boolean;
  samples: { x: number; y: number; t: number }[];
};
type Program = {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
};
type Target = {
  texture: WebGLTexture;
  buffer: WebGLFramebuffer;
  width: number;
  height: number;
};

const GRID = 64;
const PAD = 0.18;
const MAX_TEXTURE = 1024;
const MASK_SIZE = 96;
const LIGHT_HEIGHT = 260;
const FINISHES = { gloss: 0, matte: 1, holo: 2 };
let stack = 1;

const VERTEX = `#version 300 es
in vec2 aGrid;
uniform vec2 uCanvas;
uniform vec2 uMesh;
uniform vec2 uCenter;
uniform vec2 uDir;
uniform float uFold;
uniform float uRadius;
uniform float uAngle;
uniform float uScale;
uniform float uLift;
uniform int uPass;
uniform vec2 uShadowOffset;
uniform vec2 uShadowSlope;
out vec2 vUv;
out float vFold;
out vec3 vNormal;
out vec3 vPos;
out float vHeight;
out float vCurl;
const float PI = 3.14159265;

void main() {
  vec2 local = (aGrid - 0.5) * uMesh;
  float s = dot(local, uDir);
  float d = uFold - s;
  vec3 normal = vec3(0.0, 0.0, 1.0);
  float z = 0.0;
  vec2 p = local;
  if (d > 0.0) {
    float theta = d / uRadius;
    float along = uFold + d - PI * uRadius;
    z = 2.0 * uRadius;
    normal = vec3(0.0, 0.0, -1.0);
    if (theta < PI) {
      along = uFold - uRadius * sin(theta);
      z = uRadius * (1.0 - cos(theta));
      normal = vec3(uDir * sin(theta), cos(theta));
    }
    p += (along - s) * uDir;
  }
  float c = cos(uAngle);
  float sn = sin(uAngle);
  vec2 turned = vec2(c * p.x - sn * p.y, sn * p.x + c * p.y) * uScale;
  vNormal = vec3(c * normal.x - sn * normal.y, sn * normal.x + c * normal.y, normal.z);
  vUv = aGrid;
  vFold = d;
  vCurl = z * uScale;
  float height = z * uScale + uLift;
  vec2 screen = uCenter + turned;
  float depth = 0.0;
  if (uPass == 0 || uPass == 2) {
    vHeight = uPass == 0 ? height : z * uScale;
    screen += uShadowOffset + uShadowSlope * vHeight;
  } else {
    vHeight = height;
    depth = clamp(-height / 1000.0, -1.0, 1.0);
  }
  vPos = vec3(uCenter + turned, height);
  gl_Position = vec4(screen.x / uCanvas.x * 2.0 - 1.0, 1.0 - screen.y / uCanvas.y * 2.0, depth, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uImage;
uniform int uPass;
uniform int uFinish;
uniform vec3 uBack;
uniform vec3 uLight;
uniform float uShine;
uniform float uShadow;
uniform float uTexel;
uniform float uLod;
uniform float uRadius;
uniform vec2 uGlint;
in vec2 vUv;
in float vFold;
in vec3 vNormal;
in vec3 vPos;
in float vHeight;
in float vCurl;
out vec4 outColor;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  if (uPass == 0) {
    float alpha;
    if (vFold > 0.0) {
      alpha = textureLod(uImage, vUv, log2(max(1.5 * uTexel, 1.0))).a * (1.0 - smoothstep(0.0, uRadius, vCurl));
    } else {
      alpha = textureLod(uImage, vUv, log2(max((1.2 + vHeight * 0.55) * uTexel, 1.0))).a;
    }
    outColor = vec4(0.0, 0.0, 0.0, alpha * uShadow / (1.0 + vHeight * 0.03));
    return;
  }
  if (uPass == 2) {
    if (vFold <= 0.0) discard;
    float alpha = textureLod(uImage, vUv, log2(max(uTexel, 1.0))).a * smoothstep(0.0, uRadius, vCurl);
    outColor = vec4(alpha);
    return;
  }
  if (uPass == 1 && vFold > 0.0) discard;
  if (uPass == 3 && vFold <= 0.0) discard;
  vec4 art = textureLod(uImage, vUv, uLod);
  if (art.a < 0.004) discard;
  bool front = vNormal.z >= 0.0;
  vec3 n = normalize(front ? vNormal : -vNormal);
  vec3 toLight = normalize(uLight - vPos);
  vec3 halfway = normalize(toLight + vec3(0.0, 0.0, 1.0));
  float diffuse = max(dot(n, toLight), 0.0);
  float nh = max(dot(n, halfway), 0.0);
  vec3 key = normalize(vec3(-0.45, -0.6, 0.66));
  float shade = clamp(0.5 + 0.25 * dot(n, key) / key.z + 0.25 * n.z, 0.5, front ? 1.0 : 1.08);
  if (uPass == 1) shade = 1.0;
  vec3 color;
  if (!front) {
    float grain = hash(floor(vUv * 700.0)) * 0.05 - 0.025;
    color = uBack * (0.72 + 0.28 * diffuse + grain) * art.a + vec3(pow(nh, 24.0) * 0.16 * uShine) * art.a;
  } else if (uFinish == 1) {
    color = art.rgb * (0.84 + 0.18 * diffuse) + vec3(pow(nh, 8.0) * 0.07 * uShine) * art.a;
  } else {
    color = art.rgb * (0.88 + 0.14 * diffuse) + vec3(pow(nh, 180.0) * 0.3 + pow(nh, 24.0) * 0.03) * uShine * art.a;
  }
  float bend = uPass == 3 ? smoothstep(0.0, uRadius * 0.6, vCurl) : 0.0;
  float glare = pow(max(dot(n, normalize(key + vec3(0.0, 0.0, 1.0))), 0.0), 28.0) * bend * (0.14 + 0.24 * uShine);
  outColor = vec4(min(color * shade + vec3(glare) * art.a, vec3(art.a)), art.a);
}`;

const POST_VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const POST_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uStep;
uniform float uSigma;
uniform float uStrength;
uniform int uMode;
in vec2 vUv;
out vec4 outColor;

void main() {
  if (uMode == 1) {
    outColor = vec4(0.0, 0.0, 0.0, texture(uSource, vUv).a * uStrength);
    return;
  }
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -8; i <= 8; i++) {
    float offset = float(i);
    float weight = exp(-0.5 * offset * offset / (uSigma * uSigma));
    sum += texture(uSource, vUv + uStep * offset) * weight;
    total += weight;
  }
  outColor = sum / total;
}`;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const wrapAngle = (angle: number) =>
  Math.atan2(Math.sin(angle), Math.cos(angle));
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

const spring = (
  state: SpringState,
  key: "swing" | "peel" | "lift",
  target: number,
  frequency: number,
  damping: number,
  dt: number
) => {
  const omega = 2 * Math.PI * frequency;
  const velocity = `${key}V` as "swingV" | "peelV" | "liftV";
  state[velocity] +=
    (omega * omega * (target - state[key]) -
      2 * damping * omega * state[velocity]) *
    dt;
  state[key] += state[velocity] * dt;
};

const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
};

const link = (
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string
): Program | null => {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.bindAttribLocation(program, 0, "aGrid");
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
};

const convexHull = (points: [number, number][]) => {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const cross = (
    o: [number, number],
    a: [number, number],
    b: [number, number]
  ) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  sorted.forEach((point) => {
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0
    ) {
      lower.pop();
    }
    lower.push(point);
  });
  const upper: [number, number][] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const point = sorted[i];
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0
    ) {
      upper.pop();
    }
    upper.push(point);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
};

export function StickerPeel({
  imageSrc,
  width = 148,
  rotate = -6,
  peelDirection = 35,
  peelBackHoverPct = 24,
  peelBackActivePct = 38,
  curlRadius = 11,
  finish = "matte",
  backColor = "#e7dfb8",
  lightingIntensity = 0.42,
  shadowIntensity = 0.5,
  followPointer = true,
  draggable = true,
  swing = 0.85,
  friction = 0.55,
  bounce = 0.3,
  intro = false,
  initialPosition = "center",
  onDragStart,
  onDragEnd,
  dpr,
  className,
  style,
  ...rest
}: StickerPeelProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hitRef = useRef<HTMLDivElement>(null);
  const wakeRef = useRef<(() => void) | null>(null);
  const [shouldInitialize, setShouldInitialize] = useState(false);
  const [webglReady, setWebglReady] = useState(false);

  const settings: Settings = {
    imageSrc,
    width: Math.max(48, width),
    rotate: toRadians(rotate),
    peelDirection: toRadians(peelDirection),
    hoverPeel: clamp(peelBackHoverPct, 0, 100) / 100,
    activePeel: clamp(peelBackActivePct, 0, 100) / 100,
    curlRadius: Math.max(2, curlRadius),
    finish: FINISHES[finish] ?? 1,
    backColor,
    lighting: clamp(lightingIntensity, 0, 1),
    shadow: clamp(shadowIntensity, 0, 1),
    followPointer,
    draggable,
    swing: clamp(swing, 0, 3),
    friction: clamp(friction, 0, 1),
    bounce: clamp(bounce, 0, 1),
    intro,
    initialPosition,
    onDragStart,
    onDragEnd,
    dpr,
  };
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
    wakeRef.current?.();
  });

  useEffect(() => {
    const stage = rootRef.current?.parentElement;
    if (!stage || shouldInitialize) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let inView = false;
    const initializeWhenVisible = () => {
      if (inView && !motionQuery.matches) setShouldInitialize(true);
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      initializeWhenVisible();
    });
    observer.observe(stage);
    motionQuery.addEventListener("change", initializeWhenVisible);

    return () => {
      observer.disconnect();
      motionQuery.removeEventListener("change", initializeWhenVisible);
    };
  }, [shouldInitialize]);

  useEffect(() => {
    if (!shouldInitialize) return;
    const root = rootRef.current;
    const canvas = canvasRef.current;
    const hit = hitRef.current;
    const parent = root?.parentElement;
    if (!root || !canvas || !hit || !parent) return undefined;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduce = motionQuery.matches;

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      depth: true,
      stencil: false,
    });
    if (!gl) return undefined;

    const program = link(gl, VERTEX, FRAGMENT);
    const post = link(gl, POST_VERTEX, POST_FRAGMENT);
    if (!program || !post) return undefined;

    const u = program.uniforms;
    const pu = post.uniforms;
    const targets: Target[] = [0, 1].map(() => {
      const target = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, target);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const buffer = gl.createFramebuffer();
      return { texture: target, buffer, width: 0, height: 0 };
    });

    const view = { ratio: 1, size: 1, density: 0 };
    const sizeTargets = () => {
      const w = Math.max(1, Math.round(view.size / 2));
      const h = w;
      targets.forEach((target) => {
        if (target.width === w && target.height === h) return;
        target.width = w;
        target.height = h;
        gl.bindTexture(gl.TEXTURE_2D, target.texture);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          w,
          h,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null
        );
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          target.texture,
          0
        );
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };

    const vertices = new Float32Array((GRID + 1) * (GRID + 1) * 2);
    for (let y = 0; y <= GRID; y++) {
      for (let x = 0; x <= GRID; x++) {
        const i = (y * (GRID + 1) + x) * 2;
        vertices[i] = x / GRID;
        vertices[i + 1] = y / GRID;
      }
    }
    const indices = new Uint16Array(GRID * GRID * 6);
    let cursor = 0;
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const a = y * (GRID + 1) + x;
        const b = a + 1;
        const c = a + GRID + 1;
        const d = c + 1;
        indices.set([a, b, d, a, d, c], cursor);
        cursor += 6;
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const texture = gl.createTexture();
    const scratch = document.createElement("canvas");
    const scratchContext = scratch.getContext("2d", {
      willReadFrequently: true,
    });
    const probe = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
    const colorCache = new Map<string, number[]>();
    const parse = (value: string): number[] => {
      const key = String(value);
      const cached = colorCache.get(key);
      if (cached) return cached;
      let rgb = [0.9, 0.87, 0.72];
      if (probe) {
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = "#e7dfb8";
        probe.fillStyle = key;
        probe.fillRect(0, 0, 1, 1);
        const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
        rgb = [r / 255, g / 255, b / 255];
      }
      colorCache.set(key, rgb);
      return rgb;
    };

    const sticker: {
      ready: boolean;
      aspect: number;
      meshX: number;
      meshY: number;
      texel: number;
      mask: Uint8Array | null;
      maskW: number;
      maskH: number;
      hull: [number, number][];
    } = {
      ready: false,
      aspect: 1,
      meshX: 1,
      meshY: 1,
      texel: 1,
      mask: null,
      maskW: 1,
      maskH: 1,
      hull: [],
    };
    const bounds = { width: 1, height: 1 };
    const state = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      placed: false,
      swing: 0,
      swingV: 0,
      peel: 0,
      peelV: 0,
      lift: 0,
      liftV: 0,
      dir: settingsRef.current.peelDirection,
      hover: false,
      local: { x: 0, y: 0 },
      press: null as Press | null,
      pivotV: { x: 0, y: 0 },
      light: { x: 0, y: 0, z: LIGHT_HEIGHT },
      pointer: { x: 0, y: 0, inside: false },
      intro: settingsRef.current.intro && !reduce ? 0 : 1,
    };
    let raf = 0;
    let last = 0;
    let visible = true;
    let loadedSrc: string | null = null;
    let alive = true;
    let contextLost = false;
    let rendered = false;
    let resizePending = false;

    const height = () => settingsRef.current.width * sticker.aspect;

    const extentAlong = (dx: number, dy: number): [number, number] => {
      const s = settingsRef.current;
      const w = s.width;
      const h = height();
      if (!sticker.hull.length) {
        const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
        return [-half, half];
      }
      let min = Infinity;
      let max = -Infinity;
      sticker.hull.forEach(([px, py]) => {
        const value = px * w * dx + py * h * dy;
        if (value < min) min = value;
        if (value > max) max = value;
      });
      return [min, max];
    };

    const load = (src: string) => {
      loadedSrc = src;
      sticker.ready = false;
      if (!src) return;
      const image = new window.Image();
      image.crossOrigin = "anonymous";
      image.decoding = "async";
      image.onload = () => {
        if (!alive || contextLost || loadedSrc !== src || !scratchContext) return;
        const iw = image.naturalWidth || 240;
        const ih = image.naturalHeight || 240;
        const fit = Math.min(
          1,
          MAX_TEXTURE / (Math.max(iw, ih) * (1 + 2 * PAD))
        );
        const w = Math.max(1, Math.round(iw * fit));
        const h = Math.max(1, Math.round(ih * fit));
        const padX = Math.round(w * PAD);
        const padY = Math.round(h * PAD);
        scratch.width = w + padX * 2;
        scratch.height = h + padY * 2;
        scratchContext.clearRect(0, 0, scratch.width, scratch.height);
        scratchContext.drawImage(image, padX, padY, w, h);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          scratch
        );
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_MIN_FILTER,
          gl.LINEAR_MIPMAP_LINEAR
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        sticker.aspect = ih / iw;
        sticker.meshX = scratch.width / w;
        sticker.meshY = scratch.height / h;
        sticker.texel = scratch.width;

        const maskW = Math.max(8, Math.round(MASK_SIZE * Math.min(1, iw / ih)));
        const maskH = Math.max(8, Math.round(MASK_SIZE * Math.min(1, ih / iw)));
        scratch.width = maskW;
        scratch.height = maskH;
        scratchContext.clearRect(0, 0, maskW, maskH);
        scratchContext.drawImage(image, 0, 0, maskW, maskH);
        const pixels = scratchContext.getImageData(0, 0, maskW, maskH).data;
        const mask = new Uint8Array(maskW * maskH).fill(255);
        const queue: number[] = [];
        const visit = (x: number, y: number) => {
          const i = y * maskW + x;
          if (mask[i] === 0 || pixels[i * 4 + 3] > 100) return;
          mask[i] = 0;
          queue.push(i);
        };
        for (let x = 0; x < maskW; x++) {
          visit(x, 0);
          visit(x, maskH - 1);
        }
        for (let y = 0; y < maskH; y++) {
          visit(0, y);
          visit(maskW - 1, y);
        }
        while (queue.length) {
          const i = queue.pop() as number;
          const x = i % maskW;
          const y = (i - x) / maskW;
          if (x > 0) visit(x - 1, y);
          if (x < maskW - 1) visit(x + 1, y);
          if (y > 0) visit(x, y - 1);
          if (y < maskH - 1) visit(x, y + 1);
        }
        const points: [number, number][] = [];
        for (let y = 0; y < maskH; y++) {
          for (let x = 0; x < maskW; x++) {
            if (pixels[(y * maskW + x) * 4 + 3] > 127) {
              points.push([(x + 0.5) / maskW - 0.5, (y + 0.5) / maskH - 0.5]);
            }
          }
        }
        sticker.mask = mask;
        sticker.maskW = maskW;
        sticker.maskH = maskH;
        sticker.hull = convexHull(points);
        sticker.ready = true;
        layout();
        wake();
      };
      image.src = src;
    };

    const reach = () => {
      const s = settingsRef.current;
      const angle = s.rotate + state.swing;
      const grow = 1 + 0.07 * Math.max(0, state.lift);
      const w = (s.width / 2) * grow;
      const h = (height() / 2) * grow;
      const c = Math.abs(Math.cos(angle));
      const sn = Math.abs(Math.sin(angle));
      return { x: w * c + h * sn, y: w * sn + h * c };
    };

    const confine = () => {
      const s = settingsRef.current;
      const half = reach();
      const minX = Math.min(half.x, bounds.width / 2);
      const maxX = Math.max(bounds.width - half.x, bounds.width / 2);
      const minY = Math.min(half.y, bounds.height / 2);
      const maxY = Math.max(bounds.height - half.y, bounds.height / 2);
      if (state.x < minX) {
        state.x = minX;
        if (state.vx < 0) state.vx = -state.vx * s.bounce;
      } else if (state.x > maxX) {
        state.x = maxX;
        if (state.vx > 0) state.vx = -state.vx * s.bounce;
      }
      if (state.y < minY) {
        state.y = minY;
        if (state.vy < 0) state.vy = -state.vy * s.bounce;
      } else if (state.y > maxY) {
        state.y = maxY;
        if (state.vy > 0) state.vy = -state.vy * s.bounce;
      }
    };

    const applyLayout = () => {
      const s = settingsRef.current;
      view.ratio = Math.min(s.dpr || window.devicePixelRatio || 1, 2);
      bounds.width = Math.max(1, parent.clientWidth);
      bounds.height = Math.max(1, parent.clientHeight);
      const h = height();
      const size = Math.ceil(
        Math.hypot(s.width, h) * 1.16 + 2 * (36 + s.curlRadius)
      );
      if (size !== view.size || view.ratio !== view.density) {
        view.size = size;
        view.density = view.ratio;
        root.style.width = `${size}px`;
        root.style.height = `${size}px`;
        canvas.width = Math.round(size * view.ratio);
        canvas.height = Math.round(size * view.ratio);
      }
      hit.style.width = `${s.width}px`;
      hit.style.height = `${h}px`;
      if (!state.placed) {
        const start = s.initialPosition;
        const offset =
          start && typeof start === "object" ? start : { x: 0, y: 0 };
        state.x = bounds.width / 2 + (offset.x || 0);
        state.y = bounds.height / 2 + (offset.y || 0);
        state.light = {
          x: state.x - s.width * 0.45,
          y: state.y - h * 0.9,
          z: LIGHT_HEIGHT * 1.6,
        };
        state.placed = true;
      }
      confine();
    };

    const layout = () => {
      resizePending = true;
      wake();
    };

    const toParent = (event: PointerEvent): Point => {
      const rect = parent.getBoundingClientRect();
      return {
        x: event.clientX - rect.left - parent.clientLeft,
        y: event.clientY - rect.top - parent.clientTop,
      };
    };

    const toLocal = (point: Point): Point => {
      const s = settingsRef.current;
      const angle = -(s.rotate + state.swing);
      const scale = 1 + 0.07 * Math.max(0, state.lift);
      const dx = point.x - state.x;
      const dy = point.y - state.y;
      return {
        x: (Math.cos(angle) * dx - Math.sin(angle) * dy) / scale,
        y: (Math.sin(angle) * dx + Math.cos(angle) * dy) / scale,
      };
    };

    const solid = (local: Point) => {
      if (!sticker.mask) return false;
      const s = settingsRef.current;
      const mx = Math.floor((local.x / s.width + 0.5) * sticker.maskW);
      const my = Math.floor((local.y / height() + 0.5) * sticker.maskH);
      if (mx < 0 || my < 0 || mx >= sticker.maskW || my >= sticker.maskH) {
        return false;
      }
      return sticker.mask[my * sticker.maskW + mx] > 100;
    };

    const draw = () => {
      const s = settingsRef.current;
      const size = view.size;
      root.style.transform = `translate3d(${state.x - size / 2}px, ${state.y - size / 2}px, 0)`;
      const angle = s.rotate + state.swing;
      const scale = 1 + 0.07 * Math.max(0, state.lift);
      hit.style.transform = `translate(-50%, -50%) rotate(${angle}rad) scale(${scale})`;

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!sticker.ready || reduce) return;

      const w = s.width;
      const h = height();
      const dx = -Math.sin(state.dir);
      const dy = Math.cos(state.dir);
      const [start, end] = extentAlong(dx, dy);
      const peel = clamp(state.peel, 0, 1);
      const fold = start + peel * (end - start);
      const lift = Math.max(0, state.lift);
      const center = size / 2;
      const count = GRID * GRID * 6;
      const peeled = peel > 0.001;

      gl.useProgram(program.program);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(u.uImage, 0);
      gl.uniform2f(u.uCanvas, size, size);
      gl.uniform2f(u.uMesh, w * sticker.meshX, h * sticker.meshY);
      gl.uniform2f(u.uCenter, center, center);
      gl.uniform2f(u.uDir, dx, dy);
      gl.uniform1f(u.uFold, fold);
      gl.uniform1f(u.uRadius, s.curlRadius);
      gl.uniform1f(u.uAngle, angle);
      gl.uniform1f(u.uScale, scale);
      gl.uniform1f(u.uLift, lift * 24);
      gl.uniform2f(u.uShadowOffset, 1.2, 2.4);
      gl.uniform2f(u.uShadowSlope, 0.28, 0.55);
      gl.uniform1i(u.uFinish, s.finish);
      gl.uniform3fv(u.uBack, parse(s.backColor));
      gl.uniform3f(
        u.uLight,
        state.light.x - (state.x - center),
        state.light.y - (state.y - center),
        state.light.z
      );
      gl.uniform1f(u.uShine, s.lighting);
      gl.uniform1f(u.uShadow, s.shadow * 0.55);
      gl.uniform1f(u.uTexel, sticker.texel / (w * sticker.meshX));
      gl.uniform1f(
        u.uLod,
        Math.max(
          0,
          Math.log2(sticker.texel / (w * sticker.meshX * scale * view.ratio))
        )
      );
      const glint = toLocal(state.light);
      gl.uniform2f(
        u.uGlint,
        glint.x / (w * sticker.meshX) + 0.5,
        glint.y / (h * sticker.meshY) + 0.5
      );
      gl.disable(gl.DEPTH_TEST);

      if (peeled) {
        sizeTargets();
        const [first, second] = targets;
        gl.bindFramebuffer(gl.FRAMEBUFFER, first.buffer);
        gl.viewport(0, 0, first.width, first.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.BLEND);
        gl.uniform1i(u.uPass, 2);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
        gl.useProgram(post.program);
        gl.uniform1i(pu.uSource, 1);
        gl.uniform1i(pu.uMode, 0);
        gl.uniform1f(pu.uSigma, Math.min(4, (2.5 + s.curlRadius * 0.15) / 2));
        gl.activeTexture(gl.TEXTURE1);
        gl.bindFramebuffer(gl.FRAMEBUFFER, second.buffer);
        gl.bindTexture(gl.TEXTURE_2D, first.texture);
        gl.uniform2f(pu.uStep, 1 / first.width, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, first.buffer);
        gl.bindTexture(gl.TEXTURE_2D, second.texture);
        gl.uniform2f(pu.uStep, 0, 1 / first.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(program.program);
        gl.activeTexture(gl.TEXTURE0);
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(u.uPass, 0);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      gl.uniform1i(u.uPass, 1);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);

      if (peeled) {
        gl.useProgram(post.program);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, targets[0].texture);
        gl.uniform1i(pu.uMode, 1);
        gl.uniform1f(pu.uStrength, s.shadow * 0.55);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.useProgram(program.program);
        gl.activeTexture(gl.TEXTURE0);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.uniform1i(u.uPass, 3);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
        gl.disable(gl.DEPTH_TEST);
      }
    };

    const frame = (now: number) => {
      raf = 0;
      if (contextLost || !visible || document.hidden || reduce) return;
      if (resizePending) {
        resizePending = false;
        applyLayout();
      }
      const s = settingsRef.current;
      const dt = last ? clamp((now - last) / 1000, 0.001, 1 / 30) : 1 / 60;
      last = now;
      if (s.imageSrc !== loadedSrc) load(s.imageSrc);
      const h = height();
      if (state.intro < 1 && sticker.ready) {
        state.intro = Math.min(1, state.intro + dt / 1.1);
      }
      const press = state.press;
      const drag = press && press.moving ? press : null;
      if (drag) {
        const target = drag.pointer;
        const prev = drag.pivot;
        const smoothing = 1 - Math.exp(-dt / 0.045);
        const vx =
          state.pivotV.x +
          ((target.x - prev.x) / dt - state.pivotV.x) * smoothing;
        const vy =
          state.pivotV.y +
          ((target.y - prev.y) / dt - state.pivotV.y) * smoothing;
        const ax = (vx - state.pivotV.x) / dt;
        const ay = (vy - state.pivotV.y) / dt;
        state.pivotV.x = vx;
        state.pivotV.y = vy;
        drag.pivot = { x: target.x, y: target.y };
        const angle = s.rotate + state.swing;
        const rx = -(
          Math.cos(angle) * drag.grab.x -
          Math.sin(angle) * drag.grab.y
        );
        const ry = -(
          Math.sin(angle) * drag.grab.x +
          Math.cos(angle) * drag.grab.y
        );
        const inertia = (s.width * s.width + h * h) / 12 + rx * rx + ry * ry;
        const torque =
          (rx * -clamp(ay, -24000, 24000) - ry * -clamp(ax, -24000, 24000)) /
          inertia;
        const omega = 2 * Math.PI * 1.5;
        state.swingV +=
          (torque * 1.1 * s.swing -
            omega * omega * state.swing -
            2 * 0.45 * omega * state.swingV) *
          dt;
        state.swing = clamp(state.swing + state.swingV * dt, -1.0, 1.0);
        const turned = s.rotate + state.swing;
        const grip = 1 + 0.07 * Math.max(0, state.lift);
        state.x =
          target.x -
          (Math.cos(turned) * drag.grab.x - Math.sin(turned) * drag.grab.y) *
            grip;
        state.y =
          target.y -
          (Math.sin(turned) * drag.grab.x + Math.cos(turned) * drag.grab.y) *
            grip;
        confine();
      } else {
        spring(state, "swing", 0, 1.4, 0.34, dt);
        const decay = Math.exp(-dt * (1.5 + 9 * s.friction));
        state.vx *= decay;
        state.vy *= decay;
        if (Math.hypot(state.vx, state.vy) < 4) {
          state.vx = 0;
          state.vy = 0;
        }
        state.x += state.vx * dt;
        state.y += state.vy * dt;
        confine();
      }

      const peelTarget = press ? s.activePeel : state.hover ? s.hoverPeel : 0;
      spring(
        state,
        "peel",
        peelTarget,
        press || state.hover ? 3 : 3.6,
        press || state.hover ? 0.72 : 0.64,
        dt
      );
      spring(state, "lift", drag ? 1 : 0, 3.2, 0.55, dt);

      let dirTarget = s.peelDirection;
      if (
        press &&
        Math.hypot(press.grab.x, press.grab.y) > Math.min(s.width, h) * 0.12
      ) {
        dirTarget = Math.atan2(press.grab.x, -press.grab.y);
      } else if (
        s.followPointer &&
        state.hover &&
        Math.hypot(state.local.x, state.local.y) > Math.min(s.width, h) * 0.12
      ) {
        dirTarget = Math.atan2(state.local.x, -state.local.y);
      }
      state.dir +=
        wrapAngle(dirTarget - state.dir) * (1 - Math.exp(-dt / 0.12));

      const lightTarget = state.pointer.inside
        ? { x: state.pointer.x, y: state.pointer.y, z: LIGHT_HEIGHT }
        : {
            x: state.x - s.width * 0.45,
            y: state.y - h * 0.9,
            z: LIGHT_HEIGHT * 1.6,
          };
      const follow = 1 - Math.exp(-dt / 0.08);
      state.light.x += (lightTarget.x - state.light.x) * follow;
      state.light.y += (lightTarget.y - state.light.y) * follow;
      state.light.z += (lightTarget.z - state.light.z) * follow;

      draw();
      if (sticker.ready && !rendered && !gl.isContextLost()) {
        rendered = true;
        setWebglReady(true);
      }

      const moving =
        press ||
        Math.abs(state.peel - peelTarget) > 0.0005 ||
        Math.abs(state.peelV) > 0.0005 ||
        Math.abs(state.lift - (drag ? 1 : 0)) > 0.0005 ||
        Math.abs(state.liftV) > 0.0005 ||
        Math.abs(state.swing) > 0.0005 ||
        Math.abs(state.swingV) > 0.0005 ||
        state.vx !== 0 ||
        state.vy !== 0 ||
        Math.abs(wrapAngle(dirTarget - state.dir)) > 0.002 ||
        Math.hypot(
          lightTarget.x - state.light.x,
          lightTarget.y - state.light.y,
          lightTarget.z - state.light.z
        ) > 0.5;
      if (moving) raf = requestAnimationFrame(frame);
      else last = 0;
    };

    function wake() {
      if (!raf && visible && !document.hidden && !reduce && !contextLost) {
        raf = requestAnimationFrame(frame);
      }
    }

    const updateHover = (event: PointerEvent) => {
      if (reduce) return;
      const point = toParent(event);
      state.local = toLocal(point);
      const over = solid(state.local);
      if (over !== state.hover) {
        state.hover = over;
        if (over) root.setAttribute("data-sticker-hover", "");
        else root.removeAttribute("data-sticker-hover");
      }
      hit.style.cursor =
        over && settingsRef.current.draggable
          ? state.press
            ? "grabbing"
            : "grab"
          : "";
    };

    const onPointerMove = (event: PointerEvent) => {
      if (reduce) return;
      const point = toParent(event);
      state.pointer.x = point.x;
      state.pointer.y = point.y;
      state.pointer.inside =
        point.x >= 0 &&
        point.y >= 0 &&
        point.x <= bounds.width &&
        point.y <= bounds.height;
      wake();
    };

    const onHitMove = (event: PointerEvent) => {
      if (reduce) return;
      const press = state.press;
      if (!press) {
        updateHover(event);
      } else if (press.id === event.pointerId) {
        const point = toParent(event);
        press.pointer = point;
        if (
          !press.moving &&
          Math.hypot(point.x - press.origin.x, point.y - press.origin.y) > 3
        ) {
          press.moving = settingsRef.current.draggable;
          if (press.moving) {
            root.setAttribute("data-sticker-dragging", "");
            settingsRef.current.onDragStart?.();
          }
        }
        press.samples.push({ x: point.x, y: point.y, t: performance.now() });
        if (press.samples.length > 8) press.samples.shift();
      }
      wake();
    };

    const onHitLeave = () => {
      if (state.press) return;
      state.hover = false;
      root.removeAttribute("data-sticker-hover");
      hit.style.cursor = "";
      wake();
    };

    const onHitDown = (event: PointerEvent) => {
      if (reduce) return;
      const s = settingsRef.current;
      if (event.button !== 0 || !sticker.ready) return;
      updateHover(event);
      if (!state.hover) return;
      const point = toParent(event);
      state.press = {
        id: event.pointerId,
        grab: toLocal(point),
        origin: point,
        pointer: point,
        pivot: point,
        moving: false,
        samples: [],
      };
      state.pivotV = { x: 0, y: 0 };
      state.vx = 0;
      state.vy = 0;
      hit.setPointerCapture?.(event.pointerId);
      if (s.draggable) {
        hit.style.cursor = "grabbing";
        stack += 1;
        root.style.zIndex = String(stack);
      }
      event.preventDefault();
      wake();
    };

    const onHitUp = (event: PointerEvent) => {
      const press = state.press;
      if (!press || press.id !== event.pointerId) return;
      state.press = null;
      root.removeAttribute("data-sticker-dragging");
      if (hit.hasPointerCapture?.(event.pointerId)) {
        hit.releasePointerCapture(event.pointerId);
      }
      const now = performance.now();
      const recent = press.samples.filter((sample) => now - sample.t < 90);
      if (event.type === "pointerup" && press.moving && recent.length > 1 && !reduce) {
        const a = recent[0];
        const b = recent[recent.length - 1];
        const span = Math.max(b.t - a.t, 16) / 1000;
        const speed = 2200;
        state.vx = clamp((b.x - a.x) / span, -speed, speed);
        state.vy = clamp((b.y - a.y) / span, -speed, speed);
      }
      updateHover(event);
      if (event.pointerType !== "mouse") {
        state.hover = false;
        root.removeAttribute("data-sticker-hover");
      }
      if (press.moving) settingsRef.current.onDragEnd?.();
      wake();
    };

    const onLeaveWindow = () => {
      state.pointer.inside = false;
      wake();
    };

    const onVisibility = () => {
      last = 0;
      wake();
    };

    const onMotionChange = () => {
      reduce = motionQuery.matches;
      if (reduce) {
        cancelAnimationFrame(raf);
        raf = 0;
        state.press = null;
        state.hover = false;
        state.peel = 0;
        state.peelV = 0;
        state.swing = 0;
        state.swingV = 0;
        state.lift = 0;
        state.liftV = 0;
        state.vx = 0;
        state.vy = 0;
        root.removeAttribute("data-sticker-hover");
        root.removeAttribute("data-sticker-dragging");
        rendered = false;
        setWebglReady(false);
      } else {
        layout();
      }
    };

    const onContextLost = () => {
      contextLost = true;
      cancelAnimationFrame(raf);
      raf = 0;
      setWebglReady(false);
    };

    const resizeObserver = new ResizeObserver(() => {
      layout();
      wake();
    });
    resizeObserver.observe(parent);

    const intersection = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting);
      if (visible) {
        last = 0;
        wake();
      }
    });
    intersection.observe(parent);

    canvas.addEventListener("webglcontextlost", onContextLost);
    parent.addEventListener("pointermove", onPointerMove, { passive: true });
    parent.addEventListener("pointerleave", onLeaveWindow);
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery.addEventListener("change", onMotionChange);
    hit.addEventListener("pointermove", onHitMove);
    hit.addEventListener("pointerleave", onHitLeave);
    hit.addEventListener("pointerdown", onHitDown);
    hit.addEventListener("pointerup", onHitUp);
    hit.addEventListener("pointercancel", onHitUp);

    load(settingsRef.current.imageSrc);
    layout();
    wakeRef.current = () => {
      layout();
      wake();
    };
    wake();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      wakeRef.current = null;
      resizeObserver.disconnect();
      intersection.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      parent.removeEventListener("pointermove", onPointerMove);
      parent.removeEventListener("pointerleave", onLeaveWindow);
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery.removeEventListener("change", onMotionChange);
      hit.removeEventListener("pointermove", onHitMove);
      hit.removeEventListener("pointerleave", onHitLeave);
      hit.removeEventListener("pointerdown", onHitDown);
      hit.removeEventListener("pointerup", onHitUp);
      hit.removeEventListener("pointercancel", onHitUp);
      gl.deleteTexture(texture);
      targets.forEach((target) => {
        gl.deleteTexture(target.texture);
        gl.deleteFramebuffer(target.buffer);
      });
      gl.deleteProgram(post.program);
      gl.deleteBuffer(vertexBuffer);
      gl.deleteBuffer(indexBuffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program.program);
      if (!canvas.isConnected) {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, [shouldInitialize]);

  return (
    <>
      {/* Static SSR / no-JS / reduced-motion / WebGL-fallback artwork */}
      <div
        aria-hidden="true"
        data-sticker-fallback=""
        className={cn(
          "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 select-none motion-safe:transition-opacity motion-safe:duration-150",
          webglReady ? "opacity-0" : "opacity-100"
        )}
        style={{
          width: `${width}px`,
          height: `${width}px`,
        }}
      >
        <Image
          src={imageSrc}
          alt=""
          width={width}
          height={width}
          unoptimized
          draggable={false}
          className="block h-full w-full select-none drop-shadow-[0_4px_8px_rgba(24,24,27,0.14)]"
          style={{ transform: `rotate(${rotate}deg)` }}
        />
      </div>

      {/* Live WebGL2 peelable sticker */}
      <div
        ref={rootRef}
        data-sticker-peel=""
        data-sticker-mode={webglReady ? "webgl" : "static"}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-0 left-0 will-change-transform",
          webglReady ? "opacity-100" : "opacity-0",
          className
        )}
        style={style}
        {...rest}
        >
        <canvas
          ref={canvasRef}
          className="pointer-events-none block h-full w-full"
          aria-hidden="true"
        />
        <div
          ref={hitRef}
          data-sticker-hit=""
          className={cn(
            "absolute top-1/2 left-1/2 select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]",
            webglReady
              ? "pointer-events-auto touch-pan-y"
              : "pointer-events-none"
          )}
        />
      </div>
    </>
  );
}
