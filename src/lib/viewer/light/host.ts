// Today's drawing (gl/layer.ts), run inside the lit renderer's picture: the
// same code draws every plant, so none of them changes. It's handed a
// stand-in for the WebGL context, which sends its drawing where the picture
// wants it, with the picture's camera, and adds one thing to the end of its
// colouring: how much sun reaches that spot.

import { createGLLayer, type GLPart, type GLPlant, type GLView, type GLYard, type Sized } from "../gl/layer";
import { bindLights, type Lighting } from "./night";
import { PLANT_LIGHT } from "./shaders";

/** How a run of it is drawn. */
export type Run = {
  /** 0 as painted, 1 lit, 2 casting a shadow. */
  job: 0 | 1 | 2;
  /** Its feet to the screen. */
  m: Float32Array;
  view: GLView;
  dpr: number;
  part: GLPart;
  bodyA: number;
  /** Without the leaves' outlines, where they're small (see `GLLayer.draw`). */
  hurried?: number;
  /** For job 1: the light on it. */
  light?: {
    /** The screen back to the yard, and the yard to the sun's map. */
    lighting: Lighting;
    toYard: Float32Array;
    sun: Float32Array;
    walls: WebGLTexture;
    w: number;
    h: number;
    frame: number;
    /** How soft its shade's edge is, in the map's units, and its margin. */
    soft: number;
    margin: number;
    lit: number[];
    dim: number[];
    /** In another look instead, which numbers its own ending: the picture's
     *  pixels to one of the page's, metres across one a metre away, and
     *  where the yard's middle is; with the noise it's shaded by. */
    ending?: { kind: number; px: number; per: number; mid: number[]; noise: WebGLTexture };
  };
};

const WALLS = 14;
const GRAIN = 15;
const NAMES = ["uNight","uCount","uLamps","uBounds","uToYard", "uSunM", "uPic", "uWallK", "uLit", "uDim", "uWalls", "uJob", "uNz", "uEnd", "uPen", "uPenM", "uPenO"] as const;

