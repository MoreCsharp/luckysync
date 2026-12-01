import type { ActiveDraw, DrawMode, DrawOption, DrawPool, ProbabilityMode } from './types';

export const TWO_PI = Math.PI * 2;
export const MAX_POOLS = 8;

/**
 * Curated vibrant jewel/neon palette for wheel slices.
 * High contrast against bright white/gold typography on dark obsidian stage.
 */
export const SLICE_PALETTE = [
  '#f43f5e', // Rose Crimson
  '#f59e0b', // Amber Gold
  '#10b981', // Emerald Jade
  '#3b82f6', // Cobalt Neon
  '#8b5cf6', // Royal Violet
  '#ec4899', // Magenta Pulse
  '#06b6d4', // Cyan Electric
  '#f97316', // Sunset Orange
  '#14b8a6', // Teal Glow
  '#6366f1', // Indigo Spark
  '#eab308', // Solar Yellow
  '#d946ef', // Fuchsia Aura
];

export interface ComputedSlice {
  option: DrawOption;
  probability: number; // 0..1
  startRad: number; // [0, 2π)
  endRad: number; // (0, 2π]
  midRad: number;
  spanRad: number;
}

export function normalizeAngle(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

export function pickSliceColor(index: number): string {
  return SLICE_PALETTE[index % SLICE_PALETTE.length];
}

export function getActiveOptions(options: DrawOption[]): DrawOption[] {
  return options.filter((o) => o.enabled && o.label.trim().length > 0);
}

/**
 * Computes exact normalized probabilities (sum = 1) and radian arcs for all enabled options.
 */
export function computeSlices(
  options: DrawOption[],
  probabilityMode: ProbabilityMode,
): ComputedSlice[] {
  const active = getActiveOptions(options);
  if (active.length === 0) return [];

  let weights: number[];
  if (probabilityMode === 'equal') {
    weights = active.map(() => 1);
  } else {
    weights = active.map((o) => (Number.isFinite(o.weight) && o.weight > 0 ? o.weight : 0.01));
  }

  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) return [];

  const slices: ComputedSlice[] = [];
  let cursor = 0;

  for (let i = 0; i < active.length; i++) {
    const prob = weights[i] / totalWeight;
    const span = prob * TWO_PI;
    const startRad = cursor;
    const endRad = i === active.length - 1 ? TWO_PI : cursor + span;
    slices.push({
      option: active[i],
      probability: prob,
      startRad,
      endRad,
      midRad: (startRad + endRad) / 2,
      spanRad: endRad - startRad,
    });
    cursor = endRad;
  }

  return slices;
}

/**
 * Cryptographically strong uniform float in [0, 1).
 * Works identically in Cloudflare Workers and modern browsers.
 */
export function secureRandomFloat(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 4294967296;
}

/**
 * Given the wheel's current clockwise rotation (radians), returns the slice currently
 * sitting directly underneath the 12 o'clock top pointer.
 */
export function getSliceAtPointer(
  slices: ComputedSlice[],
  wheelRotation: number,
): ComputedSlice | null {
  if (slices.length === 0) return null;
  const localAngle = normalizeAngle(-wheelRotation);
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    if (localAngle >= s.startRad && localAngle < s.endRad) {
      return s;
    }
  }
  return slices[slices.length - 1];
}

/**
 * Dramatic casino-style deceleration curve:
 * Quick explosive ramp-up in first 6%, then deep quintic deceleration with suspenseful crawl.
 */
export function evaluateSpinEase(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0) return 0;
  if (clamped >= 1) return 1;
  // Blend ease-out-quint (p=5) with subtle ease-out-quart for silky feel + dramatic tail
  const inv = 1 - clamped;
  const quint = 1 - inv * inv * inv * inv * inv;
  const quad = 1 - inv * inv * inv * inv;
  return quint * 0.78 + quad * 0.22;
}

export function getFortuneSeal(probability: number): string {
  if (probability <= 0.08) return '绝世神签';
  if (probability <= 0.2) return '上上灵签';
  if (probability <= 0.4) return '鸿运吉签';
  return '天选灵签';
}

