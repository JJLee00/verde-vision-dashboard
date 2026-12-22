// Building blocks for the lit yard: a little vector maths, noise that's the
// same every time, and a mesh everything is written into. Metres, y up.

import { STANDS, type Rise, type Rising, type Way } from "./rise";

export type V3 = number[];

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const mix = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Random numbers that come out the same each time. */
export const rng = (s: number) => () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let x = Math.imul(s ^ (s >>> 15), 1 | s);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};

const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Smooth noise, −1 to 1. */
export const noise = (x: number, y: number, z: number) => {
  const X = Math.floor(x);
  const Y = Math.floor(y);
  const Z = Math.floor(z);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [a, b, c] = [ease(x - X), ease(y - Y), ease(z - Z)];
  const h = (i: number, j: number, k: number) => hash(X + i, Y + j, Z + k);
  const face = (k: number) => lerp(lerp(h(0, 0, k), h(1, 0, k), a), lerp(h(0, 1, k), h(1, 1, k), a), b);
  return lerp(face(0), face(1), c) * 2 - 1;
};

export const hex = (h: string): V3 => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const shade = (c: V3, k: number): V3 => c.map((v) => clamp(v * k, 0, 1));

/** What a surface is made of. The numbers are the shader's. */
export const M = {
  ground: 0,
  stucco: 1,
  tile: 2,
  stone: 3,
  /** A roof in one colour, for a look that has no tiles. */
  plain: 4,
  wood: 5,
  /** A painted ground (desert.ts), and what it lies on. */
  paint: 6,
  field: 8,
  metal: 9,
  pool: 10,
  rock: 12,
  glass: 14,
  grass: 15,
  /** A paving photo: this plus its place in the set. */
  paved: 16,
} as const;

export const MAX_EMITTERS = 16;

/** Everything built is written into one of these. Each corner has a place,
 *  a facing, a colour, what it's made of, and two numbers whose meaning is
 *  the material's (a seed; how far along the coping; how high the water is). */
export class Mesh {
  // Walls store opening centres and outward normals. Water stores submerged lamps.
  readonly emitters: number[] = [];
  p: Float32Array;
  n: Float32Array;
  c: Uint8Array;
  a: Float32Array;
  /** How each corner gets to its place when the yard builds itself. */
  o: Float32Array;
  private next: Rise = STANDS;
  /** From which corner on it depends on the way a house goes up, and how. */
  private turns: { at: number; by: ((way: Way) => Rise) | null }[] = [];
  i: Uint32Array;
  nv = 0;
  ni = 0;

  constructor(
    n = 4096,
    private way: Way = "blocks",
  ) {
    this.p = new Float32Array(n * 3);
    this.n = new Float32Array(n * 3);
    this.c = new Uint8Array(n * 4);
    this.a = new Float32Array(n * 2);
    this.o = new Float32Array(n * 4);
    this.i = new Uint32Array(n * 6);
  }

  /** How what's written next gets to its place: see `rise.ts`. */
  set from(r: Rising) {
    const by = typeof r === "function" ? r : null;
    this.next = typeof r === "function" ? r(this.way) : r;
    if (by || this.turns.at(-1)?.by) this.turns.push({ at: this.nv, by });
  }
  /** The same shape, going up another way. False when it already does. */
  goUp(way: Way): boolean {
    if (way === this.way) return false;
    this.way = way;
    this.turns.forEach(({ at, by }, i) => {
      if (!by) return;
      const r = by(way);
      const end = this.turns[i + 1]?.at ?? this.nv;
      for (let k = at; k < end; k++) this.o.set(r, k * 4);
    });
    return true;
  }

  private room(verts: number, indices: number) {
    if ((this.nv + verts) * 3 > this.p.length) {
      const n = Math.max((this.nv + verts) * 2, (this.p.length / 3) * 2);
      const grow = <T extends Float32Array | Uint8Array>(old: T, size: number): T => {
        const next = new (old.constructor as new (n: number) => T)(size);
        next.set(old);
        return next;
      };
      this.p = grow(this.p, n * 3);
      this.n = grow(this.n, n * 3);
      this.c = grow(this.c, n * 4);
      this.a = grow(this.a, n * 2);
      this.o = grow(this.o, n * 4);
    }
    if (this.ni + indices > this.i.length) {
      const next = new Uint32Array(Math.max((this.ni + indices) * 2, this.i.length * 2));
      next.set(this.i);
      this.i = next;
    }
  }

