interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  aspect: number;
  color: string;
  rotation: number;
  vRot: number;
  tilt: number;
  vTilt: number;
  life: number;
  maxLife: number;
  shape: 'ribbon' | 'spark' | 'star';
  gravity: number;
  drag: number;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
  lineWidth: number;
}

const CONFETTI_COLORS = [
  '#fbbf24',
  '#f43f5e',
  '#38bdf8',
  '#a855f7',
  '#34d399',
  '#fb7185',
  '#fde047',
  '#ffffff',
];

/**
 * High-FPS fullscreen celebration FX overlay (confetti cannons + star sparks + shockwaves).
 * Auto-pauses RAF loop when idle so zero CPU is used between draws.
 */
export class CelebrationFX {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private rafId: number | null = null;
  private lastTs = 0;

  public attach(canvas: HTMLCanvasElement | null): void {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.resize();
  }

  public resize(): void {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  public burst(originX: number, originY: number, accentColor: string): void {
    this.resize();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const palette = [accentColor, accentColor, '#fbbf24', '#ffffff', ...CONFETTI_COLORS];

    // 1. Expanding golden/accent shockwaves from the wheel center
    this.shockwaves.push(
      {
        x: originX,
        y: originY,
        radius: 36,
        maxRadius: Math.max(w, h) * 0.46,
        color: accentColor,
        alpha: 0.9,
        lineWidth: 8,
      },
      {
        x: originX,
        y: originY,
        radius: 20,
        maxRadius: Math.max(w, h) * 0.34,
        color: '#fde047',
        alpha: 0.95,
        lineWidth: 4,
      },
    );

    // 2. Center explosive radial burst (stars & sparks)
    for (let i = 0; i < 85; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 260 + Math.random() * 640;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 140,
        size: 5 + Math.random() * 7,
        aspect: 0.45 + Math.random() * 0.55,
        color: palette[Math.floor(Math.random() * palette.length)],
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 14,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 6 + Math.random() * 10,
        life: 0,
        maxLife: 1.9 + Math.random() * 1.4,
        shape: i % 3 === 0 ? 'star' : i % 2 === 0 ? 'ribbon' : 'spark',
        gravity: 420 + Math.random() * 240,
        drag: 0.965,
      });
    }

    // 3. Dual side stage cannons (delayed wave)
    window.setTimeout(() => {
      const leftX = w * 0.08;
      const rightX = w * 0.92;
      const baseY = h * 0.85;
      for (let i = 0; i < 45; i++) {
        const fromLeft = i % 2 === 0;
        const angle = fromLeft
          ? -Math.PI * (0.28 + Math.random() * 0.24)
          : -Math.PI * (0.48 + Math.random() * 0.24);
        const speed = 640 + Math.random() * 440;
        this.particles.push({
          x: fromLeft ? leftX : rightX,
          y: baseY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 7 + Math.random() * 6,
          aspect: 0.4 + Math.random() * 0.4,
          color: palette[Math.floor(Math.random() * palette.length)],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 12,
          tilt: Math.random() * Math.PI * 2,
          vTilt: 5 + Math.random() * 9,
          life: 0,
          maxLife: 2.3 + Math.random() * 1.3,
          shape: i % 4 === 0 ? 'star' : 'ribbon',
          gravity: 540,
          drag: 0.975,
        });
      }
      this.ensureLoop();
    }, 180);

    this.ensureLoop();
  }

  private ensureLoop(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private drawStar(ctx: CanvasRenderingContext2D, r: number): void {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const outer = (i * 2 * Math.PI) / 5 - Math.PI / 2;
      const inner = outer + Math.PI / 5;
      if (i === 0) ctx.moveTo(Math.cos(outer) * r, Math.sin(outer) * r);
      else ctx.lineTo(Math.cos(outer) * r, Math.sin(outer) * r);
      ctx.lineTo(Math.cos(inner) * r * 0.45, Math.sin(inner) * r * 0.45);
    }
    ctx.closePath();
    ctx.fill();
  }

  private tick = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastTs) / 1000);
    this.lastTs = now;

    const ctx = this.ctx;
    if (!ctx || !this.canvas) {
      this.rafId = null;
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    // Update & render shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * 6.5) + dt * 160;
      sw.alpha -= dt * 1.45;
      if (sw.alpha <= 0.01) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.alpha);
      ctx.lineWidth = sw.lineWidth * sw.alpha;
      ctx.shadowColor = sw.color;
      ctx.shadowBlur = 24;
      ctx.stroke();
      ctx.restore();
    }

    // Update & render particles
    const dragFactor = Math.pow(0.96, dt * 60);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife || p.y > h + 60) {
        this.particles.splice(i, 1);
        continue;
      }

      p.vx *= dragFactor;
      p.vy = p.vy * dragFactor + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;
      p.tilt += p.vTilt * dt;

      const fade = p.life > p.maxLife * 0.65
        ? Math.max(0, 1 - (p.life - p.maxLife * 0.65) / (p.maxLife * 0.35))
        : 1;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.globalAlpha = fade;
      ctx.fillStyle = p.color;

      if (p.shape === 'star') {
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        this.drawStar(ctx, p.size * 0.85);
      } else if (p.shape === 'spark') {
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.36, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 3D fluttering confetti ribbon
        const scaleY = Math.cos(p.tilt);
        ctx.scale(1, Math.max(0.18, Math.abs(scaleY)));
        ctx.fillRect(-p.size, -p.size * p.aspect, p.size * 2, p.size * p.aspect * 2);
      }
      ctx.restore();
    }

    if (this.particles.length > 0 || this.shockwaves.length > 0) {
      this.rafId = requestAnimationFrame(this.tick);
    } else {
      ctx.clearRect(0, 0, w, h);
      this.rafId = null;
    }
  };

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.particles = [];
    this.shockwaves = [];
  }
}