/**
 * Generates an authoritative draw plan for any registered draw mode
 * (used on server DO in multiplayer mode, or locally in solo mode).
 */
export function createDrawPlan(params: {
  poolId: string;
  poolTitle: string;
  batchId?: string;
  mode: DrawMode;
  options: DrawOption[];
  probabilityMode: ProbabilityMode;
  currentRotation: number;
  triggeredById: string;
  triggeredByName: string;
  now?: number;
}): ActiveDraw | null {
  const slices = computeSlices(params.options, params.probabilityMode);
  if (slices.length === 0) return null;

  // Cryptographically strong weighted random pick
  const r = secureRandomFloat();
  let cumulative = 0;
  let winningSlice = slices[slices.length - 1];
  for (const slice of slices) {
    cumulative += slice.probability;
    if (r < cumulative) {
      winningSlice = slice;
      break;
    }
  }

  const startedAt = params.now ?? Date.now();

  if (params.mode === 'lots') {
    const shakeDurationMs = 2450 + Math.floor(secureRandomFloat() * 400);
    const ejectDurationMs = 1350;
    const durationMs = shakeDurationMs + ejectDurationMs;
    const seedBuf = new Uint32Array(1);
    crypto.getRandomValues(seedBuf);
    // Pick a visually balanced stick slot near the center-ish fan (range 4..12 of 17 sticks)
    const stickIndex = 4 + Math.floor(secureRandomFloat() * 9);

    return {
      drawId: crypto.randomUUID(),
      ...(params.batchId ? { batchId: params.batchId } : {}),
      poolId: params.poolId,
      poolTitle: params.poolTitle,
      mode: 'lots',
      winnerId: winningSlice.option.id,
      winnerLabel: winningSlice.option.label,
      winnerColor: winningSlice.option.color,
      winnerProbability: winningSlice.probability,
      triggeredById: params.triggeredById,
      triggeredByName: params.triggeredByName,
      startedAt,
      durationMs,
      lots: {
        seed: seedBuf[0],
        stickIndex,
        shakeDurationMs,
        ejectDurationMs,
        fortuneSeal: getFortuneSeal(winningSlice.probability),
      },
    };
  }

  // Default: 'wheel' mode
  // Pick a safe landing offset inside the slice [0.12, 0.88] so it never looks ambiguous on a peg
  const landingRatio = 0.12 + secureRandomFloat() * 0.76;
  const targetLocalRad = winningSlice.startRad + winningSlice.spanRad * landingRatio;
  const targetMod = normalizeAngle(-targetLocalRad);

  const startRotation = params.currentRotation;
  const currentMod = normalizeAngle(startRotation);
  const deltaMod = normalizeAngle(targetMod - currentMod);

  // 8 to 11 full high-energy rotations
  const extraTurns = 8 + Math.floor(secureRandomFloat() * 4);
  const finalRotation = startRotation + extraTurns * TWO_PI + deltaMod;

  // 6.4s - 7.4s cinematic duration for maximum suspense
  const durationMs = 6400 + Math.floor(secureRandomFloat() * 1000);

  return {
    drawId: crypto.randomUUID(),
    ...(params.batchId ? { batchId: params.batchId } : {}),
    poolId: params.poolId,
    poolTitle: params.poolTitle,
    mode: 'wheel',
    winnerId: winningSlice.option.id,
    winnerLabel: winningSlice.option.label,
    winnerColor: winningSlice.option.color,
    winnerProbability: winningSlice.probability,
    triggeredById: params.triggeredById,
    triggeredByName: params.triggeredByName,
    startedAt,
    durationMs,
    wheel: {
      startRotation,
      finalRotation,
      extraTurns,
      landingRatio,
    },
  };
}

/**
 * Convenience alias for wheel-specific callers.
 */
