import { chooseAiPlay, decideBid } from './ai';
import { analyzeCombo, canBeat, isBombOrRocket, shuffleDeck, sortCards } from './rules';
import type {
  Card,
  DdzEvent,
  DdzPhase,
  DdzSpectator,
  DdzTableView,
  HandCombo,
  PlayerRole,
  SeatAction,
  SeatIndex,
  SeatPlayerView,
  SpringType,
} from './types';

export interface InternalSeatState {
  seat: SeatIndex;
  kind: 'human' | 'ai';
  id: string;
  name: string;
  avatarColor: string;
  connected: boolean;
  trustee: boolean;
  role: PlayerRole | null;
  score: number;
  hand: Card[];
  bid: number | null;
  lastAction: SeatAction | null;
}

export interface DdzInternalState {
  roomId: string | null;
  hostId: string | null;
  phase: DdzPhase;
  roundNumber: number;
  seats: [InternalSeatState, InternalSeatState, InternalSeatState];
  bottomCards: Card[];
  bottomCardsRevealed: boolean;
  landlordSeat: SeatIndex | null;
  bidStartSeat: SeatIndex;
  bidCount: number;
  redealCount: number;
  currentTurn: SeatIndex | null;
  turnDeadline: number | null;
  highestBid: number;
  highestBidder: SeatIndex | null;
  lastPlaySeat: SeatIndex | null;
  lastCombo: HandCombo | null;
  passCount: number;
  bombCount: number;
  baseScore: number;
  multiplier: number;
  landlordPlayCount: number;
  farmerPlayCount: number;
  winnerRole: PlayerRole | null;
  winnerSeat: SeatIndex | null;
  springType: SpringType;
  roundDeltas: [number, number, number];
  playedCards: Card[];
  actionSeq: number;
  lastEvent: DdzEvent | null;
  updatedAt: number;
}

export const AI_SEAT_PROFILES: Record<
  SeatIndex,
  { id: string; name: string; avatarColor: string }
> = {
  0: { id: 'ai_0', name: '智斗·青龙', avatarColor: '#10b981' },
  1: { id: 'ai_1', name: '智斗·朱雀', avatarColor: '#f59e0b' },
  2: { id: 'ai_2', name: '智斗·玄武', avatarColor: '#6366f1' },
};

export function createAiSeat(seat: SeatIndex, keepScore = 0): InternalSeatState {
  const profile = AI_SEAT_PROFILES[seat];
  return {
    seat,
    kind: 'ai',
    id: profile.id,
    name: profile.name,
    avatarColor: profile.avatarColor,
    connected: true,
    trustee: false,
    role: null,
    score: keepScore,
    hand: [],
    bid: null,
    lastAction: null,
  };
}

export function createInitialDdzState(
  roomId: string | null,
  hostId: string | null,
): DdzInternalState {
  return {
    roomId,
    hostId,
    phase: 'waiting',
    roundNumber: 0,
    seats: [createAiSeat(0), createAiSeat(1), createAiSeat(2)],
    bottomCards: [],
    bottomCardsRevealed: false,
    landlordSeat: null,
    bidStartSeat: 0,
    bidCount: 0,
    redealCount: 0,
    currentTurn: null,
    turnDeadline: null,
    highestBid: 0,
    highestBidder: null,
    lastPlaySeat: null,
    lastCombo: null,
    passCount: 0,
    bombCount: 0,
    baseScore: 1,
    multiplier: 1,
    landlordPlayCount: 0,
    farmerPlayCount: 0,
    winnerRole: null,
    winnerSeat: null,
    springType: null,
    roundDeltas: [0, 0, 0],
    playedCards: [],
    actionSeq: 0,
    lastEvent: null,
    updatedAt: Date.now(),
  };
}

export function seatHumanAt(
  state: DdzInternalState,
  seat: SeatIndex,
  player: { id: string; name: string; avatarColor: string },
): void {
  const prevScore = state.seats[seat].id === player.id ? state.seats[seat].score : 0;
  state.seats[seat] = {
    seat,
    kind: 'human',
    id: player.id,
    name: player.name,
    avatarColor: player.avatarColor,
    connected: true,
    trustee: false,
    role: state.seats[seat].role,
    score: prevScore,
    hand: state.seats[seat].hand,
    bid: state.seats[seat].bid,
    lastAction: state.seats[seat].lastAction,
  };
  state.updatedAt = Date.now();
}

export function findHumanSeat(state: DdzInternalState, playerId: string): SeatIndex | null {
  for (const s of state.seats) {
    if (s.kind === 'human' && s.id === playerId) return s.seat;
  }
  return null;
}

