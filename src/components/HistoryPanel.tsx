import { useMemo, useState } from 'react';
import { History, Trash2, Clock, Layers } from 'lucide-react';
import type { DrawHistoryItem, DrawPool } from '../../shared/types';

interface HistoryPanelProps {
  history: DrawHistoryItem[];
  pools: DrawPool[];
  canOperate: boolean;
  onClearHistory: (poolId?: string) => void;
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
  pools,
  canOperate,
  onClearHistory,
}: HistoryPanelProps) {
  const [filterPoolId, setFilterPoolId] = useState<string>('all');

  const filterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of pools) {
      map.set(p.id, p.title);
    }
    for (const h of history) {
      if (!map.has(h.poolId)) {
        map.set(h.poolId, h.poolTitle);
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [pools, history]);

  const activeFilter =
    filterPoolId === 'all' || filterOptions.some((o) => o.id === filterPoolId)
      ? filterPoolId
      : 'all';

  const filteredHistory = useMemo(
    () =>
      activeFilter === 'all'
        ? history
        : history.filter((item) => item.poolId === activeFilter),
    [history, activeFilter],
  );

  const stats = useMemo(() => {
    const counts = new Map<string, { label: string; color: string; count: number }>();
    for (const item of filteredHistory) {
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
  }, [filteredHistory]);

  return (
    <div className="flex flex-col gap-3.5">
      {/* Pool Filter Strip when multiple pools exist */}
      {filterOptions.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilterPoolId('all')}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
              activeFilter === 'all'
                ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                : 'border border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            全部 ({history.length})
          </button>
          {filterOptions.map((opt) => {
            const count = history.filter((h) => h.poolId === opt.id).length;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterPoolId(opt.id)}
                className={`max-w-[130px] truncate rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  activeFilter === opt.id
                    ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                    : 'border border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
                }`}
                title={opt.title}
              >
                {opt.title}
                {count > 0 && <span className="ml-1 font-mono opacity-75">({count})</span>}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <History className="w-3.5 h-3.5 text-amber-300" />
          <span>共记录 {filteredHistory.length} 次开奖</span>
        </div>

        {filteredHistory.length > 0 && canOperate && (
          <button
            type="button"
            onClick={() =>
              onClearHistory(activeFilter === 'all' ? undefined : activeFilter)
            }
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-400 hover:border-rose-400/40 hover:text-rose-300 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            {activeFilter === 'all' ? '清空全部' : '清空此组'}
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
        {filteredHistory.map((item, idx) => (
          <div
            key={item.drawId}
            className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-mono text-[11px] text-slate-500 w-5 shrink-0">
                #{filteredHistory.length - idx}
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
                <p className="flex flex-wrap items-center gap-1 text-[11px] text-slate-400 mt-0.5">
                  <span className="rounded bg-white/8 px-1 py-0.2 text-[10px] text-amber-200/90">
                    {item.mode === 'lots' ? '摇签' : '轮盘'}
                  </span>
                  {filterOptions.length > 1 && (
                    <span className="max-w-[92px] truncate rounded bg-indigo-500/15 border border-indigo-400/20 px-1 py-0.2 text-[10px] text-indigo-200">
                      {item.poolTitle}
                    </span>
                  )}
                  {item.batchId && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1 py-0.2 text-[10px] text-rose-200">
                      <Layers className="w-2.5 h-2.5" />
                      联抽
                    </span>
                  )}
                  <span>
                    {item.triggeredByName} · {(item.probability * 100).toFixed(1)}%
                  </span>
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1 shrink-0 font-mono text-[11px] text-slate-500">
              <Clock className="w-3 h-3" />
              {formatTime(item.timestamp)}
            </span>
          </div>
        ))}

        {filteredHistory.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-xs text-slate-500">
            还没有开奖记录，快去开启星轨轮盘或灵签摇筒吧
          </div>
        )}
      </div>
    </div>
  );
}
