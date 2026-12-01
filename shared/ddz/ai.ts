import { analyzeCombo, canBeat, formatComboLabel, isBombOrRocket, sortCards } from './rules';
import type { Card, HandCombo, Rank, SeatIndex } from './types';

function groupByRank(cards: Card[]): Map<Rank, Card[]> {
  const map = new Map<Rank, Card[]>();
  for (const card of sortCards(cards)) {
    const arr = map.get(card.rank);
    if (arr) arr.push(card);
    else map.set(card.rank, [card]);
  }
  return map;
}

function sortedRanksAsc(groups: Map<Rank, Card[]>): Rank[] {
  return Array.from(groups.keys()).sort((a, b) => a - b);
}

/**
 * Evaluate hand strength for bidding (0 = pass, 1..3 = bid score).
 */
export function decideBid(hand: Card[], highestBid: number): 0 | 1 | 2 | 3 {
  const groups = groupByRank(hand);
  let score = 0;

  const hasSJ = groups.has(16);
  const hasBJ = groups.has(17);
  if (hasBJ) score += 4.2;
  if (hasSJ) score += 3.0;
  if (hasBJ && hasSJ) score += 2.8; // Rocket bonus

  const twos = groups.get(15)?.length ?? 0;
  score += twos * 2.1;

  const aces = groups.get(14)?.length ?? 0;
  score += aces * 0.85;

  let bombCount = 0;
  let tripleCount = 0;
  for (const [rank, list] of groups) {
    if (list.length === 4) {
      bombCount++;
      score += rank >= 12 ? 4.2 : 3.4;
    } else if (list.length === 3 && rank >= 10) {
      tripleCount++;
      score += 0.9;
    }
  }

  // Straight potential bonus
  const singleRanks = sortedRanksAsc(groups).filter((r) => r <= 14);
  let run = 1;
  let longestRun = 1;
  for (let i = 1; i < singleRanks.length; i++) {
    if (singleRanks[i] === singleRanks[i - 1] + 1) {
      run++;
      if (run > longestRun) longestRun = run;
    } else {
      run = 1;
    }
  }
  if (longestRun >= 6) score += 1.2;

  // Small randomness so AI feels lively
  score += (Math.random() - 0.5) * 0.6;

  // Determine desired bid
  let desired: 0 | 1 | 2 | 3 = 0;
  if (score >= 10.5 || (hasBJ && hasSJ && twos >= 1) || bombCount >= 2) {
    desired = 3;
  } else if (score >= 7.6 || (bombCount >= 1 && (hasBJ || twos >= 2)) || tripleCount >= 2 && twos >= 2) {
    desired = 2;
  } else if (score >= 5.2) {
    desired = 1;
  }

  if (desired > highestBid) {
    return desired;
  }
  return 0;
}

/**
 * Pick `count` lowest-cost single wing cards excluding `excludedRanks`.
 * Prefers true singletons over breaking pairs/triples/bombs.
 */
function pickSingleWings(
  groups: Map<Rank, Card[]>,
  excludedRanks: Set<Rank>,
  count: number,
  avoidBig = true,
): Card[] | null {
  const ranksAsc = sortedRanksAsc(groups).filter((r) => !excludedRanks.has(r));
  // Order candidates by least destructive group size: 1 -> 2 -> 3 -> 4
  const buckets: Card[][] = [[], [], [], []];
  for (const r of ranksAsc) {
    const list = groups.get(r)!;
    // Don't split rocket as a wing unless forced
    if (avoidBig && (r === 16 || r === 17) && groups.has(16) && groups.has(17)) {
      buckets[3].push(...list);
      continue;
    }
    const idx = Math.min(3, list.length - 1);
    buckets[idx].push(...list);
  }

  const chosen: Card[] = [];
  for (const bucket of buckets) {
    for (const card of bucket) {
      if (chosen.length >= count) break;
      chosen.push(card);
    }
    if (chosen.length >= count) break;
  }
  return chosen.length === count ? chosen : null;
}

/**
 * Pick `count` lowest-cost pair wings excluding `excludedRanks`.
 * Prefers natural pairs over breaking triples/bombs.
 */
