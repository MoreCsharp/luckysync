import { useEffect, useState } from 'react';
import {
  Sparkles,
  Trophy,
  RotateCw,
  EyeOff,
  X,
  Compass,
  ScrollText,
  Check,
} from 'lucide-react';
import type { ActiveDraw, DrawPool } from '../../shared/types';

interface ResultModalProps {
  draws: ActiveDraw[];
  pools: DrawPool[];
  canOperate: boolean;
  onClose: () => void;
  onDrawAgainSingle: (poolId: string) => void;
  onDrawAgainAll: () => void;
  onDisableWinner: (poolId: string, optionId: string) => void;
}

export function ResultModal({
  draws,
  pools,
  canOperate,
  onClose,
  onDrawAgainSingle,
  onDrawAgainAll,
  onDisableWinner,
}: ResultModalProps) {
  const [disabledIds, setDisabledIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setDisabledIds(new Set());
  }, [draws]);

  if (draws.length === 0) return null;

  const isMulti = draws.length > 1;
  const firstDraw = draws[0];
  const firstPool = pools.find((p) => p.id === firstDraw.poolId);
  const firstRemoveAfterDraw = firstPool?.removeAfterDraw ?? false;

  if (!isMulti) {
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
            style={{ backgroundColor: firstDraw.winnerColor }}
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
            {firstDraw.mode === 'lots'
              ? `${firstDraw.lots?.fortuneSeal ?? '天选灵签'} · 飞签揭晓`
              : '命运揭晓 · 抽签结果'}
          </p>

          {pools.length > 1 && (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-0.5 text-xs font-semibold text-slate-200">
              {firstDraw.mode === 'lots' ? (
                <ScrollText className="w-3.5 h-3.5 text-rose-300" />
              ) : (
                <Compass className="w-3.5 h-3.5 text-amber-300" />
              )}
              <span>{firstDraw.poolTitle}</span>
            </div>
          )}

          {/* Winning Option Hero Text */}
          <div className="my-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-5">
            <div className="flex items-center justify-center gap-2.5">
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: firstDraw.winnerColor,
                  boxShadow: `0 0 16px ${firstDraw.winnerColor}`,
                }}
              />
              <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-white break-all">
                {firstDraw.winnerLabel}
              </h3>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-amber-200">
                中签概率 {(firstDraw.winnerProbability * 100).toFixed(1)}%
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-slate-300">
                发起人：{firstDraw.triggeredByName}
              </span>
              {firstRemoveAfterDraw && (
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
                  onDrawAgainSingle(firstDraw.poolId);
                }}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-[0_8px_24px_rgba(249,115,22,0.4)] hover:brightness-110 cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
                再来一轮
              </button>
            )}

            {canOperate && !firstRemoveAfterDraw && (
              <button
                type="button"
                onClick={() => {
                  onDisableWinner(firstDraw.poolId, firstDraw.winnerId);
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

  // Multi-pool simultaneous reveal modal
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-modal-pop relative w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-3xl border border-amber-300/40 bg-[#0d1024]/95 p-5 sm:p-6 text-center shadow-[0_0_90px_rgba(251,191,36,0.3)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pointer-events-none absolute -top-24 left-1/2 h-56 w-80 -translate-x-1/2 rounded-full bg-amber-400/20 blur-3xl" />

        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex flex-col items-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/50 bg-gradient-to-br from-amber-400/25 via-orange-500/20 to-rose-500/25 shadow-[0_0_28px_rgba(251,191,36,0.35)]">
            <Trophy className="h-7 w-7 text-amber-300 drop-shadow" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-300/90">
            全盘同步揭晓 · {draws.length} 组联抽结果
          </p>
          <p className="mt-1 text-xs text-slate-400">
            发起人：{firstDraw.triggeredByName}
          </p>
        </div>

        {/* Multi-Winner Results Grid */}
        <div className="my-4 grid grid-cols-1 sm:grid-cols-2 gap-3 overflow-y-auto pr-1 text-left">
          {draws.map((d) => {
            const pool = pools.find((p) => p.id === d.poolId);
            const autoRemoved = pool?.removeAfterDraw ?? false;
            const key = `${d.poolId}:${d.winnerId}`;
            const manuallyDisabled = disabledIds.has(key);

            return (
              <div
                key={d.drawId}
                className="relative overflow-hidden rounded-2xl border border-white/12 bg-white/[0.04] p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div
                  className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full opacity-20 blur-2xl"
                  style={{ backgroundColor: d.winnerColor }}
                />

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {d.mode === 'lots' ? (
                      <ScrollText className="w-3.5 h-3.5 shrink-0 text-rose-300" />
                    ) : (
                      <Compass className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                    )}
                    <span className="truncate text-xs font-bold text-slate-300">
                      {d.poolTitle}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-md bg-white/8 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                    {(d.winnerProbability * 100).toFixed(1)}%
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{
                      backgroundColor: d.winnerColor,
                      boxShadow: `0 0 12px ${d.winnerColor}`,
                    }}
                  />
                  <h4 className="text-lg font-black text-white break-all leading-snug">
                    {d.winnerLabel}
                  </h4>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <span className="text-[11px] text-slate-400">
                    {d.mode === 'lots'
                      ? d.lots?.fortuneSeal ?? '天选灵签'
                      : '星轨轮盘'}
                  </span>

                  {autoRemoved ? (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      已自动移出
                    </span>
                  ) : canOperate ? (
                    <button
                      type="button"
                      disabled={manuallyDisabled}
                      onClick={() => {
                        onDisableWinner(d.poolId, d.winnerId);
                        setDisabledIds((prev) => new Set(prev).add(key));
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer ${
                        manuallyDisabled
                          ? 'bg-emerald-500/15 text-emerald-300 cursor-default'
                          : 'border border-white/12 bg-white/5 text-slate-300 hover:border-amber-400/40 hover:text-amber-200'
                      }`}
                    >
                      {manuallyDisabled ? (
                        <>
                          <Check className="w-3 h-3" />
                          已排除
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3 h-3" />
                          排除
                        </>
                      )}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
          {canOperate && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onDrawAgainAll();
              }}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 px-6 py-2.5 text-sm font-bold text-slate-950 shadow-[0_8px_24px_rgba(249,115,22,0.4)] hover:brightness-110 cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              全部再来一轮
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-white/10 bg-white/5 px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            收起
          </button>
        </div>
      </div>
    </div>
  );
}
