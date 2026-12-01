import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Scale,
  Sliders,
  RotateCcw,
  Eye,
  EyeOff,
  ListPlus,
  Sparkles,
  Check,
  Shuffle,
  Compass,
  ScrollText,
  Copy,
} from 'lucide-react';
import {
  computeSlices,
  pickSliceColor,
  PRESET_TEMPLATES,
  type PresetTemplate,
} from '../../shared/probability';
import type { DrawOption, DrawPool, PoolConfigPatch } from '../../shared/types';

interface OptionEditorProps {
  pool: DrawPool;
  poolIndex: number;
  totalPools: number;
  canOperate: boolean;
  canAddMore: boolean;
  onUpdatePool: (patch: PoolConfigPatch) => void;
  onRestoreAll: () => void;
  onDuplicatePool: () => void;
  onRemovePool: () => void;
}

export function OptionEditor({
  pool,
  poolIndex,
  totalPools,
  canOperate,
  canAddMore,
  onUpdatePool,
  onRestoreAll,
  onDuplicatePool,
  onRemovePool,
}: OptionEditorProps) {
  const { title, mode, options, probabilityMode, removeAfterDraw } = pool;
  const [titleDraft, setTitleDraft] = useState(title);
  const isTitleFocusedRef = useRef(false);
  const isTitleComposingRef = useRef(false);
  const [newLabel, setNewLabel] = useState('');
  const [showBulk, setShowBulk] = useState(false);
  const [bulkText, setBulkText] = useState('');

  useEffect(() => {
    if (!isTitleFocusedRef.current) {
      setTitleDraft(title);
    }
  }, [title]);

  const slices = useMemo(
    () => computeSlices(options, probabilityMode),
    [options, probabilityMode],
  );

  const probById = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of slices) {
      map.set(s.option.id, s.probability);
    }
    return map;
  }, [slices]);

  const disabledCount = useMemo(
    () => options.filter((o) => !o.enabled).length,
    [options],
  );

  const handleAddOption = () => {
    if (!canOperate) return;
    const label = newLabel.trim();
    if (!label) return;

    const avgWeight =
      options.length > 0
        ? Math.round(
            (options.reduce((sum, o) => sum + o.weight, 0) / options.length) * 10,
          ) / 10
        : 10;

    const nextOption: DrawOption = {
      id: `opt_${crypto.randomUUID().slice(0, 8)}`,
      label: label.slice(0, 48),
      weight: Math.max(1, avgWeight),
      color: pickSliceColor(options.length),
      enabled: true,
    };

    onUpdatePool({ options: [...options, nextOption] });
    setNewLabel('');
  };

  const handleBulkImport = () => {
    if (!canOperate) return;
    const lines = bulkText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setShowBulk(false);
      return;
    }

    const imported: DrawOption[] = lines.slice(0, 60).map((line, idx) => {
      const weightMatch = line.match(/^(.+?)\s*[:：,，]\s*(\d+(?:\.\d+)?)$/);
      if (weightMatch) {
        return {
          id: `opt_${crypto.randomUUID().slice(0, 8)}`,
          label: weightMatch[1].trim().slice(0, 48),
          weight: Math.max(0.1, Number(weightMatch[2])),
          color: pickSliceColor(idx),
          enabled: true,
        };
      }
      return {
        id: `opt_${crypto.randomUUID().slice(0, 8)}`,
        label: line.slice(0, 48),
        weight: 10,
        color: pickSliceColor(idx),
        enabled: true,
      };
    });

    const hasCustomWeights = lines.some((l) => /[:：,，]\s*\d+(?:\.\d+)?$/.test(l));
    onUpdatePool({
      options: imported,
      ...(hasCustomWeights ? { probabilityMode: 'manual' } : {}),
    });
    setBulkText('');
    setShowBulk(false);
  };

  const handleApplyPreset = (preset: PresetTemplate) => {
    if (!canOperate) return;
    const nextOptions: DrawOption[] = preset.items.map((item, idx) => ({
      id: `opt_${idx + 1}_${Date.now().toString(36).slice(-3)}`,
      label: item.label,
      weight: item.weight ?? 10,
      color: pickSliceColor(idx),
      enabled: true,
    }));
    onUpdatePool({
      title: preset.title,
      probabilityMode: preset.probabilityMode,
      options: nextOptions,
    });
  };

  const handleUpdateOption = (id: string, patch: Partial<DrawOption>) => {
    if (!canOperate) return;
    onUpdatePool({
      options: options.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    });
  };

  const handleDeleteOption = (id: string) => {
    if (!canOperate) return;
    onUpdatePool({
      options: options.filter((o) => o.id !== id),
    });
  };

  const handleEqualizeWeights = () => {
    if (!canOperate) return;
    onUpdatePool({
      options: options.map((o) => ({ ...o, weight: 10 })),
    });
  };

  const handleShuffleColors = () => {
    if (!canOperate) return;
    const offset = Math.floor(Math.random() * 12);
    onUpdatePool({
      options: options.map((o, i) => ({ ...o, color: pickSliceColor(i + offset) })),
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Current Pool Context & Mode Switcher */}
      <div className="rounded-2xl border border-amber-400/20 bg-gradient-to-r from-amber-500/[0.07] via-white/[0.03] to-rose-500/[0.06] p-2.5 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="rounded-lg bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] font-black text-amber-300 shrink-0">
              #{poolIndex + 1}
            </span>
            <span className="text-xs font-bold text-slate-200 truncate">
              正在编辑此组配置
            </span>
          </div>

          {canOperate && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={!canAddMore}
                onClick={onDuplicatePool}
                title="复制为新的一组"
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-amber-400/40 hover:text-amber-200 disabled:opacity-40 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                复制
              </button>
              {totalPools > 1 && (
                <button
                  type="button"
                  onClick={onRemovePool}
                  title="删除当前组"
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-400 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  删除
                </button>
              )}
            </div>
          )}
        </div>

        {/* Mode Toggle for this pool */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-950/70 p-0.5 border border-white/10">
          <button
            type="button"
            disabled={!canOperate}
            onClick={() => onUpdatePool({ mode: 'wheel' })}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition cursor-pointer ${
              mode === 'wheel'
                ? 'bg-gradient-to-r from-amber-400/25 to-orange-500/25 text-amber-200 border border-amber-400/40 shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            炫彩轮盘
          </button>
          <button
            type="button"
            disabled={!canOperate}
            onClick={() => onUpdatePool({ mode: 'lots' })}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition cursor-pointer ${
              mode === 'lots'
                ? 'bg-gradient-to-r from-rose-500/25 to-amber-400/25 text-rose-200 border border-rose-400/40 shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            灵签摇筒
          </button>
        </div>
      </div>

      {/* Editable Topic Title */}
      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium uppercase tracking-wider text-slate-400">
          抽签主题
        </label>
        <input
          type="text"
          value={titleDraft}
          disabled={!canOperate}
          maxLength={40}
          onFocus={() => {
            isTitleFocusedRef.current = true;
          }}
          onBlur={() => {
            isTitleFocusedRef.current = false;
            isTitleComposingRef.current = false;
            if (titleDraft !== title) {
              onUpdatePool({ title: titleDraft });
            }
          }}
          onCompositionStart={() => {
            isTitleComposingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            isTitleComposingRef.current = false;
            const val = e.currentTarget.value;
            setTitleDraft(val);
            onUpdatePool({ title: val });
          }}
          onChange={(e) => {
            const val = e.target.value;
            setTitleDraft(val);
            if (!isTitleComposingRef.current) {
              onUpdatePool({ title: val });
            }
          }}
          placeholder="输入抽签标题..."
          className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2 text-sm font-semibold text-white placeholder-slate-500 outline-none transition focus:border-amber-400/60 focus:ring-2 focus:ring-amber-400/20 disabled:opacity-60"
        />
      </div>

      {/* Quick Presets */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
          快捷预设池
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {PRESET_TEMPLATES.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={!canOperate}
              onClick={() => handleApplyPreset(preset)}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-left text-xs font-medium text-slate-200 transition hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-100 disabled:opacity-45 cursor-pointer"
            >
              <span>{preset.emoji}</span>
              <span className="truncate">{preset.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Probability Mode Switcher + Remove After Draw */}
      <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-3 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-300">概率分配模式</span>
          <div className="inline-flex rounded-xl bg-slate-900/90 p-0.5 border border-white/10">
            <button
              type="button"
              disabled={!canOperate}
              onClick={() => onUpdatePool({ probabilityMode: 'equal' })}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                probabilityMode === 'equal'
                  ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              自动均分
            </button>
            <button
              type="button"
              disabled={!canOperate}
              onClick={() => onUpdatePool({ probabilityMode: 'manual' })}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                probabilityMode === 'manual'
                  ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              手动调概率
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2.5">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={removeAfterDraw}
              disabled={!canOperate}
              onChange={(e) =>
                onUpdatePool({ removeAfterDraw: e.target.checked })
              }
              className="h-3.5 w-3.5 accent-amber-400 rounded cursor-pointer"
            />
            <span>抽中后自动移出下一轮（不放回）</span>
          </label>

          {disabledCount > 0 && canOperate && (
            <button
              type="button"
              onClick={onRestoreAll}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              恢复 {disabledCount} 项
            </button>
          )}
        </div>
      </div>

      {/* Add New Option Bar & Bulk Tools */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newLabel}
            disabled={!canOperate}
            maxLength={48}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddOption();
              }
            }}
            placeholder="输入新选项，按回车快速添加..."
            className="flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-amber-400/60 disabled:opacity-50"
          />
          <button
            type="button"
            disabled={!canOperate || !newLabel.trim()}
            onClick={handleAddOption}
            className="inline-flex items-center justify-center rounded-xl bg-amber-400 px-3 py-2 text-sm font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-40 cursor-pointer"
            title="添加选项"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canOperate}
              onClick={() => {
                if (!showBulk) {
                  setBulkText(
                    options
                      .map((o) =>
                        probabilityMode === 'manual' ? `${o.label}:${o.weight}` : o.label,
                      )
                      .join('\n'),
                  );
                }
                setShowBulk((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300 hover:border-amber-400/40 hover:text-amber-200 disabled:opacity-45 cursor-pointer"
            >
              <ListPlus className="w-3.5 h-3.5" />
              批量编辑
            </button>

            <button
              type="button"
              disabled={!canOperate}
              onClick={handleShuffleColors}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300 hover:border-amber-400/40 hover:text-amber-200 disabled:opacity-45 cursor-pointer"
              title="随机换一套配色"
            >
              <Shuffle className="w-3.5 h-3.5" />
              换色
            </button>

            {probabilityMode === 'manual' && (
              <button
                type="button"
                disabled={!canOperate}
                onClick={handleEqualizeWeights}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300 hover:border-amber-400/40 hover:text-amber-200 disabled:opacity-45 cursor-pointer"
                title="把所有手动权重重置为相同值"
              >
                <Sparkles className="w-3.5 h-3.5" />
                归均
              </button>
            )}
          </div>

          <span className="text-slate-400">
            启用 <strong className="text-amber-300">{slices.length}</strong> / {options.length}
          </span>
        </div>

        {/* Expandable Bulk Import Textarea */}
        {showBulk && (
          <div className="rounded-2xl border border-amber-400/30 bg-slate-950/90 p-3 flex flex-col gap-2">
            <p className="text-[11px] text-slate-400">
              每行一个选项；支持 <code className="text-amber-300">选项名:权重</code> 格式（例如 <code className="text-amber-200">一等奖:5</code>）。
            </p>
            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder="川味火锅&#10;日式拉面&#10;烤肉烧烤"
              className="w-full rounded-xl border border-white/10 bg-slate-900 p-2.5 text-xs text-slate-100 outline-none focus:border-amber-400/60"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulk(false)}
                className="rounded-lg px-3 py-1 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleBulkImport}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                覆盖导入
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Options List */}
      <div className="flex flex-col gap-2 max-h-[340px] overflow-y-auto pr-1">
        {options.map((opt) => {
          const prob = probById.get(opt.id) ?? 0;
          const pctLabel = opt.enabled ? `${(prob * 100).toFixed(1)}%` : '已排除';

          return (
            <div
              key={opt.id}
              className={`group relative rounded-xl border p-2.5 transition ${
                opt.enabled
                  ? 'border-white/10 bg-white/[0.035] hover:border-white/20'
                  : 'border-white/5 bg-slate-950/40 opacity-55'
              }`}
            >
              {/* Subtle probability fill bar at bottom */}
              {opt.enabled && (
                <div
                  className="pointer-events-none absolute bottom-0 left-0 h-[2px] rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, prob * 100)}%`,
                    backgroundColor: opt.color,
                    opacity: 0.75,
                  }}
                />
              )}

              <div className="flex items-center gap-2">
                {/* Color picker swatch */}
                <label
                  className="relative h-5 w-5 shrink-0 rounded-full border border-white/30 shadow-inner cursor-pointer overflow-hidden"
                  style={{ backgroundColor: opt.color }}
                  title="点击更换扇区颜色"
                >
                  <input
                    type="color"
                    disabled={!canOperate}
                    value={opt.color}
                    onChange={(e) =>
                      handleUpdateOption(opt.id, { color: e.target.value })
                    }
                    className="sr-only"
                  />
                </label>

                {/* Label input */}
                <input
                  type="text"
                  disabled={!canOperate}
                  value={opt.label}
                  maxLength={48}
                  onChange={(e) =>
                    handleUpdateOption(opt.id, { label: e.target.value })
                  }
                  className={`min-w-0 flex-1 bg-transparent text-sm font-medium outline-none focus:text-amber-200 ${
                    opt.enabled ? 'text-slate-100' : 'line-through text-slate-500'
                  }`}
                />

                {/* Percentage pill */}
                <span
                  className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                    opt.enabled
                      ? 'bg-white/8 text-amber-200'
                      : 'bg-slate-800 text-slate-500'
                  }`}
                >
                  {pctLabel}
                </span>

                {/* Enable/Disable toggle */}
                <button
                  type="button"
                  disabled={!canOperate}
                  onClick={() =>
                    handleUpdateOption(opt.id, { enabled: !opt.enabled })
                  }
                  title={opt.enabled ? '暂时排除此项' : '重新启用此项'}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  {opt.enabled ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                </button>

                {/* Delete */}
                <button
                  type="button"
                  disabled={!canOperate}
                  onClick={() => handleDeleteOption(opt.id)}
                  title="删除此选项"
                  className="rounded-lg p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Manual Weight Slider & Numeric Input */}
              {probabilityMode === 'manual' && opt.enabled && (
                <div className="mt-2 flex items-center gap-2.5 pl-7">
                  <span className="text-[11px] text-slate-400 shrink-0">权重</span>
                  <input
                    type="range"
                    min={1}
                    max={100}
                    step={1}
                    disabled={!canOperate}
                    value={Math.min(100, Math.max(1, opt.weight))}
                    onChange={(e) =>
                      handleUpdateOption(opt.id, { weight: Number(e.target.value) })
                    }
                    className="prob-slider flex-1"
                  />
                  <input
                    type="number"
                    min={0.1}
                    max={10000}
                    step={1}
                    disabled={!canOperate}
                    value={opt.weight}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val > 0) {
                        handleUpdateOption(opt.id, { weight: val });
                      }
                    }}
                    className="w-16 rounded-lg border border-white/10 bg-slate-950/70 px-2 py-0.5 text-right font-mono text-xs text-amber-200 outline-none focus:border-amber-400/60"
                  />
                </div>
              )}
            </div>
          );
        })}

        {options.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 py-8 text-center text-xs text-slate-500">
            还没有签项，在上方输入或点击快捷预设池添加吧
          </div>
        )}
      </div>
    </div>
  );
}
