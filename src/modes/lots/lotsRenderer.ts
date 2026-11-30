import { TWO_PI, type ComputedSlice } from '../../../shared/probability';

export interface LotsSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
}

export type LotsPhase = 'idle' | 'shaking' | 'ejecting' | 'revealed';

export interface LotsRenderParams {
  ctx: CanvasRenderingContext2D;
  size: number;
  slices: ComputedSlice[];
  phase: LotsPhase;
  phaseProgress: number; // 0..1 within current phase
  seed: number;
  winnerStickIndex: number;
  winnerLabel: string;
  winnerColor: string;
  winnerProbability: number;
  fortuneSeal: string;
  timeSec: number;
  sparks: LotsSpark[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function renderFortuneTube(params: LotsRenderParams): void {
  const {
    ctx,
    size,
    slices,
    phase,
    phaseProgress,
    seed,
    winnerStickIndex,
    winnerLabel,
    winnerColor,
    winnerProbability,
    fortuneSeal,
    timeSec,
    sparks,
  } = params;

  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const baseCy = size * 0.63; // Cylinder vertical center
  const tubeW = size * 0.31;
  const tubeH = size * 0.42;
  const mouthRx = tubeW * 0.5;
  const mouthRy = tubeW * 0.145;

  const isShaking = phase === 'shaking';
  const isEjecting = phase === 'ejecting';
  const isRevealed = phase === 'revealed';
  const accentHex = isEjecting || isRevealed ? winnerColor : '#f59e0b';
  const { r: ar, g: ag, b: ab } = hexToRgb(accentHex);

  // Compute cylinder shake kinematics (smooth crescendo + natural recoil)
  let tubeOffsetX = 0;
  let tubeOffsetY = Math.sin(timeSec * 2.1) * (size * 0.006); // Gentle idle hover
  let tubeTilt = Math.sin(timeSec * 1.4) * 0.014;
  let shakeEnergy = 0;

  if (isShaking) {
    // Envelope ramps up quickly, peaks around 0.72, then dips smoothly right before ejection
    const rampIn = Math.min(1, phaseProgress / 0.16);
    const rampOut = phaseProgress > 0.86 ? Math.max(0, (1 - phaseProgress) / 0.14) : 1;
    shakeEnergy = rampIn * rampOut * (0.65 + 0.35 * Math.sin(phaseProgress * Math.PI));

    const freq = 18 + phaseProgress * 10;
    const wave = phaseProgress * freq;
    tubeTilt = Math.sin(wave) * 0.24 * shakeEnergy + Math.cos(wave * 0.5) * 0.05 * shakeEnergy;
    tubeOffsetX = Math.sin(wave) * size * 0.042 * shakeEnergy;
    tubeOffsetY = -Math.abs(Math.cos(wave)) * size * 0.038 * shakeEnergy - size * 0.015 * shakeEnergy;
  } else if (isEjecting && phaseProgress < 0.28) {
    // Crisp recoil settle when the winning stick launches out
    const recoilT = phaseProgress / 0.28;
    const recoil = Math.sin(recoilT * Math.PI) * (1 - recoilT);
    tubeOffsetY = recoil * size * 0.025;
    tubeTilt = Math.sin(recoilT * Math.PI * 2) * 0.03 * (1 - recoilT);
  }

  // =========================================================================
  // 1. ROTATING ARCANE STAR-BAGUA HALO (背景星轨灵阵)
  // =========================================================================
  ctx.save();
  const haloCy = size * 0.53;
  const haloR = size * 0.42;

  // Ambient cosmic radial glow
  const glowStrength = isRevealed ? 0.42 : isEjecting ? 0.38 : isShaking ? 0.32 : 0.18;
  const bgGlow = ctx.createRadialGradient(cx, haloCy, haloR * 0.12, cx, haloCy, haloR * 1.15);
  bgGlow.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, ${glowStrength})`);
  bgGlow.addColorStop(0.55, `rgba(251, 191, 36, ${glowStrength * 0.35})`);
  bgGlow.addColorStop(1, 'rgba(6, 7, 20, 0)');
  ctx.fillStyle = bgGlow;
  ctx.beginPath();
  ctx.arc(cx, haloCy, haloR * 1.15, 0, TWO_PI);
  ctx.fill();

  // Outer rotating mystic star-compass ring
  ctx.translate(cx, haloCy);
  const ringRot = timeSec * (isShaking ? 1.85 : isEjecting ? 1.2 : 0.22);
  ctx.rotate(ringRot);

  ctx.strokeStyle = `rgba(253, 224, 71, ${isShaking || isEjecting ? 0.42 : 0.2})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, haloR * 0.88, 0, TWO_PI);
  ctx.stroke();