export function createWheelDrawPlan(params: {
  poolId: string;
  poolTitle: string;
  batchId?: string;
  options: DrawOption[];
  probabilityMode: ProbabilityMode;
  currentRotation: number;
  triggeredById: string;
  triggeredByName: string;
  now?: number;
}): ActiveDraw | null {
  return createDrawPlan({ ...params, mode: 'wheel' });
}

export interface PresetTemplate {
  id: string;
  name: string;
  emoji: string;
  title: string;
  probabilityMode: ProbabilityMode;
  items: Array<{ label: string; weight?: number }>;
}

export const PRESET_TEMPLATES: PresetTemplate[] = [
  {
    id: 'lunch',
    name: '今天吃什么',
    emoji: '🍜',
    title: '今天吃什么？',
    probabilityMode: 'equal',
    items: [
      { label: '川味火锅' },
      { label: '日式拉面' },
      { label: '烤肉烧烤' },
      { label: '轻食沙拉' },
      { label: '广式茶点' },
      { label: '麻辣香锅' },
      { label: '汉堡炸鸡' },
      { label: '泰式冬阴功' },
    ],
  },
  {
    id: 'gacha',
    name: '欧皇抽卡池',
    emoji: '✨',
    title: '欧皇概率池',
    probabilityMode: 'manual',
    items: [
      { label: 'SSR · 传说大奖', weight: 5 },
      { label: 'SR · 稀有好礼', weight: 15 },
      { label: 'R · 幸运小奖', weight: 30 },
      { label: 'N · 谢谢参与', weight: 50 },
    ],
  },
  {
    id: 'party',
    name: '聚会惩罚/整活',
    emoji: '🎉',
    title: '聚会大冒险',
    probabilityMode: 'equal',
    items: [
      { label: '真心话一题' },
      { label: '模仿表情包' },
      { label: '唱副歌十秒' },
      { label: '请大家喝奶茶' },
      { label: '免死金牌' },
      { label: '指定下一人' },
    ],
  },
  {
    id: 'duty',
    name: '随机点名',
    emoji: '🎯',
    title: '天选之人',
    probabilityMode: 'equal',
    items: [
      { label: '1 号选手' },
      { label: '2 号选手' },
      { label: '3 号选手' },
      { label: '4 号选手' },
      { label: '5 号选手' },
      { label: '6 号选手' },
    ],
  },
];

export function createOptionsFromPreset(preset: PresetTemplate): DrawOption[] {
  return preset.items.map((item, idx) => ({
    id: `opt_${idx + 1}_${crypto.randomUUID().slice(0, 6)}`,
    label: item.label,
    weight: item.weight ?? 10,
    color: pickSliceColor(idx),
    enabled: true,
  }));
}

export function createDefaultOptions(): DrawOption[] {
  const preset = PRESET_TEMPLATES[0];
  return preset.items.map((item, idx) => ({
    id: `opt_${idx + 1}`,
    label: item.label,
    weight: item.weight ?? 10,
    color: pickSliceColor(idx),
    enabled: true,
  }));
}

export function createDrawPool(params?: {
  id?: string;
  mode?: DrawMode;
  title?: string;
  presetId?: string;
  presetIndex?: number;
}): DrawPool {
  const mode: DrawMode = params?.mode === 'lots' ? 'lots' : 'wheel';
  let preset: PresetTemplate | undefined;
  if (params?.presetId) {
    preset = PRESET_TEMPLATES.find((p) => p.id === params.presetId);
  }
  if (!preset) {
    const idx =
      typeof params?.presetIndex === 'number'
        ? ((params.presetIndex % PRESET_TEMPLATES.length) + PRESET_TEMPLATES.length) %
          PRESET_TEMPLATES.length
        : mode === 'lots'
          ? 2
          : 0;
    preset = PRESET_TEMPLATES[idx];
  }

  return {
    id: params?.id || `pool_${crypto.randomUUID().slice(0, 8)}`,
    title: params?.title?.trim() || preset.title,
    mode,
    probabilityMode: preset.probabilityMode,
    removeAfterDraw: false,
    options: createOptionsFromPreset(preset),
    currentRotation: 0,
    activeDraw: null,
  };
}
