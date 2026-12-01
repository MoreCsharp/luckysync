export type Suit = 'spade' | 'heart' | 'club' | 'diamond' | 'joker';

/**
 * Standard Dou Dizhu ranks:
 * 3..10 = numeric cards
 * 11 = J, 12 = Q, 13 = K, 14 = A, 15 = 2
 * 16 = Small Joker (小王), 17 = Big Joker (大王)
 */
export type Rank =
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17;

export interface Card {
  id: string;
  rank: Rank;
  suit: Suit;
}

export type HandPatternType =
  | 'single'
  | 'pair'
  | 'triple'
  | 'triple_one'
  | 'triple_pair'
  | 'straight'
  | 'pair_straight'
  | 'airplane'
  | 'airplane_singles'
  | 'airplane_pairs'
  | 'four_two_singles'
  | 'four_two_pairs'
  | 'bomb'
  | 'rocket';

export interface HandCombo {
  type: HandPatternType;
  /** Primary comparison rank (e.g., triple rank, highest or lowest of straight - we use lowest rank of the main sequence). */
  mainRank: Rank;
  /** Number of core units (e.g., straight length >= 5, pair_straight pairs >= 3, airplane triples >= 2, else 1). */
  length: number;
  cards: Card[];
  label: string;
}

export type SeatIndex = 0 | 1 | 2;

export type DdzPhase = 'waiting' | 'bidding' | 'playing' | 'finished';

export type PlayerRole = 'landlord' | 'farmer';

export type SpringType = 'spring' | 'anti_spring' | null;

export type SeatAction =
  | { kind: 'bid'; bid: number }
  | { kind: 'play'; combo: HandCombo }
  | { kind: 'pass' };

export interface SeatPlayerView {
  seat: SeatIndex;
  kind: 'human' | 'ai';
  id: string;
  name: string;
  avatarColor: string;
  connected: boolean;
  trustee: boolean;
  role: PlayerRole | null;
  score: number;
  cardCount: number;
  /** Only included for the viewing player's own seat, or for all seats once phase === 'finished'. */
  hand?: Card[];
  bid: number | null;
  lastAction: SeatAction | null;
}

export interface DdzSpectator {
  id: string;
  name: string;
  avatarColor: string;
}

export interface DdzEvent {
  seq: number;
  kind: 'deal' | 'bid' | 'landlord' | 'play' | 'pass' | 'win' | 'redeal';
  seat?: SeatIndex;
  actorName?: string;
  bid?: number;
  comboType?: HandPatternType;
  comboLabel?: string;
  springType?: SpringType;
  winnerRole?: PlayerRole | null;
  text: string;
}

export interface DdzTableView {
  roomId: string | null;
  hostId: string | null;
  phase: DdzPhase;
  roundNumber: number;
  seats: [SeatPlayerView, SeatPlayerView, SeatPlayerView];
  spectators: DdzSpectator[];
  bottomCards: Card[];
  bottomCardsRevealed: boolean;
  landlordSeat: SeatIndex | null;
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
  winnerRole: PlayerRole | null;
  winnerSeat: SeatIndex | null;
  springType: SpringType;
  roundDeltas: [number, number, number];
  /** Cards played so far this round (used by card-counter helper). */
  playedCards: Card[];
  actionSeq: number;
  lastEvent: DdzEvent | null;
  updatedAt: number;
}

export type DdzClientMessage =
  | { type: 'ping'; clientTime: number }
  | { type: 'rename'; name: string }
  | { type: 'take_seat'; seat: SeatIndex }
  | { type: 'leave_seat' }
  | { type: 'start_game' }
  | { type: 'bid'; score: 0 | 1 | 2 | 3 }
  | { type: 'play'; cardIds: string[] }
  | { type: 'pass' }
  | { type: 'toggle_trustee'; enabled?: boolean }
  | { type: 'reset_scores' };

export type DdzServerMessage =
  | { type: 'welcome'; selfId: string; state: DdzTableView; serverTime: number }
  | { type: 'state_sync'; state: DdzTableView; serverTime: number }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'error'; code: string; message: string };
