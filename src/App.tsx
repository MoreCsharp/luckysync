import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Volume2,
  VolumeX,
  SlidersHorizontal,
  History,
  Sparkles,
  AlertCircle,
  Compass,
  ScrollText,
  Plus,
  LayoutGrid,
  Maximize2,
  X,
  Zap,
  Lock,
  ArrowLeftRight,
  Spade,
  Pencil,
} from 'lucide-react';
import { computeSlices, MAX_POOLS } from '../shared/probability';
import type { ActiveDraw, DrawMode } from '../shared/types';
import { soundEngine } from './engine/audio';
import { CelebrationFX } from './engine/confetti';
import { useDrawRoom } from './hooks/useDrawRoom';
import { DRAW_MODES } from './modes/registry';
import { WheelStage } from './modes/wheel/WheelStage';
import { LotsStage } from './modes/lots/LotsStage';
import { OptionEditor } from './components/OptionEditor';
import { RoomBar } from './components/RoomBar';
import { ResultModal } from './components/ResultModal';
import { HistoryPanel } from './components/HistoryPanel';
import { DdzArena } from './ddz/DdzArena';

type AppTab = 'draw' | 'ddz';

function getInitialAppTab(): AppTab {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'ddz' || params.has('ddzRoom')) {
      return 'ddz';
    }
  } catch {
    // ignore
  }
  return 'draw';
}