function pickPairWings(
  groups: Map<Rank, Card[]>,
  excludedRanks: Set<Rank>,
  count: number,
): Card[] | null {
  const ranksAsc = sortedRanksAsc(groups).filter((r) => !excludedRanks.has(r));
  const pairsByPriority: Card[][] = [];
  for (const size of [2, 3, 4]) {
    for (const r of ranksAsc) {
      const list = groups.get(r)!;
      if (list.length === size) {
        pairsByPriority.push(list.slice(0, 2));
        if (size === 4 && pairsByPriority.length < count) {
          pairsByPriority.push(list.slice(2, 4));
        }
      }
    }
  }
  if (pairsByPriority.length < count) return null;
  return pairsByPriority.slice(0, count).flat();
}

/**
 * Enumerate legal combos from `hand` that beat `target`, ordered from least destructive / weakest to strongest.
 */
export function findBeatingMoves(hand: Card[], target: HandCombo): HandCombo[] {
  if (target.type === 'rocket') return [];

  const groups = groupByRank(hand);
  const ranksAsc = sortedRanksAsc(groups);
  const regularMoves: Array<{ combo: HandCombo; penalty: number }> = [];
  const bombMoves: HandCombo[] = [];

  const hasRocket = groups.has(16) && groups.has(17);

  const groupBreakPenalty = (rank: Rank, take: number): number => {
    const size = groups.get(rank)?.length ?? 0;
    if (size === take) return 0;
    if (size === 4) return 40; // breaking a bomb is very costly
    if (size === 3) return take === 1 ? 12 : 8;
    if (size === 2 && take === 1) return 6;
    return 2;
  };

  // 1. Same-type beating moves (unless target is bomb)
  if (target.type !== 'bomb') {
    switch (target.type) {
      case 'single': {
        for (const r of ranksAsc) {
          if (r <= target.mainRank) continue;
          const cards = [groups.get(r)![0]];
          let penalty = groupBreakPenalty(r, 1);
          if ((r === 16 || r === 17) && hasRocket) penalty += 25;
          regularMoves.push({
            combo: {
              type: 'single',
              mainRank: r,
              length: 1,
              cards,
              label: formatComboLabel('single', r, 1),
            },
            penalty,
          });
        }
        break;
      }

      case 'pair': {
        for (const r of ranksAsc) {
          if (r <= target.mainRank) continue;
          const list = groups.get(r)!;
          if (list.length < 2) continue;
          regularMoves.push({
            combo: {
              type: 'pair',
              mainRank: r,
              length: 1,
              cards: list.slice(0, 2),
              label: formatComboLabel('pair', r, 1),
            },
            penalty: groupBreakPenalty(r, 2),
          });
        }
        break;
      }

      case 'triple': {
        for (const r of ranksAsc) {
          if (r <= target.mainRank) continue;
          const list = groups.get(r)!;
          if (list.length < 3) continue;
          regularMoves.push({
            combo: {
              type: 'triple',
              mainRank: r,
              length: 1,
              cards: list.slice(0, 3),
              label: formatComboLabel('triple', r, 1),
            },
            penalty: groupBreakPenalty(r, 3),
          });
        }
        break;
      }

      case 'triple_one': {
        for (const r of ranksAsc) {
          if (r <= target.mainRank) continue;
          const list = groups.get(r)!;
          if (list.length < 3) continue;
          const wing = pickSingleWings(groups, new Set([r]), 1);
          if (!wing) continue;
          const comboCards = [...list.slice(0, 3), ...wing];
          const penalty =
            groupBreakPenalty(r, 3) + groupBreakPenalty(wing[0].rank, 1);
          regularMoves.push({
            combo: {
              type: 'triple_one',
              mainRank: r,
              length: 1,
              cards: comboCards,
              label: formatComboLabel('triple_one', r, 1),
            },
            penalty,
          });
        }
        break;
      }

      case 'triple_pair': {
        for (const r of ranksAsc) {
          if (r <= target.mainRank) continue;
          const list = groups.get(r)!;
          if (list.length < 3) continue;
          const wing = pickPairWings(groups, new Set([r]), 1);
          if (!wing) continue;
          const comboCards = [...list.slice(0, 3), ...wing];
          const penalty =
            groupBreakPenalty(r, 3) + groupBreakPenalty(wing[0].rank, 2);
          regularMoves.push({
            combo: {
              type: 'triple_pair',
              mainRank: r,
              length: 1,
              cards: comboCards,
              label: formatComboLabel('triple_pair', r, 1),
            },
            penalty,
          });
        }
        break;
      }

      case 'straight': {
        const len = target.length;
        for (let start = target.mainRank + 1; start + len - 1 <= 14; start++) {
          let ok = true;
          const chosen: Card[] = [];
          let penalty = 0;
          for (let r = start; r < start + len; r++) {
            const list = groups.get(r as Rank);
            if (!list || list.length < 1) {
              ok = false;
              break;
            }
            chosen.push(list[0]);
            penalty += groupBreakPenalty(r as Rank, 1);
          }
          if (ok) {
            regularMoves.push({
              combo: {
                type: 'straight',
                mainRank: start as Rank,
                length: len,
                cards: sortCards(chosen),
                label: formatComboLabel('straight', start as Rank, len),
              },
              penalty,
            });
          }
        }
        break;
      }

      case 'pair_straight': {
        const len = target.length;
        for (let start = target.mainRank + 1; start + len - 1 <= 14; start++) {
          let ok = true;
          const chosen: Card[] = [];
          let penalty = 0;
          for (let r = start; r < start + len; r++) {
            const list = groups.get(r as Rank);
            if (!list || list.length < 2) {
              ok = false;
              break;
            }
            chosen.push(...list.slice(0, 2));
            penalty += groupBreakPenalty(r as Rank, 2);
          }
          if (ok) {
            regularMoves.push({
              combo: {
                type: 'pair_straight',
                mainRank: start as Rank,
                length: len,
                cards: sortCards(chosen),
                label: formatComboLabel('pair_straight', start as Rank, len),
              },
              penalty,
            });
          }
        }
        break;
      }

      case 'airplane':
      case 'airplane_singles':
      case 'airplane_pairs': {
        const len = target.length;
        for (let start = target.mainRank + 1; start + len - 1 <= 14; start++) {
          let ok = true;
          const mainCards: Card[] = [];
          const mainSet = new Set<Rank>();
          let penalty = 0;
          for (let r = start; r < start + len; r++) {
            const list = groups.get(r as Rank);
            if (!list || list.length < 3) {
              ok = false;
              break;
            }
            mainSet.add(r as Rank);
            mainCards.push(...list.slice(0, 3));
            penalty += groupBreakPenalty(r as Rank, 3);
          }
          if (!ok) continue;

          if (target.type === 'airplane') {
            regularMoves.push({
              combo: {
                type: 'airplane',
                mainRank: start as Rank,
                length: len,
                cards: sortCards(mainCards),
                label: formatComboLabel('airplane', start as Rank, len),
              },
              penalty,
            });
          } else if (target.type === 'airplane_singles') {
            const wings = pickSingleWings(groups, mainSet, len);
            if (wings) {
              regularMoves.push({
                combo: {
                  type: 'airplane_singles',
                  mainRank: start as Rank,
                  length: len,
                  cards: [...sortCards(mainCards), ...wings],
                  label: formatComboLabel('airplane_singles', start as Rank, len),
                },
                penalty,
              });
            }
          } else {
            const wings = pickPairWings(groups, mainSet, len);
            if (wings) {
              regularMoves.push({
                combo: {
                  type: 'airplane_pairs',
                  mainRank: start as Rank,
                  length: len,
                  cards: [...sortCards(mainCards), ...wings],
                  label: formatComboLabel('airplane_pairs', start as Rank, len),
                },
                penalty,
              });
            }
          }
        }
        break;
      }

      case 'four_two_singles': {
        for (const r of ranksAsc) {
          if (r <= target.mainRank) continue;
          const list = groups.get(r)!;
          if (list.length < 4) continue;
          const wings = pickSingleWings(groups, new Set([r]), 2);
          if (!wings) continue;
          regularMoves.push({
            combo: {
              type: 'four_two_singles',
              mainRank: r,
              length: 1,
              cards: [...list, ...wings],
              label: formatComboLabel('four_two_singles', r, 1),
            },
            penalty: 10,
          });
        }
        break;
      }

      case 'four_two_pairs': {
        for (const r of ranksAsc) {
          if (r <= target.mainRank) continue;
          const list = groups.get(r)!;
          if (list.length < 4) continue;
          const wings = pickPairWings(groups, new Set([r]), 2);
          if (!wings) continue;
          regularMoves.push({
            combo: {
              type: 'four_two_pairs',
              mainRank: r,
              length: 1,
              cards: [...list, ...wings],
              label: formatComboLabel('four_two_pairs', r, 1),
            },
            penalty: 10,
          });
        }
        break;
      }
    }
  }

  // Sort regular moves: non-destructive first, then smallest rank first
  regularMoves.sort((a, b) => {
    const scoreA = a.penalty * 2 + a.combo.mainRank;
    const scoreB = b.penalty * 2 + b.combo.mainRank;
    if (scoreA !== scoreB) return scoreA - scoreB;
    return a.combo.mainRank - b.combo.mainRank;
  });

  // 2. Bombs
  for (const r of ranksAsc) {
    const list = groups.get(r)!;
    if (list.length === 4) {
      if (target.type !== 'bomb' || r > target.mainRank) {
        bombMoves.push({
          type: 'bomb',
          mainRank: r,
          length: 1,
          cards: list.slice(),
          label: formatComboLabel('bomb', r, 1),
        });
      }
    }
  }

  // 3. Rocket
  if (hasRocket) {
    bombMoves.push({
      type: 'rocket',
      mainRank: 17,
      length: 1,
      cards: [groups.get(17)![0], groups.get(16)![0]],
      label: formatComboLabel('rocket', 17, 1),
    });
  }

  return [...regularMoves.map((m) => m.combo), ...bombMoves];
}

