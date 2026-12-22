// The 3D view in late light: low sun with soft shadows, light from the
// whole sky, one bounce off whatever the sun hits, and edge smoothing
// when you stop. It stands in for gl/layer.ts, and draws with it: that
// layer's own plants, untouched, in this yard. Other looks (`STYLES`) put
// their own colours on the same yard, sun and shadows.
//
// The yard holds still, so its sky and bounce are worked out once, a little
// each frame, and kept at every corner of every shape. While the view moves
// it draws a quick picture; when it stops, `step` refines a full one for a
// moment, then rests. Until the light is ready there's only the page's own
// sand, and the yard fades in over it. In plan, always, what shows is
// today's drawing, and the one fades into the other.
//
// The graphics card works behind the page's back: sent more than it can
// draw, it falls pictures behind, and the whole page with it. So it's only
// sent another when it has finished the last (`busy`), it's timed on each,
// and one that takes too long is given less to do (`EASE`).

import { skyClock } from "./sky";
import { bindLights, lightsFor } from "./night";
import type { HouseLooks } from "@/lib/house/look";
import { createGLLayer, type GLLayer, type GLPlant, type GLView, type GLYard } from "../gl/layer";
import { createHost, type Run } from "./host";
import { clamp, cross, dot, norm, rng, type Mesh, type V3 } from "./mesh";
import * as DESERT from "./desert";
import { paintGround, placeOf, type Painted } from "./desert-ground";
import * as PENCIL from "./pencil";
import { filled, running, settled, stepsOf, STILL, wayOf, type Way } from "./rise";
import * as GLSL from "./shaders";
import type { XZ } from "./shape";
import { buildHouses, buildingsOf, buildYard, FT, GROUND_Y, PHOTO_DEEP, PHOTO_SIZE, PHOTOS, PLANT_Y, WATER_Y, yardKeyOf, type LitYard, type YardSource } from "./yard";

/** How the yard's drawn: in late light, in coloured pencil (pencil.ts), or
 *  in flat paint on a painted ground (desert.ts). */
export type ViewLook = "light" | "pencil" | "desert";
type Styled = Exclude<ViewLook, "light">;

/** What a look other than late light brings: its own shaders for the same
 *  yard, sun and shadows. Only the ones a look needs are made for it. */
type Style = {
  shaders: Record<"main" | "water" | "out", readonly [vs: string, fs: string]> & { line?: readonly [vs: string, fs: string] };
  /** Which way a plant's colours end up (`PLANT_LIGHT`). */
  ending: number;
  /** Whether it stands on a painted ground, under plain roofs, and not on
   *  the gravel and tiles. */
  base: boolean;
};
const STYLES: Record<Styled, Style> = {
  pencil: {
    shaders: {
      main: [GLSL.MAIN_VS, PENCIL.pencilFS(PHOTOS.length)],
      water: [GLSL.WATER_VS, PENCIL.PENCIL_WATER_FS],
      line: [PENCIL.LINE_VS, PENCIL.LINE_FS],
      out: [GLSL.SOLAR_QUAD, PENCIL.PENCIL_OUT_FS],
    },
    ending: 1,
    base: false,
  },
  desert: {
    shaders: {
      main: [GLSL.MAIN_VS, DESERT.desertFS()],
      water: [GLSL.WATER_VS, DESERT.DESERT_WATER_FS],
      out: [GLSL.SOLAR_QUAD, DESERT.DESERT_OUT_FS],
    },
    ending: 2,
    base: true,
  },
};

export type Quiet = { box: [x0: number, y0: number, x1: number, y1: number]; k: number };

export type LightLayer = GLLayer & {
  /** Which look it has. Another one is got ready first, then shown. */
  look(l: ViewLook, night:boolean): void;
  /** Where words stand on the view, in its CSS pixels: the yard fades out
   *  there, `k` of the way. At most four. */
  quiet(boxes: Quiet[]): void;
  /** What stands on the yard. Only what changed is built again. */
  set(source: YardSource, looks: HouseLooks | null | undefined): void;
  /** The view is as it was last drawn: a moment more on the picture. False
   *  once there's nothing left to do. */
  step(): boolean;
  /** Whether it can show a house's roof and doors: not once it has given up
   *  and gone back to today's drawing. */
  readonly lit: boolean;
  /** Built, and able to show itself at once — or never going to be. */
  readonly ready: boolean;
  /** The graphics card hasn't finished what it was last sent: nothing more
   *  is drawn till it has. */
  readonly busy: boolean;
  /** Nothing to see yet but sand: it's on its way in. */
  readonly coming: boolean;
  /** The browser took the graphics card away. It's usually back in a moment,
   *  and then a new layer on the same canvas picks up from there. */
  readonly away: boolean;
  /** A picture takes this computer long enough to notice. */
  readonly heavy: boolean;
  /** How it's doing, for `?3dcheck`. */
  report(): string;
  /** How many seconds into building itself the yard is, for what's drawn
   *  next. Past the end, it stands. */
  rise(t: number): void;
};
export const isLight = (l: GLLayer | null | undefined): l is LightLayer => !!l && "step" in l;

/** The sun, low in the west-south-west (the scene is north-up, z south):
 *  a winter afternoon in Phoenix. */
function sunDirection(elevationDegrees: number): V3 {
  const a = (-65 * Math.PI) / 180;
  const elevation = elevationDegrees * Math.PI / 180;
  return norm([Math.sin(a), Math.tan(elevation), Math.cos(a)]);
}
// Lower only the visible disc and lens flare. Keep the yard's light and shadows fixed.
const SUN = sunDirection(26);
const SKY_SUN = sunDirection(19.5);
const SUN_C = [5.0, 3.35, 1.86];
/** What sun and shade do to a plant's own colours. */
const LIT = [1.06, 0.985, 0.85];
const DIM = [0.6, 0.55, 0.7];
/** The plants' light is painted on from one side. The plan is turned under
 *  them until that side is the sun's. */
const TURN = Math.atan2(-0.43, -0.44) - Math.atan2(SUN[2], SUN[0]);

const TW = 1024;
const RS = 48;
/** What the picture gives up while the view moves, by how hard the computer
 *  finds it. It stays sharp: what goes is what nobody sees go. `px` is the
 *  most pixels, `soft` how many samples each has, `taps` how finely the edge
 *  of a shadow's drawn, `lines` how many pixels to a foot leaves need to have
 *  their own outlines (under that, only the tone of them), `mirror` how much
 *  a pool reflects (2 everything, 1 what stands, 0 the sky), and `lite` a
 *  simpler yard. `of` is about what it costs beside the first. */
const EASE = [
  { px: 3.2e6, soft: 4, taps: 14, lines: 40, mirror: 2, lite: false, of: 1 },
  { px: 2.2e6, soft: 4, taps: 8, lines: 80, mirror: 1, lite: false, of: 0.75 },
  { px: 1.8e6, soft: 2, taps: 8, lines: Infinity, mirror: 1, lite: true, of: 0.5 },
  { px: 1.25e6, soft: 2, taps: 6, lines: Infinity, mirror: 0, lite: true, of: 0.36 },
];
/** As long as a picture may take the graphics card, ms: sixty a second, with
 *  a little left for the rest of the page. */
const ROOM = 14;
/** Past this it can't keep to sixty. Between the two it may only be taking
 *  its time: a card with little to do slows itself down to save power. */
const OVER = 20;
/** How far down those a computer had to go, kept so it needn't find out
 *  again. It may only have been busy with something else, so after a day it's
 *  given another go at the one above, and after a week at them all. */
const KEPT = "vv-view-pace";
const keptEase = (gpu: string) => {
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) ?? "null");
    const days = (Date.now() - k?.at) / 864e5;
    return k?.gpu === gpu && days < 7 ? clamp((k.ease | 0) - (days < 1 ? 0 : 1), 0, EASE.length - 1) : 0;
  } catch {
    return 0;
  }
};
const keepEase = (gpu: string, ease: number) => {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ gpu, ease, at: Date.now() }));
  } catch {}
};
const FADE_MS = 550;
/** How long it's given to get a graphics card back that was taken away. */
const AWAY_MS = 8000;
/** Nobody waits longer than this for the programs, ms: today's drawing then,
 *  and the lit one whenever it does come. */
const TOO_LONG = 40e3;
/** One look dissolving into another. */
const SWAP_MS = 420;

type M4 = Float32Array;
const mul4 = (a: ArrayLike<number>, b: ArrayLike<number>): M4 => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const inverse = (m: ArrayLike<number>): M4 => {
  const a = Array.from({ length: 4 }, (_, r) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k < 4 ? m[k * 4 + r] : +(k - 4 === r))));
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    [a[i], a[p]] = [a[p], a[i]];
    const d = a[i][i];
    a[i] = a[i].map((v) => v / d);
    for (let r = 0; r < 4; r++)
      if (r !== i) {
        const f = a[r][i];
        a[r] = a[r].map((v, k) => v - f * a[i][k]);
      }
  }
  const o = new Float32Array(16);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[k * 4 + r] = a[r][k + 4];
  return o;
};
const lookFrom = (e: V3, x: V3, y: V3, z: V3): M4 => new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
const halton = (i: number, b: number) => {
  let [f, r] = [1, 0];
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
};
const middle = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

type Uniforms = Record<string, WebGLUniformLocation | null>;
type Prog = { p: WebGLProgram; u: Uniforms };

const SOFTWARE = /swiftshader|llvmpipe|software|basic render/i;
/** Phones, and graphics built into older laptops, start on less. */
const SMALL = /mali|adreno|powervr|intel(?!.*(arc|iris xe)).*(hd|uhd|gma|graphics)/i;

const gpuOf = (gl: WebGL2RenderingContext) => {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
};

/** Whether this browser can. Asked of a spare canvas: a canvas keeps the
 *  first context it's given, and today's drawing wants a different one. */
let able: boolean | null = null;
/** How many times the graphics card's been taken away, this visit. */
let losses = 0;
function canLight() {
  if (able != null) return able;
  const gl = document.createElement("canvas").getContext("webgl2", { powerPreference: "high-performance" });
  // None to be had just now says nothing about the next time.
  if (!gl) return false;
  able = !!gl.getExtension("EXT_color_buffer_float") && !SOFTWARE.test(gpuOf(gl)) && gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) > 1;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return able;
}

/** The lit view, or today's where a browser can't draw it. */
export function createViewLayer(cv: HTMLCanvasElement, small = false, look: ViewLook = "light"): GLLayer | null {
  if (canLight()) {
    const layer = createLightLayer(cv, small, look);
    if (layer) return layer;
  }
  return createGLLayer(cv);
}

