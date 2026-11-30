import { DurableObject } from 'cloudflare:workers';
import {
  createDefaultOptions,
  createDrawPlan,
  pickSliceColor,
} from '../shared/probability';
import type {
  ClientMessage,
  ConfigPatch,
  DrawOption,
  RoomMember,
  RoomState,
  ServerMessage,
} from '../shared/types';

interface SocketAttachment {
  id: string;
  name: string;
  avatarColor: string;
  joinedAt: number;
}

const AVATAR_COLORS = [
  '#f43f5e',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#f97316',
];

const MAX_HISTORY = 80;
const MAX_OPTIONS = 60;

interface StoredRoomData {
  roomId: string;
  title: string;
  mode: RoomState['mode'];
  probabilityMode: RoomState['probabilityMode'];
  removeAfterDraw: boolean;
  permission: RoomState['permission'];
  hostId: string | null;
  options: DrawOption[];
  currentRotation: number;
  activeDraw: RoomState['activeDraw'];
  pendingDisableOptionId: string | null;
  history: RoomState['history'];
  updatedAt: number;
}

export class DrawRoom extends DurableObject {
  private data: StoredRoomData | null = null;
  private sqlReady = false;

  private ensureSql(): void {
    if (this.sqlReady) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS room_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    this.sqlReady = true;
  }

  private loadData(roomIdHint = 'ROOM'): StoredRoomData {
    if (this.data) return this.data;
    this.ensureSql();
    const rows = this.ctx.storage.sql
      .exec<{ value: string }>(`SELECT value FROM room_kv WHERE key = 'state' LIMIT 1`)
      .toArray();

    if (rows.length > 0) {
      try {
        this.data = JSON.parse(rows[0].value) as StoredRoomData;
        return this.data;
      } catch {
        // Fall through to default initialization
      }
    }

    this.data = {
      roomId: roomIdHint,
      title: '今天吃什么？',
      mode: 'wheel',
      probabilityMode: 'equal',
      removeAfterDraw: false,
      permission: 'everyone',
      hostId: null,
      options: createDefaultOptions(),
      currentRotation: 0,
      activeDraw: null,
      pendingDisableOptionId: null,
      history: [],
      updatedAt: Date.now(),
    };
    this.saveData();
    return this.data;
  }