/**
 * Decompose hand into sensible candidate lead combos.
 */
function buildLeadCandidates(hand: Card[]): HandCombo[] {
  const combos: HandCombo[] = [];

  // Whole-hand win check first!
  const whole = analyzeCombo(hand);
  if (whole) {
    return [whole];
  }

  const remaining = new Map<Rank, Card[]>();
  for (const [r, list] of groupByRank(hand)) {
    remaining.set(r, list.slice());
  }

  const hasRocket = remaining.has(16) && remaining.has(17);
  const bombs: HandCombo[] = [];

  // Pull out rocket & bombs to preserve them for late-game control
  if (hasRocket) {
    bombs.push({
      type: 'rocket',
      mainRank: 17,
      length: 1,
      cards: [remaining.get(17)![0], remaining.get(16)![0]],
      label: formatComboLabel('rocket', 17, 1),
    });
    remaining.delete(16);
    remaining.delete(17);
  }
  for (const r of sortedRanksAsc(remaining)) {
    const list = remaining.get(r)!;
    if (list.length === 4) {
      bombs.push({
        type: 'bomb',
        mainRank: r,
        length: 1,
        cards: list.slice(),
        label: formatComboLabel('bomb', r, 1),
      });
      remaining.delete(r);
    }
  }

  // Helper to remove cards from `remaining`
  const takeCards = (cardsToTake: Card[]) => {
    const ids = new Set(cardsToTake.map((c) => c.id));
    for (const [r, list] of remaining) {
      const next = list.filter((c) => !ids.has(c.id));
      if (next.length === 0) remaining.delete(r);
      else remaining.set(r, next);
    }
  };

  // Extract longest straights (>= 5) from available cards (rank <= 14)
  while (true) {
    const ranks = sortedRanksAsc(remaining).filter((r) => r <= 14);
    let bestStart = -1;
    let bestLen = 0;
    let i = 0;
    while (i < ranks.length) {
      let j = i;
      while (j + 1 < ranks.length && ranks[j + 1] === ranks[j] + 1) {
        j++;
      }
      const runLen = j - i + 1;
      if (runLen >= 5 && runLen > bestLen) {
        bestStart = ranks[i];
        bestLen = runLen;
      }
      i = j + 1;
    }
    if (bestLen < 5) break;
    const chosen: Card[] = [];
    for (let r = bestStart; r < bestStart + bestLen; r++) {
      chosen.push(remaining.get(r as Rank)![0]);
    }
    takeCards(chosen);
    combos.push({
      type: 'straight',
      mainRank: bestStart as Rank,
      length: bestLen,
      cards: sortCards(chosen),
      label: formatComboLabel('straight', bestStart as Rank, bestLen),
    });
  }

  // Extract pair straights (>= 3 consecutive pairs)
  while (true) {
    const pairRanks = sortedRanksAsc(remaining).filter(
      (r) => r <= 14 && (remaining.get(r)?.length ?? 0) >= 2,
    );
    let bestStart = -1;
    let bestLen = 0;
    let i = 0;
    while (i < pairRanks.length) {
      let j = i;
      while (j + 1 < pairRanks.length && pairRanks[j + 1] === pairRanks[j] + 1) {
        j++;
      }
      const runLen = j - i + 1;
      if (runLen >= 3 && runLen > bestLen) {
        bestStart = pairRanks[i];
        bestLen = runLen;
      }
      i = j + 1;
    }
    if (bestLen < 3) break;
    const chosen: Card[] = [];
    for (let r = bestStart; r < bestStart + bestLen; r++) {
      chosen.push(...remaining.get(r as Rank)!.slice(0, 2));
    }
    takeCards(chosen);
    combos.push({
      type: 'pair_straight',
      mainRank: bestStart as Rank,
      length: bestLen,
      cards: sortCards(chosen),
      label: formatComboLabel('pair_straight', bestStart as Rank, bestLen),
    });
  }

  // Extract airplanes (>= 2 consecutive triples)
  const tripleRanks = sortedRanksAsc(remaining).filter(
    (r) => r <= 14 && (remaining.get(r)?.length ?? 0) === 3,
  );
  const usedTriples = new Set<Rank>();
  for (let i = 0; i < tripleRanks.length; ) {
    let j = i;
    while (j + 1 < tripleRanks.length && tripleRanks[j + 1] === tripleRanks[j] + 1) {
      j++;
    }
    const len = j - i + 1;
    if (len >= 2) {
      const start = tripleRanks[i];
      const mainSet = new Set<Rank>();
      const mainCards: Card[] = [];
      for (let r = start; r < start + len; r++) {
        mainSet.add(r as Rank);
        usedTriples.add(r as Rank);
        mainCards.push(...remaining.get(r as Rank)!.slice(0, 3));
      }
      takeCards(mainCards);
      // Try attaching small single or pair wings
      const singleWings = pickSingleWings(remaining, new Set(), len);
      if (singleWings && singleWings.every((c) => c.rank <= 13)) {
        takeCards(singleWings);
        combos.push({
          type: 'airplane_singles',
          mainRank: start,
          length: len,
          cards: [...sortCards(mainCards), ...singleWings],
          label: formatComboLabel('airplane_singles', start, len),
        });
      } else {
        const pairWings = pickPairWings(remaining, new Set(), len);
        if (pairWings && pairWings.every((c) => c.rank <= 12)) {
          takeCards(pairWings);
          combos.push({
            type: 'airplane_pairs',
            mainRank: start,
            length: len,
            cards: [...sortCards(mainCards), ...pairWings],
            label: formatComboLabel('airplane_pairs', start, len),
          });
        } else {
          combos.push({
            type: 'airplane',
            mainRank: start,
            length: len,
            cards: sortCards(mainCards),
            label: formatComboLabel('airplane', start, len),
          });
        }
      }
    }
    i = j + 1;
  }

  // Remaining triples -> pair them with small singletons or small pairs
  const remTriples = sortedRanksAsc(remaining).filter(
    (r) => !usedTriples.has(r) && (remaining.get(r)?.length ?? 0) === 3,
  );
  for (const r of remTriples) {
    const triCards = remaining.get(r)!.slice(0, 3);
    takeCards(triCards);

    // Prefer small single wing (<= Q), else small pair wing (<= J), else bare triple
    const smallSingleRank = sortedRanksAsc(remaining).find(
      (wr) => (remaining.get(wr)?.length ?? 0) === 1 && wr <= 13,
    );
    const smallPairRank = sortedRanksAsc(remaining).find(
      (wr) => (remaining.get(wr)?.length ?? 0) === 2 && wr <= 12,
    );

    if (smallSingleRank !== undefined) {
      const wing = [remaining.get(smallSingleRank)![0]];
      takeCards(wing);
      combos.push({
        type: 'triple_one',
        mainRank: r,
        length: 1,
        cards: [...triCards, ...wing],
        label: formatComboLabel('triple_one', r, 1),
      });
    } else if (smallPairRank !== undefined) {
      const wing = remaining.get(smallPairRank)!.slice(0, 2);
      takeCards(wing);
      combos.push({
        type: 'triple_pair',
        mainRank: r,
        length: 1,
        cards: [...triCards, ...wing],
        label: formatComboLabel('triple_pair', r, 1),
      });
    } else {
      combos.push({
        type: 'triple',
        mainRank: r,
        length: 1,
        cards: triCards,
        label: formatComboLabel('triple', r, 1),
      });
    }
  }

  // Remaining pairs & singles
  for (const r of sortedRanksAsc(remaining)) {
    const list = remaining.get(r)!;
    if (list.length === 2) {
      combos.push({
        type: 'pair',
        mainRank: r,
        length: 1,
        cards: list.slice(),
        label: formatComboLabel('pair', r, 1),
      });
    } else if (list.length === 1) {
      combos.push({
        type: 'single',
        mainRank: r,
        length: 1,
        cards: list.slice(),
        label: formatComboLabel('single', r, 1),
      });
    }
  }

  return [...combos, ...bombs];
}