  v(p: V3, n: V3, c: V3, m: number, a = 0, b = 0) {
    this.room(1, 0);
    const i = this.nv++;
    this.p.set(p, i * 3);
    this.n.set(n, i * 3);
    const k = i * 4;
    this.c[k] = clamp(c[0], 0, 1) * 255;
    this.c[k + 1] = clamp(c[1], 0, 1) * 255;
    this.c[k + 2] = clamp(c[2], 0, 1) * 255;
    this.c[k + 3] = m;
    this.a[i * 2] = a;
    this.a[i * 2 + 1] = b;
    this.o.set(this.next, i * 4);
    return i;
  }

  t(a: number, b: number, c: number) {
    this.room(0, 3);
    this.i[this.ni++] = a;
    this.i[this.ni++] = b;
    this.i[this.ni++] = c;
  }

  q(a: number, b: number, c: number, d: number) {
    this.t(a, b, c);
    this.t(a, c, d);
  }

  /** A grid of (nu+1) × (nv+1) points from f(u, v), each 0 to 1. */
  grid(nu: number, nv: number, f: (u: number, v: number) => { p: V3; n: V3; c: V3 }, m: number, a = 0) {
    const s = this.nv;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const r = f(i / nu, j / nv);
        if (m === M.glass) this.v(r.p, r.n, r.c, m, i / nu, j / nv);
        else this.v(r.p, r.n, r.c, m, a);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = s + j * (nu + 1) + i;
        this.q(k, k + 1, k + nu + 2, k + nu + 1);
      }
  }

  /** A box with soft edges: its middle, half its size, and which way its
   *  sides run. `cuts` are extra rows across each, for the light. */
  box(c: V3, h: V3, ax: V3[], r: number, m: number, col: V3, { cuts = [0, 0, 0], a = 0 }: { cuts?: number[]; a?: number } = {}) {
    const stops = h.map((H, k) => {
      const e = Math.min(r, H * 0.9);
      const o = [-H, -H + e];
      for (let i = 1; i <= cuts[k]; i++) o.push(lerp(-H + e, H - e, i / (cuts[k] + 1)));
      o.push(H - e, H);
      return o;
    });
    const rr = Math.min(r, h[0] * 0.9, h[1] * 0.9, h[2] * 0.9);
    for (let d = 0; d < 3; d++)
      for (const side of [-1, 1]) {
        const [u, w] = [(d + 1) % 3, (d + 2) % 3];
        const [U, W] = [stops[u], stops[w]];
        const s = this.nv;
        for (const b of W)
          for (const e of U) {
            const q = [0, 0, 0];
            q[d] = side * h[d];
            q[u] = e;
            q[w] = b;
            const inn = q.map((v, k) => {
              const g = Math.min(r, h[k] * 0.9);
              return clamp(v, -h[k] + g, h[k] - g);
            });
            const n = norm(sub(q, inn));
            const l = inn.map((v, k) => v + n[k] * rr);
            const P = add(add(add(c, ax[0], l[0]), ax[1], l[1]), ax[2], l[2]);
            this.v(P, norm(add(add(mul(ax[0], n[0]), ax[1], n[1]), ax[2], n[2])), col, m, a);
          }
        const nu = U.length;
        for (let j = 0; j < W.length - 1; j++)
          for (let i = 0; i < nu - 1; i++) {
            const k = s + j * nu + i;
            this.q(k, k + 1, k + nu + 1, k + nu);
          }
      }
  }

  ball(c: V3, r: V3, m: number, col: V3) {
    this.grid(
      10,
      8,
      (u, v) => {
        const [th, ph] = [u * 2 * Math.PI, (v - 0.5) * Math.PI];
        const n = [Math.cos(ph) * Math.cos(th), Math.sin(ph), Math.cos(ph) * Math.sin(th)];
        return { p: [c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2]], n, c: col };
      },
      m,
    );
  }
}