  private saveData(): void {
    if (!this.data) return;
    this.ensureSql();
    this.data.updatedAt = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO room_kv (key, value) VALUES ('state', ?)`,
      JSON.stringify(this.data),
    );
  }

  private getMembers(): RoomMember[] {
    const data = this.loadData();
    const sockets = this.ctx.getWebSockets();
    const byId = new Map<string, SocketAttachment>();

    for (const ws of sockets) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att && att.id) {
        byId.set(att.id, att);
      }
    }

    const list = Array.from(byId.values()).sort((a, b) => a.joinedAt - b.joinedAt);

    // Ensure hostId points to a currently connected member if anyone is connected
    if (list.length > 0 && (!data.hostId || !byId.has(data.hostId))) {
      data.hostId = list[0].id;
      this.saveData();
    } else if (list.length === 0 && data.hostId !== null) {
      data.hostId = null;
      this.saveData();
    }

    return list.map((m) => ({
      id: m.id,
      name: m.name,
      avatarColor: m.avatarColor,
      isHost: m.id === data.hostId,
      joinedAt: m.joinedAt,
    }));
  }

  private buildPublicState(): RoomState {
    const data = this.loadData();
    const members = this.getMembers();
    return {
      roomId: data.roomId,
      title: data.title,
      mode: data.mode,
      probabilityMode: data.probabilityMode,
      removeAfterDraw: data.removeAfterDraw,
      permission: data.permission,
      hostId: data.hostId,
      options: data.options,
      currentRotation: data.currentRotation,
      activeDraw: data.activeDraw,
      history: data.history,
      members,
      updatedAt: data.updatedAt,
    };
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket might already be closing
    }
  }

  private broadcast(msg: ServerMessage): void {
    const encoded = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(encoded);
      } catch {
        // Ignore dead sockets
      }
    }
  }

  private canOperate(memberId: string, requireHostOnly = false): boolean {
    const data = this.loadData();
    if (requireHostOnly) {
      return data.hostId === memberId;
    }
    if (data.permission === 'everyone') return true;
    return data.hostId === memberId;
  }

  private applyPendingDisableIfNeeded(): boolean {
    const data = this.loadData();
    if (!data.pendingDisableOptionId) return false;
    const targetId = data.pendingDisableOptionId;
    data.pendingDisableOptionId = null;
    let changed = false;
    data.options = data.options.map((opt) => {
      if (opt.id === targetId && opt.enabled) {
        changed = true;
        return { ...opt, enabled: false };
      }
      return opt;
    });
    if (changed) {
      this.saveData();
    }
    return changed;
  }

  override async alarm(): Promise<void> {
    const changed = this.applyPendingDisableIfNeeded();
    if (changed) {
      this.broadcast({
        type: 'state_sync',
        state: this.buildPublicState(),
        serverTime: Date.now(),
      });
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomId = (url.searchParams.get('roomId') || 'ROOM').toUpperCase();

    // Seed a brand new room with the creator's local configuration
    if (request.method === 'POST' && url.pathname.endsWith('/init')) {
      const data = this.loadData(roomId);
      data.roomId = roomId;
      try {
        const body = (await request.json()) as Partial<ConfigPatch>;
        this.applyPatchToData(data, body, true);
      } catch {
        // Ignore malformed init payload; default state works fine
      }
      this.saveData();
      return Response.json({ ok: true, roomId: data.roomId });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const data = this.loadData(roomId);
    if (data.roomId !== roomId) {
      data.roomId = roomId;
      this.saveData();
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const clientId = (url.searchParams.get('clientId') || crypto.randomUUID()).slice(0, 48);
    const rawName = (url.searchParams.get('name') || '').trim();
    const safeName = rawName ? rawName.slice(0, 20) : `玩家${clientId.slice(-4).toUpperCase()}`;

    const colorSeed =
      Array.from(clientId).reduce((acc, ch) => acc + ch.charCodeAt(0), 0) %
      AVATAR_COLORS.length;

    const attachment: SocketAttachment = {
      id: clientId,
      name: safeName,
      avatarColor: AVATAR_COLORS[colorSeed],
      joinedAt: Date.now(),
    };

    // Close any stale duplicate socket for the same clientId
    for (const existing of this.ctx.getWebSockets()) {
      const existingAtt = existing.deserializeAttachment() as SocketAttachment | null;
      if (existingAtt?.id === clientId) {
        try {
          existing.close(1000, 'Replaced by newer connection');
        } catch {
          // ignore
        }
      }
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);

    // Ensure host assignment & build full state
    const state = this.buildPublicState();
    const now = Date.now();

    this.send(server, {
      type: 'welcome',
      selfId: clientId,
      state,
      serverTime: now,
    });

    this.broadcast({
      type: 'members_updated',
      members: state.members,
      hostId: state.hostId,
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  private sanitizeOptions(input: DrawOption[]): DrawOption[] {
    return input.slice(0, MAX_OPTIONS).map((o, idx) => ({
      id: typeof o.id === 'string' && o.id.trim() ? o.id.slice(0, 48) : `opt_${idx + 1}`,
      label: typeof o.label === 'string' ? o.label.slice(0, 48) : `选项 ${idx + 1}`,
      weight:
        typeof o.weight === 'number' && Number.isFinite(o.weight) && o.weight > 0
          ? Math.min(10000, Math.max(0.01, Math.round(o.weight * 100) / 100))
          : 10,
      color:
        typeof o.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color)
          ? o.color
          : pickSliceColor(idx),
      enabled: Boolean(o.enabled),
    }));
  }

  private applyPatchToData(
    data: StoredRoomData,
    patch: ConfigPatch,
    allowPermissionChange: boolean,
  ): void {
    if (typeof patch.title === 'string') {
      data.title = patch.title.trim().slice(0, 40) || '同步抽签';
    }
    if (patch.mode === 'wheel' || patch.mode === 'lots') {
      data.mode = patch.mode;
    }
    if (patch.probabilityMode === 'equal' || patch.probabilityMode === 'manual') {
      data.probabilityMode = patch.probabilityMode;
    }
    if (typeof patch.removeAfterDraw === 'boolean') {
      data.removeAfterDraw = patch.removeAfterDraw;
    }
    if (
      allowPermissionChange &&
      (patch.permission === 'everyone' || patch.permission === 'host_only')
    ) {
      data.permission = patch.permission;
    }
    if (Array.isArray(patch.options)) {
      data.options = this.sanitizeOptions(patch.options);
    }
  }

  override async webSocketMessage(
    ws: WebSocket,
    rawMessage: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof rawMessage !== 'string') return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(rawMessage) as ClientMessage;
    } catch {
      return;
    }

    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att) return;

    const data = this.loadData();

    switch (msg.type) {
      case 'ping': {
        this.send(ws, {
          type: 'pong',
          clientTime: msg.clientTime,
          serverTime: Date.now(),
        });
        return;
      }

      case 'join':
      case 'rename': {
        const cleanName = (msg.name || '').trim().slice(0, 20);
        if (cleanName && cleanName !== att.name) {
          att.name = cleanName;
          ws.serializeAttachment(att);
          const members = this.getMembers();
          this.broadcast({
            type: 'members_updated',
            members,
            hostId: data.hostId,
          });
        }
        return;
      }

      case 'update_config': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主修改配置',
          });
          return;
        }
        const isHost = data.hostId === att.id;
        this.applyPatchToData(data, msg.patch, isHost);
        this.saveData();
        this.broadcast({
          type: 'state_sync',
          state: this.buildPublicState(),
          serverTime: Date.now(),
        });
        return;
      }

      case 'restore_all_options': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主操作',
          });
          return;
        }
        data.pendingDisableOptionId = null;
        data.options = data.options.map((o) => ({ ...o, enabled: true }));
        this.saveData();
        this.broadcast({
          type: 'state_sync',
          state: this.buildPublicState(),
          serverTime: Date.now(),
        });
        return;
      }

      case 'disable_option': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主操作',
          });
          return;
        }
        if (data.pendingDisableOptionId === msg.optionId) {
          data.pendingDisableOptionId = null;
        }
        data.options = data.options.map((o) =>
          o.id === msg.optionId ? { ...o, enabled: false } : o,
        );
        this.saveData();
        this.broadcast({
          type: 'state_sync',
          state: this.buildPublicState(),
          serverTime: Date.now(),
        });
        return;
      }

      case 'clear_history': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主清空历史',
          });
          return;
        }
        data.history = [];
        this.saveData();
        this.broadcast({
          type: 'state_sync',
          state: this.buildPublicState(),
          serverTime: Date.now(),
        });
        return;
      }

      case 'trigger_draw': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主发起抽签',
          });
          return;
        }

        const now = Date.now();
        if (
          data.activeDraw &&
          now < data.activeDraw.startedAt + data.activeDraw.durationMs - 200
        ) {
          this.send(ws, {
            type: 'error',
            code: 'SPIN_IN_PROGRESS',
            message: '当前正在抽签中，请等待本轮揭晓',
          });
          return;
        }

        // Apply any pending removal from the previous spin before picking the new winner
        this.applyPendingDisableIfNeeded();

        const draw = createDrawPlan({
          mode: data.mode,
          options: data.options,
          probabilityMode: data.probabilityMode,
          currentRotation: data.currentRotation,
          triggeredById: att.id,
          triggeredByName: att.name,
          now,
        });

        if (!draw) {
          this.send(ws, {
            type: 'error',
            code: 'NO_OPTIONS',
            message: '请至少保留一个有效签项后再开始抽签',
          });
          return;
        }

        if (draw.wheel) {
          data.currentRotation = draw.wheel.finalRotation;
        }
        data.activeDraw = draw;
        data.history = [
          {
            drawId: draw.drawId,
            mode: draw.mode,
            winnerId: draw.winnerId,
            winnerLabel: draw.winnerLabel,
            winnerColor: draw.winnerColor,
            probability: draw.winnerProbability,
            triggeredByName: draw.triggeredByName,
            timestamp: draw.startedAt + draw.durationMs,
          },
          ...data.history,
        ].slice(0, MAX_HISTORY);

        if (data.removeAfterDraw) {
          data.pendingDisableOptionId = draw.winnerId;
          await this.ctx.storage.setAlarm(draw.startedAt + draw.durationMs + 500);
        } else {
          data.pendingDisableOptionId = null;
        }

        this.saveData();

        this.broadcast({
          type: 'draw_started',
          draw,
          state: this.buildPublicState(),
          serverTime: Date.now(),
        });
        return;
      }
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // Already closed
    }
    const data = this.loadData();
    const members = this.getMembers();
    this.broadcast({
      type: 'members_updated',
      members,
      hostId: data.hostId,
    });
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, 'Socket error');
    } catch {
      // ignore
    }
    const data = this.loadData();
    const members = this.getMembers();
    this.broadcast({
      type: 'members_updated',
      members,
      hostId: data.hostId,
    });
  }
}
