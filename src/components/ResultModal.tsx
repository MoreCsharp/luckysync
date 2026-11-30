import { Sparkles, Trophy, RotateCw, EyeOff, X } from 'lucide-react';
import type { ActiveDraw } from '../../shared/types';

interface ResultModalProps {
  draw: ActiveDraw | null;
  canOperate: boolean;
  removeAfterDraw: boolean;
  onClose: () => void;
  onSpinAgain: () => void;
  onDisableWinner: (optionId: string) => void;
}

export function ResultModal({
  draw,
  canOperate,
  removeAfterDraw,
  onClose,
  onSpinAgain,
  onDisableWinner,
}: ResultModalProps) {
  if (!draw) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-modal-pop relative w-full max-w-md overflow-hidden rounded-3xl border border-amber-300/40 bg-[#0d1024]/95 p-6 text-center shadow-[0_0_80px_rgba(251,191,36,0.28)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Dynamic radial winner aura */}
        <div
          className="pointer-events-none absolute -top-24 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full opacity-35 blur-3xl"
          style={{ backgroundColor: draw.winnerColor }}
        />

        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Trophy Badge */}
        <div className="relative mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/50 bg-gradient-to-br from-amber-400/25 via-orange-500/20 to-rose-500/25 shadow-[0_0_30px_rgba(251,191,36,0.35)]">
          <Trophy className="h-8 w-8 text-amber-300 drop-shadow" />
        </div>

        <p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-300/90">
          {draw.mode === 'lots'
            ? `${draw.lots?.fortuneSeal ?? '天选灵签'} · 飞签揭晓`
            : '命运揭晓 · 抽签结果'}
        </p>

        {/* Winning Option Hero Text */}
        <div className="my-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-5">
          <div className="flex items-center justify-center gap-2.5">
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-full"
              style={{
                backgroundColor: draw.winnerColor,
                boxShadow: `0 0 16px ${draw.winnerColor}`,
              }}
            />
            <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-white break-all">
              {draw.winnerLabel}
            </h3>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-amber-200">
              中签概率 {(draw.winnerProbability * 100).toFixed(1)}%
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-slate-300">
              发起人：{draw.triggeredByName}
            </span>
            {removeAfterDraw && (
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-300">
                已自动移出下一轮
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {canOperate && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSpinAgain();
              }}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-[0_8px_24px_rgba(249,115,22,0.4)] hover:brightness-110 cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              再来一轮
            </button>
          )}

          {canOperate && !removeAfterDraw && (
            <button
              type="button"
              onClick={() => {
                onDisableWinner(draw.winnerId);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:border-amber-400/40 hover:text-amber-200 cursor-pointer"
            >
              <EyeOff className="w-4 h-4" />
              排除该项
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            收起
          </button>
        </div>
      </div>
    </div>
  );
}
