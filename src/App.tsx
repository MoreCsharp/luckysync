import { useCallback, useState } from 'react';
import {
  Volume2,
  VolumeX,
  SlidersHorizontal,
  History,
  Sparkles,
  AlertCircle,
  Compass,
  ScrollText,
} from 'lucide-react';
import type { ActiveDraw } from '../shared/types';
import { soundEngine } from './engine/audio';
import { useDrawRoom } from './hooks/useDrawRoom';
import { DRAW_MODES } from './modes/registry';
import { WheelStage } from './modes/wheel/WheelStage';
import { LotsStage } from './modes/lots/LotsStage';
import { OptionEditor } from './components/OptionEditor';
import { RoomBar } from './components/RoomBar';
import { ResultModal } from './components/ResultModal';
import { HistoryPanel } from './components/HistoryPanel';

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
    updateConfig,
    triggerDraw,
    clearHistory,
    restoreAllOptions,
    disableOption,
  } = useDrawRoom();

  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [rightTab, setRightTab] = useState<'options' | 'history'>('options');
  const [revealedDraw, setRevealedDraw] = useState<ActiveDraw | null>(null);
  const [previewModeNotice, setPreviewModeNotice] = useState<string | null>(null);

  const toggleMute = () => {
    const next = !muted;
    soundEngine.setMuted(next);
    setMuted(next);
  };

  const handleSpinComplete = useCallback((draw: ActiveDraw) => {
    setRevealedDraw(draw);
  }, []);

  return (
    <div className="min-h-screen flex flex-col text-slate-100">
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
                  同步抽签
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-400">
                自定义概率 · 多人实时同频开奖
              </p>
            </div>
          </div>

          {/* Draw Mode Switcher (Extensible Plugin Bar) */}
          <nav className="order-3 sm:order-2 flex w-full sm:w-auto items-center justify-center gap-1 rounded-2xl border border-white/10 bg-white/[0.04] p-1">
            {DRAW_MODES.map((m) => {
              const active = state.mode === m.id && m.available;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    if (!m.available) {
                      setPreviewModeNotice(`${m.name}（${m.tagline}）即将上线，当前签池与多人房间将自动无缝兼容！`);
                      window.setTimeout(() => setPreviewModeNotice(null), 4000);
                      return;
                    }
                    if (!canOperate) {
                      setPreviewModeNotice('当前房间仅允许房主切换抽签玩法');
                      window.setTimeout(() => setPreviewModeNotice(null), 3000);
                      return;
                    }
                    setPreviewModeNotice(null);
                    setRevealedDraw(null);
                    updateConfig({ mode: m.id });
                  }}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-amber-400/20 to-rose-500/20 text-amber-200 border border-amber-400/40 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.id === 'wheel' ? (
                    <Compass className="w-3.5 h-3.5" />
                  ) : (
                    <ScrollText className="w-3.5 h-3.5" />
                  )}
                  <span>{m.shortName}</span>
                  {m.badge && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[9px] font-extrabold ${
                        m.available
                          ? 'bg-emerald-400/20 text-emerald-300'
                          : 'bg-white/10 text-slate-400'
                      }`}
                    >
                      {m.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Sound Toggle + Room Bar */}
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
              onChangePermission={(permission) => updateConfig({ permission })}
            />
          </div>
        </div>
      </header>

      {/* Floating Toast Banners */}
      {(toastError || previewModeNotice) && (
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

      {/* Main Content Stage */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:items-start lg:gap-8">
        {/* Left / Center Stage: Luxury Roulette Wheel */}
        <section className="relative flex flex-1 flex-col items-center justify-center rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent p-4 sm:p-6 lg:min-h-[660px] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          {/* Subtle decorative corner glow */}
          <div className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/50 to-transparent" />

          {state.mode === 'lots' ? (
            <LotsStage
              title={state.title}
              options={state.options}
              probabilityMode={state.probabilityMode}
              activeDraw={state.activeDraw}
              clockOffsetMs={clockOffsetMs}
              canOperate={canOperate}
              onTriggerDraw={triggerDraw}
              onDrawComplete={handleSpinComplete}
              holdFrozenSlices={revealedDraw !== null}
            />
          ) : (
            <WheelStage
              title={state.title}
              options={state.options}
              probabilityMode={state.probabilityMode}
              currentRotation={state.currentRotation}
              activeDraw={state.activeDraw}
              clockOffsetMs={clockOffsetMs}
              canOperate={canOperate}
              onTriggerDraw={triggerDraw}
              onSpinComplete={handleSpinComplete}
              holdFrozenSlices={revealedDraw !== null}
            />
          )}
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

          {rightTab === 'options' ? (
            <OptionEditor
              title={state.title}
              options={state.options}
              probabilityMode={state.probabilityMode}
              removeAfterDraw={state.removeAfterDraw}
              canOperate={canOperate}
              onUpdateConfig={updateConfig}
              onRestoreAll={restoreAllOptions}
            />
          ) : (
            <HistoryPanel
              history={state.history}
              canOperate={canOperate}
              onClearHistory={clearHistory}
            />
          )}
        </aside>
      </main>

      {/* Celebratory Result Reveal Modal */}
      <ResultModal
        draw={revealedDraw}
        canOperate={canOperate}
        removeAfterDraw={state.removeAfterDraw}
        onClose={() => setRevealedDraw(null)}
        onSpinAgain={triggerDraw}
        onDisableWinner={disableOption}
      />
    </div>
  );
}

export default App;
