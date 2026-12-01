import { TWO_PI, type ComputedSlice } from '../../../shared/probability';

export interface RimSpark {
  angle: number;
  radiusOffset: number;
  vAngle: number;
  vRadius: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface WheelRenderParams {
  ctx: CanvasRenderingContext2D;
  size: number;
  slices: ComputedSlice[];
  rotation: number;
  angularSpeed: number; // rad/s
  flapperAngle: number; // radians deflection
  activeSliceId: string | null;
  winnerSliceId: string | null;
  isSpinning: boolean;
  isCelebrating: boolean;
  spinProgress: number; // 0..1
  timeSec: number;
  sparks: RimSpark[];
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

function mixHex(hex: string, target: number, amount: number): string {
  const { r, g, b } = hexToRgb(hex);
  const nr = Math.round(r + (target - r) * amount);
  const ng = Math.round(g + (target - g) * amount);
  const nb = Math.round(b + (target - b) * amount);
  return `rgb(${nr}, ${ng}, ${nb})`;
}

function truncateLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export function renderLuxuryWheel(params: WheelRenderParams): void {
  const {
    ctx,
    size,
    slices,
    rotation,
    angularSpeed,
    flapperAngle,
    activeSliceId,
    winnerSliceId,
    isSpinning,
    isCelebrating,
    spinProgress,
    timeSec,
    sparks,
  } = params;

  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2 + size * 0.015; // slight offset so top pointer has generous breathing room
  const outerBezelRadius = size * 0.445;
  const wheelRadius = size * 0.392;
  const hubRadius = size * 0.095;

  const activeSlice = slices.find((s) => s.option.id === activeSliceId) ?? slices[0] ?? null;
  const accentColor = activeSlice?.option.color ?? '#f59e0b';
  const speedNorm = Math.min(1, Math.abs(angularSpeed) / 16);

  // =========================================================================
  // 1. AMBIENT COSMIC AURA & SPEED ENERGY HALO
  // =========================================================================
  ctx.save();
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * (isCelebrating ? 8 : isSpinning ? 5 : 1.8));
  const auraRadius = outerBezelRadius * (1.16 + speedNorm * 0.07 + (isCelebrating ? 0.06 * pulse : 0));
  const auraGrad = ctx.createRadialGradient(cx, cy, wheelRadius * 0.65, cx, cy, auraRadius);
  const { r: ar, g: ag, b: ab } = hexToRgb(accentColor);
  const auraStrength = isCelebrating ? 0.46 : isSpinning ? 0.34 : 0.2;
  auraGrad.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, ${auraStrength})`);
  auraGrad.addColorStop(0.55, `rgba(${ar}, ${ag}, ${ab}, ${auraStrength * 0.35})`);
  auraGrad.addColorStop(1, 'rgba(6, 7, 20, 0)');
  ctx.fillStyle = auraGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, auraRadius, 0, TWO_PI);
  ctx.fill();

  // Dynamic rotating energy arcs around the bezel during high-speed spin or celebration
  if (speedNorm > 0.08 || isCelebrating) {
    const arcAlpha = isCelebrating ? 0.72 : Math.min(0.85, speedNorm * 0.95);
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const startA = timeSec * (3.2 + speedNorm * 6) + (k * TWO_PI) / 3;
      const sweep = 0.55 + speedNorm * 0.65;
      ctx.beginPath();
      ctx.arc(cx, cy, outerBezelRadius + size * 0.022, startA, startA + sweep);
      ctx.strokeStyle = k === 0 ? '#fde047' : accentColor;
      ctx.globalAlpha = arcAlpha * (k === 0 ? 0.85 : 0.65);
      ctx.lineWidth = 2.5 + speedNorm * 2.5;
      ctx.shadowColor = k === 0 ? '#fbbf24' : accentColor;
      ctx.shadowBlur = 16;
      ctx.stroke();
    }
  }
  ctx.restore();

  // =========================================================================
  // 2. RIM SPARKS (Flying tangential particles during fast rotation)
  // =========================================================================
  if (sparks.length > 0) {
    ctx.save();
    for (const sp of sparks) {
      const alpha = Math.max(0, 1 - sp.life / sp.maxLife);
      const dist = outerBezelRadius + sp.radiusOffset;
      const sx = cx + Math.cos(sp.angle) * dist;
      const sy = cy + Math.sin(sp.angle) * dist;
      ctx.beginPath();
      ctx.arc(sx, sy, sp.size * alpha, 0, TWO_PI);
      ctx.fillStyle = sp.color;
      ctx.globalAlpha = alpha;
      ctx.shadowColor = sp.color;
      ctx.shadowBlur = 10;
      ctx.fill();
    }
    ctx.restore();
  }

  // =========================================================================
  // 3. SCULPTED LUXURY METALLIC BEZEL
  // =========================================================================
  ctx.save();
  // Deep drop shadow beneath the whole wheel
  ctx.beginPath();
  ctx.arc(cx, cy, outerBezelRadius, 0, TWO_PI);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = size * 0.06;
  ctx.shadowOffsetY = size * 0.018;
  ctx.fillStyle = '#0f1224';
  ctx.fill();
  ctx.restore();

  // Outer gold-obsidian metallic bevel ring
  ctx.save();
  const bezelGrad = ctx.createLinearGradient(
    cx - outerBezelRadius,
    cy - outerBezelRadius,
    cx + outerBezelRadius,
    cy + outerBezelRadius,
  );
  bezelGrad.addColorStop(0, '#fde68a');
  bezelGrad.addColorStop(0.22, '#b45309');
  bezelGrad.addColorStop(0.48, '#fef3c7');
  bezelGrad.addColorStop(0.75, '#78350f');
  bezelGrad.addColorStop(1, '#fbbf24');

  ctx.beginPath();
  ctx.arc(cx, cy, outerBezelRadius, 0, TWO_PI);
  ctx.fillStyle = bezelGrad;
  ctx.fill();

  // Dark recessed marquee track inside the bezel
  const trackOuter = outerBezelRadius * 0.968;
  const trackInner = wheelRadius * 1.028;
  const trackGrad = ctx.createRadialGradient(cx, cy, trackInner, cx, cy, trackOuter);
  trackGrad.addColorStop(0, '#090b18');
  trackGrad.addColorStop(0.5, '#151934');
  trackGrad.addColorStop(1, '#070812');

  ctx.beginPath();
  ctx.arc(cx, cy, trackOuter, 0, TWO_PI);
  ctx.fillStyle = trackGrad;
  ctx.fill();

  // Inner gold lip framing the slices
  ctx.beginPath();
  ctx.arc(cx, cy, trackInner, 0, TWO_PI);
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
  ctx.lineWidth = Math.max(2, size * 0.005);
  ctx.stroke();
  ctx.restore();

  // =========================================================================
  // 4. 24 ANIMATED MARQUEE BULBS (跑马灯灯珠)
  // =========================================================================
  const bulbCount = 24;
  const bulbRingR = (trackOuter + trackInner) / 2;
  const bulbR = Math.max(3.2, size * 0.0095);

  ctx.save();
  for (let i = 0; i < bulbCount; i++) {
    const a = (i / bulbCount) * TWO_PI - Math.PI / 2;
    const bx = cx + Math.cos(a) * bulbRingR;
    const by = cy + Math.sin(a) * bulbRingR;

    let lit = false;
    let bulbColor = '#fde047';

    if (isCelebrating) {
      // Rainbow-gold rapid celebration chase
      const wave = Math.floor(timeSec * 14) + i;
      lit = wave % 2 === 0;
      const celebratePalette = ['#fde047', accentColor, '#ffffff', '#38bdf8'];
      bulbColor = celebratePalette[wave % celebratePalette.length];
    } else if (isSpinning) {
      if (spinProgress > 0.72) {
        // Suspense heartbeat strobe on the final crawl
        const beat = Math.floor(timeSec * 9) % 2;
        lit = i % 2 === beat;
        bulbColor = i % 2 === 0 ? '#fde047' : accentColor;
      } else {
        // Fast directional comet chase
        const head = Math.floor(timeSec * 22) % bulbCount;
        const dist = (i - head + bulbCount) % bulbCount;
        lit = dist < 4 || dist % 6 === 0;
        bulbColor = dist < 4 ? '#ffffff' : '#fbbf24';
      }
    } else {
      // Smooth idle breathing chase
      const step = Math.floor(timeSec * 3.5);
      lit = (i + step) % 3 === 0;
      bulbColor = i % 2 === 0 ? '#fde68a' : '#f472b6';
    }

    // Bulb socket
    ctx.beginPath();
    ctx.arc(bx, by, bulbR * 1.25, 0, TWO_PI);
    ctx.fillStyle = '#070812';
    ctx.fill();

    // Bulb core
    ctx.beginPath();
    ctx.arc(bx, by, bulbR, 0, TWO_PI);
    if (lit) {
      ctx.fillStyle = bulbColor;
      ctx.shadowColor = bulbColor;
      ctx.shadowBlur = bulbR * 3.4;
      ctx.fill();
      // White hot filament center
      ctx.beginPath();
      ctx.arc(bx, by, bulbR * 0.45, 0, TWO_PI);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else {
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255, 240, 200, 0.22)';
      ctx.fill();
    }
  }
  ctx.restore();

  // =========================================================================
  // 5. ROTATING WHEEL DISC (Slices, Gradients, Labels, Pegs)
  // =========================================================================
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);

  if (slices.length === 0) {
    // Empty placeholder disc
    ctx.beginPath();
    ctx.arc(0, 0, wheelRadius, 0, TWO_PI);
    ctx.fillStyle = '#181c36';
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 ${Math.round(size * 0.036)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('请先添加至少一个抽签选项', 0, 0);
  } else {
    // Draw each slice starting at -PI/2 (12 o'clock)
    for (let i = 0; i < slices.length; i++) {
      const slice = slices[i];
      const startA = slice.startRad - Math.PI / 2;
      const endA = slice.endRad - Math.PI / 2;
      const isActive = slice.option.id === activeSliceId;
      const isWinner = slice.option.id === winnerSliceId && isCelebrating;

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, wheelRadius, startA, endA);
      ctx.closePath();

      // Luminous multi-stop radial gradient per slice
      const grad = ctx.createRadialGradient(0, 0, hubRadius * 0.7, 0, 0, wheelRadius);
      const innerTint = mixHex(slice.option.color, 18, 0.38);
      const midTint = slice.option.color;
      const outerTint = mixHex(slice.option.color, 255, isWinner ? 0.34 : isActive ? 0.18 : 0.1);
      grad.addColorStop(0, innerTint);
      grad.addColorStop(0.55, midTint);
      grad.addColorStop(1, outerTint);

      ctx.fillStyle = grad;
      ctx.fill();

      // Winning celebration shimmer overlay
      if (isWinner) {
        const shimmerAlpha = 0.2 + 0.24 * Math.sin(timeSec * 12);
        ctx.fillStyle = `rgba(255, 250, 220, ${shimmerAlpha})`;
        ctx.fill();
      } else if (isActive && isSpinning && spinProgress > 0.55) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fill();
      }

      // Metallic slice divider stroke
      ctx.strokeStyle = isWinner
        ? '#fef08a'
        : 'rgba(255, 255, 255, 0.38)';
      ctx.lineWidth = isWinner ? 3.5 : 1.5;
      ctx.stroke();

      // Draw label radially inside the slice if the arc is wide enough
      if (slice.spanRad > 0.075) {
        const midA = (startA + endA) / 2;
        ctx.save();
        ctx.rotate(midA);

        // Adapt font size dynamically to slice arc span & wheel size
        const arcPxAtText = slice.spanRad * (wheelRadius * 0.64);
        const idealFont = Math.min(
          size * 0.036,
          Math.max(size * 0.019, arcPxAtText * 0.34),
        );
        const fontSize = Math.round(idealFont);

        const textOuterR = wheelRadius * 0.87;
        const textInnerR = hubRadius * 1.48;
        const maxTextWidth = Math.max(24, textOuterR - textInnerR);

        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.font = `800 ${fontSize}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;

