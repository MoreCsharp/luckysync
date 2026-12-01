export type DrawMode = 'wheel' | 'lots';

export type ProbabilityMode = 'equal' | 'manual';

export type RoomPermission = 'host_only' | 'everyone';

export interface DrawOption {
  id: string;
  label: string;
  /** Weight used when probabilityMode === 'manual'. Must be > 0. */
  weight: number;
  color: string;
  enabled: boolean;
}

export interface WheelDrawPayload {
  startRotation: number;
  finalRotation: number;
  extraTurns: number;
  landingRatio: number;
}

export interface LotsDrawPayload {
  seed: number;
  stickIndex: number;
  shakeDurationMs: number;
  ejectDurationMs: number;
  fortuneSeal: string;
}

export interface ActiveDraw {
  drawId: string;
  /** Present when triggered via simultaneous "Draw All" batch. */
  batchId?: string;
  poolId: string;
  poolTitle: string;
  mode: DrawMode;
  winnerId: string;
  winnerLabel: string;
  winnerColor: string;
  winnerProbability: number;
  triggeredById: string;
  triggeredByName: string;
  startedAt: number;
  durationMs: number;
  wheel?: WheelDrawPayload;
  lots?: LotsDrawPayload;
}

export interface DrawPool {
  id: string;
  title: string;
  mode: DrawMode;
  probabilityMode: ProbabilityMode;
  removeAfterDraw: boolean;
  options: DrawOption[];
  currentRotation: number;
  activeDraw: ActiveDraw | null;
}

export interface DrawHistoryItem {
  drawId: string;
  batchId?: string;
  poolId: string;
  poolTitle: string;
  mode: DrawMode;
  winnerId: string;
  winnerLabel: string;
  winnerColor: string;
  probability: number;
  triggeredByName: string;
  timestamp: number;
}

export interface RoomMember {
  id: string;
  name: string;
  avatarColor: string;
  isHost: boolean;
  joinedAt: number;
}

export interface RoomState {
  roomId: string;
  permission: RoomPermission;
  hostId: string | null;
  pools: DrawPool[];
  history: DrawHistoryItem[];
  members: RoomMember[];
  updatedAt: number;
}

export interface PoolConfigPatch {
  title?: string;
  mode?: DrawMode;
  probabilityMode?: ProbabilityMode;
  removeAfterDraw?: boolean;
  options?: DrawOption[];
}

export interface RoomInitPayload {
  permission?: RoomPermission;
  pools?: Array<Partial<DrawPool>>;
  // Legacy single-pool fallback fields
  title?: string;
  mode?: DrawMode;
  probabilityMode?: ProbabilityMode;
  removeAfterDraw?: boolean;
  options?: DrawOption[];
}

export type ClientMessage =
  | { type: 'join'; clientId: string; name: string }
  | { type: 'rename'; name: string }
  | { type: 'update_permission'; permission: RoomPermission }
  | { type: 'update_pool'; poolId: string; patch: PoolConfigPatch }
  | {
      type: 'add_pool';
      mode: DrawMode;
      title?: string;
      presetId?: string;
      duplicateFromPoolId?: string;
    }
  | { type: 'remove_pool'; poolId: string }
  | { type: 'trigger_draw'; poolId: string }
  | { type: 'trigger_draw_all' }
  | { type: 'clear_history'; poolId?: string }
  | { type: 'restore_all_options'; poolId: string }
  | { type: 'disable_option'; poolId: string; optionId: string }
  | { type: 'ping'; clientTime: number };

export type ServerMessage =
  | { type: 'welcome'; selfId: string; state: RoomState; serverTime: number }
  | { type: 'state_sync'; state: RoomState; serverTime: number }
  | { type: 'draw_started'; draws: ActiveDraw[]; state: RoomState; serverTime: number }
  | { type: 'members_updated'; members: RoomMember[]; hostId: string | null }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'error'; code: string; message: string };
