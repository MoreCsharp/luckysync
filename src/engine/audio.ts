/**
 * Pure Web Audio API procedural sound engine for LuckSync.
 * Zero external audio assets needed; ultra-low latency for physics peg ticks.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastTickTime = 0;
  private lastRattleTime = 0;
  private noiseBuffer: AudioBuffer | null = null;

  constructor() {
    try {
      this.muted = localStorage.getItem('lucksync_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(next: boolean): void {
    this.muted = next;
    try {
      localStorage.setItem('lucksync_muted', next ? '1' : '0');
    } catch {
      // ignore
    }
  }

  public unlock(): void {
    this.ensureContext();
  }

  /**
   * Mechanical wooden/metallic peg click when a boundary peg strikes the pointer.
   * @param speedNorm 0 (slow crawl) .. 1 (blazing fast)
   */
  public playTick(speedNorm: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Prevent audio saturation when spinning ultra fast (> 32 ticks/sec)
    if (now - this.lastTickTime < 0.028) return;
    this.lastTickTime = now;

    const s = Math.max(0, Math.min(1, speedNorm));

    // 1. Crisp pitch-dropped woody-metallic clack
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';

    const startFreq = 780 + s * 680;
    const endFreq = 260 + s * 160;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.032);

    const vol = 0.09 + (1 - s * 0.35) * 0.12;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);

    // 2. High harmonic metallic ping for crispness
    const ping = ctx.createOscillator();
    const pingGain = ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(1900 + s * 900, now);
    ping.frequency.exponentialRampToValueAtTime(900, now + 0.02);
    pingGain.gain.setValueAtTime(vol * 0.35, now);
    pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.024);

    ping.connect(pingGain);
    pingGain.connect(ctx.destination);
    ping.start(now);
    ping.stop(now + 0.028);
  }

  /**
   * Energetic launch whoosh + sub-bass impulse when spinning begins.
   */
  public playLaunch(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Sub-bass kick
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(160, now);
    sub.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    subGain.gain.setValueAtTime(0.24, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.26);

    // Rising shimmer sweep
    const sweep = ctx.createOscillator();
    const sweepGain = ctx.createGain();
    sweep.type = 'sawtooth';
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(3.2, now);
    filter.frequency.setValueAtTime(350, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + 0.36);

    sweep.frequency.setValueAtTime(220, now);
    sweep.frequency.exponentialRampToValueAtTime(660, now + 0.36);
    sweepGain.gain.setValueAtTime(0.001, now);
    sweepGain.gain.linearRampToValueAtTime(0.08, now + 0.08);
    sweepGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    sweep.connect(filter);
    filter.connect(sweepGain);
    sweepGain.connect(ctx.destination);
    sweep.start(now);
    sweep.stop(now + 0.42);
  }

  /**
   * Celebratory shimmering major-9th fanfare on result reveal.
   */
  public playWin(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Warm triumphant chord arpeggio: C5, E5, G5, B5, D6, G6
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.068;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      overtone.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      overtone.frequency.setValueAtTime(freq * 2, start);

      const peak = idx === notes.length - 1 ? 0.16 : 0.12;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.95);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.28, start);

      osc.connect(gain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      overtone.start(start);
      osc.stop(start + 1.0);
      overtone.stop(start + 1.0);
    });

    // Warm sub-chord anchor (C3 + G3)
    [130.81, 196.0].forEach((freq) => {
      const pad = ctx.createOscillator();
      const padGain = ctx.createGain();
      pad.type = 'sine';
      pad.frequency.setValueAtTime(freq, now);
      padGain.gain.setValueAtTime(0.001, now);
      padGain.gain.linearRampToValueAtTime(0.11, now + 0.08);
      padGain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
      pad.connect(padGain);
      padGain.connect(ctx.destination);
      pad.start(now);
      pad.stop(now + 1.3);
    });
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.4);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /**
   * Realistic clustered bamboo-stick rattle inside a hollow lacquer tube.
   * @param intensity 0.2 .. 1.0
   */
  public playBambooRattle(intensity = 0.7): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (now - this.lastRattleTime < 0.055) return;
    this.lastRattleTime = now;

    const power = Math.max(0.2, Math.min(1, intensity));
    const clacks = power > 0.65 ? 3 : 2;
    const noiseBuf = this.getNoiseBuffer(ctx);

    for (let i = 0; i < clacks; i++) {
      const t = now + i * (0.012 + Math.random() * 0.018);

      // 1. Hollow bamboo body resonance (woody pitch-drop knock)
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 540 + Math.random() * 680;
      osc.frequency.setValueAtTime(baseFreq * 1.32, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.68, t + 0.028);

      const amp = (0.06 + power * 0.09) * (1 - i * 0.18);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(amp, t + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.042);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.046);

      // 2. Crisp wooden click transient via bandpass noise
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600 + Math.random() * 1400, t);
      bp.Q.setValueAtTime(5.5, t);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(amp * 0.85, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.024);

      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(ctx.destination);
      src.start(t, Math.random() * 0.15, 0.03);
    }
  }

  /**
   * Dramatic rising swoosh + resonant eastern pentatonic temple chime when the winning stick shoots out.
   */
  public playStickEject(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Silky air swoosh
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, now);
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(2600, now + 0.32);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.14, now + 0.08);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    src.start(now, 0, 0.4);

    // 2. Mystical pentatonic bronze bell chime (D5, A5, E6)
    const chimeNotes = [587.33, 880.0, 1318.51];
    chimeNotes.forEach((freq, idx) => {
      const start = now + 0.06 + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11 - idx * 0.02, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 1.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.15);
    });
  }
}

export const soundEngine = new SoundEngine();