/** `small` starts it on less, for a view that's a picture on a page. */
function createLightLayer(cv: HTMLCanvasElement, small: boolean, look: ViewLook): LightLayer | null {
  const context = cv.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!context || !context.getExtension("EXT_color_buffer_float")) return null;
  const gl = context;
  const smoothFloat = !!gl.getExtension("OES_texture_float_linear");
  const blendFloat = !!gl.getExtension("EXT_float_blend");
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const gpu = gpuOf(gl);
  const host = createHost(gl, cv);
  if (!host) return null;

  let lost = false;
  let lostAt = 0;
  let disposed = false;
  const onLost = (e: Event) => {
    // Without this it's never given back.
    e.preventDefault();
    lost = true;
    lostAt = performance.now();
    // Once is a laptop waking up. Again, and it's as likely being kept too
    // long: ask less of it.
    if (!disposed && ++losses > 1) keepEase(gpu, Math.min(EASE.length - 1, ease + 1));
  };
  cv.addEventListener("webglcontextlost", onLost);

  /* ── programs ── */
  const start = (vs: string, fs: string) => {
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    return p;
  };
  const ready = (p: WebGLProgram): Prog => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const shaders = gl.getAttachedShaders(p) ?? [];
      throw new Error(shaders.map((s) => gl.getShaderInfoLog(s)).find(Boolean) ?? gl.getProgramInfoLog(p) ?? "link");
    }
    const u: Uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i)!;
      u[a.name.replace("[0]", "")] = gl.getUniformLocation(p, a.name);
    }
    return { p, u };
  };
  /** Every look's. */
  const SHARED = {
    copy: [GLSL.QUAD, GLSL.COPY_FS],
    depth: [GLSL.DEPTH_VS, GLSL.DEPTH_FS],
    cut: [GLSL.CUT_VS, GLSL.CUT_FS],
    rsm: [GLSL.RSM_VS, GLSL.RSM_FS],
    bake: [GLSL.QUAD, GLSL.BAKE_FS],
    bounce: [GLSL.QUAD, GLSL.BOUNCE_FS],
    acc: [GLSL.QUAD, GLSL.ACC_FS],
  } as const;
  /** Late light's own. */
  const LATE = {
    main: [GLSL.MAIN_VS, GLSL.mainFS(PHOTOS.length)],
    water: [GLSL.WATER_VS, GLSL.WATER_FS],
    fall: [GLSL.WATER_VS, GLSL.FALL_FS],
    down: [GLSL.QUAD, GLSL.DOWN_FS],
    blur: [GLSL.QUAD, GLSL.BLUR_FS],
    out: [GLSL.SOLAR_QUAD, GLSL.OUT_FS],
  } as const;
  type Shared = Record<keyof typeof SHARED, Prog>;
  type Late = Record<keyof typeof LATE, Prog>;
  type Progs = Record<"main" | "water" | "out", Prog> & { line?: Prog };
  // Started all together and left to the browser, which makes them side by
  // side; asked after each frame. Asking sooner makes the page wait.
  const begin = (list: Record<string, readonly [string, string]>) => Object.entries(list).map(([k, [v, f]]) => [k, start(v, f)] as const);
  type Started = ReturnType<typeof begin>;
  const made = (list: Started) => !parallel || list.every(([, p]) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR));
  const finish = (list: Started) => Object.fromEntries(list.map(([k, p]) => [k, ready(p)])) as Record<string, Prog>;
  const started = begin(SHARED);
  let P = {} as Shared & Late;
  /** Each look's own, which only start once it's asked for. */
  const sets: Partial<Record<ViewLook, { started: Started; progs?: Progs; failed?: boolean }>> = {};
  const want = (l: ViewLook) => (sets[l] ??= { started: begin(l === "light" ? LATE : (STYLES[l].shaders as Record<string, readonly [string, string]>)) });
  want(look);
  /** The look what's drawn now is in. `look` is the one that's wanted. */
  let shown: ViewLook = look;
  const styled = () => {
    const progs = shown === "light" ? null : sets[shown]?.progs;
    return progs ? { ...STYLES[shown as Styled], progs } : null;
  };
  const isReady = (l: ViewLook) => !!sets[l]?.progs;
  /** Whether another look is still on its way. */
  const awaited = () => look !== shown && !sets[look]?.failed;
  /** A look's programs, if they're made by now. Null while they aren't, and
   *  once one of them can't be. */
  const take = (l: ViewLook): Progs | null => {
    const set = want(l);
    if (set.progs || set.failed || !made(set.started)) return set.progs ?? null;
    try {
      const progs = finish(set.started) as Progs;
      if (l === "light") Object.assign(P, progs);
      return (set.progs = progs);
    } catch (e) {
      console.warn(`${l} view:`, e);
      set.failed = true;
      return null;
    }
  };

  /* ── textures and what's drawn into ── */
  const tex = (w: number, h: number, inner: number, format: number, type: number, linear = false) => {
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, type, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, linear ? gl.LINEAR : gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  };
  const half = (w: number, h: number, linear = true) => tex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, linear);
  const depthTex = (w: number, h: number) => tex(w, h, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT);
  const fbo = (cols: WebGLTexture[], depth?: WebGLTexture, stencil = false) => {
    const f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    cols.forEach((c, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, c, 0));
    if (cols.length) gl.drawBuffers(cols.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    else {
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
    }
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, stencil ? gl.DEPTH_STENCIL_ATTACHMENT : gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    return f;
  };
  /** Several samples a pixel, for a picture that's shown at once. */
  const many = (w: number, h: number, colour: number, zs: WebGLRenderbuffer, samples = SAMPLES) => {
    const c = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, c);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, colour, w, h);
    const f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, zs);
    return { c, f };
  };
  const manyDepth = (w: number, h: number, samples = SAMPLES) => {
    const b = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, b);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH24_STENCIL8, w, h);
    return b;
  };
  // ANGLE can expose different sample counts for float colour and depth.
  // Query once per context. Zero uses ordinary single-sample storage.
  const samplesFor = (format: number): Int32Array =>
    gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? new Int32Array();
  const depthSamples = samplesFor(gl.DEPTH24_STENCIL8);
  const common = samplesFor(gl.RGBA8).filter(n => n <= 4 && depthSamples.includes(n));
  const SAMPLES = Math.max(0, ...common);
  const floatSamples = samplesFor(gl.RGBA16F);
  const motionSamples = EASE.map(({ soft }) =>
    Math.max(0, ...common.filter(n => n <= soft && floatSamples.includes(n)))
  );
  const maxSide = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number;
  const bind = (pr: Prog, name: string, unit: number, t: WebGLTexture | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(pr.u[name], unit);
  };
  const none = gl.createVertexArray()!;
  const quad = () => {
    gl.bindVertexArray(none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const blit = (from: WebGLFramebuffer, to: WebGLFramebuffer, w: number, h: number) => {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  };

  /* ── what's being shown ── */
  let dpr = 1;
  let W = 0; // the canvas, in its own pixels
  let H = 0;
  let ease = Math.max(small || SMALL.test(gpu) ? 2 : 0, keptEase(gpu));
  let lite = EASE[ease].lite;
  const preview = process.env.NODE_ENV === "development" ? cv.closest<HTMLElement>("[data-sky-preview]") : null;
  const sky=skyClock(preview);
  let meteor=false;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let lighting = lightsFor([], [0, 0], [0, 0]);
  let targetNight = 0, lastSky = 0, lastChange = 0, dusk = 0;
  // Keep the phase when reversing, including while the camera is moving.
  const advanceDusk = () => {
    if (dusk === targetNight) return;
    const time = performance.now();
    const step = reduced.matches ? 1 : Math.min(1, (time - lastChange) / 1550);
    lastChange = time;
    dusk = targetNight ? Math.min(1, dusk + step) : Math.max(0, dusk - step);
    lighting.mix = dusk * dusk * (3 - 2 * dusk);
  };
  let now: { view: GLView; yard: GLYard; plants: GLPlant[]; bodyA: number } | null = null;
  let turned: GLPlant[] = [];
  let viewKey = "";
  let bodyKey = "";
  let seenKey = "";
  /** Layers on the still picture so far. */
  let n = 0;
  /** The boxes the yard keeps quiet in, how much in each, and whether that's
   *  still to be shown. */
  const hushed = { boxes: new Float32Array(4 * GLSL.HUSHED), k: new Float32Array(GLSL.HUSHED), due: false };
  let fade = 0;
  let fadeFrom = 0;
  let risen = STILL;
  let source: YardSource | null = null;
  let looks: HouseLooks | null | undefined = null;

  /** Scene feet about the yard's middle, turned for the plants. */
  const [tc, ts] = [Math.cos(TURN), Math.sin(TURN)];
  const spin = (x: number, z: number): XZ => [x * tc - z * ts, x * ts + z * tc];
  const spinV = (v: number[]): V3 => {
    const [x, z] = spin(v[0], v[2]);
    return [x, v[1], z];
  };
  let mid: [number, number] = [0, 0];
  const turnPlants = (list: GLPlant[]) =>
    list.map((p) => {
      const [x, z] = spin(p.x - mid[0], p.z - mid[1]);
      return { ...p, x, z, rot: p.rot + TURN };
    });
  const turnView = (v: GLView): GLView => ({
    ...v,
    eye: spinV([v.eye[0] - mid[0], v.eye[1], v.eye[2] - mid[1]]),
    rt: spinV(v.rt),
    up: spinV(v.up),
    fw: spinV(v.fw),
  });
  /** Feet to metres about the middle: as they are, and from turned. */
  const feet = (): M4 => new Float32Array([FT, 0, 0, 0, 0, FT, 0, 0, 0, 0, FT, 0, -mid[0] * FT, 0, -mid[1] * FT, 1]);
  const turnedFeet = (y: number): M4 => new Float32Array([tc * FT, 0, -ts * FT, 0, 0, FT, 0, 0, ts * FT, 0, tc * FT, 0, 0, y, 0, 1]);
  const inFeet = (m: M4) => m.map((v) => v / FT) as M4;
  /** The page behind the yard, which it comes in over. */
  const SAND = [235, 224, 203] as const;
  const sand = tex(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([...SAND, 255]));
  const showSand = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.clearColor(SAND[0] / 255, SAND[1] / 255, SAND[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  const NO_YARD: GLYard = { ground: { pts: [[0, 0], [0, 0], [0, 0]], x0: 0, x1: 0, z0: 0, z1: 0 }, boundary: [], features: [], hardscape: [], pools: [], removals: [] };

  /** The camera, in metres. `k` picks a spot in the pixel. */
  const camera = (k: number, w: number, h: number) => {
    const v = now!.view;
    const eye: V3 = [(v.eye[0] - mid[0]) * FT, v.eye[1] * FT, (v.eye[2] - mid[1]) * FT];
    const [x, y, z] = [v.rt, v.up, v.fw.map((q) => -q)];
    const [sx, sy] = [(2 * v.focal) / v.W, (2 * v.focal) / v.H];
    const size = stage?.yard ? Math.hypot(stage.yard.groundRadius, 10) : 60;
    const away = Math.hypot(...eye);
    // Keep the eye fixed so subpixel sampling smooths edges at every depth.
    let ox = k > 0 ? ((halton(k, 2) - 0.5) * 2) / w : 0;
    let oy = k > 0 ? ((halton(k, 3) - 0.5) * 2) / h : 0;
    const near = Math.max(0.25, away - size);
    const back = Math.max(away + size, near + 20);
    if (v.mid) {
      ox -= (2 * v.mid[0]) / v.W - 1;
      oy -= 1 - (2 * v.mid[1]) / v.H;
    }
    const pr = new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, ox, oy, -(back + near) / (back - near), -1, 0, 0, (-2 * back * near) / (back - near), 0]);
    return { e: eye, vp: mul4(pr, lookFrom(eye, x, y, z)), foc: [sx / 2, sy / 2] };
  };

  /* ── today's drawing ── */
  type Plain = { w: number; h: number; t: WebGLTexture; f: WebGLFramebuffer; many: { c: WebGLRenderbuffer; f: WebGLFramebuffer }; zs: WebGLRenderbuffer };
  let plain: Plain | null = null;
  const dropPlain = () => {
    if (!plain) return;
    gl.deleteTexture(plain.t);
    for (const f of [plain.f, plain.many.f]) gl.deleteFramebuffer(f);
    for (const b of [plain.many.c, plain.zs]) gl.deleteRenderbuffer(b);
    plain = null;
  };
  const drawPlain = (): boolean => {
    if (plain && (plain.w !== W || plain.h !== H)) dropPlain();
    if (!plain) {
      const t = tex(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true);
      const zs = manyDepth(W, H);
      plain = { w: W, h: H, t, f: fbo([t]), zs, many: many(W, H, gl.RGBA8, zs) };
    }
    const { view, yard, bodyA } = now!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, plain.many.f);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.stencilMask(0xff);
    gl.clearColor(SAND[0] / 255, SAND[1] / 255, SAND[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const c = camera(0, W, H);
    const ok =
      host.run({ job: 0, m: inFeet(mul4(c.vp, feet())), view, dpr, part: "yard", bodyA }, yard, []) &&
      host.run({ job: 0, m: inFeet(mul4(c.vp, turnedFeet(0))), view: turnView(view), dpr, part: "plants", bodyA }, NO_YARD, turned);
    blit(plain.many.f, plain.f, W, H);
    return ok;
  };
  const showPlain = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(P.copy.p);
    bind(P.copy, "uT", 0, plain!.t);
    quad();
  };

  /* ── from one look to the next ── */
  /** The last picture in the look it had, going as the new one comes. Its
   *  time starts with the new look's first picture. */
  let leaving: { t: WebGLTexture; from: number } | null = null;
  const dropLast = () => {
    if (leaving) gl.deleteTexture(leaving.t);
    leaving = null;
  };
  /** Keeps what's on screen, just drawn, before the look changes. */
  const keepLast = () => {
    dropLast();
    // The screen has no alpha, so neither has its copy.
    const t = tex(W, H, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H);
    leaving = { t, from: 0 };
  };
  /** Over the picture just drawn: what's left of the last look. */
  const overLast = () => {
    const t = performance.now();
    leaving!.from ||= t;
    const k = clamp((t - leaving!.from) / SWAP_MS, 0, 1);
    if (k >= 1) return dropLast();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, 1 - k * k * (3 - 2 * k));
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    gl.useProgram(P.copy.p);
    bind(P.copy, "uT", 0, leaving!.t);
    quad();
    gl.disable(gl.BLEND);
  };

  /* ── the lit yard, once its programs are ready ── */
  type Part = "ground" | "fine" | "pools" | "walls" | "roofs";
  const PARTS: Part[] = ["ground", "pools", "walls", "roofs", "fine"];
  type Target = {
    w: number; h: number; mw: number; mh: number; bw: number; bh: number;
    quick: boolean;
    main: WebGLFramebuffer; plants: WebGLFramebuffer;
    one: WebGLTexture; two: WebGLTexture; pl: WebGLTexture; mir: WebGLTexture; b1: WebGLTexture; b2: WebGLTexture;
    fOne: WebGLFramebuffer; fTwo: WebGLFramebuffer; fPl: WebGLFramebuffer; fMir: WebGLFramebuffer; fb1: WebGLFramebuffer; fb2: WebGLFramebuffer;
    acc?: WebGLTexture; accP?: WebGLTexture; fAcc?: WebGLFramebuffer; fAccP?: WebGLFramebuffer;
    free: () => void;
  };

  const makeStage = () => {
    /* noise, the same every time */
    const nz = gl.createTexture()!;
    {
      const r = rng(12);
      const d = new Uint8Array(32768);
      for (let i = 0; i < d.length; i++) d[i] = r() * 256;
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_3D, nz);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, 32, 32, 32, 0, gl.RED, gl.UNSIGNED_BYTE, d);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.REPEAT);
    }
    const same = (list: Record<string, Prog>) => {
      for (const pr of Object.values(list)) {
        gl.useProgram(pr.p);
        if (pr.u.uNz) gl.uniform1i(pr.u.uNz, 7);
        if (pr.u.uSun) gl.uniform3fv(pr.u.uSun, SUN);
        if (pr.u.uSunC) gl.uniform3fv(pr.u.uSunC, SUN_C);
      }
    };

    /* paving photos */
    const soilPhoto = PHOTOS.indexOf("yard_dg");
    const photos = gl.createTexture()!;
    const at = new Map<number, number>();
    const have = new Float32Array(PHOTOS.length * 4);
    PHOTOS.forEach((_, i) => have.set([-1, PHOTO_SIZE[i], PHOTO_DEEP[i], 0], i * 4));
    let room = 0;
    const images = new Map<number, HTMLImageElement>();
    const putPhoto = (i: number) => {
      const slot = at.get(i);
      const img = images.get(i);
      if (slot === undefined || !img?.complete || !img.naturalWidth) return;
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, photos);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, slot, 1024, 1024, 1, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      have[i * 4] = slot;
      n = 0;
      stale = true;
    };
    const wantPhotos = (want: Set<number>) => {
      for (const i of want) if (!at.has(i)) at.set(i, at.size);
      if (at.size > room) {
        room = Math.min(PHOTOS.length, at.size + 1);
        gl.activeTexture(gl.TEXTURE8);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, photos);
        for (let l = 0; l <= 10; l++) gl.texImage3D(gl.TEXTURE_2D_ARRAY, l, gl.SRGB8_ALPHA8, 1024 >> l, 1024 >> l, room, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.REPEAT);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
        for (const i of at.keys()) putPhoto(i);
      }
      for (const i of want) {
        if (images.has(i)) continue;
        const img = new Image();
        images.set(i, img);
        img.onload = () => {
          if (!disposed && !lost) putPhoto(i);
        };
        img.onerror = () => images.delete(i);
        img.src = `/materials/${PHOTOS[i]}.webp`;
      }
    };

    /* every shape's corners, in one set of buffers, each part in its place */
    let NV = 0;
    let TH = 0;
    const place = {} as Record<Part, { v0: number; i0: number; ni: number; capV: number; capI: number }>;
    const meshes = {} as Record<Part, Mesh>;
    let vao: WebGLVertexArrayObject | null = null;
    let bufs: WebGLBuffer[] = [];
    let ibo: WebGLBuffer | null = null;
    let tP: WebGLTexture | null = null;
    let tN: WebGLTexture | null = null;
    let tE: WebGLTexture | null = null;
    let fE: WebGLFramebuffer | null = null;
    const SIZES: [keyof Pick<Mesh, "p" | "n" | "c" | "a" | "o">, number, number][] = [["p", 3, 12], ["n", 3, 12], ["c", 4, 4], ["a", 2, 8], ["o", 4, 16]];
    const fill = (k: Part) => {
      const g = meshes[k];
      const q = place[k];
      gl.bindVertexArray(null);
      SIZES.forEach(([key, per, bytes], i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, bufs[i]);
        gl.bufferSubData(gl.ARRAY_BUFFER, q.v0 * bytes, g[key].subarray(0, g.nv * per));
      });
      const ix = new Uint32Array(g.ni);
      for (let i = 0; i < g.ni; i++) ix[i] = g.i[i] + q.v0;
      gl.bindVertexArray(vao);
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, q.i0 * 4, ix);
      gl.bindVertexArray(null);
      q.ni = g.ni;
      const h = Math.ceil(g.nv / TW);
      if (!h) return;
      const pd = new Float32Array(TW * h * 4);
      const nd = new Float32Array(TW * h * 4);
      for (let i = 0, j = 0, o = 0; i < g.nv; i++, j += 3, o += 4) {
        const m = g.c[o + 3];
        pd[o] = g.p[j];
        // Gravel's light is taken just over it, not under its neighbours.
        pd[o + 1] = g.p[j + 1] + (m === 12 || m === 15 ? 0.045 : 0);
        pd[o + 2] = g.p[j + 2];
        pd[o + 3] = 1;
        nd[o] = g.n[j];
        nd[o + 1] = g.n[j + 1];
        nd[o + 2] = g.n[j + 2];
        nd[o + 3] = m === 15 ? 1 : 0;
      }
      gl.activeTexture(gl.TEXTURE0);
      for (const [t, d] of [[tP, pd], [tN, nd]] as const) {
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, q.v0 / TW, TW, h, gl.RGBA, gl.FLOAT, d);
      }
    };
    const dropBuffers = () => {
      for (const b of bufs) gl.deleteBuffer(b);
      if (ibo) gl.deleteBuffer(ibo);
      if (vao) gl.deleteVertexArray(vao);
      for (const t of [tP, tN, tE]) if (t) gl.deleteTexture(t);
      if (fE) gl.deleteFramebuffer(fE);
      bufs = [];
    };
    const put = (parts: Partial<Record<Part, Mesh>>) => {
      Object.assign(meshes, parts);
      if (PARTS.some((k) => !meshes[k])) return;
      const fits = PARTS.every((k) => place[k] && meshes[k].nv <= place[k].capV && meshes[k].ni <= place[k].capI);
      if (fits) {
        for (const k of PARTS) if (parts[k]) fill(k);
        return;
      }
      dropBuffers();
      let NI = 0;
      NV = 0;
      for (const k of PARTS) {
        // A house is changed the most: room for it to grow.
        const spare = k === "walls" || k === "roofs" ? 1.6 : 1.1;
        const capV = Math.ceil((meshes[k].nv * spare + 2000) / TW) * TW;
        const capI = Math.ceil(meshes[k].ni * spare + 6000);
        place[k] = { v0: NV, i0: NI, ni: 0, capV, capI };
        NV += capV;
        NI += capI;
      }
      TH = NV / TW;
      vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const buffer = (bytes: number, i: number, per: number, type: number, normal: boolean) => {
        const b = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, NV * bytes, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, per, type, normal, 0, 0);
        bufs.push(b);
      };
      buffer(12, 0, 3, gl.FLOAT, false);
      buffer(12, 1, 3, gl.FLOAT, false);
      buffer(4, 2, 4, gl.UNSIGNED_BYTE, true);
      buffer(8, 3, 2, gl.FLOAT, false);
      buffer(16, 4, 4, gl.FLOAT, false);
      ibo = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, NI * 4, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      tP = tex(TW, TH, gl.RGBA32F, gl.RGBA, gl.FLOAT);
      tN = tex(TW, TH, gl.RGBA32F, gl.RGBA, gl.FLOAT);
      tE = half(TW, TH, false);
      fE = fbo([tE]);
      for (const k of PARTS) fill(k);
    };
    /** `casting` is for the sun's own view, and `closing` for colouring what
     *  has its depth already. */
    const drawParts = (list: Part[], { casting = false, closing = false } = {}) => {
      const own = styled();
      if (own?.base) {
        // Its shapes run the length of the yard, and over any that long a
        // computer doesn't come to the same depth twice: near enough, then,
        // and what lies on one is drawn over it after.
        if (closing) {
          gl.depthFunc(gl.LEQUAL);
          gl.enable(gl.POLYGON_OFFSET_FILL);
          gl.polygonOffset(-1, -2);
        }
        gl.bindVertexArray(base.vao);
        const from = casting ? base.paint : 0;
        if (list.includes("ground") && base.roofs > from) gl.drawElements(gl.TRIANGLES, base.roofs - from, gl.UNSIGNED_INT, from * 4);
        if (list.includes("roofs") && base.ni > base.roofs) gl.drawElements(gl.TRIANGLES, base.ni - base.roofs, gl.UNSIGNED_INT, base.roofs * 4);
        if (closing) {
          gl.disable(gl.POLYGON_OFFSET_FILL);
          gl.depthFunc(gl.EQUAL);
        }
      }
      gl.bindVertexArray(vao);
      for (const k of list) {
        let count = place[k].ni;
        // Keep the painted bands clear. Pencil retains gravel and grass.
        if (own && k === "fine") count = own.base ? 0 : yard!.grass[1];
        if (own?.base && k === "ground") count = yard!.paved;
        if (own?.base && k === "roofs") count = 0;
        if (count > 0) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, place[k].i0 * 4);
      }
    };

    /* the ground a look paints for the yard to stand on, and its roofs */
    const base = { vao: gl.createVertexArray()!, b: SIZES.map(() => gl.createBuffer()!), ibo: gl.createBuffer()!, ni: 0, paint: 0, roofs: 0, along: [1, 0] as XZ };
    gl.bindVertexArray(base.vao);
    SIZES.forEach(([key, per], i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, base.b[i]);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, per, key === "c" ? gl.UNSIGNED_BYTE : gl.FLOAT, key === "c", 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, base.ibo);
    gl.bindVertexArray(null);

    /* the lines a drawing's ruled with */
    const ruled = { vao: gl.createVertexArray()!, b: gl.createBuffer()!, n: 0 };
    gl.bindVertexArray(ruled.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, ruled.b);
    for (const [i, per, at] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]] as const) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, per, gl.FLOAT, false, PENCIL.LINE_SIZE * 4, at);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    /** How far on the yard is with building itself, in seconds. */
    let clock = STILL;
    /** The light's worked out for the yard as it will stand. */
    const asBuilt = (go: () => void) => {
      const was = clock;
      clock = STILL;
      go();
      clock = was;
    };
    /** How far a wall's blocks have closed up into one. */
    const closed = () => clamp((clock - stepsOf(wayOf(shown)).done + 0.7) / 0.6, 0, 1);
    /** Their depth alone: the ground with its pools cut out, then the rest. */
    const solid = (vp: M4, list: Part[]) => {
      if (list.includes("ground")) {
        gl.useProgram(P.cut.p);
        gl.uniformMatrix4fv(P.cut.u.uVP, false, vp);
        gl.uniform1f(P.cut.u.uT, clock);
        gl.uniform1f(P.cut.u.uDone, closed());
        mask(P.cut, 5);
        drawParts(["ground"], { casting: vp === svp });
      }
      gl.useProgram(P.depth.p);
      gl.uniformMatrix4fv(P.depth.u.uVP, false, vp);
      gl.uniform1f(P.depth.u.uT, clock);
      gl.uniform1f(P.depth.u.uDone, closed());
      drawParts(list.filter((k) => k !== "ground"));
    };

    /* water, on its own: it's seen through */
    const wet = (["water", "falls"] as const).map(() => ({ vao: gl.createVertexArray()!, b: [0, 1, 2].map(() => gl.createBuffer()!), ibo: gl.createBuffer()!, ni: 0 }));
    const putWet = (k: 0 | 1, g: Mesh) => {
      const w = wet[k];
      gl.bindVertexArray(w.vao);
      ([["p", 3, 0, gl.FLOAT, false], ["c", 4, 2, gl.UNSIGNED_BYTE, true], ["a", 2, 3, gl.FLOAT, false]] as const).forEach(([key, per, loc, type, normal], i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, w.b[i]);
        gl.bufferData(gl.ARRAY_BUFFER, g[key].subarray(0, g.nv * per), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, per, type, normal, 0, 0);
      });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, w.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.i.subarray(0, g.ni), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      w.ni = g.ni;
    };

    /* where the ground is cut */
    const tM = gl.createTexture()!;
    let box = [0, 0, 1, 1];
    const putMask = (holes: XZ[][], rooms: XZ[][]) => {
      const all = [...holes, ...rooms].flat();
      const S = all.length ? 1536 : 1;
      const c = document.createElement("canvas");
      c.width = c.height = S;
      if (all.length) {
        const xs = all.map((p) => p[0]);
        const zs = all.map((p) => p[1]);
        const [x0, z0] = [Math.min(...xs) - 0.2, Math.min(...zs) - 0.2];
        const [w, h] = [Math.max(...xs) + 0.2 - x0, Math.max(...zs) + 0.2 - z0];
        box = [x0, z0, 1 / w, 1 / h];
        const g = c.getContext("2d")!;
        g.fillStyle = "#000";
        g.fillRect(0, 0, S, S);
        g.globalCompositeOperation = "lighter";
        for (const [list, col] of [[holes, "#f00"], [rooms, "#0f0"]] as const)
          for (const r of list) {
            g.beginPath();
            for (const [x, z] of r) g.lineTo(((x - x0) / w) * S, ((z - z0) / h) * S);
            g.closePath();
            g.fillStyle = col;
            g.fill();
          }
      } else box = [1e6, 1e6, 1, 1];
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, tM);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    };
    const mask = (pr: Prog, unit: number) => {
      bind(pr, "uMask", unit, tM);
      gl.uniform4fv(pr.u.uBox, box);
    };

    /* the sun's maps, and the sky's */
    const SH = lite ? 2048 : 4096;
    const WH = SH / 2;
    const AT = lite ? 2048 : 4096;
    const tS = depthTex(SH, SH);
    const tL = depthTex(SH, SH);
    const tW = depthTex(WH, WH);
    const tA = depthTex(AT, AT);
    const [fS, fL, fW, fA] = [tS, tL, tW, tA].map((t) => fbo([], t));
    const r0 = tex(RS, RS, gl.RGBA32F, gl.RGBA, gl.FLOAT);
    const r1 = tex(RS, RS, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
    const r2 = tex(RS, RS, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
    const rz = depthTex(RS, RS);
    const fR = fbo([r0, r1, r2], rz);

    let yard: LitYard | null = null;
    /** Metres down to the deepest pool's floor. */
    let deepest = 0;
    let RAD = 14;
    let DEP = 40;
    const C: V3 = [0, 1, 0];
    const sunX = norm(cross([0, 1, 0], SUN));
    const sunY = cross(SUN, sunX);
    const from = (d: V3): M4 => {
      const x = Math.abs(d[1]) > 0.98 ? norm(cross([1, 0, 0], d)) : norm(cross([0, 1, 0], d));
      const e = C.map((c, i) => c + (d[i] * DEP) / 2);
      const o = new Float32Array([1 / RAD, 0, 0, 0, 0, 1 / RAD, 0, 0, 0, 0, -2 / DEP, 0, 0, 0, -1, 1]);
      return mul4(o, lookFrom(e, x, cross(d, x), d));
    };
    let svp = from(SUN);
    /** Parts of the sky worked out so far, of this many. */
    let K = 0;
    const skies = () => (lite ? 64 : 192);
    /** And of the sixteen being worked out now, how many are drawn. */
    let drawnTo = 0;
    const ms = new Float32Array(256);

    let castAt = -1;
    /** The plants' shadows, then everything's. The sky's light stands:
     *  plants take none of it. */
    const cast = (list: GLPlant[]) => {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      if (castAt !== clock) {
        // The walls' own map, which the plants are shaded by.
        castAt = clock;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fW);
        gl.viewport(0, 0, WH, WH);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        solid(svp, ["walls", "roofs", "pools"]);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fL);
      gl.viewport(0, 0, SH, SH);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      if (list.length) {
        const D = 1e5;
        const k = SH / 1024;
        const px = (SH / (2 * RAD)) * FT;
        const f = spinV(SUN).map((v) => -v);
        const b = spinV([C[0] / FT, C[1] / FT, C[2] / FT]);
        const view: GLView = { eye: b.map((v, i) => v - f[i] * D), rt: spinV(sunX), up: spinV(sunY), fw: f, focal: (px / k) * D, W: SH / k, H: SH / k };
        host.run({ job: 2, m: mul4(svp, turnedFeet(PLANT_Y)), view, dpr: k, part: "plants", bodyA: 1 }, NO_YARD, list);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fL);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fS);
      gl.blitFramebuffer(0, 0, SH, SH, 0, 0, SH, SH, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fS);
      gl.viewport(0, 0, SH, SH);
      solid(svp, PARTS);
    };
    /** What stands on the yard changed: the light all over again. */
    const relight = (list: GLPlant[]) => {
      castAt = -1;
      cast(list);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fR);
      gl.viewport(0, 0, RS, RS);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(P.rsm.p);
      gl.uniformMatrix4fv(P.rsm.u.uVP, false, svp);
      mask(P.rsm, 5);
      gl.uniform1f(P.rsm.u.uGround, 1);
      drawParts(["ground"]);
      gl.uniform1f(P.rsm.u.uGround, 0);
      drawParts(["pools", "walls", "roofs"]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fE);
      gl.clear(gl.COLOR_BUFFER_BIT);
      K = drawnTo = 0;
    };
    /** One helping of sky: sixteen directions, spread evenly, in a
     *  different order each time; and some of the sun's bounce. `most` of
     *  them at a go. */
    const bakeStep = (most: number) => {
      const N = skies();
      const dirs: V3[] = [];
      for (let i = 0; i < 16; i++) {
        const j = ((K + i) * 61 + 7) % N;
        const y = (j + 0.5) / N;
        const a = j * 2.39996323 + 0.4;
        const q = Math.sqrt(1 - y * y);
        dirs.push([q * Math.cos(a), y, q * Math.sin(a)]);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fA);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.viewport(0, 0, AT, AT);
      if (!drawnTo) gl.clear(gl.DEPTH_BUFFER_BIT);
      const c = AT / 4;
      gl.enable(gl.SCISSOR_TEST);
      const first = drawnTo;
      drawnTo = Math.min(16, drawnTo + most);
      dirs.slice(first, drawnTo).forEach((d, j) => {
        const i = first + j;
        const m = from(d);
        ms.set(m, i * 16);
        gl.viewport((i % 4) * c, (i >> 2) * c, c, c);
        gl.scissor((i % 4) * c, (i >> 2) * c, c, c);
        asBuilt(() => solid(m, ["ground", "pools", "walls", "roofs"]));
      });
      gl.disable(gl.SCISSOR_TEST);
      if (drawnTo < 16) return;
      drawnTo = 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fE);
      gl.viewport(0, 0, TW, TH);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      const margin = Math.max(0.05, ((2 * RAD) / c) * 0.8);
      gl.useProgram(P.bake.p);
      bind(P.bake, "uPos", 0, tP);
      bind(P.bake, "uNrm", 1, tN);
      bind(P.bake, "uAtlas", 2, tA);
      gl.uniformMatrix4fv(P.bake.u.uD, false, ms);
      gl.uniform3fv(P.bake.u.uDir, dirs.flat());
      gl.uniform1f(P.bake.u.uBias, margin / DEP);
      gl.uniform1f(P.bake.u.uOff, Math.max(0.03, margin * 0.6));
      quad();
      const every = N / 16;
      gl.useProgram(P.bounce.p);
      bind(P.bounce, "uPos", 0, tP);
      bind(P.bounce, "uNrm", 1, tN);
      bind(P.bounce, "uR0", 2, r0);
      bind(P.bounce, "uR1", 3, r1);
      bind(P.bounce, "uR2", 4, r2);
      gl.uniform1i(P.bounce.u.uA, ((K / 16) * 5) % every);
      gl.uniform1i(P.bounce.u.uB, every);
      gl.uniform1i(P.bounce.u.uSz, RS);
      const gap = ((2 * RAD) / RS) ** 2;
      gl.uniform1f(P.bounce.u.uArea, gap * N * 0.74);
      gl.uniform1f(P.bounce.u.uNear, Math.max(0.22, gap * 0.65));
      quad();
      gl.disable(gl.BLEND);
      K += 16;
    };

    /* the picture */
    const target = (w: number, h: number, quick: boolean): Target => {
      const [mw, mh, bw, bh] = [Math.max(2, w >> 1), Math.max(2, h >> 1), Math.max(2, w >> 2), Math.max(2, h >> 2)];
      const [one, two, mir, b1, b2] = [half(w, h), half(w, h), half(mw, mh), half(bw, bh), half(bw, bh)];
      const pl = tex(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true);
      const mz = depthTex(mw, mh);
      const texs = [one, two, mir, b1, b2, pl, mz];
      const rbs: WebGLRenderbuffer[] = [];
      const r = { w, h, mw, mh, bw, bh, quick, one, two, pl, mir, b1, b2, fOne: fbo([one]), fTwo: fbo([two]), fPl: fbo([pl]), fMir: fbo([mir], mz), fb1: fbo([b1]), fb2: fbo([b2]) };
      const fbs = [r.fOne, r.fTwo, r.fPl, r.fMir, r.fb1, r.fb2];
      const free = () => {
        texs.forEach((t) => gl.deleteTexture(t));
        rbs.forEach((b) => gl.deleteRenderbuffer(b));
        fbs.forEach((f) => gl.deleteFramebuffer(f));
      };
      if (quick) {
        const soft = motionSamples[ease];
        const zs = manyDepth(w, h, soft);
        const [a, b] = [many(w, h, gl.RGBA16F, zs, soft), many(w, h, gl.RGBA8, zs, soft)];
        rbs.push(zs, a.c, b.c);
        fbs.push(a.f, b.f);
        return { ...r, main: a.f, plants: b.f, free };
      }
      const z = tex(w, h, gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL, gl.UNSIGNED_INT_24_8);
      // It may be shown larger than it is, so it's read smoothly.
      const acc = blendFloat ? tex(w, h, gl.RGBA32F, gl.RGBA, gl.FLOAT, smoothFloat) : half(w, h);
      const accP = half(w, h);
      const [main, plants, fAcc, fAccP] = [fbo([one], z, true), fbo([pl], z, true), fbo([acc]), fbo([accP])];
      texs.push(z, acc, accP);
      fbs.push(main, plants, fAcc, fAccP);
      return { ...r, main, plants, acc, accP, fAcc, fAccP, free };
    };
    let full: Target | null = null;
    let quick: Target | null = null;
    const dropTargets = () => {
      full?.free();
      quick?.free();
      full = quick = null;
    };
    const sized = (most: number, isQuick: boolean) => {
      const k = Math.min(1, Math.sqrt(most / Math.max(1, W * H)));
      return target(Math.max(4, Math.round(W * k)), Math.max(4, Math.round(H * k)), isQuick);
    };
    const fullSet = () => (full ??= sized(lite ? 2.4e6 : 3.8e6, false));
    const quickSet = () => (quick ??= sized(EASE[ease].px, true));

    const shadowOf = (pr: Prog, taps: number, unit: number) => {
      const texel = (2 * RAD) / SH;
      bind(pr, "uSh", unit, tS);
      gl.uniformMatrix4fv(pr.u.uSVP, false, svp);
      gl.uniform2f(pr.u.uShK, 1 / (2 * RAD), DEP);
      gl.uniform2f(pr.u.uShB, Math.max(0.02, texel * 1.5), Math.max(0.006, texel * 1.1));
      gl.uniform1i(pr.u.uTaps, taps);
      gl.uniform1f(pr.u.uFrame, n % 64);
    };
    const uMid = () => [mid[0] * FT, mid[1] * FT];
    /** How far down the water still is. */
    const drop = () => (clock === STILL ? 0 : deepest * (1 - filled(clock)));
    const scene = (vp: M4, eye: V3, clip: number, taps: number, px = 1, ground = true) => {
      const main = styled()?.progs.main ?? P.main;
      const u = main.u;
      const whole = clip < -50;
      if (whole) {
        // Depth first, so each pixel is only coloured once.
        gl.colorMask(false, false, false, false);
        solid(vp, PARTS);
        gl.colorMask(true, true, true, true);
        gl.depthFunc(gl.EQUAL);
        gl.depthMask(false);
      }
      gl.useProgram(main.p);
      bindLights(gl,u,lighting);
      if (lighting.mix > 0) {
        const panes = meshes.walls.emitters, pool = yard!.water.emitters;
        gl.uniform1i(u.uPaneCount, panes.length / 4);
        gl.uniform1i(u.uPoolCount, pool.length / 4);
        if (panes.length) gl.uniform4fv(u.uPanes, panes);
        if (pool.length) gl.uniform4fv(u.uPoolLights, pool);
      }
      gl.uniformMatrix4fv(u.uVP, false, vp);
      if (u.uPx) gl.uniform1f(u.uPx, px);
      if (u.uAlong) gl.uniform2fv(u.uAlong, base.along);
      gl.uniform3fv(u.uEye, eye);
      gl.uniform2fv(u.uMid, uMid());
      gl.uniform1f(u.uClip, clip);
      bind(main, "uE", 0, tE);
      gl.uniform1f(u.uEk, K ? 1 / K : 0);
      gl.uniform1f(u.uT, clock);
      gl.uniform1f(u.uDone, closed());
      gl.uniform1f(u.uSeal, clock === STILL ? 1 : settled(clock, wayOf(shown)));
      gl.uniform1f(u.uDrop, drop());
      shadowOf(main, taps, 1);
      mask(main, 5);
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, photos);
      gl.uniform1i(u.uPhoto, 8);
      gl.uniform1f(u.uSoilSlot, have[soilPhoto * 4]);
      gl.uniform4fv(u.uPh, have);
      gl.uniform1f(u.uGround, 1);
      if (ground) drawParts(["ground"], { closing: whole });
      gl.uniform1f(u.uGround, 0);
      drawParts(whole ? ["pools", "walls", "roofs", "fine"] : ["pools", "walls", "roofs"], { closing: whole });
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
    };
    /** Where the pools are on the screen, so the mirror's only drawn there. */
    const poolBox = (vp: M4, w: number, h: number) => {
      let [x0, y0, x1, y1] = [1, 1, -1, -1];
      for (const r of yard!.holes)
        for (const [x, z] of r) {
          const q = [0, 1, 3].map((i) => vp[i] * x + vp[4 + i] * WATER_Y + vp[8 + i] * z + vp[12 + i]);
          if (q[2] < 0.1) return [0, 0, w, h];
          [x0, x1] = [Math.min(x0, q[0] / q[2]), Math.max(x1, q[0] / q[2])];
          [y0, y1] = [Math.min(y0, q[1] / q[2]), Math.max(y1, q[1] / q[2])];
        }
      const f = (v: number, s: number) => Math.round(clamp(v * 0.5 + 0.5, 0, 1) * s);
      const [X, Y] = [f(x0 - 0.07, w), f(y0 - 0.07, h)];
      return [X, Y, f(x1 + 0.07, w) - X, f(y1 + 0.07, h) - Y];
    };
    /** Another look's water, and its ruled lines, over the yard. */
    const overYard = (pen: Progs, c: ReturnType<typeof camera>, T: Target, px: number) => {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      const flow = clock === STILL ? 1 : running(clock);
      gl.useProgram(pen.water.p);
      const u = pen.water.u;
      gl.uniform3fv(u.uEye, c.e);
      gl.uniform1f(u.uNight, lighting.mix);
      gl.uniformMatrix4fv(u.uVP, false, c.vp);
      gl.uniform2fv(u.uMid, uMid());
      if (u.uPx) gl.uniform1f(u.uPx, px);
      if (u.uAlong) gl.uniform2fv(u.uAlong, base.along);
      shadowOf(pen.water, 8, 1);
      mask(pen.water, 5);
      wet.forEach((w, i) => {
        if (!w.ni || (i ? flow <= 0 : clock !== STILL && filled(clock) <= 0)) return;
        gl.uniform1f(u.uDrop, i ? 0 : drop());
        gl.uniform1f(u.uFlow, i ? flow : -1);
        gl.bindVertexArray(w.vao);
        gl.drawElements(gl.TRIANGLES, w.ni, gl.UNSIGNED_INT, 0);
      });
      if (ruled.n && pen.line) {
        const l = pen.line.u;
        gl.useProgram(pen.line.p);
        gl.uniformMatrix4fv(l.uVP, false, c.vp);
        gl.uniform3fv(l.uEye, c.e);
        gl.uniform2fv(l.uMid, uMid());
        gl.uniform2f(l.uRes, T.w, T.h);
        gl.uniform1f(l.uT, clock);
        gl.uniform1f(l.uPx, px);
        gl.bindVertexArray(ruled.vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ruled.n);
      }
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    };
    const paint = (T: Target, k: number) => {
      const own = styled();
      const c = camera(k, T.w, T.h);
      const px = T.w / now!.view.W;
      const taps = T.quick ? EASE[ease].taps : lite ? 8 : 12;
      const area = !own && wet[0].ni && (clock === STILL || filled(clock) > 0) ? poolBox(c.vp, T.mw, T.mh) : [0, 0, 0, 0];
      const pool = area[2] > 1 && area[3] > 1;
      const seen = T.quick ? EASE[ease].mirror : 2;
      const mirror = pool && seen > 0;
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      if (mirror) {
        const flip = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * WATER_Y, 0, 1]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.fMir);
        gl.viewport(0, 0, T.mw, T.mh);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(area[0], area[1], area[2], area[3]);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        scene(mul4(c.vp, flip), [c.e[0], 2 * WATER_Y - c.e[1], c.e[2]], WATER_Y + 0.004, 6, 1, seen > 1);
        gl.disable(gl.SCISSOR_TEST);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.main);
      gl.viewport(0, 0, T.w, T.h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      scene(c.vp, c.e, -99, taps, px);
      if (own) overYard(own.progs, c, T, px);
      if (pool) {
        blit(T.main, T.fTwo, T.w, T.h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.main);
        const u = P.water.u;
        gl.useProgram(P.water.p);
        gl.uniformMatrix4fv(u.uVP, false, c.vp);
        gl.uniform3fv(u.uEye, c.e);
        gl.uniform2fv(u.uMid, uMid());
        gl.uniform2f(u.uRes, T.w, T.h);
        gl.uniform2fv(u.uFoc, c.foc);
        gl.uniform1f(u.uDrop, drop());
        if(u.uNight)gl.uniform1f(u.uNight,lighting.mix);
        gl.uniform1f(u.uRefl, mirror ? 1 : 0);
        bind(P.water, "uUnder", 0, T.two);
        shadowOf(P.water, 8, 1);
        bind(P.water, "uMir", 2, mirror ? T.mir : T.two);
        mask(P.water, 5);
        gl.bindVertexArray(wet[0].vao);
        gl.drawElements(gl.TRIANGLES, wet[0].ni, gl.UNSIGNED_INT, 0);
        const flow = clock === STILL ? 1 : running(clock);
        if (wet[1].ni && flow > 0) {
          gl.useProgram(P.fall.p);
          gl.uniformMatrix4fv(P.fall.u.uVP, false, c.vp);
          if (P.fall.u.uEye) gl.uniform3fv(P.fall.u.uEye, c.e);
          gl.uniform2fv(P.fall.u.uMid, uMid());
          gl.uniform1f(P.fall.u.uDrop, 0);
          gl.uniform1f(P.fall.u.uFlow, flow);
          shadowOf(P.fall, 8, 1);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          gl.depthMask(false);
          gl.bindVertexArray(wet[1].vao);
          gl.drawElements(gl.TRIANGLES, wet[1].ni, gl.UNSIGNED_INT, 0);
          gl.depthMask(true);
          gl.disable(gl.BLEND);
        }
      }
      if (T.quick) blit(T.main, T.fOne, T.w, T.h);
      // The plants and the marks, in their own colours, kept apart: the
      // light's grading would change them.
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.plants);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      const { view, yard: marks, bodyA } = now!;
      const s = T.w / view.W;
      const light: NonNullable<Run["light"]> = {
        lighting, toYard: inverse(c.vp), sun: svp, walls: tW, w: T.w, h: T.h, frame: k % 64,
        soft: 0.098 / (2 * RAD), margin: Math.max(0.08, ((2 * RAD) / WH) * 2) / DEP, lit: LIT, dim: DIM,
        ending: own ? { kind: own.ending, px, per: 1 / (c.foc[1] * T.h), mid: uMid(), noise: nz } : undefined,
      };
      host.run({ job: 1, m: inFeet(mul4(mul4(c.vp, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, PLANT_Y, 0, 1])), feet())), view, dpr: s, part: "marks", bodyA, light }, own ? { ...marks, boundary: [] } : marks, []);
      host.run({ job: 1, m: inFeet(mul4(c.vp, turnedFeet(PLANT_Y))), view: turnView(view), dpr: s, part: "plants", bodyA, light, hurried: T.quick ? EASE[ease].lines : 0 }, NO_YARD, turned);
      if (T.quick) blit(T.plants, T.fPl, T.w, T.h);
      gl.disable(gl.DEPTH_TEST);
    };
    /** Where the yard keeps quiet, for the last step. */
    const hush = (u: Progs["out"]["u"]) => {
      gl.uniform4fv(u.uHush, hushed.boxes);
      gl.uniform1fv(u.uHushK, hushed.k);
      gl.uniform2f(u.uPage, now!.view.W, now!.view.H);
      hushed.due = false;
    };
    const environment = (u: Progs["out"]["u"]) => {
      const az = ((now!.view.openingAz ?? -30) * Math.PI) / 180;
      gl.uniform2f(u.uRange, -Math.sin(az), -Math.cos(az));
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, photos);
      gl.uniform1i(u.uPhoto, 8);
      gl.uniform1f(u.uSoilSlot, have[soilPhoto * 4]);
      gl.uniform3fv(u.uSkySun, SKY_SUN);
      const { eye, focal, H: height } = now!.view;
      gl.uniform4f(u.uSoil, eye[0] * FT, eye[1] * FT - GROUND_Y, eye[2] * FT, focal / (height * 1.32));
      meteor=!!sky(gl,u,now!.view,lighting.mix,reduced.matches);
      lastSky=performance.now();
    };
    /** Another look's own page, with the yard on it. */
    const showStyled = (pen: Progs, T: Target, t: WebGLTexture, p: WebGLTexture, k: number, amount: number) => {
      const { view } = now!;
      const u = pen.out.u;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.useProgram(pen.out.p);
      bind(pen.out, "uT", 0, t);
      bind(pen.out, "uP", 2, p);
      bind(pen.out, "uPlain", 3, amount < 1 ? (plain?.t ?? sand) : t);
      gl.uniform1f(u.uK, k);
      gl.uniform1f(u.uMix, amount);
      hush(u);
      environment(u);
      if (u.uPx) gl.uniform1f(u.uPx, W / view.W);
      if (u.uRes) gl.uniform2f(u.uRes, W, H);
      gl.uniform3f(u.uSharp, 1 / T.w, 1 / T.h, T.quick && T.w < W * 0.98 ? 0.35 : 0);
      quad();
    };
    /** Onto the screen: `t` and `p` hold `k` pictures added together. */
    const show = (T: Target, t: WebGLTexture, p: WebGLTexture, k: number, amount: number) => {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      const own = styled();
      if (own) return showStyled(own.progs, T, t, p, k, amount);
      // Full night has no solar bloom. Reuse the accumulated scene for sky-only frames.
      if (lighting.mix < 1) {
        gl.viewport(0, 0, T.bw, T.bh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb1);
        gl.useProgram(P.down.p);
        bind(P.down, "uT", 0, t);
        gl.uniform2f(P.down.u.uPx, 1 / T.w, 1 / T.h);
        gl.uniform1f(P.down.u.uK, k);
        gl.uniform1f(P.down.u.uCut, 1.1);
        quad();
        gl.useProgram(P.blur.p);
        for (let i = 0; i < 2; i++) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb2);
          bind(P.blur, "uT", 0, T.b1);
          gl.uniform2f(P.blur.u.uPx, (1 + i * 2) / T.bw, 0);
          quad();
          gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb1);
          bind(P.blur, "uT", 0, T.b2);
          gl.uniform2f(P.blur.u.uPx, 0, (1 + i * 2) / T.bh);
          quad();
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.useProgram(P.out.p);
      bind(P.out, "uT", 0, t);
      bind(P.out, "uB", 1, T.b1);
      bind(P.out, "uP", 2, p);
      bind(P.out, "uPlain", 3, amount < 1 ? (plain?.t ?? sand) : t);
      gl.uniform1f(P.out.u.uK, k);
      gl.uniform1f(P.out.u.uAsp, W / H);
      gl.uniform1f(P.out.u.uMix, amount);
      hush(P.out.u);
      environment(P.out.u);
      gl.uniform3f(P.out.u.uSharp, 1 / T.w, 1 / T.h, T.quick && T.w < W * 0.98 ? 0.35 : 0);
      quad();
    };
    /** Another layer on the still picture. */
    const layerOn = () => {
      const T = fullSet();
      paint(T, n + 1);
      gl.viewport(0, 0, T.w, T.h);
      gl.clearColor(0, 0, 0, 0);
      gl.useProgram(P.acc.p);
      for (const [f, t] of [[T.fAcc!, T.one], [T.fAccP!, T.pl]] as const) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        if (n === 0) gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        bind(P.acc, "uT", 0, t);
        quad();
        gl.disable(gl.BLEND);
      }
      n++;
    };

    return {
      get yard() { return yard; },
      /** Gives programs the numbers that never change. */
      same,
      setLines(d: Float32Array) {
        gl.bindBuffer(gl.ARRAY_BUFFER, ruled.b);
        gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
        ruled.n = d.length / PENCIL.LINE_SIZE;
      },
      setBase({ mesh: g, paint, roofs, along }: ReturnType<typeof DESERT.buildBase>) {
        gl.bindVertexArray(null);
        SIZES.forEach(([key, per], i) => {
          gl.bindBuffer(gl.ARRAY_BUFFER, base.b[i]);
          gl.bufferData(gl.ARRAY_BUFFER, g[key].subarray(0, g.nv * per), gl.STATIC_DRAW);
        });
        gl.bindVertexArray(base.vao);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.i.subarray(0, g.ni), gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        [base.ni, base.paint, base.roofs, base.along, castAt] = [g.ni, paint, roofs, along, -1];
      },
      /** What's standing there is drawn another way: its shadow too. */
      recast() {
        castAt = -1;
      },
      baked: () => K >= skies(),
      bakeStep,
      cast,
      relight,
      /** The houses there, going up another way. The light on them stands. */
      goUp(way: Way) {
        for (const k of ["walls", "roofs"] as const) {
          if (!meshes[k]?.goUp(way) || !vao) continue;
          gl.bindBuffer(gl.ARRAY_BUFFER, bufs[4]);
          gl.bufferSubData(gl.ARRAY_BUFFER, place[k].v0 * 16, meshes[k].o.subarray(0, meshes[k].nv * 4));
        }
      },
      /** Draws the yard as it is `t` seconds into building itself. */
      riseTo(t: number) {
        clock = t;
      },
      layerOn,
      showFull: (amount: number) => full && show(full, full.acc!, full.accP!, n, amount),
      quickly(amount: number) {
        const T = quickSet();
        paint(T, 0);
        show(T, T.one, T.pl, 1, amount);
      },
      layers: () => (lite ? 32 : 72),
      dropTargets,
      dropQuick() {
        quick?.free();
        quick = null;
      },
      setYard(y: LitYard) {
        yard = y;
        RAD = Math.max(8, y.reach);
        DEP = RAD * 2.9;
        C[1] = Math.min(1.5, y.top / 3);
        svp = from(SUN);
        putMask(y.holes, y.rooms);
        putWet(0, y.water);
        putWet(1, y.falls);
        deepest = 0;
        for (let i = 1; i < y.pools.nv * 3; i += 3) deepest = Math.max(deepest, -y.pools.p[i]);
        put({ ground: y.ground, fine: y.fine, pools: y.pools });
        wantPhotos(new Set([...y.photos, soilPhoto]));
      },
      setHouses(h: { walls?: Mesh; roofs?: Mesh }) {
        put(h);
      },
      complete: () => PARTS.every((k) => meshes[k]),
      dispose() {
        dropTargets();
        dropBuffers();
        for (const t of [nz, photos, tM, tS, tL, tW, tA, r0, r1, r2, rz]) gl.deleteTexture(t);
        for (const f of [fS, fL, fW, fA, fR]) gl.deleteFramebuffer(f);
        gl.deleteVertexArray(ruled.vao);
        gl.deleteBuffer(ruled.b);
        gl.deleteVertexArray(base.vao);
        for (const b of [...base.b, base.ibo]) gl.deleteBuffer(b);
        for (const w of wet) {
          gl.deleteVertexArray(w.vao);
          for (const b of [...w.b, w.ibo]) gl.deleteBuffer(b);
        }
      },
    };
  };
  let stage: ReturnType<typeof makeStage> | null = null;
  let failed = false;
  /** Something came in that the picture on screen hasn't got. */
  let stale = false;

  /* ── building it ── */
  let yardKey = "";
  let wallKey = "";
  let roofKey = "";
  let dirty = true;
  let shadowsDue = false;
  const born = performance.now();
  let tired = false;
  /** When the light was first in. */
  let lit = 0;
  /** Whether today's drawing stands in for it, in 3D too. */
  const standIn = () => failed || (tired && fade < 1);

  const compiled = () => {
    if (stage) return true;
    if (failed || gl.isContextLost()) return false;
    try {
      const l = sets[look]?.failed ? "light" : look;
      const progs = host.made() && made(started) && take(l);
      if (!progs) {
        // Late light's all there is to fall back on; and none of it should
        // take this long.
        if (sets.light?.failed) throw new Error("couldn't be made");
        if (performance.now() - born > TOO_LONG) tired = true;
        return false;
      }
      P = { ...P, ...(finish(started) as Shared) };
      stage = makeStage();
      stage.same(P as Record<string, Prog>);
      stage.same(progs as Record<string, Prog>);
      shown = l;
    } catch (e) {
      console.warn("Lit view:", e);
      failed = true;
      return false;
    }
    return true;
  };
  /** The look that's wanted: its programs are started when it first is, and
   *  it's put up when they're all there. True while it's still on its way. */
  const gettingReady = (): boolean => {
    if (!awaited() || !stage) return false;
    const had = isReady(look);
    const progs = take(look);
    if (!progs) return awaited();
    if (!had) stage.same(progs as Record<string, Prog>);
    putUp();
    return false;
  };
  const putUp = () => {
    holdLook();
    shown = look;
    anew();
  };
  /** Before the look changes: the picture as it is, to fade from. */
  const holdLook = () => {
    if (!stage?.yard || dirty || !now || !W || !H || amount() < 1 || !stage.baked() || risen !== STILL) return;
    if (n >= HOLD) stage.showFull(1);
    else stage.quickly(1);
    keepLast();
  };
  /** The look changed under the same yard. */
  const anew = () => {
    stage?.goUp(wayOf(shown));
    layBase();
    stage?.recast();
    castKey = "";
    n = 0;
    stale = true;
  };
  let linesDue = true;
  let baseKey = "";
  // The paint's the slow part, and most changes leave it as it is.
  let painted: { key: string; bands: Painted[] } | null = null;
  /** The ground under the yard, where this look paints one. True when it
   *  isn't as it was. */
  const layBase = (): boolean => {
    if (!stage?.yard || !source || !styled()?.base) return false;
    const list = buildingsOf(source, mid, looks);
    const place = placeOf(source, mid);
    const at = JSON.stringify(place);
    const key = at + JSON.stringify(list.map((b) => [b.outline, b.height, b.look.roof, b.look.tile]));
    if (key === baseKey) return false;
    baseKey = key;
    if (painted?.key !== at) painted = { key: at, bands: paintGround(place) };
    stage.setBase(DESERT.buildBase(place, painted.bands, stage.yard, list));
    return true;
  };
  /** One thing that's due: the yard, or the house, or the shadows. True
   *  when it did something. */
  const build = (): boolean => {
    const st = stage;
    if (!st || !source) return false;
    if (dirty) {
      const key = `${lite}|${yardKeyOf(source)}`;
      if (key !== yardKey || !st.yard || source.instances.some((i) => !st.yard!.covers(i.x, i.z))) {
        yardKey = key;
        const y = buildYard(source, lite);
        const moved = y.mid[0] !== mid[0] || y.mid[1] !== mid[1];
        mid = [y.mid[0], y.mid[1]];
        if (moved && now) turned = turnPlants(now.plants);
        wallKey = roofKey = baseKey = "";
        st.setYard(y);
        shadowsDue = true;
        return true;
      }
      const list = buildingsOf(source, mid, looks);
      const walls = JSON.stringify([lite, list.map((b) => [b.outline, b.height, b.look.roof, b.look.wall, b.look.openings])]);
      const roofs = JSON.stringify([lite, list.map((b) => [b.outline, b.height, b.look.roof, b.look.tile])]);
      dirty = false;
      const recut = layBase();
      if (walls !== wallKey || roofs !== roofKey || shadowsDue) {
        st.setHouses(buildHouses(list, lite, { walls: walls !== wallKey, roofs: roofs !== roofKey }, wayOf(shown)));
        linesDue = true;
        [wallKey, roofKey] = [walls, roofs];
        shadowsDue = false;
        castKey = bodyKey;
        st.relight(turned);
        n = 0;
      } else if (recut) {
        castKey = "";
        n = 0;
      }
      return true;
    }
    return false;
  };
  let castKey = "";

  /** The yard's being built again behind a picture that stands, since when:
   *  half its light would be no light to show it in. */
  let behindFrom = 0;
  const behind = () => behindFrom > 0 && performance.now() - behindFrom < 1500;
  const goBehind = () => {
    if (!behindFrom && stage?.yard && fade >= 1 && risen === STILL && now && now.bodyA >= 1) behindFrom = performance.now();
  };
  /** How much of the lit picture shows. */
  const amount = () => {
    if (!stage || fade <= 0 || !now) return 0;
    const t = clamp(now.bodyA, 0, 1);
    return fade * t * t * (3 - 2 * t);
  };
  /** Gets on with what's due. */
  const work = () => {
    if (!compiled() || !stage) return;
    if (dirty) {
      build();
      send("work");
      // Nothing to it: the same yard, but for its plants.
      if (!dirty && stage.baked()) behindFrom = 0;
      return;
    }
    const waiting = gettingReady();
    if (linesDue && source && styled()?.progs.line) {
      linesDue = false;
      stage.setLines(PENCIL.ruledLines(stage.yard!, buildingsOf(source, mid, looks)));
      n = 0;
    }
    if (castKey !== bodyKey) {
      castKey = bodyKey;
      stage.cast(turned);
    }
    if (!stage.baked()) {
      // Somebody's waiting for it: as much as the card takes in its stride.
      for (let i = behind() && helping === 16 ? 3 : 1; i > 0 && !stage.baked(); i--) stage.bakeStep(helping);
      send("sky");
    }
    if (stage.baked()) behindFrom = 0;
    if (fade === 0 && stage.baked() && !waiting) {
      lit ||= performance.now();
      fadeFrom = performance.now();
      // Seen from straight above there's nothing to fade from yet.
      fade = now && now.bodyA <= 0 ? 1 : 1e-4;
    } else if (fade < 1 && fade > 0) fade = Math.min(1, (performance.now() - fadeFrom) / FADE_MS);
  };
  /** Today's drawing, once it can be: for the plan, and where the lit one
   *  can't be made. */
  const plainMade = () => {
    if (!host.made()) return false;
    if (!P.copy) {
      const own = started.filter(([k]) => k === "copy");
      if (!made(own)) return false;
      P.copy = finish(own).copy;
    }
    return true;
  };
  /** The picture now, at once. */
  const picture = (): boolean => {
    const a = amount();
    let ok = true;
    // On its way in there's only sand under it.
    if (a < 1 && (standIn() || now!.bodyA < 1) && plainMade()) ok = drawPlain();
    else if (plain) dropPlain();
    if (a > 0) stage!.quickly(a);
    else if (plain) showPlain();
    else showSand();
    if (leaving) overLast();
    stale = false;
    send(a >= 1 && stage!.baked() && !leaving ? "move" : "work");
    return ok && !lost;
  };

  /* ── pace ── */
  /** What was sent: a picture of a view that moves, one more layer on a
   *  still one, a helping of sky, or anything else. */
  type Sent = "move" | "still" | "sky" | "work";
  const flying: { sync: WebGLSync; at: number; kind: Sent; ease: number }[] = [];
  let landed = 0;
  let looked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** How long the last few moving pictures took, and about how long one
   *  takes: nothing's known at first. */
  let times: number[] = [];
  let cost = 0;
  /** How many in a row were too slow. */
  let over = 0;
  /** How long a layer on a still picture takes, and until when it rests. */
  let layerCost = 0;
  let restUntil = 0;
  /** How much of the sky's drawn at a go, of sixteen. */
  let helping = 16;
  const send = (kind: Sent) => {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) return;
    flying.push({ sync, at: performance.now(), kind, ease });
    timer ??= setTimeout(land, 2);
  };
  /** What's finished since it was last looked at. */
  const land = () => {
    clearTimeout(timer);
    timer = undefined;
    if (disposed || lost) return void (flying.length = 0);
    const t = performance.now();
    // One that never lands mustn't stop the rest.
    while (flying.length && (gl.clientWaitSync(flying[0].sync, 0, 0) !== gl.TIMEOUT_EXPIRED || t - flying[0].at > 5000)) {
      const f = flying.shift()!;
      gl.deleteSync(f.sync);
      // It finished some time since it was last looked at: say halfway.
      const from = Math.max(f.at, landed);
      const done = Math.max(from, t - Math.min(t - looked, t - from) / 2);
      landed = done;
      took(f.kind, done - from, f.ease);
    }
    looked = t;
    if (flying.length) timer = setTimeout(land, 3);
  };
  const took = (kind: Sent, ms: number, at: number) => {
    // Not while the page was put away.
    if (ms > 1500) return;
    if (kind === "still") {
      layerCost = layerCost ? layerCost * 0.6 + ms * 0.4 : ms;
      // It's only polish: the page gets as long to itself as this took.
      if (layerCost > ROOM * 0.6) restUntil = performance.now() + Math.min(160, layerCost);
    } else if (kind === "sky") {
      helping = ms > 40 ? Math.max(2, helping >> 1) : helping;
    } else if (kind === "move" && at === ease) {
      times.push(ms);
      if (times.length > 7) times.shift();
      // The first with new sizes aren't like the rest.
      if (times.length < 5) return;
      cost = middle(times);
      if (cost <= OVER) over = 0;
      else if (++over >= 4) easeOff();
    }
  };
  /** Less to do: as far down as it takes, going by what each step saves. */
  const easeOff = () => {
    if (ease >= EASE.length - 1) return;
    let to = ease + 1;
    while (to < EASE.length - 1 && (cost * EASE[to].of) / EASE[ease].of > ROOM) to++;
    ease = to;
    keepEase(gpu, ease);
    times = [];
    cost = over = 0;
    stage?.dropQuick();
  };
  const busy = () => {
    land();
    // A quick one may be sent on while the last is drawn, which keeps it at
    // sixty a second; a slow one would only fall behind.
    return flying.length >= (cost > OVER || layerCost > ROOM * 1.5 || helping < 16 ? 1 : 2);
  };
  /** When anything on the page was last touched: the polish can wait. */
  let touched = -Infinity;
  const onTouch = () => {
    touched = performance.now();
  };
  const TOUCHES = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
  for (const k of TOUCHES) window.addEventListener(k, onTouch, { passive: true, capture: true });

  /** The fewest layers that are worth showing. */
  const HOLD = 5;
  return {
    look(l, night) {
      const next=night?1:0;
      if(next!==targetNight){targetNight=next;lastChange=performance.now();}

      if (l === look) return;
      look = l;
      if (l !== shown && isReady(l)) putUp();
    },
    quiet(boxes) {
      boxes.slice(0, GLSL.HUSHED).forEach(({ box, k }, i) => {
        if (hushed.k[i] === Math.fround(k) && box.every((v, j) => hushed.boxes[i * 4 + j] === Math.fround(v))) return;
        hushed.boxes.set(box, i * 4);
        hushed.k[i] = k;
        hushed.due = true;
      });
    },
    rise(t) {
      risen = t < stepsOf(wayOf(shown)).done ? t : STILL;
    },
    gpu,
    resize(w, h, s) {
      // Bound the final composite and full-size attachments on scaled UHD desktops.
      s = Math.min(s, Math.sqrt(5e6 / Math.max(1, w * h)), maxSide / Math.max(1, w, h));
      dpr = s;
      const [a, b] = [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
      if (cv.width !== a || cv.height !== b) {
        cv.width = a;
        cv.height = b;
      }
      if (a !== W || b !== H) {
        [W, H] = [a, b];
        stage?.dropTargets();
        dropLast();
        behindFrom = 0; // what stood went with the old size
        viewKey = "";
      }
    },
    set(s, l) {
      if (s === source && l === looks) return;
      source = s;
      looks = l;
      dirty = true;
      goBehind();
    },
    draw(view, yard, plants, bodyA) {
      if (lost || gl.isContextLost() || !W || !H) return false;
      if (!stage?.yard && source) mid = [source.center[0], source.center[1]];
      const v = [view.eye, view.rt, view.up, view.focal, view.mid, W, H, bodyA].join();
      stage?.riseTo(risen);
      const body = `${risen}#${host.layer.materialRevision}#` + plants.map((p) => `${p.id}|${p.model}|${p.x}|${p.z}|${p.h}|${p.rw}|${p.rot}|${p.tilt ?? ""}|${p.g}|${p.up ?? 1}`).join();
      const seen = plants.map((p) => `${+p.gold}${+p.picked}${p.lw}`).join() + JSON.stringify(yard === now?.yard ? "" : [yard.boundary, yard.removals]);
      const changed = { view: v !== viewKey, body: body !== bodyKey, seen: seen !== seenKey || yard !== now?.yard };
      now = { view, yard, plants, bodyA };
      if (changed.view) advanceDusk();
      if (changed.body || dirty || (changed.view && lighting.count === lighting.lamps.length / 4)) {
        const mix=lighting.mix;
        lighting=lightsFor(plants,mid,view.eye);
        lighting.mix=mix;
      }
      turned = turnPlants(plants);
      [viewKey, bodyKey, seenKey] = [v, body, seen];
      const due = dirty;
      work();
      if (changed.view || changed.body) dropLast();
      if (behind()) {
        n = 0;
        stale = true;
        return true;
      }
      if (changed.view || amount() < 1 || !stage?.baked() || due || risen !== STILL || plants.some((p) => (p.up ?? 1) !== 1)) {
        n = 0;
        return picture();
      }
      if (layerCost > ROOM && (changed.body || changed.seen)) {
        // A full picture would be a while coming.
        n = 0;
        return picture();
      }
      if (changed.body) {
        // A plant came or went, and the canvas over this one already shows
        // it so: the new picture now, not in a moment.
        n = 0;
        for (let i = 0; i < (lite ? 2 : 4); i++) stage.layerOn();
        stage.showFull(1);
        send("work");
      } else if (changed.seen) n = 0; // it follows, a few frames on
      return !lost;
    },
    step() {
      if (lost || !now || !W || !H) return false;
      if (failed) return false;
      if (busy()) return true;
      if (now.bodyA < 1 && amount() < 1 && !plain && plainMade()) {
        // The plan's own drawing, which couldn't be made till now.
        picture();
        return true;
      }
      if(lighting.mix!==targetNight && stage && !dirty && amount()>=1 && !awaited()){
        advanceDusk();
        n=0;
        return picture();
      }
      const resting = stage && !dirty && !stale && amount() >= 1 && stage.baked() && n >= stage.layers();
      if (resting && awaited()) {
        // At rest, with another look on its way: this picture's kept as it
        // is until then.
        gettingReady();
        return true;
      }
      // Skip cloud redraws when even the top ray points below the horizon.
      const view = now!.view;
      const skyVisible = lighting.mix > 0 || view.fw[1] + view.up[1] * (view.mid?.[1] ?? view.H / 2) / (1.32 * view.H) > 0;
      const animate = skyVisible && (!reduced.matches || (lighting.mix > 0 && preview)) && !document.hidden &&
        (meteor || performance.now() - lastSky >= (lighting.mix > 0 ? 80 : 200));
      if (resting && (hushed.due || animate)) {
        // The same picture, with more or less of it under the words.
        stage!.showFull(1);
        send("work");
        return true;
      }
      if (resting && EASE[ease].lite && !lite) {
        // A simpler yard, for when it next moves: built behind this picture,
        // which stays up till that one's light is in.
        goBehind();
        lite = dirty = true;
        stage!.dropTargets();
        return true;
      }
      if (resting) return false;
      if (!stage || dirty || !stage.baked() || fade < 1 || castKey !== bodyKey || awaited()) {
        const before = amount();
        const had = !!stage && stage.baked() && !dirty;
        work();
        // In plan there's nothing more to show once it's ready.
        if (now.bodyA <= 0) return !stage || dirty || !stage.baked() || fade < 1;
        if (amount() > 0 && (amount() !== before || !had) && !behind()) picture();
        n = 0;
        return true;
      }
      if (now.bodyA <= 0 || amount() <= 0) return false;
      if (amount() < 1) return false; // held part way: it's as good as it gets
      if (leaving) {
        picture();
        n = 0;
        return true;
      }
      // Past its first few layers it's only polish. A slow card leaves that
      // till nobody's using the page, and never does it back to back.
      const t = performance.now();
      if (n >= HOLD && layerCost > ROOM * 0.6 && (t < restUntil || t - touched < 200)) return true;
      stale = false;
      stage.layerOn();
      if (n >= HOLD) stage.showFull(1);
      send("still");
      return true;
    },
    get lit() {
      return !lost && !(standIn() && fade <= 0);
    },
    get ready() {
      if (lost) return performance.now() - lostAt > AWAY_MS;
      return standIn() || (!!stage && !dirty && stage.baked() && fade > 0);
    },
    get busy() {
      return !lost && (behind() || busy());
    },
    get coming() {
      return !standIn() && !lost && fade <= 0 && (!now || now.bodyA >= 1 || !host.made());
    },
    get away() {
      return lost && performance.now() - lostAt < AWAY_MS;
    },
    report: () =>
      [
        gpu,
        `${lost ? "graphics taken away" : failed ? "can't draw it" : !stage ? "making programs" : !stage.baked() ? "working out the light" : fade < 1 ? "fading in" : "ready"}${tired ? ", late" : ""}${lit ? `, ${((lit - born) / 1000).toFixed(1)} s to ready` : ""}`,
        `level ${ease + 1} of ${EASE.length}, ${cost ? cost.toFixed(1) : "–"} ms moving, ${layerCost ? layerCost.toFixed(1) : "–"} ms still`,
        `${W} × ${H}${losses ? `, taken away ${losses}×` : ""}`,
      ].join("\n"),
    get heavy() {
      return Math.max(cost, layerCost) > OVER;
    },
    // It waits on its own programs, and the plants' with them.
    made: () => !!stage || failed,
    get materialRevision() {
      return host.layer.materialRevision;
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      cv.removeEventListener("webglcontextlost", onLost);
      for (const k of TOUCHES) window.removeEventListener(k, onTouch, { capture: true });
      // What it held went with the card.
      if (lost) return;
      dropPlain();
      dropLast();
      stage?.dispose();
      for (const [, p] of started) gl.deleteProgram(p);
      for (const set of Object.values(sets)) for (const [, p] of set.started) gl.deleteProgram(p);
      host.layer.dispose();
      gl.deleteTexture(sand);
      gl.deleteVertexArray(none);
    },
  };
}
