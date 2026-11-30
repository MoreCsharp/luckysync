import { useMemo } from 'react';
import { History, Trash2, Clock } from 'lucide-react';
import type { DrawHistoryItem } from '../../shared/types';

interface HistoryPanelProps {
  history: DrawHistoryItem[];
  canOperate: boolean;
  onClearHistory: () => void;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function HistoryPanel({
  history,
  canOperate,
  onClearHistory,
}: HistoryPanelProps) {
  const stats = useMemo(() => {
    const counts = new Map<string, { label: string; color: string; count: number }>();
    for (const item of history) {
      const existing = counts.get(item.winnerLabel);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(item.winnerLabel, {
          label: item.winnerLabel,
          color: item.winnerColor,
          count: 1,
        });
      }
    }
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [history]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <History className="w-3.5 h-3.5 text-amber-300" />
          <span>共记录 {history.length} 次开奖</span>
        </div>

        {history.length > 0 && canOperate && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-400 hover:border-rose-400/40 hover:text-rose-300 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            清空记录
          </button>
        )}
      </div>

      {/* Top Frequency Chips */}
      {stats.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            中签频次统计
          </p>
          <div className="flex flex-wrap gap-1.5">
            {stats.map((s) => (
              <span
                key={s.label}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-slate-200"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: s.color }}
                />
                <span className="max-w-[110px] truncate">{s.label}</span>
                <span className="font-mono font-bold text-amber-300">×{s.count}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Chronological Feed */}
      <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
        {history.map((item, idx) => (
          <div
            key={item.drawId}
            className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-mono text-[11px] text-slate-500 w-5 shrink-0">
                #{history.length - idx}
              </span>
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: item.winnerColor,
                  boxShadow: `0 0 8px ${item.winnerColor}`,
                }}
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {item.winnerLabel}
                </p>
                <p className="text-[11px] text-slate-400">
                  <span className="mr-1 rounded bg-white/8 px-1 py-0.2 text-[10px] text-amber-200/90">
                    {item.mode === 'lots' ? '摇签' : '轮盘'}
                  </span>
                  {item.triggeredByName} · {(item.probability * 100).toFixed(1)}%
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1 shrink-0 font-mono text-[11px] text-slate-500">
              <Clock className="w-3 h-3" />
              {formatTime(item.timestamp)}
            </span>
          </div>
        ))}

        {history.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-xs text-slate-500">
            还没有开奖记录，快去转动星轨轮盘吧
          </div>
        )}
      </div>
    </div>
  );
}