export interface AiPlayContext {
  hand: Card[];
  target: HandCombo | null;
  seat: SeatIndex;
  landlordSeat: SeatIndex;
  lastPlaySeat: SeatIndex | null;
  seatCardCounts: [number, number, number];
}

/**
 * Choose the AI's play (array of Cards) or null to pass.
 */
export function chooseAiPlay(ctx: AiPlayContext): Card[] | null {
  const { hand, target, seat, landlordSeat, lastPlaySeat, seatCardCounts } = ctx;
  if (hand.length === 0) return null;

  const isLandlord = seat === landlordSeat;
  const nextSeat = ((seat + 1) % 3) as SeatIndex;
  const isNextOpponent = isLandlord || nextSeat === landlordSeat;
  const minOpponentCards = isLandlord
    ? Math.min(seatCardCounts[(seat + 1) % 3], seatCardCounts[(seat + 2) % 3])
    : seatCardCounts[landlordSeat];

  // Immediate win check!
  const wholeHand = analyzeCombo(hand, target);
  if (wholeHand && (!target || canBeat(wholeHand, target))) {
    return wholeHand.cards;
  }

  // === LEAD PLAY ===
  if (!target) {
    const candidates = buildLeadCandidates(hand);
    if (candidates.length === 0) return [sortCards(hand)[hand.length - 1]];

    // If only 2 combos left and one is a bomb/rocket, drop the bomb/rocket to secure victory!
    if (candidates.length === 2) {
      const bomb = candidates.find((c) => isBombOrRocket(c.type));
      if (bomb) return bomb.cards;
    }

    const nonBombs = candidates.filter((c) => !isBombOrRocket(c.type));
    const pool = nonBombs.length > 0 ? nonBombs : candidates;

    // Teammate is next and has 1 card left -> feed smallest single!
    if (!isNextOpponent && seatCardCounts[nextSeat] === 1) {
      const smallestSingle = pool
        .filter((c) => c.type === 'single')
        .sort((a, b) => a.mainRank - b.mainRank)[0];
      if (smallestSingle) return smallestSingle.cards;
      return [sortCards(hand)[hand.length - 1]];
    }

    // Next opponent has 1 card left -> avoid leading small singles
    if (isNextOpponent && seatCardCounts[nextSeat] === 1) {
      const multiCard = pool.find((c) => c.cards.length >= 2);
      if (multiCard) return multiCard.cards;
      // Otherwise lead highest single to block
      const biggestSingle = pool
        .filter((c) => c.type === 'single')
        .sort((a, b) => b.mainRank - a.mainRank)[0];
      if (biggestSingle) return biggestSingle.cards;
    }

    // Prefer clearing multi-card combos first (straights, airplanes, pair straights, triples),
    // then low pairs / low singles, saving 2s and Jokers for control.
    const scored = pool.map((combo) => {
      let priority = combo.mainRank;
      if (
        combo.type === 'straight' ||
        combo.type === 'pair_straight' ||
        combo.type === 'airplane' ||
        combo.type === 'airplane_singles' ||
        combo.type === 'airplane_pairs'
      ) {
        priority -= 14;
      } else if (combo.type === 'triple_one' || combo.type === 'triple_pair' || combo.type === 'triple') {
        priority -= 10;
      } else if (combo.type === 'pair') {
        priority -= 4;
      }
      // Penalize leading very high control cards early unless hand is small
      if (hand.length > 4 && combo.mainRank >= 15) {
        priority += 14;
      }
      return { combo, priority };
    });

    scored.sort((a, b) => a.priority - b.priority);
    return scored[0].combo.cards;
  }

  // === FOLLOW PLAY ===
  const beatingMoves = findBeatingMoves(hand, target);
  if (beatingMoves.length === 0) return null;

  // Teammate cooperation (Farmer following Farmer)
  const isFollowingTeammate =
    !isLandlord && lastPlaySeat !== null && lastPlaySeat !== landlordSeat && lastPlaySeat !== seat;

  if (isFollowingTeammate) {
    const teammateCards = seatCardCounts[lastPlaySeat!];
    // Never block teammate who is about to win!
    if (teammateCards <= 3) return null;

    // If teammate played a strong card/combo, let them keep lead unless we can win right away
    const teammateStrong =
      isBombOrRocket(target.type) ||
      (target.type === 'single' && target.mainRank >= 13) ||
      (target.type === 'pair' && target.mainRank >= 12) ||
      (target.type === 'triple' && target.mainRank >= 11) ||
      (target.type === 'triple_one' && target.mainRank >= 11) ||
      (target.type === 'triple_pair' && target.mainRank >= 11) ||
      target.cards.length >= 5;

    if (teammateStrong && hand.length > 4) {
      return null;
    }
  }

  const regularBeats = beatingMoves.filter((m) => !isBombOrRocket(m.type));
  const bombBeats = beatingMoves.filter((m) => isBombOrRocket(m.type));

  // If opponent is dangerously low on singles (1 card left) and target is single, block with a high single!
  if (target.type === 'single' && minOpponentCards === 1 && regularBeats.length > 0) {
    const highBlock = [...regularBeats].sort((a, b) => b.mainRank - a.mainRank)[0];
    return highBlock.cards;
  }

  if (regularBeats.length > 0) {
    const pick = regularBeats[0];
    // If following teammate and our only beat is a precious 2/Joker, pass instead
    if (isFollowingTeammate && pick.mainRank >= 15 && hand.length > 3) {
      return null;
    }
    return pick.cards;
  }

  // Only bombs/rocket can beat target — decide whether bombing is worthwhile
  if (bombBeats.length > 0 && !isFollowingTeammate) {
    const shouldBomb =
      minOpponentCards <= 5 ||
      hand.length <= 6 ||
      target.cards.length >= 5 ||
      (target.type === 'single' && target.mainRank >= 15) ||
      (target.type === 'pair' && target.mainRank >= 14);

    if (shouldBomb) {
      return bombBeats[0].cards;
    }
  }

  return null;
}

/**
 * Return ordered hint moves for a human player's "提示" button.
 */
export function getHintMoves(hand: Card[], target: HandCombo | null): HandCombo[] {
  if (hand.length === 0) return [];
  if (!target) {
    const leadCandidates = buildLeadCandidates(hand);
    // Put non-bombs first sorted by sensible play order
    const nonBombs = leadCandidates.filter((c) => !isBombOrRocket(c.type));
    const bombs = leadCandidates.filter((c) => isBombOrRocket(c.type));
    return [...nonBombs, ...bombs];
  }
  return findBeatingMoves(hand, target);
}
