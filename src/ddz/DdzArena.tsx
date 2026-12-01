import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Crown,
  Flame,
  HelpCircle,
  Lightbulb,
  Link2,
  Loader2,
  LogOut,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Table2,
  Trophy,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  X,
  AlertCircle,
  Eye,
  Cpu,
} from 'lucide-react';
import { getHintMoves } from '../../shared/ddz/ai';
import {
  ALL_RANKS,
  analyzeCombo,
  canBeat,
  rankToText,
} from '../../shared/ddz/rules';
import type { Card, HandCombo, Rank, SeatIndex, SeatPlayerView } from '../../shared/ddz/types';
import { soundEngine } from '../engine/audio';
import { useDdzGame } from '../hooks/useDdzGame';
import { PlayingCard } from './PlayingCard';

interface DdzArenaProps {
  externalName?: string;
  onCelebrate: (originX: number, originY: number, color: string) => void;
}

const COUNTER_RANKS: Rank[] = [...ALL_RANKS].reverse();

function formatSeatActionText(seat: SeatPlayerView): string | null {
  if (!seat.lastAction) return null;
  if (seat.lastAction.kind === 'pass') return '不出';
  if (seat.lastAction.kind === 'bid') {
    return seat.lastAction.bid === 0 ? '不叫' : `叫 ${seat.lastAction.bid} 分`;
  }
  return seat.lastAction.combo.label;
}