export function createHost(gl: WebGL2RenderingContext, cv: HTMLCanvasElement) {
  const raw: Record<string, unknown> = {};
  for (const k in gl) {
    const v = (gl as unknown as Record<string, unknown>)[k];
    raw[k] = typeof v === "function" ? v.bind(gl) : v;
  }
  let run: Run | null = null;
  const programs: WebGLProgram[] = [];
  // It binds its photos once and counts on them staying: the picture uses
  // the same slots in between, so they're put back before each run.
  const bound: (WebGLTexture | null)[] = [];
  let unit = 0;

  const stand = Object.assign(raw, {
    shaderSource: (s: WebGLShader, src: string) =>
      gl.shaderSource(s, /out vec4 o;/.test(src) ? src.replace("void main()", "void plant()") + PLANT_LIGHT : src),
    linkProgram(p: WebGLProgram) {
      gl.linkProgram(p);
      programs.push(p);
    },
    uniformMatrix4fv(l: WebGLUniformLocation | null, t: boolean, m: Sized) {
      if (!run) return gl.uniformMatrix4fv(l, t, m);
      if (!m.sized) return gl.uniformMatrix4fv(l, t, run.m);
      // The picture's own camera, with the same plant shrunk in it.
      const [x, z, k] = m.sized;
      const o = new Float32Array(16);
      for (let r = 0; r < 4; r++) {
        o[12 + r] = run.m[12 + r] + (1 - k) * (run.m[r] * x + run.m[8 + r] * z);
        for (let c = 0; c < 3; c++) o[c * 4 + r] = run.m[c * 4 + r] * k;
      }
      gl.uniformMatrix4fv(l, t, o);
    },
    activeTexture(u: number) {
      unit = u - gl.TEXTURE0;
      gl.activeTexture(u);
    },
    bindTexture(target: number, t: WebGLTexture | null) {
      if (target === gl.TEXTURE_2D) bound[unit] = t;
      gl.bindTexture(target, t);
    },
    // The picture's own size, and what's already in it, are the picture's.
    clear: (b: number) => gl.clear(b & gl.STENCIL_BUFFER_BIT),
    clearColor() {},
    clearDepth() {},
    viewport() {},
    // Casting a shadow, everything is solid.
    depthMask: (v: boolean) => gl.depthMask(run?.job === 2 || v),
    enable(c: number) {
      if (!(run?.job === 2 && (c === gl.BLEND || c === gl.STENCIL_TEST))) gl.enable(c);
    },
    // The marks over the yard are hidden by the house there.
    disable(c: number) {
      if (!(run?.part === "marks" && c === gl.DEPTH_TEST)) gl.disable(c);
    },
  }) as unknown as WebGL2RenderingContext;

  const canvas = {
    width: 0,
    height: 0,
    addEventListener: cv.addEventListener.bind(cv),
    removeEventListener: cv.removeEventListener.bind(cv),
  } as unknown as HTMLCanvasElement;
  const layer = createGLLayer(canvas, stand);
  if (!layer) return null;
  gl.activeTexture(gl.TEXTURE0);

  let at: { p: WebGLProgram; u: Record<(typeof NAMES)[number], WebGLUniformLocation | null> }[] = [];
  /** Whether its programs are made, and it can draw. */
  const made = () => {
    if (at.length) return true;
    if (!layer.made()) return false;
    at = programs.map((p) => ({
      p,
      u: Object.fromEntries(NAMES.map((n) => [n, gl.getUniformLocation(p, n)])) as Record<(typeof NAMES)[number], WebGLUniformLocation | null>,
    }));
    return true;
  };

  return {
    layer,
    made,
    /** Draws into whatever is bound. False when the context is lost. */
    run(r: Run, yard: GLYard, plants: GLPlant[]): boolean {
      run = r;
      bound.forEach((t, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, t);
      });
      gl.activeTexture(gl.TEXTURE0 + WALLS);
      gl.bindTexture(gl.TEXTURE_2D, r.light?.walls ?? null);
      if (r.light?.ending) {
        gl.activeTexture(gl.TEXTURE0 + GRAIN);
        gl.bindTexture(gl.TEXTURE_3D, r.light.ending.noise);
      }
      gl.activeTexture(gl.TEXTURE0);
      unit = 0;
      for (const { p, u } of at) {
        gl.useProgram(p);
        gl.uniform1i(u.uWalls, WALLS);
        gl.uniform1i(u.uNz, GRAIN);
        gl.uniform1f(u.uEnd, r.light?.ending?.kind ?? 0);
        gl.uniform1f(u.uPen, r.light?.ending?.px ?? 1);
        gl.uniform1f(u.uJob, r.job);
        if (!r.light) continue;
        const l = r.light;
        bindLights(gl,u,l.lighting);
        gl.uniformMatrix4fv(u.uToYard, false, l.toYard);
        gl.uniformMatrix4fv(u.uSunM, false, l.sun);
        gl.uniform4f(u.uPic, 1 / l.w, 1 / l.h, 0, l.frame);
        gl.uniform2f(u.uWallK, l.soft, l.margin);
        gl.uniform3fv(u.uLit, l.lit);
        gl.uniform3fv(u.uDim, l.dim);
        if (l.ending) {
          gl.uniform1f(u.uPenM, l.ending.per);
          gl.uniform3f(u.uPenO, l.ending.mid[0], 0, l.ending.mid[1]);
        }
      }
      gl.bindVertexArray(null);
      gl.enable(gl.DEPTH_TEST);
      if (r.job === 2) gl.disable(gl.BLEND);
      layer.resize(r.view.W, r.view.H, r.dpr);
      const ok = layer.draw(r.view, yard, plants, r.bodyA, r.part, r.hurried);
      run = null;
      gl.disable(gl.BLEND);
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.colorMask(true, true, true, true);
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE0 + WALLS);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      return ok;
    },
  };
}
export type Host = NonNullable<ReturnType<typeof createHost>>;
