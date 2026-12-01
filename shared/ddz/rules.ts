import type { Card, HandCombo, HandPatternType, Rank, Suit } from './types';

export const ALL_RANKS: Rank[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

export const STANDARD_SUITS: Suit[] = ['spade', 'heart', 'club', 'diamond'];

const SUIT_ORDER: Record<Suit, number> = {
  joker: 5,
  spade: 4,
  heart: 3,
  club: 2,
  diamond: 1,
};

export function rankToText(rank: Rank): string {
  switch (rank) {
    case 11:
      return 'J';
    case 12:
      return 'Q';
    case 13:
      return 'K';
    case 14:
      return 'A';
    case 15:
      return '2';
    case 16:
      return '小王';
    case 17:
      return '大王';
    default:
      return String(rank);
  }
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (let r = 3; r <= 15; r++) {
    const rank = r as Rank;
    for (const suit of STANDARD_SUITS) {
      const suitPrefix = suit[0].toUpperCase();
      deck.push({
        id: `${suitPrefix}${rank}`,
        rank,
        suit,
      });
    }
  }
  deck.push({ id: 'SJ', rank: 16, suit: 'joker' });
  deck.push({ id: 'BJ', rank: 17, suit: 'joker' });
  return deck;
}

function randomUint32(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0];
  }
  return Math.floor(Math.random() * 0x100000000);
}

export function shuffleDeck(cards?: Card[]): Card[] {
  const arr = (cards ? [...cards] : createDeck()).slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomUint32() % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** Sort descending by rank, then suit (spade > heart > club > diamond). */
export function sortCards(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    return SUIT_ORDER[b.suit] - SUIT_ORDER[a.suit];
  });
}

export function formatComboLabel(
  type: HandPatternType,
  mainRank: Rank,
  length: number,
): string {
  const r = rankToText(mainRank);
  switch (type) {
    case 'single':
      return `单张 ${r}`;
    case 'pair':
      return `对 ${r}`;
    case 'triple':
      return `三个 ${r}`;
    case 'triple_one':
      return `三带一 (${r})`;
    case 'triple_pair':
      return `三带对 (${r})`;
    case 'straight':
      return `${length}张顺子 (${r}~${rankToText((mainRank + length - 1) as Rank)})`;
    case 'pair_straight':
      return `${length}连对 (${r}~${rankToText((mainRank + length - 1) as Rank)})`;
    case 'airplane':
      return `${length}连飞机`;
    case 'airplane_singles':
      return `飞机带单`;
    case 'airplane_pairs':
      return `飞机带对`;
    case 'four_two_singles':
      return `四带二 (${r})`;
    case 'four_two_pairs':
      return `四带两对 (${r})`;
    case 'bomb':
      return `炸弹 ${r}!!`;
    case 'rocket':
      return '王炸!!';
  }
}

function groupCardsByRank(cards: Card[]): Map<Rank, Card[]> {
  const map = new Map<Rank, Card[]>();
  for (const card of sortCards(cards)) {
    const list = map.get(card.rank);
    if (list) {
      list.push(card);
    } else {
      map.set(card.rank, [card]);
    }
  }
  return map;
}

function areConsecutive(ranksAsc: Rank[]): boolean {
  for (let i = 1; i < ranksAsc.length; i++) {
    if (ranksAsc[i] !== ranksAsc[i - 1] + 1) return false;
  }
  return true;
}

function orderMainThenWings(cards: Card[], mainRanks: Set<Rank>, mainCountPerRank: number): Card[] {
  const sorted = sortCards(cards);
  const main: Card[] = [];
  const wings: Card[] = [];
  const taken = new Map<Rank, number>();

  for (const c of sorted) {
    const used = taken.get(c.rank) ?? 0;
    if (mainRanks.has(c.rank) && used < mainCountPerRank) {
      main.push(c);
      taken.set(c.rank, used + 1);
    } else {
      wings.push(c);
    }
  }
  return [...main, ...wings];
}

