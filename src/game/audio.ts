/** Tiny synthesized bites. Unlocked from the first tap. */
export class Sfx {
  private ctx: AudioContext | null = null;
  muted = false;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  play(kind: string) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (kind === "throw") this.noise(t, 0.12, 900, 0.08);
    else if (kind === "slash") this.tone(t, 540, 0.07, "square", 0.05);
    else if (kind === "dash") this.tone(t, 220, 0.09, "sawtooth", 0.04);
    else if (kind === "parry") this.tone(t, 880, 0.08, "square", 0.06);
    else if (kind === "block") this.tone(t, 320, 0.08, "triangle", 0.05);
    else if (kind === "die") {
      this.tone(t, 180, 0.16, "sawtooth", 0.07);
      this.noise(t, 0.14, 400, 0.06);
    } else if (kind === "blast") this.noise(t, 0.22, 200, 0.1);
    else if (kind === "pickup") this.tone(t, 660, 0.1, "triangle", 0.05);
  }

  private tone(t: number, freq: number, dur: number, type: OscillatorType, gain: number) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.6), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(t: number, dur: number, freq: number, gain: number) {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
  }
}