export function countHumanSeats(state: DdzInternalState): number {
  return state.seats.filter((s) => s.kind === 'human').length;
}

function nextEvent(
  state: DdzInternalState,
  event: Omit<DdzEvent, 'seq'>,
): void {
  state.actionSeq += 1;
  state.lastEvent = {
    seq: state.actionSeq,
    ...event,
  };
  state.updatedAt = Date.now();
}

function dealHandsInternal(state: DdzInternalState, isRedeal: boolean): void {
  const deck = shuffleDeck();
  const h0 = sortCards(deck.slice(0, 17));
  const h1 = sortCards(deck.slice(17, 34));
  const h2 = sortCards(deck.slice(34, 51));
  const bottom = sortCards(deck.slice(51, 54));

  const hands: [Card[], Card[], Card[]] = [h0, h1, h2];
  for (let i = 0; i < 3; i++) {
    const s = state.seats[i as SeatIndex];
    s.hand = hands[i];
    s.role = null;
    s.bid = null;
    s.lastAction = null;
  }

  const starter = (Math.floor(Math.random() * 3) as SeatIndex);
  state.phase = 'bidding';
  state.bottomCards = bottom;
  state.bottomCardsRevealed = false;
  state.landlordSeat = null;
  state.bidStartSeat = starter;
  state.bidCount = 0;
  state.currentTurn = starter;
  state.highestBid = 0;
  state.highestBidder = null;
  state.lastPlaySeat = null;
  state.lastCombo = null;
  state.passCount = 0;
  state.bombCount = 0;
  state.baseScore = 1;
  state.multiplier = 1;
  state.landlordPlayCount = 0;
  state.farmerPlayCount = 0;
  state.winnerRole = null;
  state.winnerSeat = null;
  state.springType = null;
  state.roundDeltas = [0, 0, 0];
  state.playedCards = [];

  nextEvent(state, {
    kind: isRedeal ? 'redeal' : 'deal',
    seat: starter,
    actorName: state.seats[starter].name,
    text: isRedeal
      ? '三家均不叫，重新发牌！'
      : `第 ${state.roundNumber} 局发牌完成，由 ${state.seats[starter].name} 先叫地主`,
  });
}

export function startNewRound(state: DdzInternalState): void {
  state.roundNumber += 1;
  state.redealCount = 0;
  dealHandsInternal(state, false);
}

