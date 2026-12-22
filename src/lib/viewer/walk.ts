// Negative pitch looks above the horizon, in both orbit and walk.
export const SKY_LIMIT = -12;

// A temporary, level walking plane in the viewer's world coordinates (feet).
export class WalkCamera {
  readonly keys = new Set<string>();
  x: number;
  z: number;
  pitch = 7;

  constructor(private cx: number, private cz: number, private radius: number, public az: number, private phi = 0) {
    const a = az * Math.PI / 180;
    this.x = cx + radius * .85 * Math.sin(a);
    this.z = cz + radius * .85 * Math.cos(a);
  }

  recenter(cx: number, cz: number, radius: number, phi: number) {
    const turn = phi - this.phi;
    const c = Math.cos(turn), s = Math.sin(turn);
    [this.x, this.z] = [this.x * c - this.z * s, this.x * s + this.z * c];
    [this.vx, this.vz] = [this.vx * c - this.vz * s, this.vx * s + this.vz * c];
    this.az -= turn * 180 / Math.PI;
    this.phi = phi;
    this.cx = cx;
    this.cz = cz;
    this.radius = radius;
  }

  look(dx: number, dy: number) {
    this.az -= dx * .3;
    this.pitch = Math.max(SKY_LIMIT, Math.min(82, this.pitch + dy * .3));
  }

  private vx = 0;
  private vz = 0;
  private phase = 0;
  private amplitude = 0;
  sway = 0;
  bob = 0;
  roll = 0;

  lift = 0;
  private vertical = 0;

  jump() {
    if (!this.lift && !this.vertical) this.vertical = 14;
  }

  stop() {
    this.lift = this.vertical = 0;
    this.keys.clear();
    this.vx = this.vz = this.amplitude = this.sway = this.bob = this.roll = 0;
  }

  step(seconds: number, reduced = false) {
    const dt = Math.min(.08, seconds);
    const key = (name: string) => Number(this.keys.has(name));
    this.az -= (key("arrowright") - key("arrowleft")) * 120 * dt;
    this.pitch = Math.max(SKY_LIMIT, Math.min(82, this.pitch + (key("arrowdown") - key("arrowup")) * 85 * dt));
    const forward = key("w") - key("s");
    const right = key("d") - key("a");
    const a = this.az * Math.PI / 180;
    const speed = 10 / Math.max(1, Math.hypot(forward, right));
    const ease = reduced ? 1 : 1 - Math.exp(-dt * 22);
    this.vx += ((right * Math.cos(a) - forward * Math.sin(a)) * speed - this.vx) * ease;
    this.vz += ((-right * Math.sin(a) - forward * Math.cos(a)) * speed - this.vz) * ease;
    if (Math.hypot(this.vx, this.vz) < .01) this.vx = this.vz = 0;
    const limit = this.radius * 1.35;
    const bound = (v: number, c: number) => Math.max(c - limit, Math.min(c + limit, v));
    const x = bound(this.x + this.vx * dt, this.cx);
    const z = bound(this.z + this.vz * dt, this.cz);
    // Drive the stride by actual travel, so looking around or hitting a
    // boundary never shakes the camera. Distances are in feet.
    const distance = Math.hypot(x - this.x, z - this.z);
    this.x = x;
    this.z = z;
    const pace = dt > 0 ? distance / dt : 0;
    // Ballistic jump in feet. Suspend the gait until contact, and
    // count landing as a single step even with a movement key held.
    if (this.vertical || this.lift) {
      this.lift += (this.vertical - 16.1 * dt) * dt;
      this.vertical -= 32.2 * dt;
      this.amplitude = this.bob = this.roll = this.sway = 0;
      if (this.lift > 0) return;
      this.lift = this.vertical = this.phase = 0;
      return "landing";
    }
    const previous = Math.floor(this.phase / Math.PI);
    this.phase += Math.PI * distance / (2.55 + .22 * Math.max(0, pace - 4.8));
    this.amplitude += (Math.min(1, pace / 4.8) - this.amplitude) * ease;
    if (reduced || this.amplitude < .001) this.amplitude = 0;
    const lean = Math.sin(this.phase) * this.amplitude;
    this.sway = .04 * lean;
    this.bob = -.048 * this.amplitude * Math.cos(2 * this.phase);
    this.roll = .0024 * lean;
    if (pace > 1 && Math.floor(this.phase / Math.PI) !== previous) return "step";
  }
}