export function App() {
  const {
    state,
    selfId,
    selfName,
    roomId,
    status,
    latencyMs,
    clockOffsetMs,
    isHost,
    canOperate,
    toastError,
    clearToastError,
    setSelfName,
    createRoom,
    joinRoom,
    leaveRoom,
    updatePermission,
    updatePool,
    addPool,
    removePool,
    triggerDraw,
    triggerDrawAll,
    clearHistory,
    restoreAllOptions,
    disableOption,
  } = useDrawRoom();

  const [appTab, setAppTab] = useState<AppTab>(() => getInitialAppTab());
  const [editingHeaderName, setEditingHeaderName] = useState(false);
  const [headerNameDraft, setHeaderNameDraft] = useState(selfName);
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());

  const handleSwitchAppTab = useCallback((nextTab: AppTab) => {
    setAppTab(nextTab);
    try {
      const url = new URL(window.location.href);
      if (nextTab === 'ddz') {
        url.searchParams.set('tab', 'ddz');
      } else {
        url.searchParams.delete('tab');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore
    }
  }, []);
  const [rightTab, setRightTab] = useState<'options' | 'history'>('options');
  const [selectedPoolId, setSelectedPoolId] = useState<string>(
    () => state.pools[0]?.id ?? 'pool_1',
  );
  const [stageLayout, setStageLayout] = useState<'grid' | 'focus'>(() =>
    state.pools.length > 1 ? 'grid' : 'focus',
  );
  const [revealedDraws, setRevealedDraws] = useState<ActiveDraw[]>([]);
  const [pendingBatchPoolIds, setPendingBatchPoolIds] = useState<Set<string>>(new Set());
  const [previewModeNotice, setPreviewModeNotice] = useState<string | null>(null);
  const [, setBusyRefreshTick] = useState(0);

  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<CelebrationFX | null>(null);
  const poolsRef = useRef(state.pools);
  const prevPoolIdsRef = useRef<string[]>(state.pools.map((p) => p.id));
  const pendingSelectNewPoolRef = useRef(false);
  const batchCompletedRef = useRef<Map<string, Map<string, ActiveDraw>>>(new Map());
  const lastAutoGridBatchRef = useRef<string | null>(null);

  poolsRef.current = state.pools;

  // Shared fullscreen CelebrationFX instance for all wheels & fortune tubes
  useEffect(() => {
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
  }, []);

  const handleCelebrate = useCallback((originX: number, originY: number, color: string) => {
    fxRef.current?.burst(originX, originY, color);
  }, []);

  // Keep selectedPoolId valid and auto-select newly added pool
  useEffect(() => {
    const currentIds = state.pools.map((p) => p.id);
    const prevIds = prevPoolIdsRef.current;

    if (pendingSelectNewPoolRef.current && currentIds.length > prevIds.length) {
      const addedId = currentIds.find((id) => !prevIds.includes(id));
      if (addedId) {
        setSelectedPoolId(addedId);
        if (currentIds.length > 1) {
          setStageLayout('grid');
        }
      }
      pendingSelectNewPoolRef.current = false;
    } else if (!currentIds.includes(selectedPoolId) && currentIds.length > 0) {
      setSelectedPoolId(currentIds[0]);
    }

    if (currentIds.length <= 1 && stageLayout !== 'focus') {
      setStageLayout('focus');
    }

    prevPoolIdsRef.current = currentIds;
  }, [state.pools, selectedPoolId, stageLayout]);

  // If a multi-pool batch draw starts (e.g. triggered by another room member), auto-show grid view
  useEffect(() => {
    if (state.pools.length <= 1) return;
    const syncedNow = Date.now() + clockOffsetMs;
    const liveBatches = new Map<string, number>();
    for (const pool of state.pools) {
      const draw = pool.activeDraw;
      if (draw?.batchId && syncedNow < draw.startedAt + draw.durationMs) {
        liveBatches.set(draw.batchId, (liveBatches.get(draw.batchId) ?? 0) + 1);
      }
    }
    for (const [batchId, count] of liveBatches.entries()) {
      if (count >= 2 && lastAutoGridBatchRef.current !== batchId) {
        lastAutoGridBatchRef.current = batchId;
        setStageLayout('grid');
        setRevealedDraws([]);
        break;
      }
    }
  }, [state.pools, clockOffsetMs]);

  // Schedule a single lightweight refresh right when the longest running draw finishes
  useEffect(() => {
    const syncedNow = Date.now() + clockOffsetMs;
    let maxEnd = 0;
    for (const p of state.pools) {
      if (p.activeDraw) {
        const end = p.activeDraw.startedAt + p.activeDraw.durationMs;
        if (end > maxEnd) maxEnd = end;
      }
    }
    const remaining = maxEnd - syncedNow;
    if (remaining > 0) {
      const timer = window.setTimeout(() => {
        setBusyRefreshTick((t) => t + 1);
      }, remaining + 80);
      return () => window.clearTimeout(timer);
    }
  }, [state.pools, clockOffsetMs]);

  const selectedPoolIndex = useMemo(() => {
    const idx = state.pools.findIndex((p) => p.id === selectedPoolId);
    return idx >= 0 ? idx : 0;
  }, [state.pools, selectedPoolId]);

  const selectedPool = state.pools[selectedPoolIndex] ?? state.pools[0];

  const isMultiGrid = state.pools.length > 1 && stageLayout === 'grid';

  const syncedNow = Date.now() + clockOffsetMs;
  const busyPoolIds = new Set<string>();
  let readyPoolCount = 0;
  let wheelCount = 0;
  let lotsCount = 0;

  for (const p of state.pools) {
    if (p.mode === 'lots') lotsCount += 1;
    else wheelCount += 1;

    const isBusy = Boolean(
      p.activeDraw && syncedNow < p.activeDraw.startedAt + p.activeDraw.durationMs - 100,
    );
    if (isBusy) {
      busyPoolIds.add(p.id);
    } else if (computeSlices(p.options, p.probabilityMode).length > 0) {
      readyPoolCount += 1;
    }
  }

  const isAllBusy = state.pools.length > 0 && busyPoolIds.size === state.pools.length;

  const toggleMute = () => {
    const next = !muted;
    soundEngine.setMuted(next);
    setMuted(next);
  };

  const showNotice = useCallback((msg: string) => {
    setPreviewModeNotice(msg);
    window.setTimeout(() => setPreviewModeNotice(null), 3200);
  }, []);

  const handleAddPool = useCallback(
    (mode: DrawMode) => {
      if (!canOperate) {
        showNotice('当前房间仅允许房主添加转盘或摇签');
        return;
      }
      if (state.pools.length >= MAX_POOLS) {
        showNotice(`最多同时设置 ${MAX_POOLS} 组转盘或摇签`);
        return;
      }
      pendingSelectNewPoolRef.current = true;
      const createdId = addPool({ mode });
      if (createdId) {
        pendingSelectNewPoolRef.current = false;
        setSelectedPoolId(createdId);
        setStageLayout('grid');
      }
      setRightTab('options');
    },
    [canOperate, state.pools.length, addPool, showNotice],
  );

  const handleDuplicateSelectedPool = useCallback(() => {
    if (!canOperate || !selectedPool) return;
    if (state.pools.length >= MAX_POOLS) {
      showNotice(`最多同时设置 ${MAX_POOLS} 组转盘或摇签`);
      return;
    }
    pendingSelectNewPoolRef.current = true;
    const createdId = addPool({
      mode: selectedPool.mode,
      duplicateFromPoolId: selectedPool.id,
    });
    if (createdId) {
      pendingSelectNewPoolRef.current = false;
      setSelectedPoolId(createdId);
      setStageLayout('grid');
    }
  }, [canOperate, selectedPool, state.pools.length, addPool, showNotice]);

  const handleDrawComplete = useCallback((draw: ActiveDraw) => {
    if (!draw.batchId) {
      setRevealedDraws([draw]);
      return;
    }

    const batchId = draw.batchId;
    const currentPools = poolsRef.current;
    const batchPools = currentPools.filter((p) => p.activeDraw?.batchId === batchId);

    if (batchPools.length <= 1) {
      setRevealedDraws([draw]);
      setPendingBatchPoolIds(new Set());
      return;
    }

    let completedMap = batchCompletedRef.current.get(batchId);
    if (!completedMap) {
      completedMap = new Map<string, ActiveDraw>();
      batchCompletedRef.current.set(batchId, completedMap);
    }
    completedMap.set(draw.poolId, draw);

    const allDone = batchPools.every((p) => completedMap!.has(p.id));
    if (allDone) {
      const ordered = batchPools
        .map((p) => completedMap!.get(p.id))
        .filter((d): d is ActiveDraw => Boolean(d));
      batchCompletedRef.current.delete(batchId);
      setPendingBatchPoolIds(new Set());
      setRevealedDraws(ordered);
    } else {
      setPendingBatchPoolIds(new Set(completedMap.keys()));
    }
  }, []);

  const handleTriggerAll = useCallback(() => {
    if (!canOperate || readyPoolCount === 0) return;
    soundEngine.unlock();
    setRevealedDraws([]);
    triggerDrawAll();
  }, [canOperate, readyPoolCount, triggerDrawAll]);

  // Global Spacebar shortcut in multi-pool grid view -> draw all simultaneously
  useEffect(() => {
    if (appTab !== 'draw' || !isMultiGrid) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!canOperate || readyPoolCount === 0) return;
      e.preventDefault();
      handleTriggerAll();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [appTab, isMultiGrid, canOperate, readyPoolCount, handleTriggerAll]);

  const revealedPoolIds = useMemo(
    () => new Set(revealedDraws.map((d) => d.poolId)),
    [revealedDraws],
  );

  return (
    <div className="min-h-screen flex flex-col text-slate-100">
      {/* Shared Fullscreen Celebration Confetti & Shockwave Canvas */}
      <canvas
        ref={fxCanvasRef}
        className="pointer-events-none fixed inset-0 z-50"
      />

      {/* Top Frosted Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#060714]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 via-rose-500 to-indigo-600 p-[1.5px] shadow-[0_0_24px_rgba(251,191,36,0.35)]">
              <div className="flex h-full w-full items-center justify-center rounded-[14px] bg-[#090b1a]">
                <Sparkles className="h-5 w-5 text-amber-300" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                  LuckSync
                </h1>
                <span className="rounded-md bg-amber-400/15 border border-amber-400/30 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                  {appTab === 'ddz' ? '星境斗地主' : '同步抽签'}
                </span>
                {appTab === 'draw' && state.pools.length > 1 && (
                  <span className="rounded-md bg-indigo-500/20 border border-indigo-400/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-200">
                    {state.pools.length} 组并行
                  </span>
                )}
              </div>
              <p className="hidden sm:block text-[11px] text-slate-400">
                {appTab === 'ddz'
                  ? '单机人机 + 多人联机混合 · 策略 AI 补位 · 记牌器与托管'
                  : '多转盘与摇签同屏 · 自定义概率 · 多人实时同频开奖'}
              </p>
            </div>
          </div>

          {/* Top-Level Tab Switcher + Draw Mode Switcher */}
          <div className="order-3 sm:order-2 flex w-full sm:w-auto flex-wrap items-center justify-center gap-2">
            {/* Independent App Tabs: Draw Hall vs Dou Dizhu */}
            <nav className="flex items-center gap-1 rounded-2xl border border-white/15 bg-white/[0.05] p-1">
              <button
                type="button"
                onClick={() => handleSwitchAppTab('draw')}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                  appTab === 'draw'
                    ? 'bg-gradient-to-r from-amber-400/25 to-rose-500/25 text-amber-200 border border-amber-400/45 shadow-[0_0_14px_rgba(251,191,36,0.2)]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>抽签厅</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchAppTab('ddz')}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                  appTab === 'ddz'
                    ? 'bg-gradient-to-r from-emerald-400/25 to-teal-500/25 text-emerald-200 border border-emerald-400/45 shadow-[0_0_14px_rgba(16,185,129,0.25)]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Spade className="h-3.5 w-3.5" />
                <span>斗地主</span>
                <span className="rounded-full bg-emerald-400/20 px-1.5 py-0.2 text-[9px] font-extrabold text-emerald-300">
                  AI
                </span>
              </button>
            </nav>

            {/* Draw Mode Switcher (only shown on Draw Hall tab) */}
            {appTab === 'draw' && (
              <nav className="flex items-center justify-center gap-1 rounded-2xl border border-white/10 bg-white/[0.04] p-1">
                {DRAW_MODES.map((m) => {
                  const active = selectedPool?.mode === m.id && m.available;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (!m.available) {
                          showNotice(`${m.name}（${m.tagline}）即将上线！`);
                          return;
                        }
                        if (!canOperate) {
                          showNotice('当前房间仅允许房主切换抽签玩法');
                          return;
                        }
                        if (!selectedPool) return;
                        setPreviewModeNotice(null);
                        setRevealedDraws([]);
                        updatePool(selectedPool.id, { mode: m.id });
                      }}
                      title={
                        state.pools.length > 1
                          ? `切换当前选中「${selectedPool?.title}」的玩法`
                          : m.tagline
                      }
                      className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                        active
                          ? 'bg-white/10 text-amber-200 border border-amber-400/35'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.id === 'wheel' ? (
                        <Compass className="w-3.5 h-3.5" />
                      ) : (
                        <ScrollText className="w-3.5 h-3.5" />
                      )}
                      <span>{m.shortName}</span>
                    </button>
                  );
                })}
              </nav>
            )}
          </div>

          {/* Right Controls: Sound Toggle + Room Bar (Draw) or Nickname Pill (DDZ) */}
          <div className="order-2 sm:order-3 flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              title={muted ? '开启音效' : '静音'}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition cursor-pointer ${
                muted
                  ? 'border-white/10 bg-white/5 text-slate-500 hover:text-slate-200'
                  : 'border-amber-400/30 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20'
              }`}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {appTab === 'draw' ? (
              <RoomBar
                roomId={roomId}
                status={status}
                latencyMs={latencyMs}
                members={state.members}
                selfId={selfId}
                selfName={selfName}
                isHost={isHost}
                permission={state.permission}
                onCreateRoom={createRoom}
                onJoinRoom={joinRoom}
                onLeaveRoom={leaveRoom}
                onSetSelfName={setSelfName}
                onChangePermission={updatePermission}
              />
            ) : editingHeaderName ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (headerNameDraft.trim()) setSelfName(headerNameDraft.trim());
                  setEditingHeaderName(false);
                }}
                className="flex items-center gap-1 rounded-xl border border-amber-400/40 bg-slate-900/90 p-1"
              >
                <input
                  type="text"
                  autoFocus
                  value={headerNameDraft}
                  onChange={(e) => setHeaderNameDraft(e.target.value)}
                  maxLength={20}
                  className="w-28 bg-transparent px-2 py-1 text-xs font-bold text-white outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-amber-400 px-2 py-1 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  保存
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setHeaderNameDraft(selfName);
                  setEditingHeaderName(true);
                }}
                title="点击修改你的牌友昵称"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-amber-400/40 hover:text-amber-200 cursor-pointer"
              >
                <span className="max-w-[110px] truncate">{selfName}</span>
                <Pencil className="h-3 w-3 text-slate-400" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Floating Toast Banners (Draw Hall) */}
      {appTab === 'draw' && (toastError || previewModeNotice) && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 px-4 w-full max-w-md">
          <div
            onClick={clearToastError}
            className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-medium shadow-2xl backdrop-blur-xl cursor-pointer ${
              toastError
                ? 'border-rose-400/40 bg-rose-950/90 text-rose-100'
                : 'border-indigo-400/40 bg-indigo-950/90 text-indigo-100'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{toastError ?? previewModeNotice}</span>
          </div>
        </div>
      )}

      {/* Main Content Stage: Independent Tabs */}
      {appTab === 'ddz' ? (
        <DdzArena externalName={selfName} onCelebrate={handleCelebrate} />
      ) : (
        <>
          <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:items-start lg:gap-7">
        {/* Left / Center Stage: Single or Multi-Board Simultaneous Arena */}
        <section className="relative flex flex-1 flex-col items-center rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent p-4 sm:p-5 lg:min-h-[680px] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          {/* Subtle decorative top highlight */}
          <div className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/50 to-transparent" />

          {/* Multi-Pool Deck Bar (Always visible so users can add/manage multiple wheels & lots effortlessly) */}
          <div className="mb-4 w-full flex flex-col gap-2.5 border-b border-white/8 pb-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Pool Selector Pills */}
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {state.pools.map((pool, idx) => {
                  const isSelected = pool.id === selectedPool?.id;
                  const isBusy = busyPoolIds.has(pool.id);
                  return (
                    <div
                      key={pool.id}
                      onClick={() => setSelectedPoolId(pool.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setSelectedPoolId(pool.id);
                      }}
                      className={`group inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                        isSelected
                          ? 'border-amber-400/55 bg-amber-400/15 text-amber-100 shadow-[0_0_16px_rgba(251,191,36,0.18)]'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <span className="font-mono text-[10px] opacity-65">#{idx + 1}</span>
                      {pool.mode === 'lots' ? (
                        <ScrollText className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                      ) : (
                        <Compass className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      )}
                      <span className="max-w-[110px] truncate">
                        {pool.title.trim() || '未命名抽签'}
                      </span>
                      {isBusy && (
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
                      )}
                      {state.pools.length > 1 && canOperate && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removePool(pool.id);
                          }}
                          title={`删除「${pool.title}」`}
                          className="ml-0.5 rounded-md p-0.5 text-slate-400 opacity-65 hover:bg-rose-500/25 hover:text-rose-200 hover:opacity-100 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add Wheel / Add Lots + Layout Switcher */}
              <div className="flex flex-wrap items-center gap-1.5">
                {canOperate && (
                  <>
                    <button
                      type="button"
                      disabled={state.pools.length >= MAX_POOLS}
                      onClick={() => handleAddPool('wheel')}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-400/30 bg-amber-400/10 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-amber-400/20 disabled:opacity-40 cursor-pointer"
                      title="新增一个转盘同时使用"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>添加转盘</span>
                    </button>
                    <button
                      type="button"
                      disabled={state.pools.length >= MAX_POOLS}
                      onClick={() => handleAddPool('lots')}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-bold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
                      title="新增一个灵签摇筒同时使用"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>添加摇签</span>
                    </button>
                  </>
                )}

                {state.pools.length > 1 && (
                  <div className="inline-flex rounded-xl border border-white/10 bg-slate-950/70 p-0.5">
                    <button
                      type="button"
                      onClick={() => setStageLayout('grid')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                        stageLayout === 'grid'
                          ? 'bg-white/15 text-amber-200'
                          : 'text-slate-400 hover:text-white'
                      }`}
                      title="多盘同屏显示"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">同屏</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStageLayout('focus')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                        stageLayout === 'focus'
                          ? 'bg-white/15 text-amber-200'
                          : 'text-slate-400 hover:text-white'
                      }`}
                      title="聚焦放大当前选中组"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">聚焦</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Simultaneous Batch Launch Bar (Visible whenever 2+ pools exist) */}
            {state.pools.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-400/20 bg-gradient-to-r from-amber-500/[0.08] via-rose-500/[0.07] to-indigo-500/[0.08] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-200">
                    <Sparkles className="w-3.5 h-3.5" />
                    多组同步开奖台
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-300">
                    {wheelCount > 0 ? `${wheelCount} 个转盘` : ''}
                    {wheelCount > 0 && lotsCount > 0 ? ' + ' : ''}
                    {lotsCount > 0 ? `${lotsCount} 个摇签` : ''}
                  </span>
                  <span className="hidden md:inline text-[11px] text-slate-400">
                    （点击任意卡片即可在右侧独立编辑签池）
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  {isMultiGrid && canOperate && !isAllBusy && readyPoolCount > 0 && (
                    <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400">
                      按
                      <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        Space
                      </kbd>
                      全抽
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={handleTriggerAll}
                    disabled={!canOperate || readyPoolCount === 0}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-black tracking-wide transition ${
                      !canOperate || readyPoolCount === 0
                        ? 'border border-white/10 bg-slate-800/70 text-slate-400 cursor-not-allowed'
                        : 'bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 text-slate-950 shadow-[0_6px_24px_rgba(249,115,22,0.45)] hover:brightness-110 active:scale-95 cursor-pointer'
                    }`}
                  >
                    {!canOperate ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : busyPoolIds.size > 0 ? (
                      <Sparkles className="w-4 h-4 animate-spin" />
                    ) : (
                      <Zap className="w-4 h-4" />
                    )}
                    {isAllBusy
                      ? '全盘同步开奖中...'
                      : !canOperate
                        ? '等待房主发起'
                        : `一键全部同时开奖 (${readyPoolCount})`}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Stage Arena: Multi-Pool Grid OR Single Focused Stage */}
          {isMultiGrid ? (
            <div className="grid w-full grid-cols-1 md:grid-cols-2 gap-4">
              {state.pools.map((pool, idx) => {
                const isSelected = pool.id === selectedPool?.id;
                const holdFrozen =
                  revealedPoolIds.has(pool.id) || pendingBatchPoolIds.has(pool.id);

                return (
                  <div
                    key={pool.id}
                    onClick={() => setSelectedPoolId(pool.id)}
                    className={`relative flex flex-col items-center rounded-2xl border p-3.5 transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? 'border-amber-400/55 bg-gradient-to-b from-amber-400/[0.07] via-white/[0.03] to-transparent shadow-[0_0_32px_rgba(251,191,36,0.12)]'
                        : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.035]'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="mb-2 flex w-full items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-black shrink-0 ${
                            isSelected
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          #{idx + 1}
                        </span>
                        {pool.mode === 'lots' ? (
                          <ScrollText className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                        ) : (
                          <Compass className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        )}
                        <h3 className="truncate text-sm font-bold text-white">
                          {pool.title.trim() || '未命名抽签'}
                        </h3>
                        {isSelected && (
                          <span className="hidden sm:inline-block shrink-0 rounded-full bg-amber-400/15 border border-amber-400/35 px-1.5 py-0.2 text-[10px] font-bold text-amber-200">
                            编辑中
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {canOperate && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updatePool(pool.id, {
                                mode: pool.mode === 'wheel' ? 'lots' : 'wheel',
                              });
                            }}
                            title={
                              pool.mode === 'wheel' ? '切换为灵签摇筒' : '切换为炫彩轮盘'
                            }
                            className="rounded-lg border border-white/10 bg-white/5 p-1 text-slate-400 hover:border-amber-400/40 hover:text-amber-200 cursor-pointer"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPoolId(pool.id);
                            setStageLayout('focus');
                          }}
                          title="放大聚焦此组"
                          className="rounded-lg border border-white/10 bg-white/5 p-1 text-slate-400 hover:border-amber-400/40 hover:text-amber-200 cursor-pointer"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                        {canOperate && state.pools.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removePool(pool.id);
                            }}
                            title="删除此组"
                            className="rounded-lg border border-white/10 bg-white/5 p-1 text-slate-400 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Stage Canvas */}
                    {pool.mode === 'lots' ? (
                      <LotsStage
                        title={pool.title}
                        options={pool.options}
                        probabilityMode={pool.probabilityMode}
                        activeDraw={pool.activeDraw}
                        clockOffsetMs={clockOffsetMs}
                        canOperate={canOperate}
                        onTriggerDraw={() => triggerDraw(pool.id)}
                        onDrawComplete={handleDrawComplete}
                        holdFrozenSlices={holdFrozen}
                        compact
                        enableSpaceShortcut={false}
                        onCelebrate={handleCelebrate}
                      />
                    ) : (
                      <WheelStage
                        title={pool.title}
                        options={pool.options}
                        probabilityMode={pool.probabilityMode}
                        currentRotation={pool.currentRotation}
                        activeDraw={pool.activeDraw}
                        clockOffsetMs={clockOffsetMs}
                        canOperate={canOperate}
                        onTriggerDraw={() => triggerDraw(pool.id)}
                        onSpinComplete={handleDrawComplete}
                        holdFrozenSlices={holdFrozen}
                        compact
                        enableSpaceShortcut={false}
                        onCelebrate={handleCelebrate}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ) : selectedPool ? (
            <div className="flex flex-1 w-full items-center justify-center">
              {selectedPool.mode === 'lots' ? (
                <LotsStage
                  key={selectedPool.id}
                  title={selectedPool.title}
                  options={selectedPool.options}
                  probabilityMode={selectedPool.probabilityMode}
                  activeDraw={selectedPool.activeDraw}
                  clockOffsetMs={clockOffsetMs}
                  canOperate={canOperate}
                  onTriggerDraw={() => triggerDraw(selectedPool.id)}
                  onDrawComplete={handleDrawComplete}
                  holdFrozenSlices={
                    revealedPoolIds.has(selectedPool.id) ||
                    pendingBatchPoolIds.has(selectedPool.id)
                  }
                  onCelebrate={handleCelebrate}
                />
              ) : (
                <WheelStage
                  key={selectedPool.id}
                  title={selectedPool.title}
                  options={selectedPool.options}
                  probabilityMode={selectedPool.probabilityMode}
                  currentRotation={selectedPool.currentRotation}
                  activeDraw={selectedPool.activeDraw}
                  clockOffsetMs={clockOffsetMs}
                  canOperate={canOperate}
                  onTriggerDraw={() => triggerDraw(selectedPool.id)}
                  onSpinComplete={handleDrawComplete}
                  holdFrozenSlices={
                    revealedPoolIds.has(selectedPool.id) ||
                    pendingBatchPoolIds.has(selectedPool.id)
                  }
                  onCelebrate={handleCelebrate}
                />
              )}
            </div>
          ) : null}
        </section>

        {/* Right Control Deck: Options / Probability / History */}
        <aside className="w-full lg:w-[400px] xl:w-[420px] shrink-0 rounded-3xl border border-white/10 bg-[#0b0e20]/80 p-4 sm:p-5 backdrop-blur-xl shadow-2xl">
          {/* Panel Tab Header */}
          <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-slate-950/70 p-1">
            <button
              type="button"
              onClick={() => setRightTab('options')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                rightTab === 'options'
                  ? 'bg-white/10 text-amber-200 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              签池与概率
            </button>
            <button
              type="button"
              onClick={() => setRightTab('history')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                rightTab === 'history'
                  ? 'bg-white/10 text-amber-200 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              抽签记录
              {state.history.length > 0 && (
                <span className="rounded-full bg-amber-400/20 px-1.5 py-0.2 font-mono text-[10px] text-amber-300">
                  {state.history.length}
                </span>
              )}
            </button>
          </div>

          {!canOperate && roomId && (
            <div className="mb-3 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              当前房间已设为「仅房主可操作」，你可实时观看同步抽签结果。
            </div>
          )}

          {rightTab === 'options' && selectedPool ? (
            <OptionEditor
              key={selectedPool.id}
              pool={selectedPool}
              poolIndex={selectedPoolIndex}
              totalPools={state.pools.length}
              canOperate={canOperate}
              canAddMore={state.pools.length < MAX_POOLS}
              onUpdatePool={(patch) => updatePool(selectedPool.id, patch)}
              onRestoreAll={() => restoreAllOptions(selectedPool.id)}
              onDuplicatePool={handleDuplicateSelectedPool}
              onRemovePool={() => removePool(selectedPool.id)}
            />
          ) : (
            <HistoryPanel
              history={state.history}
              pools={state.pools}
              canOperate={canOperate}
              onClearHistory={clearHistory}
            />
          )}
        </aside>
      </main>

          {/* Celebratory Result Reveal Modal (Single or Multi-Pool Batch) */}
          <ResultModal
            draws={revealedDraws}
            pools={state.pools}
            canOperate={canOperate}
            onClose={() => setRevealedDraws([])}
            onDrawAgainSingle={(poolId) => triggerDraw(poolId)}
            onDrawAgainAll={handleTriggerAll}
            onDisableWinner={disableOption}
          />
        </>
      )}
    </div>
  );
}

export default App;