function crownLandlord(state: DdzInternalState, landlordSeat: SeatIndex, bidScore: number): void {
  state.landlordSeat = landlordSeat;
  state.baseScore = Math.max(1, bidScore);
  state.multiplier = state.baseScore;
  state.bottomCardsRevealed = true;

  for (let i = 0; i < 3; i++) {
    const seat = state.seats[i as SeatIndex];
    seat.role = i === landlordSeat ? 'landlord' : 'farmer';
    seat.lastAction = null;
  }

  const landlord = state.seats[landlordSeat];
  landlord.hand = sortCards([...landlord.hand, ...state.bottomCards]);

  state.phase = 'playing';
  state.currentTurn = landlordSeat;
  state.lastPlaySeat = null;
  state.lastCombo = null;
  state.passCount = 0;

  nextEvent(state, {
    kind: 'landlord',
    seat: landlordSeat,
    actorName: landlord.name,
    bid: state.baseScore,
    text: `${landlord.name} 成为地主（底分 ${state.baseScore} 分）`,
  });
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export function applyBid(
  state: DdzInternalState,
  seat: SeatIndex,
  score: 0 | 1 | 2 | 3,
): ActionResult {
  if (state.phase !== 'bidding') {
    return { ok: false, error: '当前不在叫地主阶段' };
  }
  if (state.currentTurn !== seat) {
    return { ok: false, error: '还没轮到你叫地主' };
  }
  if (score !== 0 && (score <= state.highestBid || score > 3)) {
    return { ok: false, error: `叫分必须高于当前最高分（${state.highestBid} 分）` };
  }

  const player = state.seats[seat];
  player.bid = score;
  player.lastAction = { kind: 'bid', bid: score };
  state.bidCount += 1;

  if (score > state.highestBid) {
    state.highestBid = score;
    state.highestBidder = seat;
  }

  // Immediate 3-point crown
  if (score === 3) {
    crownLandlord(state, seat, 3);
    return { ok: true };
  }

  // All 3 players have spoken
  if (state.bidCount >= 3) {
    if (state.highestBidder !== null) {
      crownLandlord(state, state.highestBidder, state.highestBid);
      return { ok: true };
    }
    // Nobody bid -> redeal up to 2 times, otherwise assign starter as 1-point landlord
    if (state.redealCount < 2) {
      state.redealCount += 1;
      dealHandsInternal(state, true);
      return { ok: true };
    }
    crownLandlord(state, state.bidStartSeat, 1);
    return { ok: true };
  }

  const nextSeat = ((seat + 1) % 3) as SeatIndex;
  state.currentTurn = nextSeat;
  nextEvent(state, {
    kind: 'bid',
    seat,
    actorName: player.name,
    bid: score,
    text: score === 0 ? `${player.name} 不叫` : `${player.name} 叫了 ${score} 分`,
  });
  return { ok: true };
}

export function applyPlay(
  state: DdzInternalState,
  seat: SeatIndex,
  cardIds: string[],
): ActionResult {
  if (state.phase !== 'playing') {
    return { ok: false, error: '当前不在出牌阶段' };
  }
  if (state.currentTurn !== seat) {
    return { ok: false, error: '还没轮到你出牌' };
  }
  if (!Array.isArray(cardIds) || cardIds.length === 0) {
    return { ok: false, error: '请选择要出的牌' };
  }

  const uniqueIds = Array.from(new Set(cardIds));
  if (uniqueIds.length !== cardIds.length) {
    return { ok: false, error: '包含重复卡牌' };
  }

  const player = state.seats[seat];
  const cardById = new Map(player.hand.map((c) => [c.id, c]));
  const selectedCards: Card[] = [];
  for (const id of uniqueIds) {
    const card = cardById.get(id);
    if (!card) {
      return { ok: false, error: '所选卡牌不在手牌中' };
    }
    selectedCards.push(card);
  }

  const isFreeLead = state.lastPlaySeat === null || state.lastPlaySeat === seat;
  const target = isFreeLead ? null : state.lastCombo;

  const combo = analyzeCombo(selectedCards, target);
  if (!combo) {
    return { ok: false, error: target ? '所选牌型无法压制上家' : '不合法的出牌牌型' };
  }
  if (target && !canBeat(combo, target)) {
    return { ok: false, error: '所选牌型无法压制上家' };
  }

  // Starting a fresh trick clears stale table actions for readability
  if (isFreeLead) {
    for (const s of state.seats) {
      s.lastAction = null;
    }
  }

  const removeSet = new Set(uniqueIds);
  player.hand = player.hand.filter((c) => !removeSet.has(c.id));
  player.lastAction = { kind: 'play', combo };
  state.playedCards.push(...combo.cards);
  state.lastCombo = combo;
  state.lastPlaySeat = seat;
  state.passCount = 0;

  if (seat === state.landlordSeat) {
    state.landlordPlayCount += 1;
  } else {
    state.farmerPlayCount += 1;
  }

  if (isBombOrRocket(combo.type)) {
    state.bombCount += 1;
    state.multiplier *= 2;
  }

  // Victory check
  if (player.hand.length === 0) {
    const winnerRole: PlayerRole = seat === state.landlordSeat ? 'landlord' : 'farmer';
    let springType: SpringType = null;
    if (winnerRole === 'landlord' && state.farmerPlayCount === 0) {
      springType = 'spring';
      state.multiplier *= 2;
    } else if (winnerRole === 'farmer' && state.landlordPlayCount <= 1) {
      springType = 'anti_spring';
      state.multiplier *= 2;
    }

    const deltas: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const idx = i as SeatIndex;
      const isLL = idx === state.landlordSeat;
      if (winnerRole === 'landlord') {
        deltas[idx] = isLL ? state.multiplier * 2 : -state.multiplier;
      } else {
        deltas[idx] = isLL ? -state.multiplier * 2 : state.multiplier;
      }
      state.seats[idx].score += deltas[idx];
    }

    state.phase = 'finished';
    state.currentTurn = null;
    state.turnDeadline = null;
    state.winnerRole = winnerRole;
    state.winnerSeat = seat;
    state.springType = springType;
    state.roundDeltas = deltas;

    nextEvent(state, {
      kind: 'win',
      seat,
      actorName: player.name,
      comboType: combo.type,
      comboLabel: combo.label,
      springType,
      winnerRole,
      text:
        winnerRole === 'landlord'
          ? `地主 ${player.name} 获胜！${springType === 'spring' ? '（春天 ×2）' : ''}`
          : `农民阵营获胜！${springType === 'anti_spring' ? '（反春 ×2）' : ''}`,
    });
    return { ok: true };
  }

  state.currentTurn = ((seat + 1) % 3) as SeatIndex;
  nextEvent(state, {
    kind: 'play',
    seat,
    actorName: player.name,
    comboType: combo.type,
    comboLabel: combo.label,
    text: `${player.name} 打出 ${combo.label}`,
  });
  return { ok: true };
}

