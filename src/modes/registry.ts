import type { DrawMode } from '../../shared/types';

export interface DrawModeDefinition {
  id: DrawMode;
  name: string;
  shortName: string;
  tagline: string;
  available: boolean;
  badge?: string;
}

export const DRAW_MODES: DrawModeDefinition[] = [
  {
    id: 'wheel',
    name: '星轨轮盘',
    shortName: '炫彩轮盘',
    tagline: '物理拨片 · 跑马灯阵 · 实时多人同步开奖',
    available: true,
    badge: 'LIVE',
  },
  {
    id: 'lots',
    name: '灵签摇筒',
    shortName: '灵签摇筒',
    tagline: '鎏金朱漆签筒 · 飞签金光 · 支持手机摇一摇',
    available: true,
    badge: 'NEW',
  },
];