export function DdzArena({ externalName, onCelebrate }: DdzArenaProps) {
  const {
    table,
    selfId,
    roomId,
    status,
    latencyMs,
    clockOffsetMs,
    mySeatIndex,
    isHost,
    toastError,
    clearToastError,
    createOnlineRoom,
    joinOnlineRoom,
    leaveOnlineRoom,
    startGame,
    bid,
    playCards,
    passTurn,
    toggleTrustee,
    takeSeat,
    leaveSeat,
    resetScores,
  } = useDdzGame(externalName);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hintIndex, setHintIndex] = useState(0);
  const [showCounter, setShowCounter] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [showJoinBox, setShowJoinBox] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [fxBanner, setFxBanner] = useState<{
    id: number;
    title: string;
    subtitle?: string;
    tone: 'gold' | 'bomb' | 'emerald' | 'indigo';
  } | null>(null);
  const [shaking, setShaking] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const dragModeRef = useRef<'select' | 'deselect' | null>(null);
  const lastEventSeqRef = useRef<number>(table.actionSeq);
  const fxTimerRef = useRef<number | null>(null);

  // Perspective seats: bottom = viewer's seat (or seat 0 when spectating)
  const bottomSeatIdx: SeatIndex = mySeatIndex ?? 0;
  const rightSeatIdx = ((bottomSeatIdx + 1) % 3) as SeatIndex;
  const leftSeatIdx = ((bottomSeatIdx + 2) % 3) as SeatIndex;

  const bottomSeat = table.seats[bottomSeatIdx];
  const rightSeat = table.seats[rightSeatIdx];
  const leftSeat = table.seats[leftSeatIdx];

  const myHand: Card[] = useMemo(() => {
    if (mySeatIndex === null) return [];
    return table.seats[mySeatIndex].hand ?? [];
  }, [mySeatIndex, table.seats]);

  const bottomCardIds = useMemo(
    () => new Set(table.bottomCards.map((c) => c.id)),
    [table.bottomCards],
  );

  // Prune selected cards that are no longer in hand
  useEffect(() => {
    const handIdSet = new Set(myHand.map((c) => c.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (handIdSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [myHand]);

  // Reset hint index whenever turn or table combo changes
  useEffect(() => {
    setHintIndex(0);
  }, [table.currentTurn, table.lastCombo, table.phase]);

  // Global pointer-up listener to end card swipe-drag cleanly
  useEffect(() => {
    const endDrag = () => {
      dragModeRef.current = null;
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    return () => {
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
  }, []);

  // Live 1s countdown ticker when multiplayer turnDeadline is active
  useEffect(() => {
    if (!table.turnDeadline) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [table.turnDeadline]);

  const turnSecondsLeft = useMemo(() => {
    if (!table.turnDeadline) return null;
    const serverNow = nowTick + clockOffsetMs;
    const diff = Math.ceil((table.turnDeadline - serverNow) / 1000);
    return Math.max(0, diff);
  }, [table.turnDeadline, nowTick, clockOffsetMs]);

  const triggerBanner = useCallback(
    (
      title: string,
      subtitle: string | undefined,
      tone: 'gold' | 'bomb' | 'emerald' | 'indigo',
      durationMs = 1750,
    ) => {
      setFxBanner({ id: Date.now(), title, subtitle, tone });
      if (fxTimerRef.current !== null) window.clearTimeout(fxTimerRef.current);
      fxTimerRef.current = window.setTimeout(() => setFxBanner(null), durationMs);
    },
    [],
  );

  // React to server/local events for SFX & visual banners
  useEffect(() => {
    const ev = table.lastEvent;
    if (!ev || ev.seq <= lastEventSeqRef.current) return;
    lastEventSeqRef.current = ev.seq;

    switch (ev.kind) {
      case 'deal':
      case 'redeal': {
        soundEngine.playDeal();
        setSelectedIds(new Set());
        if (ev.kind === 'redeal') {
          triggerBanner('三家不叫 · 重新发牌', undefined, 'indigo', 1600);
        }
        break;
      }
      case 'bid': {
        soundEngine.playBid(ev.bid ?? 0);
        break;
      }
      case 'landlord': {
        soundEngine.playStickEject();
        triggerBanner(
          `地主诞生 · ${ev.actorName ?? ''}`,
          `底分 ${ev.bid ?? 1} 分 · 底牌已收入手牌`,
          'gold',
          1900,
        );
        break;
      }
      case 'play': {
        if (ev.comboType === 'rocket') {
          soundEngine.playRocket();
          setShaking(true);
          window.setTimeout(() => setShaking(false), 520);
          triggerBanner('王 炸 !!', `${ev.actorName ?? ''} · 倍数 ×2`, 'bomb', 2100);
        } else if (ev.comboType === 'bomb') {
          soundEngine.playBomb();
          setShaking(true);
          window.setTimeout(() => setShaking(false), 420);
          triggerBanner('炸 弹 !!', `${ev.actorName ?? ''} · 倍数 ×2`, 'bomb', 1900);
        } else if (
          ev.comboType === 'straight' ||
          ev.comboType === 'pair_straight' ||
          ev.comboType === 'airplane' ||
          ev.comboType === 'airplane_singles' ||
          ev.comboType === 'airplane_pairs'
        ) {
          soundEngine.playCardPlay(true);
          triggerBanner(ev.comboLabel ?? '连牌!', ev.actorName, 'emerald', 1350);
        } else {
          soundEngine.playCardPlay(false);
        }
        break;
      }
      case 'pass': {
        soundEngine.playCardPass();
        break;
      }
      case 'win': {
        const myRole = mySeatIndex !== null ? table.seats[mySeatIndex].role : null;
        const iWon = myRole !== null && myRole === ev.winnerRole;
        if (iWon || mySeatIndex === null) {
          soundEngine.playWin();
          onCelebrate(window.innerWidth * 0.5, window.innerHeight * 0.42, '#fbbf24');
        } else {
          soundEngine.playLose();
        }
        if (ev.springType === 'spring') {
          triggerBanner('春 天 !! ×2', '地主一气呵成完胜', 'gold', 2400);
        } else if (ev.springType === 'anti_spring') {
          triggerBanner('反 春 !! ×2', '农民默契绝杀地主', 'emerald', 2400);
        }
        break;
      }
    }
  }, [table.lastEvent, mySeatIndex, table.seats, onCelebrate, triggerBanner]);

  const isMyTurn =
    mySeatIndex !== null &&
    table.currentTurn === mySeatIndex &&
    (table.phase === 'bidding' || table.phase === 'playing');

  const isMyTrustee = mySeatIndex !== null && table.seats[mySeatIndex].trustee;

  const isFreeLead =
    table.phase === 'playing' &&
    mySeatIndex !== null &&
    (table.lastPlaySeat === null || table.lastPlaySeat === mySeatIndex);

  const activeTarget: HandCombo | null =
    table.phase === 'playing' && !isFreeLead ? table.lastCombo : null;

  const selectedCards = useMemo(
    () => myHand.filter((c) => selectedIds.has(c.id)),
    [myHand, selectedIds],
  );

  const selectedCombo = useMemo(() => {
    if (selectedCards.length === 0) return null;
    return analyzeCombo(selectedCards, activeTarget);
  }, [selectedCards, activeTarget]);

  const canSubmitPlay = useMemo(() => {
    if (!isMyTurn || table.phase !== 'playing' || !selectedCombo) return false;
    if (!activeTarget) return true;
    return canBeat(selectedCombo, activeTarget);
  }, [isMyTurn, table.phase, selectedCombo, activeTarget]);

  const hintMoves = useMemo(() => {
    if (!isMyTurn || table.phase !== 'playing') return [];
    return getHintMoves(myHand, activeTarget);
  }, [isMyTurn, table.phase, myHand, activeTarget]);

  const noBeatingMove =
    isMyTurn && table.phase === 'playing' && activeTarget !== null && hintMoves.length === 0;

  // Remaining unseen cards counter (fair: only excludes own hand + public played cards)
  const remainingRankCounts = useMemo(() => {
    const counts = new Map<Rank, number>();
    for (const r of ALL_RANKS) {
      counts.set(r, r === 16 || r === 17 ? 1 : 4);
    }
    for (const c of table.playedCards) {
      counts.set(c.rank, Math.max(0, (counts.get(c.rank) ?? 0) - 1));
    }
    for (const c of myHand) {
      counts.set(c.rank, Math.max(0, (counts.get(c.rank) ?? 0) - 1));
    }
    return counts;
  }, [table.playedCards, myHand]);

  // Card pointer selection handlers (click + drag swipe)
  const handleCardPointerDown = (cardId: string, e: React.PointerEvent) => {
    if (mySeatIndex === null || table.phase === 'waiting' || table.phase === 'finished') return;
    e.preventDefault();
    soundEngine.unlock();
    soundEngine.playCardSelect();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) {
        next.delete(cardId);
        dragModeRef.current = 'deselect';
      } else {
        next.add(cardId);
        dragModeRef.current = 'select';
      }
      return next;
    });
  };

  const handleCardPointerEnter = (cardId: string) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    setSelectedIds((prev) => {
      const has = prev.has(cardId);
      if (mode === 'select' && !has) {
        soundEngine.playCardSelect();
        const next = new Set(prev);
        next.add(cardId);
        return next;
      }
      if (mode === 'deselect' && has) {
        soundEngine.playCardSelect();
        const next = new Set(prev);
        next.delete(cardId);
        return next;
      }
      return prev;
    });
  };

  const handlePlay = () => {
    if (!canSubmitPlay) return;
    soundEngine.unlock();
    const ids = Array.from(selectedIds);
    setSelectedIds(new Set());
    playCards(ids);
  };

  const handlePass = () => {
    if (!isMyTurn || isFreeLead) return;
    soundEngine.unlock();
    setSelectedIds(new Set());
    passTurn();
  };

  const handleHint = () => {
    if (!isMyTurn || table.phase !== 'playing') return;
    soundEngine.unlock();
    if (hintMoves.length === 0) {
      if (!isFreeLead) {
        setSelectedIds(new Set());
        passTurn();
      }
      return;
    }
    const combo = hintMoves[hintIndex % hintMoves.length];
    setHintIndex((i) => i + 1);
    setSelectedIds(new Set(combo.cards.map((c) => c.id)));
    soundEngine.playCardSelect();
  };

  const handleCreateRoom = async () => {
    setCreatingRoom(true);
    try {
      await createOnlineRoom();
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      // ignore
    }
  };

  const humanCount = table.seats.filter((s) => s.kind === 'human').length;
  const aiCount = 3 - humanCount;

  const canStartRound =
    (table.phase === 'waiting' || table.phase === 'finished') &&
    (isHost || mySeatIndex !== null);

  // Helper to render opponent seat panel (left or right)
  const renderOpponent = (seat: SeatPlayerView, side: 'left' | 'right') => {
    const isTurn = table.currentTurn === seat.seat && (table.phase === 'bidding' || table.phase === 'playing');
    const isLandlord = seat.role === 'landlord';
    const isWarning = table.phase === 'playing' && seat.cardCount > 0 && seat.cardCount <= 2;
    const actionText = formatSeatActionText(seat);
    const playedCombo = seat.lastAction?.kind === 'play' ? seat.lastAction.combo : null;
    const canTakeSeatHere =
      roomId !== null &&
      seat.kind === 'ai' &&
      (mySeatIndex === null || table.phase === 'waiting' || table.phase === 'finished');

    return (
      <div
        className={`flex flex-col gap-2.5 ${
          side === 'left' ? 'items-start' : 'items-end'
        }`}
      >
        {/* Player Card Badge */}
        <div
          className={`relative w-full max-w-[215px] rounded-2xl border p-3 backdrop-blur-md transition ${
            isTurn
              ? 'border-amber-400/75 bg-amber-400/12 shadow-[0_0_24px_rgba(251,191,36,0.22)]'
              : 'border-white/10 bg-[#0b0e24]/80'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="relative shrink-0">
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl text-sm font-black text-white shadow-inner"
                style={{ backgroundColor: seat.avatarColor }}
              >
                {seat.kind === 'ai' ? (
                  <Bot className="h-5 w-5" />
                ) : (
                  seat.name.slice(0, 1).toUpperCase()
                )}
              </div>
              {isLandlord && (
                <span
                  title="地主"
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-amber-200 bg-amber-400 text-slate-950 shadow"
                >
                  <Crown className="h-3 w-3" />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-bold text-white">{seat.name}</span>
                {seat.kind === 'ai' ? (
                  <span className="shrink-0 rounded bg-indigo-500/25 px-1.5 py-0.5 text-[9px] font-bold text-indigo-200">
                    AI
                  </span>
                ) : !seat.connected ? (
                  <span className="shrink-0 rounded bg-rose-500/25 px-1.5 py-0.5 text-[9px] font-bold text-rose-200">
                    离线托管
                  </span>
                ) : seat.trustee ? (
                  <span className="shrink-0 rounded bg-amber-500/25 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                    托管
                  </span>
                ) : null}
              </div>

              <div className="mt-1 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">
                  {seat.role === 'landlord'
                    ? '地主'
                    : seat.role === 'farmer'
                      ? '农民'
                      : `座位 ${seat.seat + 1}`}
                </span>
                <span
                  className={`font-mono font-bold ${
                    seat.score > 0
                      ? 'text-emerald-300'
                      : seat.score < 0
                        ? 'text-rose-300'
                        : 'text-slate-300'
                  }`}
                >
                  {seat.score >= 0 ? `+${seat.score}` : seat.score} 分
                </span>
              </div>
            </div>
          </div>

          {/* Card count & Turn status row */}
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
            <div className="flex items-center gap-1.5">
              {table.phase !== 'waiting' && (
                <>
                  <div className="flex -space-x-2">
                    {Array.from({ length: Math.min(3, seat.cardCount) }).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-5 w-3.5 rounded-[3px] border border-amber-300/50 bg-indigo-950"
                      />
                    ))}
                  </div>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-xs font-black ${
                      isWarning
                        ? 'animate-pulse bg-rose-500/25 text-rose-200 border border-rose-400/40'
                        : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {seat.cardCount} 张{seat.cardCount === 1 ? ' · 报单!' : seat.cardCount === 2 ? ' · 报双!' : ''}
                  </span>
                </>
              )}
              {table.phase === 'waiting' && (
                <span className="text-[11px] text-slate-400">
                  {seat.kind === 'ai' ? 'AI 自动补位' : '已准备'}
                </span>
              )}
            </div>

            {isTurn && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-300" />
                {seat.kind === 'ai'
                  ? '思考中'
                  : turnSecondsLeft !== null
                    ? `${turnSecondsLeft}s`
                    : '行动中'}
              </span>
            )}

            {canTakeSeatHere && (
              <button
                type="button"
                onClick={() => takeSeat(seat.seat)}
                className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 transition hover:bg-emerald-500/25 cursor-pointer"
              >
                入座
              </button>
            )}
          </div>
        </div>

        {/* Opponent's Last Play / Bid Bubble */}
        <div
          className={`min-h-[76px] flex flex-col justify-center ${
            side === 'left' ? 'items-start' : 'items-end'
          }`}
        >
          {playedCombo ? (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center -space-x-4 sm:-space-x-5">
                {playedCombo.cards.map((c) => (
                  <PlayingCard key={c.id} card={c} size="sm" />
                ))}
              </div>
              <span className="text-[11px] font-bold text-amber-200/90">
                {playedCombo.label}
              </span>
            </div>
          ) : actionText ? (
            <div className="rounded-xl border border-white/15 bg-slate-900/85 px-3.5 py-1.5 text-xs font-extrabold text-slate-200 shadow-lg">
              {actionText}
            </div>
          ) : null}

          {/* Reveal opponent's remaining hand at round end */}
          {table.phase === 'finished' && seat.hand && seat.hand.length > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              <span className="text-[10px] font-semibold text-slate-400">剩余明牌</span>
              <div className="flex flex-wrap -space-x-3.5">
                {seat.hand.map((c) => (
                  <PlayingCard key={c.id} card={c} size="xs" />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-3 py-4 sm:px-6 sm:py-5">
      {/* Error Toast */}
      {toastError && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-rose-400/40 bg-rose-950/95 px-4 py-2.5 text-xs sm:text-sm font-semibold text-rose-100 shadow-2xl backdrop-blur">
          <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
          <span>{toastError}</span>
          <button
            type="button"
            onClick={clearToastError}
            className="ml-1 text-rose-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Top Dou Dizhu Control & Online Room Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400/25 to-amber-400/25 border border-emerald-400/40 text-amber-300">
              <Table2 className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-black text-white">星境斗地主</h2>
                <span className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  {roomId ? `联机房 · ${humanCount}真人 ${aiCount}AI` : '单机人机 · 1真人 2AI'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                支持 1~3 人同桌联机，空位由 AI 自动补齐 · 第 {Math.max(1, table.roundNumber)} 局
              </p>
            </div>
          </div>

          {/* Multiplier & Base Score Pills */}
          <div className="flex items-center gap-1.5 pl-1">
            <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-xs font-bold text-slate-300">
              底分 <span className="font-mono text-amber-300">{table.baseScore}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-xs font-black text-amber-200">
              <Flame className="h-3.5 w-3.5 text-amber-400" />×{table.multiplier}
            </span>
            {table.bombCount > 0 && (
              <span className="rounded-lg border border-rose-400/35 bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-200">
                炸弹 {table.bombCount}
              </span>
            )}
          </div>
        </div>

        {/* Right: Online Room Actions + Utilities */}
        <div className="flex flex-wrap items-center gap-2">
          {!roomId ? (
            <>
              <button
                type="button"
                onClick={handleCreateRoom}
                disabled={creatingRoom}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-[0_0_18px_rgba(16,185,129,0.35)] transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
              >
                {creatingRoom ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                开启联机牌桌
              </button>

              {showJoinBox ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (joinInput.trim()) {
                      joinOnlineRoom(joinInput);
                      setShowJoinBox(false);
                      setJoinInput('');
                    }
                  }}
                  className="flex items-center gap-1 rounded-xl border border-white/15 bg-slate-900/90 p-1"
                >
                  <input
                    type="text"
                    autoFocus
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                    placeholder="牌桌号"
                    maxLength={16}
                    className="w-24 bg-transparent px-2 py-0.5 font-mono text-xs font-bold uppercase text-white placeholder-slate-500 outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                  >
                    加入
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowJoinBox(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50 hover:text-amber-200 cursor-pointer"
                >
                  <Users className="h-3.5 w-3.5" />
                  加入牌桌
                </button>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 py-1.5">
                {status === 'connected' ? (
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                ) : status === 'connecting' || status === 'reconnecting' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-300" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-rose-400" />
                )}
                <span className="text-[11px] text-emerald-200/80">牌桌</span>
                <span className="font-mono text-xs font-black tracking-wider text-white">
                  {roomId}
                </span>
                {latencyMs !== null && status === 'connected' && (
                  <span className="hidden sm:inline font-mono text-[10px] text-emerald-300/80">
                    {latencyMs}ms
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-400/35 bg-amber-400/10 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-amber-400/20 cursor-pointer"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    已复制链接
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5" />
                    邀请好友
                  </>
                )}
              </button>

              {table.spectators.length > 0 && (
                <span
                  title={table.spectators.map((s) => s.name).join('、')}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-300"
                >
                  <Eye className="h-3.5 w-3.5 text-indigo-300" />
                  旁观 {table.spectators.length}
                </span>
              )}

              <button
                type="button"
                onClick={leaveOnlineRoom}
                title="退出联机并返回单机模式"
                className="inline-flex items-center gap-1 rounded-xl border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                回单机
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowCounter((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              showCounter
                ? 'border-amber-400/45 bg-amber-400/15 text-amber-200'
                : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            记牌器
          </button>

          {isHost && (
            <button
              type="button"
              onClick={resetScores}
              title="清空当前牌桌累计积分"
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-white/25 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              清零积分
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowRules(true)}
            title="斗地主规则与操作提示"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition hover:border-amber-400/40 hover:text-amber-200 cursor-pointer"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Optional Collapsible Card Counter (记牌器) */}
      {showCounter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-[#0a0f26]/90 px-4 py-2.5 backdrop-blur">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
            <Shield className="h-3.5 w-3.5" />
            <span>外牌剩余记牌器</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {COUNTER_RANKS.map((r) => {
              const rem = remainingRankCounts.get(r) ?? 0;
              return (
                <div
                  key={r}
                  className={`flex flex-col items-center rounded-lg border px-2 py-1 min-w-[34px] ${
                    rem === 0
                      ? 'border-white/5 bg-white/[0.02] opacity-35'
                      : r >= 15
                        ? 'border-rose-400/35 bg-rose-500/15'
                        : 'border-white/10 bg-white/[0.05]'
                  }`}
                >
                  <span className="text-[10px] font-bold text-slate-300">{rankToText(r)}</span>
                  <span
                    className={`font-mono text-xs font-black ${
                      rem === 0
                        ? 'text-slate-500'
                        : r >= 15
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                    }`}
                  >
                    {rem}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Felt Poker Table */}
      <section
        className={`relative flex flex-1 flex-col justify-between overflow-hidden rounded-3xl border border-emerald-400/20 bg-[radial-gradient(ellipse_at_50%_38%,rgba(16,85,68,0.42),rgba(9,16,38,0.92)_68%,rgba(6,8,24,0.98))] p-4 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.65)] transition-transform ${
          shaking ? 'translate-x-1 -translate-y-0.5' : ''
        }`}
      >
        {/* Subtle inner golden rim */}
        <div className="pointer-events-none absolute inset-3 rounded-[20px] border border-amber-300/10" />

        {/* Dramatic Center FX Banner */}
        {fxBanner && (
          <div className="pointer-events-none absolute inset-x-0 top-1/3 z-30 flex justify-center px-4">
            <div
              key={fxBanner.id}
              className={`animate-modal-pop rounded-2xl border px-6 py-3 text-center shadow-2xl backdrop-blur-md ${
                fxBanner.tone === 'bomb'
                  ? 'border-rose-400/70 bg-gradient-to-r from-rose-600/90 via-amber-500/90 to-rose-600/90 text-white shadow-[0_0_40px_rgba(244,63,94,0.65)]'
                  : fxBanner.tone === 'gold'
                    ? 'border-amber-300/70 bg-gradient-to-r from-amber-500/85 via-yellow-400/90 to-amber-500/85 text-slate-950 shadow-[0_0_36px_rgba(251,191,36,0.5)]'
                    : fxBanner.tone === 'emerald'
                      ? 'border-emerald-300/60 bg-emerald-950/90 text-emerald-100'
                      : 'border-indigo-300/60 bg-indigo-950/90 text-indigo-100'
              }`}
            >
              <div className="text-lg sm:text-2xl font-black tracking-wide">{fxBanner.title}</div>
              {fxBanner.subtitle && (
                <div className="mt-0.5 text-xs font-bold opacity-90">{fxBanner.subtitle}</div>
              )}
            </div>
          </div>
        )}

        {/* Top Row: Bottom Cards (底牌) & Live Event Ticker */}
        <div className="relative z-10 flex flex-col items-center gap-2">
          <div className="flex items-center gap-2 rounded-2xl border border-amber-400/25 bg-black/35 px-3.5 py-2 backdrop-blur">
            <span className="text-[11px] font-bold text-amber-200/80">底牌</span>
            <div className="flex items-center gap-1.5">
              {table.phase === 'waiting' ? (
                <span className="text-xs text-slate-400">发牌后揭晓 3 张底牌</span>
              ) : table.bottomCardsRevealed && table.bottomCards.length === 3 ? (
                table.bottomCards.map((c) => <PlayingCard key={c.id} card={c} size="xs" />)
              ) : (
                [0, 1, 2].map((i) => <PlayingCard key={i} faceDown size="xs" />)
              )}
            </div>
          </div>

          {table.lastEvent && (
            <div className="rounded-full border border-white/10 bg-black/30 px-3 py-1 text-[11px] font-medium text-slate-300">
              {table.lastEvent.text}
            </div>
          )}
        </div>

        {/* Middle Arena: Left Opponent — Center Table — Right Opponent */}
        <div className="relative z-10 my-4 grid grid-cols-2 gap-3 sm:grid-cols-[1fr_minmax(140px,220px)_1fr] sm:items-center">
          {/* Left Opponent (上家) */}
          <div className="order-1">{renderOpponent(leftSeat, 'left')}</div>

          {/* Center Waiting / Active Status Focal Area */}
          <div className="order-3 col-span-2 flex flex-col items-center justify-center py-2 sm:order-2 sm:col-span-1">
            {table.phase === 'waiting' && (
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="rounded-2xl border border-amber-400/30 bg-black/35 px-4 py-3 backdrop-blur">
                  <div className="text-sm font-black text-amber-200">准备开局</div>
                  <p className="mt-1 text-xs text-slate-300">
                    {roomId
                      ? `当前 ${humanCount} 位真人入座，空位自动由 AI 补齐`
                      : '你 vs 两位策略 AI · 随时可开启联机牌桌'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    startGame();
                  }}
                  disabled={!canStartRound}
                  className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 px-7 py-3 text-sm font-black text-slate-950 shadow-[0_0_30px_rgba(251,191,36,0.45)] transition hover:scale-[1.03] active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  开始发牌
                </button>
              </div>
            )}

            {table.phase === 'bidding' && (
              <div className="rounded-2xl border border-amber-400/30 bg-black/35 px-4 py-2.5 text-center backdrop-blur">
                <div className="text-xs font-bold text-amber-300">叫地主阶段</div>
                <div className="mt-0.5 text-[11px] text-slate-300">
                  当前最高：{table.highestBid > 0 ? `${table.highestBid} 分` : '暂无人叫分'}
                </div>
              </div>
            )}

            {table.phase === 'playing' && (
              <div className="flex flex-col items-center gap-1.5 text-center">
                {bottomSeat.lastAction?.kind === 'play' ? (
                  <>
                    <div className="flex flex-wrap justify-center -space-x-4 sm:-space-x-5">
                      {bottomSeat.lastAction.combo.cards.map((c) => (
                        <PlayingCard key={c.id} card={c} size="sm" />
                      ))}
                    </div>
                    <span className="text-[11px] font-bold text-amber-200">
                      {bottomSeat.lastAction.combo.label}
                    </span>
                  </>
                ) : bottomSeat.lastAction?.kind === 'pass' ? (
                  <div className="rounded-xl border border-white/15 bg-slate-900/80 px-4 py-1.5 text-xs font-extrabold text-slate-300">
                    不出
                  </div>
                ) : (
                  <div className="rounded-full border border-emerald-400/20 bg-black/25 px-3 py-1 text-[11px] text-emerald-200/80">
                    {isFreeLead && isMyTurn
                      ? '轮到你先手出牌'
                      : table.lastCombo
                        ? `待压制：${table.lastCombo.label}`
                        : '牌局进行中'}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Opponent (下家) */}
          <div className="order-2 sm:order-3">{renderOpponent(rightSeat, 'right')}</div>
        </div>

        {/* Bottom Player Action Bar + Interactive Hand */}
        <div className="relative z-20 mt-2 flex flex-col items-center gap-3">
          {/* Spectator Notice if viewer is not seated */}
          {mySeatIndex === null && roomId && (
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-indigo-400/35 bg-indigo-950/75 px-4 py-2 text-xs text-indigo-100">
              <Eye className="h-4 w-4 text-indigo-300" />
              <span>你当前正在旁观牌桌。点击任意 AI 座位旁的「入座」即可上桌接管该位！</span>
            </div>
          )}

          {/* Bidding Controls */}
          {isMyTurn && table.phase === 'bidding' && !isMyTrustee && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  bid(0);
                }}
                className="rounded-xl border border-white/20 bg-slate-900/90 px-4 py-2 text-xs sm:text-sm font-bold text-slate-200 transition hover:bg-slate-800 cursor-pointer"
              >
                不叫
              </button>
              {([1, 2, 3] as const).map((score) => {
                const disabled = score <= table.highestBid;
                return (
                  <button
                    key={score}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      soundEngine.unlock();
                      bid(score);
                    }}
                    className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-black transition cursor-pointer ${
                      disabled
                        ? 'border border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                        : score === 3
                          ? 'bg-gradient-to-r from-amber-400 via-orange-400 to-rose-500 text-slate-950 shadow-[0_0_20px_rgba(251,191,36,0.45)] hover:brightness-110'
                          : 'border border-amber-400/45 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
                    }`}
                  >
                    叫 {score} 分
                  </button>
                );
              })}
            </div>
          )}

          {/* Playing Controls */}
          {isMyTurn && table.phase === 'playing' && !isMyTrustee && (
            <div className="flex flex-col items-center gap-2">
              {/* Live selected combo feedback */}
              {selectedCards.length > 0 && (
                <div
                  className={`rounded-full border px-3 py-0.5 text-[11px] font-bold ${
                    canSubmitPlay
                      ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                      : 'border-rose-400/45 bg-rose-500/20 text-rose-200'
                  }`}
                >
                  {selectedCombo
                    ? canSubmitPlay
                      ? `已选牌型：${selectedCombo.label}`
                      : `${selectedCombo.label}（无法压制上家）`
                    : `已选 ${selectedCards.length} 张（非合法牌型）`}
                </div>
              )}
              {noBeatingMove && selectedCards.length === 0 && (
                <div className="rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-0.5 text-[11px] font-bold text-amber-200">
                  没有能压过上家的牌，请点击「不出」
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2">
                {!isFreeLead && (
                  <button
                    type="button"
                    onClick={handlePass}
                    className={`rounded-xl border px-4 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                      noBeatingMove
                        ? 'border-amber-400 bg-amber-400 text-slate-950 shadow-[0_0_18px_rgba(251,191,36,0.4)] hover:bg-amber-300'
                        : 'border-white/20 bg-slate-900/90 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    不出
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleHint}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/45 bg-indigo-500/20 px-4 py-2 text-xs sm:text-sm font-bold text-indigo-100 transition hover:bg-indigo-500/30 cursor-pointer"
                >
                  <Lightbulb className="h-4 w-4 text-amber-300" />
                  提示
                </button>

                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-300 transition hover:bg-white/10 cursor-pointer"
                  >
                    重选
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canSubmitPlay}
                  onClick={handlePlay}
                  className={`rounded-xl px-6 py-2 text-xs sm:text-sm font-black transition ${
                    canSubmitPlay
                      ? 'bg-gradient-to-r from-emerald-400 via-teal-300 to-amber-300 text-slate-950 shadow-[0_0_24px_rgba(52,211,153,0.45)] hover:brightness-110 cursor-pointer'
                      : 'border border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  出牌
                </button>
              </div>
            </div>
          )}

          {/* Trustee Banner */}
          {isMyTrustee && (table.phase === 'bidding' || table.phase === 'playing') && (
            <div className="flex items-center gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-100">
              <Bot className="h-4 w-4 text-amber-300" />
              <span>AI 正在为你自动托管出牌中…</span>
              <button
                type="button"
                onClick={() => toggleTrustee(false)}
                className="rounded-lg bg-amber-400 px-3 py-1 text-xs font-black text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                取消托管
              </button>
            </div>
          )}

          {/* Player's Overlapping Hand Fan */}
          {mySeatIndex !== null && myHand.length > 0 && (
            <div className="w-full overflow-x-auto pb-2 pt-5">
              <div className="mx-auto flex w-fit items-end justify-center px-4">
                {myHand.map((card, idx) => {
                  const isSelected = selectedIds.has(card.id);
                  const overlapClass =
                    idx === 0
                      ? ''
                      : myHand.length > 15
                        ? '-ml-7 sm:-ml-9 md:-ml-10'
                        : myHand.length > 10
                          ? '-ml-6 sm:-ml-8 md:-ml-9'
                          : '-ml-4 sm:-ml-6';
                  return (
                    <PlayingCard
                      key={card.id}
                      card={card}
                      size="lg"
                      selected={isSelected}
                      isLandlordCard={
                        bottomSeat.role === 'landlord' &&
                        table.bottomCardsRevealed &&
                        bottomCardIds.has(card.id)
                      }
                      onPointerDown={(e) => handleCardPointerDown(card.id, e)}
                      onPointerEnter={() => handleCardPointerEnter(card.id)}
                      className={`${overlapClass} cursor-pointer hover:brightness-105`}
                      style={{ zIndex: idx + 1 }}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* Bottom Player Identity & Utility Strip */}
          <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#080b1f]/85 px-4 py-2.5 backdrop-blur">
            <div className="flex items-center gap-2.5">
              <div className="relative">
                <div
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-sm font-black text-white"
                  style={{ backgroundColor: bottomSeat.avatarColor }}
                >
                  {bottomSeat.kind === 'ai' ? (
                    <Bot className="h-4 w-4" />
                  ) : (
                    bottomSeat.name.slice(0, 1).toUpperCase()
                  )}
                </div>
                {bottomSeat.role === 'landlord' && (
                  <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-amber-200 bg-amber-400 text-slate-950">
                    <Crown className="h-3 w-3" />
                  </span>
                )}
              </div>

              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs sm:text-sm font-bold text-white">
                    {bottomSeat.name}
                  </span>
                  {bottomSeat.id === selfId && (
                    <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                      你
                    </span>
                  )}
                  {bottomSeat.role && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        bottomSeat.role === 'landlord'
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-emerald-500/20 text-emerald-200'
                      }`}
                    >
                      {bottomSeat.role === 'landlord' ? '地主' : '农民'}
                    </span>
                  )}
                  {isMyTurn && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/25 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                      你的回合
                      {turnSecondsLeft !== null ? ` · ${turnSecondsLeft}s` : ''}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">
                  剩余 <span className="font-mono font-bold text-white">{bottomSeat.cardCount}</span> 张 · 累计{' '}
                  <span
                    className={`font-mono font-bold ${
                      bottomSeat.score > 0
                        ? 'text-emerald-300'
                        : bottomSeat.score < 0
                          ? 'text-rose-300'
                          : 'text-slate-200'
                    }`}
                  >
                    {bottomSeat.score >= 0 ? `+${bottomSeat.score}` : bottomSeat.score} 分
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {mySeatIndex !== null &&
                (table.phase === 'bidding' || table.phase === 'playing') && (
                  <button
                    type="button"
                    onClick={() => toggleTrustee()}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      isMyTrustee
                        ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                        : 'border-white/15 bg-white/5 text-slate-300 hover:border-amber-400/40'
                    }`}
                  >
                    <Bot className="h-3.5 w-3.5" />
                    {isMyTrustee ? '已托管' : '托管'}
                  </button>
                )}

              {roomId &&
                mySeatIndex !== null &&
                (table.phase === 'waiting' || table.phase === 'finished') && (
                  <button
                    type="button"
                    onClick={leaveSeat}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:text-white cursor-pointer"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    退座旁观
                  </button>
                )}
            </div>
          </div>
        </div>

        {/* Round Settlement Modal Overlay */}
        {table.phase === 'finished' && table.winnerRole && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div className="animate-modal-pop w-full max-w-md rounded-3xl border border-amber-400/40 bg-[#0b0e24]/95 p-6 text-center shadow-[0_0_60px_rgba(251,191,36,0.28)]">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-rose-500 text-slate-950 shadow-lg">
                <Trophy className="h-7 w-7" />
              </div>

              <h3 className="mt-3 text-2xl font-black text-white">
                {table.winnerRole === 'landlord' ? '地主大获全胜！' : '农民阵营胜利！'}
              </h3>

              <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5 text-xs">
                <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-slate-200">
                  底分 {table.baseScore}
                </span>
                {table.bombCount > 0 && (
                  <span className="rounded-full border border-rose-400/40 bg-rose-500/20 px-2.5 py-0.5 font-bold text-rose-200">
                    炸弹 ×{Math.pow(2, table.bombCount)}
                  </span>
                )}
                {table.springType && (
                  <span className="rounded-full border border-amber-400/50 bg-amber-400/20 px-2.5 py-0.5 font-bold text-amber-200">
                    {table.springType === 'spring' ? '春天 ×2' : '反春 ×2'}
                  </span>
                )}
                <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 font-black text-emerald-200">
                  总倍数 ×{table.multiplier}
                </span>
              </div>

              {/* Scoreboard Breakdown */}
              <div className="mt-4 space-y-2 text-left">
                {table.seats.map((s) => {
                  const delta = table.roundDeltas[s.seat];
                  const isWinner = s.role === table.winnerRole;
                  return (
                    <div
                      key={s.seat}
                      className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
                        isWinner
                          ? 'border-emerald-400/35 bg-emerald-500/10'
                          : 'border-white/10 bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                            s.role === 'landlord'
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-indigo-500/30 text-indigo-200'
                          }`}
                        >
                          {s.role === 'landlord' ? '地主' : '农民'}
                        </span>
                        <span className="truncate text-xs sm:text-sm font-bold text-white">
                          {s.name}
                        </span>
                        {s.kind === 'ai' && (
                          <span className="text-[10px] text-slate-400">AI</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 font-mono text-xs sm:text-sm">
                        <span
                          className={`font-black ${
                            delta >= 0 ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {delta >= 0 ? `+${delta}` : delta}
                        </span>
                        <span className="text-[11px] text-slate-400">总 {s.score}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-5 flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={!canStartRound}
                  onClick={() => {
                    soundEngine.unlock();
                    startGame();
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 px-5 py-3 text-sm font-black text-slate-950 shadow-[0_0_24px_rgba(251,191,36,0.4)] transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  再来一局
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Rules & Controls Help Modal */}
      {showRules && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setShowRules(false)}
        >
          <div
            className="animate-modal-pop w-full max-w-lg rounded-3xl border border-white/15 bg-[#0c1028] p-6 text-slate-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white">斗地主规则与联机说明</h3>
              <button
                type="button"
                onClick={() => setShowRules(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs leading-relaxed text-slate-300">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="font-bold text-amber-200">1. 单机 + 多人混合联机</div>
                <p className="mt-1">
                  默认即可直接单机畅玩（你 + 2 个 AI）。点击「开启联机牌桌」生成房间号并分享链接，支持 1~3 位真人同桌，空余座位自动由 AI 补齐，断线时自动由 AI 托管且重连后无缝恢复手牌。
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="font-bold text-emerald-200">2. 支持的全部牌型</div>
                <p className="mt-1">
                  单张、对子、三张、三带一、三带对、顺子（≥5张至A）、连对（≥3对）、飞机（不带/带单/带对）、四带二（两单/两对）、炸弹（翻倍）、王炸（最大且翻倍）。
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="font-bold text-indigo-200">3. 快捷操作与翻倍</div>
                <p className="mt-1">
                  支持点击或按住拖动连选多张手牌；点击「提示」自动高亮推荐出牌；顶部可展开「记牌器」。春天/反春额外 ×2 倍，每个炸弹或王炸 ×2 倍。
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