/**
 * Find all valid Dou Dizhu combo interpretations for a set of cards.
 * Ordered by natural preference (rocket, bomb, pure sequence, etc.).
 */
export function analyzeAllCombos(cards: Card[]): HandCombo[] {
  const n = cards.length;
  if (n === 0) return [];

  const results: HandCombo[] = [];
  const groups = groupCardsByRank(cards);
  const ranksAsc = Array.from(groups.keys()).sort((a, b) => a - b);
  const counts = ranksAsc.map((r) => groups.get(r)!.length);

  const pushCombo = (
    type: HandPatternType,
    mainRank: Rank,
    length: number,
    orderedCards: Card[],
  ) => {
    results.push({
      type,
      mainRank,
      length,
      cards: orderedCards,
      label: formatComboLabel(type, mainRank, length),
    });
  };

  // 1. Single
  if (n === 1) {
    const sorted = sortCards(cards);
    pushCombo('single', sorted[0].rank, 1, sorted);
    return results;
  }

  // 2. Rocket or Pair
  if (n === 2) {
    if (groups.has(16) && groups.has(17)) {
      pushCombo('rocket', 17, 1, sortCards(cards));
      return results;
    }
    if (ranksAsc.length === 1) {
      pushCombo('pair', ranksAsc[0], 1, sortCards(cards));
    }
    return results;
  }

  // 3. Triple
  if (n === 3) {
    if (ranksAsc.length === 1) {
      pushCombo('triple', ranksAsc[0], 1, sortCards(cards));
    }
    return results;
  }

  // 4. Bomb or Triple + 1
  if (n === 4) {
    if (ranksAsc.length === 1) {
      pushCombo('bomb', ranksAsc[0], 1, sortCards(cards));
      return results;
    }
    if (ranksAsc.length === 2) {
      const tripleRank = ranksAsc.find((r) => groups.get(r)!.length === 3);
      if (tripleRank !== undefined) {
        pushCombo(
          'triple_one',
          tripleRank,
          1,
          orderMainThenWings(cards, new Set([tripleRank]), 3),
        );
      }
    }
    return results;
  }

  // 5. Triple + Pair (5 cards)
  if (n === 5 && ranksAsc.length === 2) {
    const tripleRank = ranksAsc.find((r) => groups.get(r)!.length === 3);
    const pairRank = ranksAsc.find((r) => groups.get(r)!.length === 2);
    if (tripleRank !== undefined && pairRank !== undefined) {
      pushCombo(
        'triple_pair',
        tripleRank,
        1,
        orderMainThenWings(cards, new Set([tripleRank]), 3),
      );
    }
  }

  // 6. Straight (>= 5, all singles, max rank <= A(14))
  if (n >= 5 && ranksAsc.length === n && ranksAsc[ranksAsc.length - 1] <= 14 && areConsecutive(ranksAsc)) {
    pushCombo('straight', ranksAsc[0], n, sortCards(cards));
  }

  // 7. Pair Straight (>= 6, even, all pairs, max rank <= A(14))
  if (
    n >= 6 &&
    n % 2 === 0 &&
    counts.every((c) => c === 2) &&
    ranksAsc[ranksAsc.length - 1] <= 14 &&
    areConsecutive(ranksAsc)
  ) {
    pushCombo('pair_straight', ranksAsc[0], n / 2, sortCards(cards));
  }

  // 8. Pure Airplane (3*k, k >= 2, all triples, max rank <= A(14))
  if (
    n >= 6 &&
    n % 3 === 0 &&
    counts.every((c) => c === 3) &&
    ranksAsc[ranksAsc.length - 1] <= 14 &&
    areConsecutive(ranksAsc)
  ) {
    pushCombo('airplane', ranksAsc[0], n / 3, sortCards(cards));
  }

  // 9. Airplane + Singles (4*k, k >= 2)
  if (n >= 8 && n % 4 === 0) {
    const k = n / 4;
    const candidateTriples = ranksAsc.filter((r) => r <= 14 && groups.get(r)!.length >= 3);
    // Check all contiguous runs of length k (prefer highest mainRank if multiple)
    for (let i = candidateTriples.length - k; i >= 0; i--) {
      const slice = candidateTriples.slice(i, i + k);
      if (areConsecutive(slice)) {
        const mainSet = new Set(slice);
        // Prevent treating a bomb + rocket? Standard DDZ allows any k single cards as wings.
        pushCombo(
          'airplane_singles',
          slice[0],
          k,
          orderMainThenWings(cards, mainSet, 3),
        );
      }
    }
  }

  // 10. Airplane + Pairs (5*k, k >= 2)
  if (n >= 10 && n % 5 === 0) {
    const k = n / 5;
    const candidateTriples = ranksAsc.filter((r) => r <= 14 && groups.get(r)!.length >= 3);
    for (let i = candidateTriples.length - k; i >= 0; i--) {
      const slice = candidateTriples.slice(i, i + k);
      if (!areConsecutive(slice)) continue;
      const mainSet = new Set(slice);
      // Remaining cards must all be pairs (even counts for every rank)
      let validPairs = true;
      let pairCount = 0;
      for (const r of ranksAsc) {
        const rem = groups.get(r)!.length - (mainSet.has(r) ? 3 : 0);
        if (rem < 0 || rem % 2 !== 0) {
          validPairs = false;
          break;
        }
        pairCount += rem / 2;
      }
      if (validPairs && pairCount === k) {
        pushCombo(
          'airplane_pairs',
          slice[0],
          k,
          orderMainThenWings(cards, mainSet, 3),
        );
      }
    }
  }

  // 11. Four + 2 Singles (6 cards)
  if (n === 6) {
    const quadRank = ranksAsc.find((r) => groups.get(r)!.length === 4);
    if (quadRank !== undefined) {
      pushCombo(
        'four_two_singles',
        quadRank,
        1,
        orderMainThenWings(cards, new Set([quadRank]), 4),
      );
    }
  }

  // 12. Four + 2 Pairs (8 cards)
  if (n === 8) {
    const quadRanks = ranksAsc.filter((r) => groups.get(r)!.length === 4).sort((a, b) => b - a);
    for (const quadRank of quadRanks) {
      let valid = true;
      let pairs = 0;
      for (const r of ranksAsc) {
        const rem = groups.get(r)!.length - (r === quadRank ? 4 : 0);
        if (rem % 2 !== 0) {
          valid = false;
          break;
        }
        pairs += rem / 2;
      }
      if (valid && pairs === 2) {
        pushCombo(
          'four_two_pairs',
          quadRank,
          1,
          orderMainThenWings(cards, new Set([quadRank]), 4),
        );
      }
    }
  }

  return results;
}

export function canBeat(candidate: HandCombo, target: HandCombo): boolean {
  if (candidate.type === 'rocket') return true;
  if (target.type === 'rocket') return false;

  if (candidate.type === 'bomb') {
    if (target.type !== 'bomb') return true;
    return candidate.mainRank > target.mainRank;
  }

  if (target.type === 'bomb') return false;

  return (
    candidate.type === target.type &&
    candidate.length === target.length &&
    candidate.mainRank > target.mainRank
  );
}

/**
 * Analyze cards as a single Dou Dizhu combo.
 * If `target` is provided, returns the interpretation that beats `target` (if any),
 * resolving ambiguous patterns like 333444555666 (4-airplane vs 3-airplane + 3 singles).
 */
export function analyzeCombo(cards: Card[], target?: HandCombo | null): HandCombo | null {
  const all = analyzeAllCombos(cards);
  if (all.length === 0) return null;
  if (!target) return all[0];
  const beating = all.find((c) => canBeat(c, target));
  return beating ?? null;
}

export function isBombOrRocket(type: HandPatternType): boolean {
  return type === 'bomb' || type === 'rocket';
}
