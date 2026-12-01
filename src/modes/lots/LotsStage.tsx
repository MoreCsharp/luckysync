import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Lock, Smartphone, Vibrate } from 'lucide-react';
import { computeSlices, type ComputedSlice } from '../../../shared/probability';
import type { ActiveDraw, DrawOption, ProbabilityMode } from '../../../shared/types';
import { soundEngine } from '../../engine/audio';
import { CelebrationFX } from '../../engine/confetti';
import {
  renderFortuneTube,
  type LotsPhase,
  type LotsSpark,
} from './lotsRenderer';

interface LotsStageProps {
  title: string;
  options: DrawOption[];
  probabilityMode: ProbabilityMode;
  activeDraw: ActiveDraw | null;
  clockOffsetMs: number;
  canOperate: boolean;
  onTriggerDraw: () => void;
  onDrawComplete: (draw: ActiveDraw) => void;
  holdFrozenSlices: boolean;
  compact?: boolean;
  enableSpaceShortcut?: boolean;
  onCelebrate?: (originX: number, originY: number, color: string) => void;
}

interface DeviceMotionEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function LotsStage({
  title,
  options,
  probabilityMode,
  activeDraw,
  clockOffsetMs,
  canOperate,
  onTriggerDraw,
  onDrawComplete,
  holdFrozenSlices,
  compact = false,
  enableSpaceShortcut,
  onCelebrate,
}: LotsStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<CelebrationFX | null>(null);
  const onCelebrateRef = useRef(onCelebrate);
  onCelebrateRef.current = onCelebrate;

  const [canvasSize, setCanvasSize] = useState(compact ? 290 : 500);
  const [phase, setPhase] = useState<LotsPhase>('idle');
  const [motionSupported, setMotionSupported] = useState(false);
  const [shakeSensorOn, setShakeSensorOn] = useState(false);

  const liveSlices = useMemo(
    () => computeSlices(options, probabilityMode),
    [options, probabilityMode],
  );

  const frozenSlicesRef = useRef<ComputedSlice[]>(liveSlices);
  const activeDrawRef = useRef<ActiveDraw | null>(null);
  const clockOffsetRef = useRef<number>(clockOffsetMs);
  const phaseRef = useRef<LotsPhase>('idle');
  const completedDrawIdRef = useRef<string | null>(null);
  const ejectedDrawIdRef = useRef<string | null>(null);
  const lastRattleMsRef = useRef<number>(0);
  const sparksRef = useRef<LotsSpark[]>([]);

  clockOffsetRef.current = clockOffsetMs;

  const shouldBindSpace = enableSpaceShortcut ?? !compact;

  useEffect(() => {
    if (phase === 'idle' && !holdFrozenSlices) {
      frozenSlicesRef.current = liveSlices;
    }
  }, [liveSlices, phase, holdFrozenSlices]);

  // Detect mobile accelerometer support for "摇一摇"
  useEffect(() => {
    if (typeof window !== 'undefined' && 'DeviceMotionEvent' in window) {
      setMotionSupported(true);
    }
  }, []);

  // Attach standalone fullscreen CelebrationFX canvas only when parent didn't pass shared onCelebrate
  useEffect(() => {
    if (onCelebrate) return;
    const fx = new CelebrationFX();
    fxRef.current = fx;
    fx.attach(fxCanvasRef.current);
    const onResize = () => fx.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      fx.destroy();
      fxRef.current = null;
    };
  }, [onCelebrate]);

  // Responsive canvas sizing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const minSize = compact ? 200 : 290;
    const maxSize = compact ? 330 : 540;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const target = Math.max(minSize, Math.min(maxSize, Math.floor(rect.width)));
      setCanvasSize(target);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [compact]);

  // Track incoming lots draw
  useEffect(() => {
    const lotsDraw =
      activeDraw && activeDraw.mode === 'lots' && activeDraw.lots ? activeDraw : null;
    activeDrawRef.current = lotsDraw;

    if (!lotsDraw) {
      phaseRef.current = 'idle';
      setPhase('idle');
      return;
    }

    const syncedNow = Date.now() + clockOffsetRef.current;
    const elapsed = syncedNow - lotsDraw.startedAt;

    if (elapsed < lotsDraw.durationMs) {
      frozenSlicesRef.current = liveSlices;
      const shakeMs = lotsDraw.lots?.shakeDurationMs ?? 2500;
      const nextPhase: LotsPhase = elapsed < shakeMs ? 'shaking' : 'ejecting';
      phaseRef.current = nextPhase;
      setPhase(nextPhase);
    } else {
      // Joined late after reveal finished
      completedDrawIdRef.current = lotsDraw.drawId;
      ejectedDrawIdRef.current = lotsDraw.drawId;
      phaseRef.current = 'revealed';
      setPhase('revealed');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDraw?.drawId]);

  const isBusy = phase === 'shaking' || phase === 'ejecting';

  const handleTrigger = useCallback(() => {
    if (!canOperate || isBusy || liveSlices.length === 0) return;
    soundEngine.unlock();
    onTriggerDraw();
  }, [canOperate, isBusy, liveSlices.length, onTriggerDraw]);

  // Spacebar quick-shake shortcut
  useEffect(() => {
    if (!shouldBindSpace) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!canOperate || isBusy || liveSlices.length === 0) return;
      e.preventDefault();
      handleTrigger();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [shouldBindSpace, canOperate, isBusy, liveSlices.length, handleTrigger]);

  // Phone Shake-to-Draw ("手机摇一摇") listener
  useEffect(() => {
    if (!shakeSensorOn) return;
    let lastShakeTrigger = 0;

    const onMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity ?? e.acceleration;
      if (!acc) return;
      const mag = Math.hypot(acc.x ?? 0, acc.y ?? 0, acc.z ?? 0);
      if (mag > 21.5) {
        const now = Date.now();
        if (now - lastShakeTrigger > 1800) {
          lastShakeTrigger = now;
          handleTrigger();
        }
      }
    };

    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [shakeSensorOn, handleTrigger]);

  const toggleShakeSensor = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (shakeSensorOn) {
      setShakeSensorOn(false);
      return;
    }
    soundEngine.unlock();
    const dme = window.DeviceMotionEvent as unknown as
      | DeviceMotionEventWithPermission
      | undefined;
    if (dme && typeof dme.requestPermission === 'function') {
      try {
        const perm = await dme.requestPermission();
        if (perm !== 'granted') return;
      } catch {
        return;
      }
    }
    setShakeSensorOn(true);
  };

  // Main 60-120fps Canvas animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const frame = (nowPerf: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowPerf - lastTs) / 1000));
      lastTs = nowPerf;
      const timeSec = nowPerf / 1000;

      const draw = activeDrawRef.current;
      let curPhase: LotsPhase = 'idle';
      let phaseProgress = 0;

      if (draw && draw.lots) {
        const syncedNow = Date.now() + clockOffsetRef.current;
        const elapsed = syncedNow - draw.startedAt;
        const shakeMs = draw.lots.shakeDurationMs;
        const ejectMs = draw.lots.ejectDurationMs;

        if (elapsed < shakeMs) {
          curPhase = 'shaking';
          phaseProgress = Math.max(0, Math.min(1, elapsed / shakeMs));

          // Rhythmic bamboo clack SFX during shake phase
          const rattleInterval = 115 - phaseProgress * 35;
          if (nowPerf - lastRattleMsRef.current > rattleInterval) {
            lastRattleMsRef.current = nowPerf;
            soundEngine.playBambooRattle(0.45 + phaseProgress * 0.55);
          }

          // Emit golden kinetic sparks from cylinder mouth
          if (Math.random() < 0.65) {
            sparksRef.current.push({
              x: canvasSize * 0.5 + (Math.random() - 0.5) * canvasSize * 0.24,
              y: canvasSize * 0.43 + (Math.random() - 0.5) * 18,
              vx: (Math.random() - 0.5) * 110,
              vy: -(75 + Math.random() * 145),
              size: 2 + Math.random() * 2.8,
              life: 0,
              maxLife: 0.45 + Math.random() * 0.45,
              color: Math.random() > 0.35 ? '#fde047' : '#fb7185',
            });
          }
        } else if (elapsed < shakeMs + ejectMs) {
          curPhase = 'ejecting';
          phaseProgress = Math.max(0, Math.min(1, (elapsed - shakeMs) / ejectMs));

          if (ejectedDrawIdRef.current !== draw.drawId) {
            ejectedDrawIdRef.current = draw.drawId;
            soundEngine.playStickEject();

            for (let k = 0; k < 28; k++) {
              sparksRef.current.push({
                x: canvasSize * 0.5 + (Math.random() - 0.5) * canvasSize * 0.16,
                y: canvasSize * 0.42,
                vx: (Math.random() - 0.5) * 210,
                vy: -(110 + Math.random() * 240),
                size: 2.5 + Math.random() * 3.5,
                life: 0,
                maxLife: 0.65 + Math.random() * 0.55,
                color: k % 2 === 0 ? '#fde047' : draw.winnerColor,
              });
            }
          }
        } else {
          curPhase = 'revealed';
          phaseProgress = 1;

          if (completedDrawIdRef.current !== draw.drawId) {
            completedDrawIdRef.current = draw.drawId;
            soundEngine.playWin();

            const canvasEl = canvasRef.current;
            if (canvasEl) {
              const rect = canvasEl.getBoundingClientRect();
              const ox = rect.left + rect.width * 0.5;
              const oy = rect.top + rect.height * 0.26;
              if (onCelebrateRef.current) {
                onCelebrateRef.current(ox, oy, draw.winnerColor);
              } else if (fxRef.current) {
                fxRef.current.burst(ox, oy, draw.winnerColor);
              }
            }

            onDrawComplete(draw);
          }
        }
      } else {
        // Gentle rising incense / stardust embers when idle
        if (Math.random() < 0.16) {
          sparksRef.current.push({
            x: canvasSize * 0.5 + (Math.random() - 0.5) * canvasSize * 0.5,
            y: canvasSize * 0.85,
            vx: (Math.random() - 0.5) * 18,
            vy: -(24 + Math.random() * 36),
            size: 1.5 + Math.random() * 1.8,
            life: 0,
            maxLife: 1.8 + Math.random() * 1.2,
            color: Math.random() > 0.4 ? '#fde68a' : '#f472b6',
          });
        }
      }

      if (curPhase !== phaseRef.current) {
        phaseRef.current = curPhase;
        setPhase(curPhase);
      }

      // Update sparks
      for (let i = sparksRef.current.length - 1; i >= 0; i--) {
        const sp = sparksRef.current[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sparksRef.current.splice(i, 1);
          continue;
        }
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= Math.pow(0.95, dt * 60);
      }

      // Render high-DPI fortune tube
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pixelSize = Math.floor(canvasSize * dpr);
        if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
          canvas.width = pixelSize;
          canvas.height = pixelSize;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderFortuneTube({
            ctx,
            size: canvasSize,
            slices: frozenSlicesRef.current,
            phase: curPhase,
            phaseProgress,
            seed: draw?.lots?.seed ?? 20261130,
            winnerStickIndex: draw?.lots?.stickIndex ?? 8,
            winnerLabel: draw?.winnerLabel ?? '',
            winnerColor: draw?.winnerColor ?? '#f59e0b',
            winnerProbability: draw?.winnerProbability ?? 0,
            fortuneSeal: draw?.lots?.fortuneSeal ?? '天选灵签',
            timeSec,
            sparks: sparksRef.current,
          });
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [canvasSize, onDrawComplete]);

  const statusText = useMemo(() => {
    if (liveSlices.length === 0) return '请先添加签项';
    if (phase === 'shaking') return compact ? '灵签摇动中...' : '灵签剧烈摇动，天机汇聚中...';
    if (phase === 'ejecting') return compact ? '灵签升空！' : '金光破筒，灵签升空！';
    if (phase === 'revealed' && activeDraw?.mode === 'lots') {
      return `${activeDraw.lots?.fortuneSeal ?? '天选灵签'} · ${activeDraw.winnerLabel}`;
    }
    return compact
      ? `${liveSlices.length} 支灵签 · 点击摇签`
      : `签筒已装入 ${liveSlices.length} 支灵签 · 点击签筒摇签`;
  }, [liveSlices.length, phase, activeDraw, compact]);

  return (
    <div className="relative flex flex-col items-center justify-center w-full select-none">
      {/* Standalone celebration overlay when parent didn't pass shared onCelebrate */}
      {!onCelebrate && (
        <canvas
          ref={fxCanvasRef}
          className="pointer-events-none fixed inset-0 z-50"
        />
      )}

      {/* Title & Status Pill */}
      <div className={`${compact ? 'mb-1' : 'mb-2'} flex flex-col items-center gap-1.5 text-center`}>
        {!compact && (
          <h2 className="min-h-[1.75rem] text-xl sm:text-2xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-white to-rose-300 drop-shadow">
            {title.trim() || '未命名抽签'}
          </h2>
        )}

        <div
          className={`inline-flex items-center gap-2 rounded-full border backdrop-blur-md transition-all duration-200 ${
            compact ? 'px-3 py-1 text-xs' : 'px-4 py-1.5 text-xs sm:text-sm'
          } font-semibold ${
            phase === 'revealed'
              ? 'border-amber-300/70 bg-amber-500/20 text-amber-100 shadow-[0_0_24px_rgba(251,191,36,0.45)] scale-105'
              : isBusy
                ? 'border-rose-400/50 bg-rose-500/15 text-amber-100 shadow-[0_0_20px_rgba(244,63,94,0.3)]'
                : 'border-white/10 bg-slate-900/70 text-slate-300'
          }`}
        >
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${isBusy ? 'animate-ping' : ''}`}
            style={{
              backgroundColor:
                phase === 'revealed' && activeDraw?.mode === 'lots'
                  ? activeDraw.winnerColor
                  : '#f59e0b',
              boxShadow: '0 0 10px #fbbf24',
            }}
          />
          <span className={`${compact ? 'max-w-[180px]' : 'max-w-[260px]'} truncate`}>
            {statusText}
          </span>
        </div>
      </div>

      {/* Main High-DPI Fortune Tube Canvas */}
      <div
        ref={containerRef}
        className={`relative flex items-center justify-center w-full ${
          compact ? 'max-w-[330px]' : 'max-w-[540px]'
        }`}
      >
        <div
          onClick={(e) => {
            e.stopPropagation();
            handleTrigger();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleTrigger();
          }}
          style={{ width: canvasSize, height: canvasSize }}
          className={`relative flex items-center justify-center transition-transform duration-200 ${
            canOperate && !isBusy && liveSlices.length > 0
              ? 'cursor-pointer hover:scale-[1.015] active:scale-[0.985]'
              : 'cursor-default'
          }`}
          title={
            !canOperate
              ? '当前房间仅限房主摇签'
              : isBusy
                ? '摇签进行中...'
                : '点击签筒开始摇签'
          }
        >
          <canvas
            ref={canvasRef}
            style={{ width: canvasSize, height: canvasSize }}
            className="block"
          />
        </div>
      </div>

      {/* Bottom Launch CTA + Mobile Shake-to-Draw Toggle */}
      <div className={`${compact ? 'mt-1.5' : 'mt-1'} flex flex-wrap items-center justify-center gap-2.5`}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleTrigger();
          }}
          disabled={!canOperate || isBusy || liveSlices.length === 0}
          className={`relative overflow-hidden font-bold tracking-wide transition-all duration-200 ${
            compact ? 'rounded-xl px-4 py-1.5 text-xs' : 'rounded-2xl px-8 py-3 text-base'
          } ${
            !canOperate || isBusy || liveSlices.length === 0
              ? 'bg-slate-800/70 text-slate-400 border border-white/10 cursor-not-allowed'
              : 'bg-gradient-to-r from-rose-500 via-amber-500 to-yellow-400 text-slate-950 shadow-[0_8px_28px_rgba(244,63,94,0.4)] hover:shadow-[0_12px_36px_rgba(251,191,36,0.6)] hover:-translate-y-0.5 active:translate-y-0 cursor-pointer'
          }`}
        >
          <span className="relative z-10 flex items-center gap-1.5">
            {!canOperate ? (
              <Lock className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
            ) : (
              <Sparkles
                className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} ${isBusy ? 'animate-spin' : ''}`}
              />
            )}
            {phase === 'shaking'
              ? '摇动中...'
              : phase === 'ejecting'
                ? '飞签揭晓...'
                : !canOperate
                  ? '等待房主'
                  : compact
                    ? '单独摇签'
                    : '摇动灵签'}
          </span>
        </button>

        {!compact && motionSupported && canOperate && (
          <button
            type="button"
            onClick={toggleShakeSensor}
            className={`inline-flex items-center gap-1.5 rounded-2xl border px-3.5 py-2.5 text-xs font-bold transition cursor-pointer ${
              shakeSensorOn
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.28)]'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-amber-400/40 hover:text-amber-200'
            }`}
            title="开启后晃动手机即可同步触发摇签"
          >
            {shakeSensorOn ? (
              <Vibrate className="w-4 h-4 animate-bounce text-emerald-300" />
            ) : (
              <Smartphone className="w-4 h-4" />
            )}
            {shakeSensorOn ? '摇一摇已开启' : '手机摇一摇'}
          </button>
        )}

        {shouldBindSpace && canOperate && !isBusy && liveSlices.length > 0 && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-400">
            按
            <kbd className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-300">
              Space
            </kbd>
            快速摇签
          </span>
        )}
      </div>
    </div>
  );
}
