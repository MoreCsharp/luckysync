import React from 'react';
import type { Card, Rank, Suit } from '../../shared/ddz/types';

function suitGlyph(suit: Suit): string {
  switch (suit) {
    case 'spade':
      return '♠';
    case 'heart':
      return '♥';
    case 'club':
      return '♣';
    case 'diamond':
      return '♦';
    case 'joker':
      return '★';
  }
}

function rankCorner(rank: Rank): string {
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

export type CardSize = 'xs' | 'sm' | 'md' | 'lg';

interface PlayingCardProps {
  card?: Card;
  faceDown?: boolean;
  size?: CardSize;
  selected?: boolean;
  highlighted?: boolean;
  disabled?: boolean;
  isLandlordCard?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerEnter?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

const SIZE_CLASSES: Record<
  CardSize,
  { box: string; rank: string; suit: string; center: string; jokerText: string }
> = {
  xs: {
    box: 'w-8 h-11 rounded-md',
    rank: 'text-[10px] leading-none',
    suit: 'text-[9px] leading-none',
    center: 'text-sm',
    jokerText: 'text-[7px] leading-[1.05]',
  },
  sm: {
    box: 'w-11 h-16 sm:w-12 sm:h-[68px] rounded-lg',
    rank: 'text-xs font-black leading-none',
    suit: 'text-[10px] leading-none',
    center: 'text-lg sm:text-xl',
    jokerText: 'text-[8px] leading-[1.05]',
  },
  md: {
    box: 'w-12 h-[70px] sm:w-14 sm:h-20 rounded-xl',
    rank: 'text-sm font-black leading-none',
    suit: 'text-xs leading-none',
    center: 'text-2xl',
    jokerText: 'text-[9px] leading-[1.05]',
  },
  lg: {
    box: 'w-[54px] h-[82px] sm:w-[68px] sm:h-[102px] md:w-[76px] md:h-[112px] rounded-xl',
    rank: 'text-sm sm:text-lg font-black leading-none',
    suit: 'text-xs sm:text-sm leading-none',
    center: 'text-2xl sm:text-4xl',
    jokerText: 'text-[9px] sm:text-[11px] leading-[1.08]',
  },
};

export function PlayingCard({
  card,
  faceDown = false,
  size = 'lg',
  selected = false,
  highlighted = false,
  disabled = false,
  isLandlordCard = false,
  className = '',
  style,
  onPointerDown,
  onPointerEnter,
  onClick,
}: PlayingCardProps) {
  const sz = SIZE_CLASSES[size];

  if (faceDown || !card) {
    return (
      <div
        style={style}
        className={`relative select-none overflow-hidden border border-amber-300/45 bg-gradient-to-br from-[#1b1f4d] via-[#12163a] to-[#0b0d24] shadow-[0_6px_16px_rgba(0,0,0,0.48)] ${sz.box} ${className}`}
      >
        {/* Starlight inner frame */}
        <div className="absolute inset-[3px] rounded-[inherit] border border-amber-400/35 bg-[radial-gradient(circle_at_50%_50%,rgba(251,191,36,0.22),transparent_68%)]" />
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="h-4 w-4 sm:h-5 sm:w-5 rotate-45 rounded-[3px] border border-amber-300/50 bg-amber-400/15 shadow-[0_0_10px_rgba(251,191,36,0.3)]" />
        </div>
      </div>
    );
  }

  const isBigJoker = card.rank === 17;
  const isSmallJoker = card.rank === 16;
  const isJoker = isBigJoker || isSmallJoker;
  const isRed = card.suit === 'heart' || card.suit === 'diamond' || isBigJoker;

  const textColor = isBigJoker
    ? 'text-rose-600'
    : isSmallJoker
      ? 'text-indigo-700'
      : isRed
        ? 'text-rose-600'
        : 'text-slate-900';

  const cardSurface = isBigJoker
    ? 'bg-gradient-to-b from-amber-50 via-white to-rose-50'
    : isSmallJoker
      ? 'bg-gradient-to-b from-sky-50 via-white to-indigo-50'
      : 'bg-gradient-to-b from-white via-[#fcfcfd] to-[#f1f5f9]';

  return (
    <div
      style={style}
      onPointerDown={onPointerDown}
      onPointerEnter={onPointerEnter}
      onClick={onClick}
      className={`relative select-none border transition-transform duration-150 ${sz.box} ${cardSurface} ${
        selected
          ? '-translate-y-4 sm:-translate-y-5 border-amber-400 ring-2 ring-amber-400/80 shadow-[0_14px_26px_rgba(251,191,36,0.35)]'
          : highlighted
            ? 'border-emerald-400 ring-2 ring-emerald-400/60 shadow-[0_10px_22px_rgba(16,185,129,0.28)]'
            : 'border-slate-300/90 shadow-[0_6px_16px_rgba(0,0,0,0.42)]'
      } ${disabled ? 'opacity-80' : ''} ${className}`}
    >
      {/* Subtle sheen highlight */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1/3 rounded-t-[inherit] bg-gradient-to-b from-white/70 to-transparent" />

      {isLandlordCard && (
        <span className="pointer-events-none absolute right-1 top-1 rounded bg-amber-400 px-1 py-[1px] text-[8px] font-black text-slate-950 shadow">
          地
        </span>
      )}

      {/* Top-left rank & suit */}
      <div
        className={`absolute left-1 top-1 sm:left-1.5 sm:top-1.5 flex flex-col items-center ${textColor}`}
      >
        {isJoker ? (
          <div className={`flex flex-col items-center font-black tracking-tighter ${sz.jokerText}`}>
            <span>{isBigJoker ? '大' : '小'}</span>
            <span>王</span>
          </div>
        ) : (
          <>
            <span className={sz.rank}>{rankCorner(card.rank)}</span>
            <span className={`mt-0.5 ${sz.suit}`}>{suitGlyph(card.suit)}</span>
          </>
        )}
      </div>

      {/* Center artwork */}
      <div
        className={`pointer-events-none absolute inset-0 flex items-center justify-center ${textColor}`}
      >
        {isJoker ? (
          <div className="flex flex-col items-center">
            <span
              className={`${sz.center} drop-shadow-sm ${
                isBigJoker ? 'text-rose-500' : 'text-indigo-600'
              }`}
            >
              {isBigJoker ? '♛' : '♕'}
            </span>
            {size === 'lg' && (
              <span
                className={`mt-0.5 text-[9px] sm:text-[10px] font-black tracking-widest uppercase ${
                  isBigJoker ? 'text-amber-600' : 'text-indigo-500'
                }`}
              >
                JOKER
              </span>
            )}
          </div>
        ) : (
          <span className={`${sz.center} opacity-90`}>{suitGlyph(card.suit)}</span>
        )}
      </div>

      {/* Bottom-right mirrored corner (on lg/md cards) */}
      {(size === 'lg' || size === 'md') && !isJoker && (
        <div
          className={`pointer-events-none absolute bottom-1 right-1 sm:bottom-1.5 sm:right-1.5 flex rotate-180 flex-col items-center opacity-70 ${textColor}`}
        >
          <span className="text-[10px] sm:text-xs font-black leading-none">
            {rankCorner(card.rank)}
          </span>
        </div>
      )}
    </div>
  );
}
