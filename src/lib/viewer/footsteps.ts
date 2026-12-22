// Short, quiet heel impacts with a scatter of grains, synthesized locally.
function footfall(ctx: AudioContext) {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * .24), rate);
  const samples = buffer.getChannelData(0);
  let low = 0, mid = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    low += (noise - low) * (950 / rate);
    mid += (noise - mid) * (6500 / rate);
    const heel = Math.sin(2 * Math.PI * (106 - 110 * t) * t);
    samples[i] = Math.min(1, t / .008) * Math.exp(-22 * t) * (.045 * heel + .21 * low + .04 * mid);
  }
  for (let grain = 0; grain < 24; grain++) {
    const start = Math.floor(rate * (.012 + Math.random() ** 2 * .14));
    const gain = .018 * Math.random() * (1 - start / samples.length);
    for (let i = 0; i < rate * .024; i++) {
      const t = i / rate;
      samples[start + i] += gain * (Math.random() * 2 - 1) * Math.min(1, t * 900) * Math.exp(-210 * t);
    }
  }
  return buffer;
}

export class Footsteps {
  private ctx?: AudioContext;
  private sounds: AudioBuffer[] = [];
  private next = 0;

  // Must be called from a user gesture. Walking also works without audio.
  unlock() {
    if (!window.AudioContext) return;
    try {
      const ctx = this.ctx ??= new AudioContext();
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      if (!this.sounds.length) this.sounds = Array.from({ length: 5 }, () => footfall(ctx));
    } catch {
      this.close();
    }
  }

  play(landing: boolean) {
    const ctx = this.ctx;
    if (ctx?.state !== "running" || !this.sounds.length) return;
    const source = ctx.createBufferSource();
    source.buffer = this.sounds[this.next++ % this.sounds.length];
    source.playbackRate.value = (landing ? .84 : .96) + Math.random() * .08;
    const gain = ctx.createGain();
    gain.gain.value = landing ? 1.25 : .8 + Math.random() * .2;
    source.connect(gain).connect(ctx.destination);
    source.start();
  }

  close() {
    void this.ctx?.close().catch(() => {});
    this.ctx = undefined;
    this.sounds = [];
  }
}