        const displayLabel = truncateLabel(ctx, slice.option.label, maxTextWidth);

        // Subtle crisp dark outline + glow for maximum legibility
        ctx.shadowColor = 'rgba(5, 7, 20, 0.78)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 1.5;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(displayLabel, textOuterR, slice.spanRad > 0.28 ? -fontSize * 0.18 : 0);

        // Probability subtitle when slice is spacious enough
        if (slice.spanRad > 0.28) {
          const pctText = `${(slice.probability * 100).toFixed(
            slice.probability * 100 >= 10 ? 1 : 2,
          )}%`;
          ctx.font = `600 ${Math.max(10, Math.round(fontSize * 0.62))}px ui-monospace, SFMono-Regular, monospace`;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
          ctx.fillText(pctText, textOuterR, fontSize * 0.62);
        }

        ctx.restore();
      }
    }

    // Subtle inner decorative ring near the hub
    ctx.beginPath();
    ctx.arc(0, 0, hubRadius * 1.24, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Metallic 3D boundary pegs (铆钉柱)
    const pegRadius = Math.max(3, size * 0.0085);
    const pegOrbit = wheelRadius - pegRadius * 1.55;
    for (let i = 0; i < slices.length; i++) {
      const pegAngle = slices[i].startRad - Math.PI / 2;
      const px = Math.cos(pegAngle) * pegOrbit;
      const py = Math.sin(pegAngle) * pegOrbit;

      ctx.beginPath();
      ctx.arc(px, py, pegRadius * 1.25, 0, TWO_PI);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fill();

      const pegGrad = ctx.createRadialGradient(
        px - pegRadius * 0.35,
        py - pegRadius * 0.35,
        pegRadius * 0.1,
        px,
        py,
        pegRadius,
      );
      pegGrad.addColorStop(0, '#ffffff');
      pegGrad.addColorStop(0.45, '#fde68a');
      pegGrad.addColorStop(1, '#92400e');

      ctx.beginPath();
      ctx.arc(px, py, pegRadius, 0, TWO_PI);
      ctx.fillStyle = pegGrad;
      ctx.fill();
    }
  }

  ctx.restore();

  // =========================================================================
  // 6. NON-ROTATING GLASS SPECULAR OVERLAY & SPEED STREAKS
  // =========================================================================
  ctx.save();
  // Clip to wheel disc
  ctx.beginPath();
  ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
  ctx.clip();

  // Soft glossy top-left light sheen
  const sheenGrad = ctx.createLinearGradient(
    cx - wheelRadius,
    cy - wheelRadius,
    cx + wheelRadius * 0.4,
    cy + wheelRadius * 0.5,
  );
  sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  sheenGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.05)');
  sheenGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
  sheenGrad.addColorStop(1, 'rgba(5, 7, 20, 0.26)');
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(cx - wheelRadius, cy - wheelRadius, wheelRadius * 2, wheelRadius * 2);

  // Subtle velocity motion arcs inside rim when spinning fast
  if (speedNorm > 0.2) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    for (let m = 0; m < 6; m++) {
      const a0 = timeSec * 12 + m * (TWO_PI / 6);
      const r = wheelRadius * (0.52 + (m % 3) * 0.16);
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a0 + 0.35 + speedNorm * 0.45);
      ctx.globalAlpha = speedNorm * 0.45;
      ctx.stroke();
    }
  }
  ctx.restore();

  // Inner depth shadow along wheel perimeter
  ctx.save();
  const innerShadow = ctx.createRadialGradient(
    cx,
    cy,
    wheelRadius * 0.86,
    cx,
    cy,
    wheelRadius,
  );
  innerShadow.addColorStop(0, 'rgba(0, 0, 0, 0)');
  innerShadow.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  ctx.beginPath();
  ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
  ctx.fillStyle = innerShadow;
  ctx.fill();
  ctx.restore();

  // =========================================================================
  // 7. CENTRAL STARLIGHT HUB BASE (Behind interactive HTML Spin Orb)
  // =========================================================================
  ctx.save();
  // Outer hub metallic collar
  const hubCollarR = hubRadius * 1.15;
  const collarGrad = ctx.createLinearGradient(
    cx - hubCollarR,
    cy - hubCollarR,
    cx + hubCollarR,
    cy + hubCollarR,
  );
  collarGrad.addColorStop(0, '#fef3c7');
  collarGrad.addColorStop(0.5, '#d97706');
  collarGrad.addColorStop(1, '#fde047');

  ctx.beginPath();
  ctx.arc(cx, cy, hubCollarR, 0, TWO_PI);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = collarGrad;
  ctx.fill();

  // Counter-rotating luminous ring inside collar
  ctx.beginPath();
  ctx.arc(
    cx,
    cy,
    hubRadius * 1.04,
    -timeSec * (isSpinning ? 5 : 1.2),
    -timeSec * (isSpinning ? 5 : 1.2) + Math.PI * 1.35,
  );
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.7;
  ctx.stroke();
  ctx.restore();

  // =========================================================================
  // 8. PHYSICS-SIMULATED JEWEL FLAPPER / POINTER AT 12 O'CLOCK
  // =========================================================================
  ctx.save();
  const pivotX = cx;
  const pivotY = cy - outerBezelRadius + size * 0.008;
  const pointerLen = size * 0.115;
  const pointerHalfW = size * 0.031;
  const tangentAngle = Math.asin(Math.min(0.95, pointerHalfW / pointerLen));

  ctx.translate(pivotX, pivotY);
  ctx.rotate(flapperAngle);

  // Drop shadow for floating 3D depth
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 5;

  // Perfectly symmetric sculpted arrowhead pointer body (exact circle tangents)
  const ptrGrad = ctx.createLinearGradient(0, -pointerHalfW, 0, pointerLen);
  ptrGrad.addColorStop(0, '#fef08a');
  ptrGrad.addColorStop(0.45, '#f59e0b');
  ptrGrad.addColorStop(1, '#b45309');

  ctx.beginPath();
  ctx.moveTo(0, pointerLen);
  ctx.arc(0, 0, pointerHalfW, Math.PI - tangentAngle, TWO_PI + tangentAngle, false);
  ctx.closePath();
  ctx.fillStyle = ptrGrad;
  ctx.fill();

  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fef9c3';
  ctx.stroke();

  // Symmetric inner small pointer / faceted ridge centered cleanly along x = 0
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  const innerHalfW = pointerHalfW * 0.42;
  const innerTopY = pointerHalfW * 0.42;
  const innerTipY = pointerLen * 0.85;

  // Left half of symmetric inner spear
  ctx.beginPath();
  ctx.moveTo(0, innerTipY);
  ctx.lineTo(-innerHalfW, innerTopY);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.fill();

  // Right half of symmetric inner spear
  ctx.beginPath();
  ctx.moveTo(0, innerTipY);
  ctx.lineTo(innerHalfW, innerTopY);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fill();

  // Glowing jewel pivot cap
  const jewelR = pointerHalfW * 0.48;
  const jewelGrad = ctx.createRadialGradient(
    -jewelR * 0.3,
    -jewelR * 0.3,
    jewelR * 0.1,
    0,
    0,
    jewelR,
  );
  jewelGrad.addColorStop(0, '#ffffff');
  jewelGrad.addColorStop(0.45, isCelebrating ? '#fde047' : accentColor);
  jewelGrad.addColorStop(1, '#1e1b4b');

  ctx.beginPath();
  ctx.arc(0, 0, jewelR, 0, TWO_PI);
  ctx.fillStyle = jewelGrad;
  ctx.shadowColor = isCelebrating ? '#fde047' : accentColor;
  ctx.shadowBlur = 12;
  ctx.fill();

  ctx.restore();
}
