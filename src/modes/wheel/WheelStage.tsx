import { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Lock, Zap } from 'lucide-react';
import {
  computeSlices,
  evaluateSpinEase,
  getSliceAtPointer,
  normalizeAngle,
  type ComputedSlice,
} from '../../../shared/probability';
import type { ActiveDraw, DrawOption, ProbabilityMode } from '../../../shared/types';
import { soundEngine } from '../../engine/audio';
import { CelebrationFX } from '../../engine/confetti';
import { renderLuxuryWheel, type RimSpark } from './wheelRenderer';

interface WheelStageProps {
  title: string;
  options: DrawOption[];
  probabilityMode: ProbabilityMode;
  currentRotation: number;
  activeDraw: ActiveDraw | null;
  clockOffsetMs: number;
  canOperate: boolean;
  onTriggerDraw: () => void;
  onSpinComplete: (draw: ActiveDraw) => void;
  holdFrozenSlices: boolean;
  compact?: boolean;
  enableSpaceShortcut?: boolean;
  onCelebrate?: (originX: number, originY: number, color: string) => void;
}

export function WheelStage({
  title,
  options,
  probabilityMode,
  currentRotation,
  activeDraw,
  clockOffsetMs,
  canOperate,
  onTriggerDraw,
  onSpinComplete,
  holdFrozenSlices,
  compact = false,
  enableSpaceShortcut,
  onCelebrate,
}: WheelStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wheelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<CelebrationFX | null>(null);
  const onCelebrateRef = useRef(onCelebrate);
  onCelebrateRef.current = onCelebrate;

  const [canvasSize, setCanvasSize] = useState(compact ? 290 : 500);
  const [isSpinning, setIsSpinning] = useState(false);
  const [isCelebrating, setIsCelebrating] = useState(false);
  const [liveSlice, setLiveSlice] = useState<ComputedSlice | null>(null);

  const liveSlices = useMemo(
    () => computeSlices(options, probabilityMode),
    [options, probabilityMode],
  );

  // Freeze slices snapshot while spinning or displaying result modal so "removeAfterDraw" never jumps the wheel
  const frozenSlicesRef = useRef<ComputedSlice[]>(liveSlices);
  const activeDrawRef = useRef<ActiveDraw | null>(activeDraw);
  const clockOffsetRef = useRef<number>(clockOffsetMs);
  const completedDrawIdRef = useRef<string | null>(null);
  const launchedDrawIdRef = useRef<string | null>(null);
  const celebrateUntilRef = useRef<number>(0);

  // Physics state refs for butter-smooth 60-120fps loop without React re-renders
  const rotationRef = useRef<number>(currentRotation);
  const prevRotationRef = useRef<number>(currentRotation);
  const flapperAngleRef = useRef<number>(0);
  const flapperVelRef = useRef<number>(0);
  const lastPointerSliceIdRef = useRef<string | null>(null);
  const sparksRef = useRef<RimSpark[]>([]);

  clockOffsetRef.current = clockOffsetMs;

  const shouldBindSpace = enableSpaceShortcut ?? !compact;

  // Update frozen slices when NOT spinning and NOT holding result modal
  useEffect(() => {
    if (!isSpinning && !holdFrozenSlices) {
      frozenSlicesRef.current = liveSlices;
    }
  }, [liveSlices, isSpinning, holdFrozenSlices]);

  // React to incoming activeDraw (from local spin or synced server broadcast)
  useEffect(() => {
    const wheelDraw =
      activeDraw && activeDraw.mode === 'wheel' && activeDraw.wheel ? activeDraw : null;
    activeDrawRef.current = wheelDraw;
    if (!wheelDraw || !wheelDraw.wheel) {
      setIsSpinning(false);
      return;
    }

    const nowSynced = Date.now() + clockOffsetRef.current;
    const elapsed = nowSynced - wheelDraw.startedAt;

    if (elapsed < wheelDraw.durationMs) {
      // Snapshot current live slices for the entire duration of this draw
      frozenSlicesRef.current = liveSlices;
      setIsSpinning(true);
      setIsCelebrating(false);
      if (launchedDrawIdRef.current !== wheelDraw.drawId) {
        launchedDrawIdRef.current = wheelDraw.drawId;
        soundEngine.playLaunch();
      }
    } else {
      // Joined late after the spin already finished
      rotationRef.current = wheelDraw.wheel.finalRotation;
      prevRotationRef.current = wheelDraw.wheel.finalRotation;
      completedDrawIdRef.current = wheelDraw.drawId;
      setIsSpinning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDraw?.drawId]);

  // Sync resting rotation when idle
  useEffect(() => {
    if (!isSpinning && !activeDraw) {
      rotationRef.current = currentRotation;
      prevRotationRef.current = currentRotation;
    }
  }, [currentRotation, isSpinning, activeDraw]);

  // Attach standalone fullscreen CelebrationFX canvas only when parent didn't supply shared onCelebrate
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

  // Responsive wheel size via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const minSize = compact ? 200 : 290;
    const maxSize = compact ? 330 : 560;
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

  // Spacebar quick-spin shortcut (when not typing in an input)
  useEffect(() => {
    if (!shouldBindSpace) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!canOperate || isSpinning || liveSlices.length === 0) return;
      e.preventDefault();
      soundEngine.unlock();
      onTriggerDraw();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [shouldBindSpace, canOperate, isSpinning, liveSlices.length, onTriggerDraw]);

  // Main 60-120fps Canvas animation & physics loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const frame = (nowPerf: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowPerf - lastTs) / 1000));
      lastTs = nowPerf;
      const timeSec = nowPerf / 1000;

      const slices = frozenSlicesRef.current;
      const draw = activeDrawRef.current;
      let spinningNow = false;
      let spinProgress = 0;
      let angularSpeed = 0;

      if (draw && draw.wheel) {
        const syncedNow = Date.now() + clockOffsetRef.current;
        const elapsed = syncedNow - draw.startedAt;

        if (elapsed < draw.durationMs) {
          spinningNow = true;
          spinProgress = Math.max(0, Math.min(1, elapsed / draw.durationMs));
          const eased = evaluateSpinEase(spinProgress);
          const nextRot =
            draw.wheel.startRotation +
            (draw.wheel.finalRotation - draw.wheel.startRotation) * eased;
          angularSpeed = (nextRot - prevRotationRef.current) / dt;
          prevRotationRef.current = rotationRef.current;
          rotationRef.current = nextRot;
        } else {
          // Spin just completed!
          rotationRef.current = draw.wheel.finalRotation;
          prevRotationRef.current = draw.wheel.finalRotation;
          spinProgress = 1;
          angularSpeed = 0;

          if (completedDrawIdRef.current !== draw.drawId) {
            completedDrawIdRef.current = draw.drawId;
            setIsSpinning(false);
            setIsCelebrating(true);
            celebrateUntilRef.current = nowPerf + 4200;

            soundEngine.playWin();

            // Fire fullscreen confetti & shockwave from exact center of the wheel!
            const canvasEl = wheelCanvasRef.current;
            if (canvasEl) {
              const rect = canvasEl.getBoundingClientRect();
              const ox = rect.left + rect.width / 2;
              const oy = rect.top + rect.height / 2;
              if (onCelebrateRef.current) {
                onCelebrateRef.current(ox, oy, draw.winnerColor);
              } else if (fxRef.current) {
                fxRef.current.burst(ox, oy, draw.winnerColor);
              }
            }

            onSpinComplete(draw);
          }
        }
      }

      // Check celebration timeout
      const celebratingNow = nowPerf < celebrateUntilRef.current;
      if (!celebratingNow) {
        setIsCelebrating((prev) => (prev ? false : prev));
      }

      // Determine slice currently under 12 o'clock pointer
      const currentSlice = getSliceAtPointer(slices, rotationRef.current);
      const currentSliceId = currentSlice?.option.id ?? null;

      // Detect peg crossing -> trigger physical pointer kick + crisp audio tick!
      if (
        spinningNow &&
        currentSliceId &&
        lastPointerSliceIdRef.current &&
        currentSliceId !== lastPointerSliceIdRef.current
      ) {
        const speedNorm = Math.min(1, Math.abs(angularSpeed) / 15);
        // Kick pointer counter-clockwise as peg sweeps clockwise underneath
        const kick = -(0.22 + speedNorm * 0.42);
        flapperAngleRef.current = Math.min(flapperAngleRef.current, kick);
        flapperVelRef.current = -3.5 - speedNorm * 6;
        soundEngine.playTick(speedNorm);
      }

      if (currentSliceId !== lastPointerSliceIdRef.current) {
        lastPointerSliceIdRef.current = currentSliceId;
        setLiveSlice(currentSlice);
      }

      // Spring-damper physics for top flapper pointer
      const stiffness = 240;
      const damping = 16;
      const accel = -stiffness * flapperAngleRef.current - damping * flapperVelRef.current;
      flapperVelRef.current += accel * dt;
      flapperAngleRef.current += flapperVelRef.current * dt;
      if (Math.abs(flapperAngleRef.current) < 0.0005 && Math.abs(flapperVelRef.current) < 0.005) {
        flapperAngleRef.current = 0;
        flapperVelRef.current = 0;
      }

      // Emit glowing rim sparks during high-speed rotation
      const speedNorm = Math.min(1, Math.abs(angularSpeed) / 14);
      if (spinningNow && speedNorm > 0.16 && Math.random() < speedNorm * 0.9) {
        const angle = normalizeAngle(Math.random() * Math.PI * 2);
        sparksRef.current.push({
          angle,
          radiusOffset: 2 + Math.random() * 8,
          vAngle: 1.6 + speedNorm * 3.8,
          vRadius: 28 + Math.random() * 55,
          life: 0,
          maxLife: 0.35 + Math.random() * 0.35,
          color: Math.random() > 0.4 ? '#fde047' : currentSlice?.option.color ?? '#fbbf24',
          size: 2 + Math.random() * 2.8,
        });
      }

      // Update sparks
      for (let i = sparksRef.current.length - 1; i >= 0; i--) {
        const sp = sparksRef.current[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sparksRef.current.splice(i, 1);
          continue;
        }
        sp.angle += sp.vAngle * dt;
        sp.radiusOffset += sp.vRadius * dt;
      }

      // Render high-DPI Canvas wheel
      const canvas = wheelCanvasRef.current;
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
          renderLuxuryWheel({
            ctx,
            size: canvasSize,
            slices,
            rotation: rotationRef.current,
            angularSpeed,
            flapperAngle: flapperAngleRef.current,
            activeSliceId: currentSliceId,
            winnerSliceId: draw?.winnerId ?? null,
            isSpinning: spinningNow,
            isCelebrating: celebratingNow,
            spinProgress,
            timeSec,
            sparks: sparksRef.current,
          });
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [canvasSize, onSpinComplete]);

  const handleSpinClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canOperate || isSpinning || liveSlices.length === 0) return;
    soundEngine.unlock();
    onTriggerDraw();
  };

  const orbSize = Math.max(44, Math.round(canvasSize * 0.185));

  return (
    <div className="relative flex flex-col items-center justify-center w-full select-none">
      {/* Standalone celebration overlay when parent didn't pass shared onCelebrate */}
      {!onCelebrate && (
        <canvas
          ref={fxCanvasRef}
          className="pointer-events-none fixed inset-0 z-50"
        />
      )}

      {/* Title & Live Pointer Indicator Pill */}
      <div className={`${compact ? 'mb-1.5' : 'mb-3'} flex flex-col items-center gap-1.5 text-center`}>
        {!compact && (
          <h2 className="min-h-[1.75rem] text-xl sm:text-2xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-white to-amber-300 drop-shadow">
            {title.trim() || '未命名抽签'}
          </h2>
        )}

        <div
          className={`inline-flex items-center gap-2 rounded-full border backdrop-blur-md transition-all duration-200 ${
            compact ? 'px-3 py-1 text-xs' : 'px-4 py-1.5 text-sm'
          } font-semibold ${
            isCelebrating
              ? 'border-amber-300/70 bg-amber-500/20 text-amber-100 shadow-[0_0_24px_rgba(251,191,36,0.45)] scale-105'
              : isSpinning
                ? 'border-white/25 bg-white/10 text-white shadow-[0_0_20px_rgba(255,255,255,0.12)]'
                : 'border-white/10 bg-slate-900/70 text-slate-300'
          }`}
        >
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full shadow-sm transition-colors duration-100"
            style={{
              backgroundColor: liveSlice?.option.color ?? '#f59e0b',
              boxShadow: `0 0 10px ${liveSlice?.option.color ?? '#f59e0b'}`,
            }}
          />
          <span className={`${compact ? 'max-w-[140px]' : 'max-w-[200px]'} truncate`}>
            {liveSlice ? liveSlice.option.label : '等待添加签项'}
          </span>
          {liveSlice && (
            <span className="rounded-full bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-200/90">
              {(liveSlice.probability * 100).toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      {/* Main High-DPI Canvas Wheel Container */}
      <div
        ref={containerRef}
        className={`relative flex items-center justify-center w-full ${
          compact ? 'max-w-[330px]' : 'max-w-[560px]'
        }`}
      >
        <div
          className="relative flex items-center justify-center"
          style={{ width: canvasSize, height: canvasSize }}
        >
          <canvas
            ref={wheelCanvasRef}
            style={{ width: canvasSize, height: canvasSize }}
            className="block"
          />

          {/* Interactive Center SPIN Orb Button */}
          <button
            type="button"
            onClick={handleSpinClick}
            disabled={!canOperate || isSpinning || liveSlices.length === 0}
            style={{
              width: orbSize,
              height: orbSize,
              top: `calc(50% + ${Math.round(canvasSize * 0.015)}px)`,
              left: '50%',
            }}
            className={`group absolute -translate-x-1/2 -translate-y-1/2 rounded-full flex flex-col items-center justify-center transition-all duration-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-amber-400/60 ${
              !canOperate || liveSlices.length === 0
                ? 'bg-slate-900/95 text-slate-400 cursor-not-allowed border-2 border-slate-700'
                : isSpinning
                  ? 'bg-gradient-to-br from-amber-500 via-rose-500 to-violet-600 text-white cursor-wait shadow-[0_0_32px_rgba(244,63,94,0.65)] scale-95'
                  : 'bg-gradient-to-br from-[#1b1f3b] via-[#0e1026] to-[#080916] text-amber-200 cursor-pointer border-2 border-amber-300/80 shadow-[0_0_28px_rgba(251,191,36,0.45),inset_0_2px_12px_rgba(255,255,255,0.22)] hover:scale-108 hover:shadow-[0_0_40px_rgba(251,191,36,0.75)] active:scale-95'
            }`}
            title={
              !canOperate
                ? '当前房间仅限房主抽签'
                : isSpinning
                  ? '抽签进行中...'
                  : '点击开始抽签'
            }
          >
            {canOperate && !isSpinning && liveSlices.length > 0 && (
              <span className="pointer-events-none absolute inset-0 rounded-full border border-amber-300/60 animate-ping opacity-25" />
            )}

            {!canOperate ? (
              <>
                <Lock className={`${compact ? 'w-3.5 h-3.5' : 'w-5 h-5 mb-0.5'} text-slate-400`} />
                {!compact && <span className="text-[11px] font-bold tracking-wider">仅房主</span>}
              </>
            ) : isSpinning ? (
              <>
                <Sparkles
                  className={`${compact ? 'w-4 h-4' : 'w-5 h-5 mb-0.5'} animate-spin text-amber-100`}
                />
                {!compact && <span className="text-xs font-extrabold tracking-widest">开奖中</span>}
              </>
            ) : (
              <>
                <Zap
                  className={`${
                    compact ? 'w-3.5 h-3.5' : 'w-5 h-5 mb-0.5'
                  } text-amber-300 transition-transform group-hover:scale-110 group-hover:text-yellow-200`}
                />
                <span
                  className={`${
                    compact ? 'text-[11px]' : 'text-sm sm:text-base'
                  } font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-b from-amber-100 to-amber-400`}
                >
                  抽签
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Bottom Launch CTA & Keyboard Hint */}
      <div className={`${compact ? 'mt-1.5' : 'mt-2'} flex flex-wrap items-center justify-center gap-3`}>
        <button
          type="button"
          onClick={handleSpinClick}
          disabled={!canOperate || isSpinning || liveSlices.length === 0}
          className={`relative overflow-hidden font-bold tracking-wide transition-all duration-200 ${
            compact ? 'rounded-xl px-4 py-1.5 text-xs' : 'rounded-2xl px-8 py-3 text-base'
          } ${
            !canOperate || isSpinning || liveSlices.length === 0
              ? 'bg-slate-800/70 text-slate-400 border border-white/10 cursor-not-allowed'
              : 'bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 text-slate-950 shadow-[0_8px_28px_rgba(249,115,22,0.4)] hover:shadow-[0_12px_36px_rgba(251,191,36,0.6)] hover:-translate-y-0.5 active:translate-y-0 cursor-pointer'
          }`}
        >
          <span className="relative z-10 flex items-center gap-1.5">
            <Sparkles className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
            {isSpinning
              ? '旋转中...'
              : !canOperate
                ? '等待房主'
                : compact
                  ? '单独转动'
                  : '开始同步抽签'}
          </span>
        </button>

        {shouldBindSpace && canOperate && !isSpinning && liveSlices.length > 0 && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-400">
            按
            <kbd className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-300">
              Space
            </kbd>
            快速启动
          </span>
        )}
      </div>
    </div>
  );
}