  // Dashed inner orbit
  ctx.save();
  ctx.setLineDash([6, 10]);
  ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${isShaking || isRevealed ? 0.55 : 0.25})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, haloR * 0.78, 0, TWO_PI);
  ctx.stroke();
  ctx.restore();

  // 8 Bagua / Compass Star Spokes
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TWO_PI;
    const r1 = haloR * 0.8;
    const r2 = haloR * 0.94;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Small golden diamond star on outer ring
    const sx = Math.cos(a + Math.PI / 8) * haloR * 0.88;
    const sy = Math.sin(a + Math.PI / 8) * haloR * 0.88;
    ctx.fillStyle = i % 2 === 0 ? '#fde047' : accentHex;
    ctx.globalAlpha = isShaking || isRevealed ? 0.85 : 0.4;
    ctx.beginPath();
    ctx.arc(sx, sy, 2.4, 0, TWO_PI);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Counter-rotating energy arcs during shake/eject
  if (isShaking || isEjecting || isRevealed) {
    ctx.rotate(-ringRot * 2.4);
    for (let k = 0; k < 3; k++) {
      const a0 = (k * TWO_PI) / 3;
      ctx.beginPath();
      ctx.arc(0, 0, haloR * 0.96, a0, a0 + 0.75);
      ctx.strokeStyle = k === 0 ? '#fde047' : accentHex;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.shadowColor = k === 0 ? '#fbbf24' : accentHex;
      ctx.shadowBlur = 16;
      ctx.stroke();
    }
  }
  ctx.restore();

  // =========================================================================
  // 2. GROUND SHADOW BENEATH FORTUNE TUBE
  // =========================================================================
  ctx.save();
  const shadowY = baseCy + tubeH * 0.56;
  const shadowScale = 1 - Math.max(0, -tubeOffsetY) / (size * 0.25);
  const shadowGrad = ctx.createRadialGradient(
    cx + tubeOffsetX * 0.6,
    shadowY,
    tubeW * 0.1,
    cx + tubeOffsetX * 0.6,
    shadowY,
    tubeW * 0.78 * shadowScale,
  );
  shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  shadowGrad.addColorStop(0.6, 'rgba(0, 0, 0, 0.28)');
  shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(
    cx + tubeOffsetX * 0.6,
    shadowY,
    tubeW * 0.78 * shadowScale,
    mouthRy * 1.45 * shadowScale,
    0,
    0,
    TWO_PI,
  );
  ctx.fill();
  ctx.restore();

  // =========================================================================
  // 3. LIGHT BEAM SHOOTING FROM MOUTH DURING EJECTION / REVEAL
  // =========================================================================
  if (isEjecting || isRevealed) {
    ctx.save();
    const beamAlpha = isEjecting
      ? Math.sin(Math.min(1, phaseProgress * 1.35) * Math.PI * 0.5) * 0.52
      : 0.28 + 0.12 * Math.sin(timeSec * 4.5);
    const mouthTopY = baseCy - tubeH * 0.48 + tubeOffsetY;
    const beamGrad = ctx.createLinearGradient(cx, mouthTopY, cx, size * 0.04);
    beamGrad.addColorStop(0, `rgba(253, 224, 71, ${beamAlpha})`);
    beamGrad.addColorStop(0.45, `rgba(${ar}, ${ag}, ${ab}, ${beamAlpha * 0.55})`);
    beamGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(cx - mouthRx * 0.78, mouthTopY);
    ctx.lineTo(cx - mouthRx * 1.75, size * 0.02);
    ctx.lineTo(cx + mouthRx * 1.75, size * 0.02);
    ctx.lineTo(cx + mouthRx * 0.78, mouthTopY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // =========================================================================
  // 4. FORTUNE TUBE TRANSFORM GROUP (Back Rim -> Sticks -> Front Cylinder)
  // =========================================================================
  ctx.save();
  ctx.translate(cx + tubeOffsetX, baseCy + tubeOffsetY);
  ctx.rotate(tubeTilt);

  const topY = -tubeH * 0.48;
  const botY = tubeH * 0.48;

  // 4A. Back Interior Rim & Dark Cavity
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, topY, mouthRx, mouthRy, 0, 0, TWO_PI);
  ctx.fillStyle = '#14080a';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#d97706';
  ctx.stroke();

  // Inner shadow depth gradient
  const cavityGrad = ctx.createRadialGradient(0, topY + mouthRy * 0.2, 4, 0, topY, mouthRx);
  cavityGrad.addColorStop(0, '#070306');
  cavityGrad.addColorStop(0.75, '#1e0b0d');
  cavityGrad.addColorStop(1, '#451a12');
  ctx.fillStyle = cavityGrad;
  ctx.beginPath();
  ctx.ellipse(0, topY, mouthRx * 0.92, mouthRy * 0.85, 0, 0, TWO_PI);
  ctx.fill();
  ctx.restore();

  // 4B. Bundle of 17 Carved Bamboo Fortune Sticks inside the tube
  const stickCount = 17;
  const rng = mulberry32(seed || 20261130);
  const stickW = Math.max(8, size * 0.022);
  const stickLen = tubeH * 0.78;

  interface StickDef {
    idx: number;
    baseX: number;
    baseAngle: number;
    heightExtra: number;
    phaseOffset: number;
    tipAccent: string;
  }

  const sticks: StickDef[] = [];
  for (let i = 0; i < stickCount; i++) {
    const norm = (i / (stickCount - 1)) * 2 - 1; // -1 .. +1
    const baseX = norm * mouthRx * 0.74 + (rng() - 0.5) * 4;
    const baseAngle = norm * 0.24 + (rng() - 0.5) * 0.07;
    const heightExtra = (rng() - 0.5) * size * 0.032 - Math.abs(norm) * size * 0.015;
    const phaseOffset = rng() * TWO_PI;
    const tipAccent =
      slices.length > 0 ? slices[i % slices.length].option.color : '#ef4444';
    sticks.push({ idx: i, baseX, baseAngle, heightExtra, phaseOffset, tipAccent });
  }

  // Draw non-winning sticks (and winning stick during idle/shaking)
  for (const st of sticks) {
    const isWinStick = st.idx === winnerStickIndex;
    // During eject/revealed, the winning stick detaches and is rendered in world space above the tube!
    if (isWinStick && (isEjecting || isRevealed)) {
      continue;
    }

    let lift = 0;
    let dynAngle = st.baseAngle;
    let dx = 0;

    if (isShaking) {
      const bounceWave = Math.sin(timeSec * 24 + st.phaseOffset);
      const secondary = Math.cos(timeSec * 33 + st.phaseOffset * 1.7);
      // Winning stick subtly starts nudging higher near the end of the shake!
      const winNudge =
        isWinStick && phaseProgress > 0.55
          ? ((phaseProgress - 0.55) / 0.45) * size * 0.065
          : 0;
      lift = Math.max(0, bounceWave) * size * 0.075 * shakeEnergy + winNudge;
      dynAngle += secondary * 0.14 * shakeEnergy;
      dx = Math.sin(timeSec * 21 + st.phaseOffset) * 5 * shakeEnergy;
    }

    ctx.save();
    ctx.translate(st.baseX + dx, topY + mouthRy * 0.15 - lift);
    ctx.rotate(dynAngle);

    const len = stickLen + st.heightExtra;
    const x0 = -stickW / 2;
    const y0 = -len * 0.62;

    // Carved bamboo wood body gradient
    const woodGrad = ctx.createLinearGradient(x0, 0, x0 + stickW, 0);
    woodGrad.addColorStop(0, '#b47b3c');
    woodGrad.addColorStop(0.32, '#f5d69b');
    woodGrad.addColorStop(0.65, '#e2b268');
    woodGrad.addColorStop(1, '#8c5823');

    drawRoundedRect(ctx, x0, y0, stickW, len, stickW * 0.42);
    ctx.fillStyle = woodGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(70, 36, 12, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Traditional crimson painted top tip + gold collar band
    ctx.save();
    drawRoundedRect(ctx, x0, y0, stickW, len, stickW * 0.42);
    ctx.clip();

    const tipH = len * 0.15;
    const tipGrad = ctx.createLinearGradient(x0, y0, x0 + stickW, y0);
    tipGrad.addColorStop(0, '#991b1b');
    tipGrad.addColorStop(0.45, '#ef4444');
    tipGrad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = tipGrad;
    ctx.fillRect(x0, y0, stickW, tipH);

    // Thin gold ring beneath crimson tip
    ctx.fillStyle = '#fde047';
    ctx.fillRect(x0, y0 + tipH, stickW, 2.2);

    // Subtle colored option dot below collar
    ctx.fillStyle = st.tipAccent;
    ctx.beginPath();
    ctx.arc(0, y0 + tipH + 9, stickW * 0.2, 0, TWO_PI);
    ctx.fill();

    // Subtle vertical calligraphy ticks on bamboo body
    ctx.fillStyle = 'rgba(82, 42, 14, 0.42)';
    ctx.fillRect(-1, y0 + tipH + 17, 2, 7);
    ctx.fillRect(-1.5, y0 + tipH + 27, 3, 5);
    ctx.fillRect(-1, y0 + tipH + 35, 2, 8);
    ctx.restore();

    ctx.restore();
  }

  // 4C. 3D Sculpted Crimson-Lacquer Cylinder Body (Front wall covering stick bases)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-mouthRx, topY);
  ctx.lineTo(-mouthRx * 0.93, botY);
  ctx.ellipse(0, botY, mouthRx * 0.93, mouthRy * 0.95, 0, Math.PI, 0, true);
  ctx.lineTo(mouthRx, topY);
  ctx.ellipse(0, topY, mouthRx, mouthRy, 0, 0, Math.PI, false);
  ctx.closePath();

  // Cylindrical 3D lacquer shading
  const bodyGrad = ctx.createLinearGradient(-mouthRx, 0, mouthRx, 0);
  bodyGrad.addColorStop(0, '#2e0810');
  bodyGrad.addColorStop(0.16, '#7f1d28');
  bodyGrad.addColorStop(0.36, '#b91c34');
  bodyGrad.addColorStop(0.52, '#9f1239');
  bodyGrad.addColorStop(0.76, '#5f111f');
  bodyGrad.addColorStop(1, '#22060c');
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Clip decorative bands & plaque inside the cylinder body
  ctx.save();
  ctx.clip();

  // Glossy vertical lacquer specular highlight
  const specGrad = ctx.createLinearGradient(-mouthRx * 0.48, 0, -mouthRx * 0.14, 0);
  specGrad.addColorStop(0, 'rgba(255, 230, 210, 0)');
  specGrad.addColorStop(0.5, 'rgba(255, 235, 220, 0.22)');
  specGrad.addColorStop(1, 'rgba(255, 230, 210, 0)');
  ctx.fillStyle = specGrad;
  ctx.fillRect(-mouthRx, topY, mouthRx * 2, tubeH * 1.15);

  // Subtle horizontal brushed-gold upper & lower hoop bands (鎏金箍环)
  const drawGoldBand = (bandY: number, bandH: number) => {
    const gBand = ctx.createLinearGradient(-mouthRx, 0, mouthRx, 0);
    gBand.addColorStop(0, '#78350f');
    gBand.addColorStop(0.22, '#f59e0b');
    gBand.addColorStop(0.42, '#fef08a');
    gBand.addColorStop(0.68, '#b45309');
    gBand.addColorStop(1, '#451a03');

    ctx.beginPath();
    ctx.ellipse(0, bandY, mouthRx * 1.02, mouthRy * 0.96, 0, 0, Math.PI, false);
    ctx.lineTo(-mouthRx * 1.02, bandY + bandH);
    ctx.ellipse(0, bandY + bandH, mouthRx * 1.02, mouthRy * 0.96, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fillStyle = gBand;
    ctx.fill();

    // Fine bright bevel edge
    ctx.beginPath();
    ctx.ellipse(0, bandY, mouthRx * 1.02, mouthRy * 0.96, 0, 0.08, Math.PI - 0.08, false);
    ctx.strokeStyle = 'rgba(255, 251, 235, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  };

  drawGoldBand(topY + tubeH * 0.08, tubeH * 0.055);
  drawGoldBand(botY - tubeH * 0.14, tubeH * 0.06);

  // Center Engraved Obsidian & Gold Medallion Plaque (「灵签」铭牌)
  const plaqueW = tubeW * 0.36;
  const plaqueH = tubeH * 0.44;
  const plaqueX = -plaqueW / 2;
  const plaqueY = -plaqueH * 0.42;

  drawRoundedRect(ctx, plaqueX, plaqueY, plaqueW, plaqueH, 10);
  const plaqueGrad = ctx.createLinearGradient(0, plaqueY, 0, plaqueY + plaqueH);
  plaqueGrad.addColorStop(0, '#171024');
  plaqueGrad.addColorStop(0.5, '#0b0816');
  plaqueGrad.addColorStop(1, '#1d1329');
  ctx.fillStyle = plaqueGrad;
  ctx.fill();

  ctx.strokeStyle = isShaking ? '#fef08a' : '#d97706';
  ctx.lineWidth = 2.2;
  if (isShaking || isEjecting) {
    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 14;
  }
  ctx.stroke();

  // Inner thin gold frame inside plaque
  ctx.shadowBlur = 0;
  drawRoundedRect(ctx, plaqueX + 4, plaqueY + 4, plaqueW - 8, plaqueH - 8, 6);
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Vertical gilded calligraphy: 灵 签
  const charFont = Math.round(plaqueW * 0.5);
  ctx.font = `900 ${charFont}px "Kaiti", "STKaiti", "Songti SC", "PingFang SC", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textGrad = ctx.createLinearGradient(0, plaqueY, 0, plaqueY + plaqueH);
  textGrad.addColorStop(0, '#fef9c3');
  textGrad.addColorStop(0.5, '#fbbf24');
  textGrad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = textGrad;
  ctx.shadowColor = 'rgba(251, 191, 36, 0.55)';
  ctx.shadowBlur = isShaking ? 12 : 5;
  ctx.fillText('灵', 0, plaqueY + plaqueH * 0.32);
  ctx.fillText('签', 0, plaqueY + plaqueH * 0.69);

  ctx.restore(); // End cylinder clip

  // Outer silhouette bevel stroke + front gold rim lip
  ctx.beginPath();
  ctx.ellipse(0, topY, mouthRx, mouthRy, 0, 0, Math.PI, false);
  const rimGrad = ctx.createLinearGradient(-mouthRx, 0, mouthRx, 0);
  rimGrad.addColorStop(0, '#92400e');
  rimGrad.addColorStop(0.3, '#fef08a');
  rimGrad.addColorStop(0.65, '#f59e0b');
  rimGrad.addColorStop(1, '#78350f');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = Math.max(4, size * 0.011);
  ctx.stroke();

  ctx.restore(); // End cylinder body
  ctx.restore(); // End tube transform group

  // =========================================================================
  // 5. FLYING SPARKS & GOLDEN INCENSE EMBERS
  // =========================================================================
  if (sparks.length > 0) {
    ctx.save();
    for (const sp of sparks) {
      const alpha = Math.max(0, 1 - sp.life / sp.maxLife);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * alpha, 0, TWO_PI);
      ctx.fillStyle = sp.color;
      ctx.globalAlpha = alpha;
      ctx.shadowColor = sp.color;
      ctx.shadowBlur = 10;
      ctx.fill();
    }
    ctx.restore();
  }

  // =========================================================================
  // 6. EJECTING & LEVITATING WINNING FORTUNE STICK (飞签升空 & 御制签牌揭晓)
  // =========================================================================
  if (isEjecting || isRevealed) {
    const ejectT = isRevealed ? 1 : phaseProgress;
    const riseEase = easeOutBack(Math.min(1, ejectT / 0.78));
    const unfurlEase = easeOutCubic(Math.max(0, (ejectT - 0.32) / 0.68));

    const startY = baseCy - tubeH * 0.56;
    const endY = size * 0.255 + Math.sin(timeSec * 3.2) * (isRevealed ? 4 : 0);
    const slipY = startY + (endY - startY) * riseEase;

    // Smoothly morph from narrow bamboo stick into wide illuminated fortune talisman card!
    const slipW = stickW * 1.4 + (size * 0.52 - stickW * 1.4) * unfurlEase;
    const slipH = size * 0.22 + (size * 0.26 - size * 0.22) * unfurlEase;
    const spinTilt = isEjecting ? (1 - easeOutCubic(ejectT)) * 0.32 * Math.sin(ejectT * Math.PI * 2) : 0;

    ctx.save();
    ctx.translate(cx, slipY);
    ctx.rotate(spinTilt);

    // Radiant star-burst halo behind levitating winning slip
    const slipAuraR = Math.max(slipW, slipH) * 0.85;
    const slipAura = ctx.createRadialGradient(0, 0, 10, 0, 0, slipAuraR);
    slipAura.addColorStop(0, `rgba(253, 224, 71, ${0.42 * unfurlEase})`);
    slipAura.addColorStop(0.45, `rgba(${ar}, ${ag}, ${ab}, ${0.35 * unfurlEase})`);
    slipAura.addColorStop(1, 'rgba(6, 7, 20, 0)');
    ctx.fillStyle = slipAura;
    ctx.beginPath();
    ctx.arc(0, 0, slipAuraR, 0, TWO_PI);
    ctx.fill();

    // Rising golden comet tail during launch
    if (isEjecting && ejectT < 0.75) {
      const tailAlpha = (1 - ejectT / 0.75) * 0.75;
      const tailGrad = ctx.createLinearGradient(0, slipH * 0.4, 0, slipH * 1.9);
      tailGrad.addColorStop(0, `rgba(253, 224, 71, ${tailAlpha})`);
      tailGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = tailGrad;
      ctx.fillRect(-stickW * 0.9, slipH * 0.3, stickW * 1.8, slipH * 1.6);
    }

    // Main Fortune Slip body (Warm carved bamboo-ivory parchment with gold border)
    const x0 = -slipW / 2;
    const y0 = -slipH / 2;
    ctx.shadowColor = winnerColor;
    ctx.shadowBlur = 24 + 10 * Math.sin(timeSec * 6);

    drawRoundedRect(ctx, x0, y0, slipW, slipH, 16);
    const cardGrad = ctx.createLinearGradient(x0, y0, x0 + slipW, y0 + slipH);
    cardGrad.addColorStop(0, '#fffbeb');
    cardGrad.addColorStop(0.5, '#fef3c7');
    cardGrad.addColorStop(1, '#fde68a');
    ctx.fillStyle = cardGrad;
    ctx.fill();

    ctx.lineWidth = 3;
    ctx.strokeStyle = '#d97706';
    ctx.stroke();

    // Inner ornamental double border
    ctx.shadowBlur = 0;
    if (unfurlEase > 0.25) {
      ctx.globalAlpha = Math.min(1, (unfurlEase - 0.25) / 0.55);

      drawRoundedRect(ctx, x0 + 6, y0 + 6, slipW - 12, slipH - 12, 11);
      ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, 0.55)`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Top crimson fortune seal pill (「上上灵签」)
      const sealW = Math.min(slipW * 0.48, 108);
      const sealH = 24;
      drawRoundedRect(ctx, -sealW / 2, y0 + 13, sealW, sealH, 999);
      ctx.fillStyle = '#b91c1c';
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.font = '800 11px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#fef9c3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fortuneSeal || '天选灵签', 0, y0 + 13 + sealH / 2 + 0.5);

      // Winning Option Label (auto-scaled to fit cleanly inside slip)
      const maxLabelW = slipW - 34;
      let labelFont = Math.round(Math.min(26, size * 0.052));
      ctx.font = `900 ${labelFont}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
      while (labelFont > 14 && ctx.measureText(winnerLabel).width > maxLabelW) {
        labelFont -= 1;
        ctx.font = `900 ${labelFont}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
      }
      let shown = winnerLabel;
      while (shown.length > 1 && ctx.measureText(`${shown}…`).width > maxLabelW) {
        shown = shown.slice(0, -1);
      }
      if (shown !== winnerLabel) shown = `${shown}…`;

      ctx.fillStyle = '#1e1024';
      ctx.fillText(shown, 0, 7);

      // Probability & accent dot footer
      const pctStr = `中签概率 ${(winnerProbability * 100).toFixed(1)}%`;
      ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = '#78350f';
      ctx.fillText(pctStr, 0, slipH / 2 - 19);

      // Left & right accent jewel studs
      ctx.fillStyle = winnerColor;
      ctx.beginPath();
      ctx.arc(x0 + 16, 0, 3.5, 0, TWO_PI);
      ctx.arc(x0 + slipW - 16, 0, 3.5, 0, TWO_PI);
      ctx.fill();
    }

    ctx.restore();
  }
}