export function applyPass(state: DdzInternalState, seat: SeatIndex): ActionResult {
  if (state.phase !== 'playing') {
    return { ok: false, error: '当前不在出牌阶段' };
  }
  if (state.currentTurn !== seat) {
    return { ok: false, error: '还没轮到你操作' };
  }
  if (state.lastPlaySeat === null || state.lastPlaySeat === seat) {
    return { ok: false, error: '当前由你先手出牌，不能不出' };
  }

  const player = state.seats[seat];
  player.lastAction = { kind: 'pass' };
  state.passCount += 1;

  const nextSeat = ((seat + 1) % 3) as SeatIndex;
  if (state.passCount >= 2 || nextSeat === state.lastPlaySeat) {
    state.lastCombo = null;
    state.lastPlaySeat = null;
    state.passCount = 0;
  }

  state.currentTurn = nextSeat;
  nextEvent(state, {
    kind: 'pass',
    seat,
    actorName: player.name,
    text: `${player.name} 不出`,
  });
  return { ok: true };
}

/**
 * Execute one AI decision for `state.currentTurn` (used for AI seats, trustee mode, or timeout auto-play).
 */
export function executeAiTurn(state: DdzInternalState): ActionResult {
  if (state.currentTurn === null) {
    return { ok: false, error: 'No active turn' };
  }
  const seat = state.currentTurn;
  const player = state.seats[seat];

  if (state.phase === 'bidding') {
    const bid = decideBid(player.hand, state.highestBid);
    return applyBid(state, seat, bid);
  }

  if (state.phase === 'playing') {
    const isFreeLead = state.lastPlaySeat === null || state.lastPlaySeat === seat;
    const target = isFreeLead ? null : state.lastCombo;
    const chosen = chooseAiPlay({
      hand: player.hand,
      target,
      seat,
      landlordSeat: state.landlordSeat ?? 0,
      lastPlaySeat: state.lastPlaySeat,
      seatCardCounts: [
        state.seats[0].hand.length,
        state.seats[1].hand.length,
        state.seats[2].hand.length,
      ],
    });

    if (chosen && chosen.length > 0) {
      const res = applyPlay(
        state,
        seat,
        chosen.map((c) => c.id),
      );
      if (res.ok) return res;
    }

    // Fallback safety: if free lead somehow failed, play smallest single card
    if (isFreeLead && player.hand.length > 0) {
      const smallest = sortCards(player.hand)[player.hand.length - 1];
      return applyPlay(state, seat, [smallest.id]);
    }
    return applyPass(state, seat);
  }

  return { ok: false, error: 'Game is not active' };
}

/**
 * Build a sanitized public view tailored for a specific viewer (anti-cheat: hides other players' hands).
 */
export function buildTableView(
  state: DdzInternalState,
  viewerId: string,
  spectators: DdzSpectator[] = [],
): DdzTableView {
  const revealAll = state.phase === 'finished';

  const seatViews = state.seats.map((s): SeatPlayerView => {
    const canSeeHand = revealAll || (s.kind === 'human' && s.id === viewerId);
    return {
      seat: s.seat,
      kind: s.kind,
      id: s.id,
      name: s.name,
      avatarColor: s.avatarColor,
      connected: s.connected,
      trustee: s.trustee,
      role: s.role,
      score: s.score,
      cardCount: s.hand.length,
      ...(canSeeHand ? { hand: s.hand } : {}),
      bid: s.bid,
      lastAction: s.lastAction,
    };
  }) as [SeatPlayerView, SeatPlayerView, SeatPlayerView];

  return {
    roomId: state.roomId,
    hostId: state.hostId,
    phase: state.phase,
    roundNumber: state.roundNumber,
    seats: seatViews,
    spectators,
    bottomCards: state.bottomCardsRevealed || revealAll ? state.bottomCards : [],
    bottomCardsRevealed: state.bottomCardsRevealed || revealAll,
    landlordSeat: state.landlordSeat,
    currentTurn: state.currentTurn,
    turnDeadline: state.turnDeadline,
    highestBid: state.highestBid,
    highestBidder: state.highestBidder,
    lastPlaySeat: state.lastPlaySeat,
    lastCombo: state.lastCombo,
    passCount: state.passCount,
    bombCount: state.bombCount,
    baseScore: state.baseScore,
    multiplier: state.multiplier,
    winnerRole: state.winnerRole,
    winnerSeat: state.winnerSeat,
    springType: state.springType,
    roundDeltas: [...state.roundDeltas] as [number, number, number],
    playedCards: state.playedCards,
    actionSeq: state.actionSeq,
    lastEvent: state.lastEvent,
    updatedAt: state.updatedAt,
  };
}
