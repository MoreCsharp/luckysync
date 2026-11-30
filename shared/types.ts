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

export interface DrawHistoryItem {
  drawId: string;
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
  title: string;
  mode: DrawMode;
  probabilityMode: ProbabilityMode;
  removeAfterDraw: boolean;
  permission: RoomPermission;
  hostId: string | null;
  options: DrawOption[];
  currentRotation: number;
  activeDraw: ActiveDraw | null;
  history: DrawHistoryItem[];
  members: RoomMember[];
  updatedAt: number;
}

export interface ConfigPatch {
  title?: string;
  mode?: DrawMode;
  probabilityMode?: ProbabilityMode;
  removeAfterDraw?: boolean;
  permission?: RoomPermission;
  options?: DrawOption[];
}

export type ClientMessage =
  | { type: 'join'; clientId: string; name: string }
  | { type: 'rename'; name: string }
  | { type: 'update_config'; patch: ConfigPatch }
  | { type: 'trigger_draw' }
  | { type: 'clear_history' }
  | { type: 'restore_all_options' }
  | { type: 'disable_option'; optionId: string }
  | { type: 'ping'; clientTime: number };

export type ServerMessage =
  | { type: 'welcome'; selfId: string; state: RoomState; serverTime: number }
  | { type: 'state_sync'; state: RoomState; serverTime: number }
  | { type: 'draw_started'; draw: ActiveDraw; state: RoomState; serverTime: number }
  | { type: 'members_updated'; members: RoomMember[]; hostId: string | null }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'error'; code: string; message: string };
