import { DurableObject } from 'cloudflare:workers';
import {
  createDefaultOptions,
  createDrawPlan,
  createDrawPool,
  MAX_POOLS,
  pickSliceColor,
} from '../shared/probability';
import type {
  ActiveDraw,
  ClientMessage,
  DrawHistoryItem,
  DrawMode,
  DrawOption,
  DrawPool,
  PoolConfigPatch,
  RoomInitPayload,
  RoomMember,
  RoomPermission,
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

const MAX_HISTORY = 160;
const MAX_OPTIONS = 60;

interface PendingDisableEntry {
  poolId: string;
  optionId: string;
  dueAt: number;
}

interface StoredRoomData {
  roomId: string;
  permission: RoomPermission;
  hostId: string | null;
  pools: DrawPool[];
  pendingDisables: PendingDisableEntry[];
  history: DrawHistoryItem[];
  updatedAt: number;
}

/** Legacy v1 room data shape for transparent migration. */
interface LegacyStoredRoomData {
  roomId?: string;
  title?: string;
  mode?: DrawMode;
  probabilityMode?: DrawPool['probabilityMode'];
  removeAfterDraw?: boolean;
  permission?: RoomPermission;
  hostId?: string | null;
  options?: DrawOption[];
  currentRotation?: number;
  activeDraw?: ActiveDraw | null;
  pendingDisableOptionId?: string | null;
  history?: Array<Partial<DrawHistoryItem>>;
  updatedAt?: number;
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

  private sanitizePool(raw: Partial<DrawPool>, idx: number): DrawPool {
    const mode: DrawMode = raw.mode === 'lots' ? 'lots' : 'wheel';
    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 48)
        : `pool_${idx + 1}_${crypto.randomUUID().slice(0, 6)}`;
    const title =
      typeof raw.title === 'string'
        ? raw.title.slice(0, 40)
        : mode === 'lots'
          ? `灵签摇筒 ${idx + 1}`
          : `炫彩轮盘 ${idx + 1}`;
    const options =
      Array.isArray(raw.options) && raw.options.length > 0
        ? this.sanitizeOptions(raw.options)
        : createDefaultOptions();

    return {
      id,
      title,
      mode,
      probabilityMode: raw.probabilityMode === 'manual' ? 'manual' : 'equal',
      removeAfterDraw: Boolean(raw.removeAfterDraw),
      options,
      currentRotation:
        typeof raw.currentRotation === 'number' && Number.isFinite(raw.currentRotation)
          ? raw.currentRotation
          : 0,
      activeDraw: null,
    };
  }

  private migrateStoredData(raw: unknown, roomIdHint: string): StoredRoomData | null {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Partial<StoredRoomData> & LegacyStoredRoomData;

    if (Array.isArray(obj.pools) && obj.pools.length > 0) {
      const pools: DrawPool[] = obj.pools.slice(0, MAX_POOLS).map((p, idx) => ({
        ...this.sanitizePool(p, idx),
        activeDraw: p.activeDraw ?? null,
      }));
      const defaultPool = pools[0];
      const history: DrawHistoryItem[] = Array.isArray(obj.history)
        ? obj.history.slice(0, MAX_HISTORY).map((h) => ({
            drawId: h.drawId || crypto.randomUUID(),
            ...(h.batchId ? { batchId: h.batchId } : {}),
            poolId: h.poolId || defaultPool.id,
            poolTitle: h.poolTitle || defaultPool.title,
            mode: h.mode === 'lots' ? 'lots' : 'wheel',
            winnerId: h.winnerId || '',
            winnerLabel: h.winnerLabel || '',
            winnerColor: h.winnerColor || '#f59e0b',
            probability: typeof h.probability === 'number' ? h.probability : 0,
            triggeredByName: h.triggeredByName || '玩家',
            timestamp: typeof h.timestamp === 'number' ? h.timestamp : Date.now(),
          }))
        : [];

      const pendingDisables: PendingDisableEntry[] = Array.isArray(obj.pendingDisables)
        ? obj.pendingDisables.filter(
            (e): e is PendingDisableEntry =>
              Boolean(e && typeof e.poolId === 'string' && typeof e.optionId === 'string'),
          )
        : [];

      return {
        roomId: obj.roomId || roomIdHint,
        permission: obj.permission === 'host_only' ? 'host_only' : 'everyone',
        hostId: obj.hostId ?? null,
        pools,
        pendingDisables,
        history,
        updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
      };
    }

    // Legacy v1 single-pool room migration
    if (Array.isArray(obj.options)) {
      const poolId = 'pool_1';
      const poolTitle = (obj.title || '今天吃什么？').slice(0, 40);
      const legacyDraw = obj.activeDraw
        ? {
            ...obj.activeDraw,
            poolId: obj.activeDraw.poolId || poolId,
            poolTitle: obj.activeDraw.poolTitle || poolTitle,
          }
        : null;

      const pool: DrawPool = {
        id: poolId,
        title: poolTitle,
        mode: obj.mode === 'lots' ? 'lots' : 'wheel',
        probabilityMode: obj.probabilityMode === 'manual' ? 'manual' : 'equal',
        removeAfterDraw: Boolean(obj.removeAfterDraw),
        options:
          obj.options.length > 0 ? this.sanitizeOptions(obj.options) : createDefaultOptions(),
        currentRotation:
          typeof obj.currentRotation === 'number' ? obj.currentRotation : 0,
        activeDraw: legacyDraw,
      };

      const pendingDisables: PendingDisableEntry[] = obj.pendingDisableOptionId
        ? [
            {
              poolId,
              optionId: obj.pendingDisableOptionId,
              dueAt: Date.now(),
            },
          ]
        : [];

      const history: DrawHistoryItem[] = Array.isArray(obj.history)
        ? obj.history.slice(0, MAX_HISTORY).map((h) => ({
            drawId: h.drawId || crypto.randomUUID(),
            poolId: h.poolId || poolId,
            poolTitle: h.poolTitle || poolTitle,
            mode: h.mode === 'lots' ? 'lots' : 'wheel',
            winnerId: h.winnerId || '',
            winnerLabel: h.winnerLabel || '',
            winnerColor: h.winnerColor || '#f59e0b',
            probability: typeof h.probability === 'number' ? h.probability : 0,
            triggeredByName: h.triggeredByName || '玩家',
            timestamp: typeof h.timestamp === 'number' ? h.timestamp : Date.now(),
          }))
        : [];

      return {
        roomId: obj.roomId || roomIdHint,
        permission: obj.permission === 'host_only' ? 'host_only' : 'everyone',
        hostId: obj.hostId ?? null,
        pools: [pool],
        pendingDisables,
        history,
        updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
      };
    }

    return null;
  }

  private loadData(roomIdHint = 'ROOM'): StoredRoomData {
    if (this.data) return this.data;
    this.ensureSql();
    const rows = this.ctx.storage.sql
      .exec<{ value: string }>(`SELECT value FROM room_kv WHERE key = 'state' LIMIT 1`)
      .toArray();

    if (rows.length > 0) {
      try {
        const migrated = this.migrateStoredData(JSON.parse(rows[0].value), roomIdHint);
        if (migrated) {
          this.data = migrated;
          return this.data;
        }
      } catch {
        // Fall through to default initialization
      }
    }

    this.data = {
      roomId: roomIdHint,
      permission: 'everyone',
      hostId: null,
      pools: [createDrawPool({ id: 'pool_1', mode: 'wheel', presetIndex: 0 })],
      pendingDisables: [],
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
      permission: data.permission,
      hostId: data.hostId,
      pools: data.pools,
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

  private applyPendingDisables(opts?: { poolId?: string; upToTime?: number }): boolean {
    const data = this.loadData();
    if (data.pendingDisables.length === 0) return false;

    const remaining: PendingDisableEntry[] = [];
    let changed = false;

    for (const entry of data.pendingDisables) {
      const matchPool = !opts?.poolId || entry.poolId === opts.poolId;
      const matchTime = opts?.upToTime === undefined || entry.dueAt <= opts.upToTime;

      if (matchPool && matchTime) {
        const pool = data.pools.find((p) => p.id === entry.poolId);
        if (pool) {
          pool.options = pool.options.map((opt) => {
            if (opt.id === entry.optionId && opt.enabled) {
              changed = true;
              return { ...opt, enabled: false };
            }
            return opt;
          });
        }
      } else {
        remaining.push(entry);
      }
    }

    data.pendingDisables = remaining;
    if (changed) {
      this.saveData();
    }
    return changed;
  }

  private async scheduleNextDisableAlarm(): Promise<void> {
    const data = this.loadData();
    if (data.pendingDisables.length === 0) return;
    let earliest = data.pendingDisables[0].dueAt;
    for (const entry of data.pendingDisables) {
      if (entry.dueAt < earliest) earliest = entry.dueAt;
    }
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 100, earliest));
  }

  override async alarm(): Promise<void> {
    const now = Date.now();
    const changed = this.applyPendingDisables({ upToTime: now + 150 });
    if (changed) {
      this.broadcast({
        type: 'state_sync',
        state: this.buildPublicState(),
        serverTime: Date.now(),
      });
    }
    await this.scheduleNextDisableAlarm();
  }

  private applyPoolPatch(pool: DrawPool, patch: PoolConfigPatch): void {
    if (typeof patch.title === 'string') {
      pool.title = patch.title.slice(0, 40);
    }
    if (patch.mode === 'wheel' || patch.mode === 'lots') {
      if (pool.mode !== patch.mode) {
        pool.mode = patch.mode;
        // Clear completed previous-mode draw so stage starts clean when switching modes
        if (
          pool.activeDraw &&
          Date.now() >= pool.activeDraw.startedAt + pool.activeDraw.durationMs
        ) {
          pool.activeDraw = null;
        }
      }
    }
    if (patch.probabilityMode === 'equal' || patch.probabilityMode === 'manual') {
      pool.probabilityMode = patch.probabilityMode;
    }
    if (typeof patch.removeAfterDraw === 'boolean') {
      pool.removeAfterDraw = patch.removeAfterDraw;
    }
    if (Array.isArray(patch.options)) {
      pool.options = this.sanitizeOptions(patch.options);
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomId = (url.searchParams.get('roomId') || 'ROOM').toUpperCase();

    // Seed a brand new room with the creator's local configuration (supports multiple pools)
    if (request.method === 'POST' && url.pathname.endsWith('/init')) {
      const data = this.loadData(roomId);
      data.roomId = roomId;
      try {
        const body = (await request.json()) as RoomInitPayload;
        if (body.permission === 'everyone' || body.permission === 'host_only') {
          data.permission = body.permission;
        }
        if (Array.isArray(body.pools) && body.pools.length > 0) {
          data.pools = body.pools
            .slice(0, MAX_POOLS)
            .map((p, idx) => this.sanitizePool(p, idx));
        } else if (
          body.title !== undefined ||
          body.mode !== undefined ||
          Array.isArray(body.options)
        ) {
          this.applyPoolPatch(data.pools[0], {
            title: body.title,
            mode: body.mode,
            probabilityMode: body.probabilityMode,
            removeAfterDraw: body.removeAfterDraw,
            options: body.options,
          });
        }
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

  private isPoolBusy(pool: DrawPool, now: number): boolean {
    return Boolean(
      pool.activeDraw && now < pool.activeDraw.startedAt + pool.activeDraw.durationMs - 200,
    );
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

      case 'update_permission': {
        if (!this.canOperate(att.id, true)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '只有房主可以修改房间权限',
          });
          return;
        }
        if (msg.permission === 'everyone' || msg.permission === 'host_only') {
          data.permission = msg.permission;
          this.saveData();
          this.broadcast({
            type: 'state_sync',
            state: this.buildPublicState(),
            serverTime: Date.now(),
          });
        }
        return;
      }

      case 'update_pool': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主修改配置',
          });
          return;
        }
        const pool = data.pools.find((p) => p.id === msg.poolId);
        if (!pool) return;
        this.applyPoolPatch(pool, msg.patch);
        this.saveData();
        this.broadcast({
          type: 'state_sync',
          state: this.buildPublicState(),
          serverTime: Date.now(),
        });
        return;
      }

      case 'add_pool': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主添加转盘或摇签',
          });
          return;
        }
        if (data.pools.length >= MAX_POOLS) {
          this.send(ws, {
            type: 'error',
            code: 'POOL_LIMIT',
            message: `最多同时设置 ${MAX_POOLS} 组转盘或摇签`,
          });
          return;
        }

        let newPool: DrawPool;
        if (msg.duplicateFromPoolId) {
          const source = data.pools.find((p) => p.id === msg.duplicateFromPoolId);
          if (source) {
            newPool = {
              id: `pool_${crypto.randomUUID().slice(0, 8)}`,
              title: `${source.title} (副本)`.slice(0, 40),
              mode: source.mode,
              probabilityMode: source.probabilityMode,
              removeAfterDraw: source.removeAfterDraw,
              options: source.options.map((o, idx) => ({
                ...o,
                id: `opt_${idx + 1}_${crypto.randomUUID().slice(0, 6)}`,
              })),
              currentRotation: 0,
              activeDraw: null,
            };
          } else {
            newPool = createDrawPool({
              mode: msg.mode,
              title: msg.title,
              presetId: msg.presetId,
              presetIndex: data.pools.length,
            });
          }
        } else {
          newPool = createDrawPool({
            mode: msg.mode,
            title: msg.title,
            presetId: msg.presetId,
            presetIndex: data.pools.length,
          });
        }

        data.pools = [...data.pools, newPool];
        this.saveData();
        this.broadcast({
          type: 'state_sync',
          state: this.buildPublicState(),
          serverTime: Date.now(),
        });
        return;
      }

      case 'remove_pool': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主删除转盘或摇签',
          });
          return;
        }
        if (data.pools.length <= 1) {
          this.send(ws, {
            type: 'error',
            code: 'MIN_POOL',
            message: '至少需要保留一组抽签',
          });
          return;
        }
        data.pools = data.pools.filter((p) => p.id !== msg.poolId);
        data.pendingDisables = data.pendingDisables.filter(
          (e) => e.poolId !== msg.poolId,
        );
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
        const pool = data.pools.find((p) => p.id === msg.poolId);
        if (!pool) return;
        data.pendingDisables = data.pendingDisables.filter(
          (e) => e.poolId !== msg.poolId,
        );
        pool.options = pool.options.map((o) => ({ ...o, enabled: true }));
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
        const pool = data.pools.find((p) => p.id === msg.poolId);
        if (!pool) return;
        data.pendingDisables = data.pendingDisables.filter(
          (e) => !(e.poolId === msg.poolId && e.optionId === msg.optionId),
        );
        pool.options = pool.options.map((o) =>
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
        if (msg.poolId) {
          data.history = data.history.filter((h) => h.poolId !== msg.poolId);
        } else {
          data.history = [];
        }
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

        const pool = data.pools.find((p) => p.id === msg.poolId);
        if (!pool) return;

        const displayTitle =
          pool.title.trim() || (pool.mode === 'lots' ? '灵签摇筒' : '炫彩轮盘');

        const now = Date.now();
        if (this.isPoolBusy(pool, now)) {
          this.send(ws, {
            type: 'error',
            code: 'SPIN_IN_PROGRESS',
            message: `「${displayTitle}」正在抽签中，请等待本轮揭晓`,
          });
          return;
        }

        // Apply any pending removal for this pool before picking the new winner
        this.applyPendingDisables({ poolId: pool.id });

        const draw = createDrawPlan({
          poolId: pool.id,
          poolTitle: displayTitle,
          mode: pool.mode,
          options: pool.options,
          probabilityMode: pool.probabilityMode,
          currentRotation: pool.currentRotation,
          triggeredById: att.id,
          triggeredByName: att.name,
          now,
        });

        if (!draw) {
          this.send(ws, {
            type: 'error',
            code: 'NO_OPTIONS',
            message: `「${displayTitle}」请至少保留一个有效签项后再开始抽签`,
          });
          return;
        }

        if (draw.wheel) {
          pool.currentRotation = draw.wheel.finalRotation;
        }
        pool.activeDraw = draw;
        data.history = [
          {
            drawId: draw.drawId,
            poolId: draw.poolId,
            poolTitle: draw.poolTitle,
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

        if (pool.removeAfterDraw) {
          data.pendingDisables.push({
            poolId: pool.id,
            optionId: draw.winnerId,
            dueAt: draw.startedAt + draw.durationMs + 500,
          });
          await this.scheduleNextDisableAlarm();
        }

        this.saveData();

        this.broadcast({
          type: 'draw_started',
          draws: [draw],
          state: this.buildPublicState(),
          serverTime: Date.now(),
        });
        return;
      }

      case 'trigger_draw_all': {
        if (!this.canOperate(att.id)) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '当前房间仅允许房主发起抽签',
          });
          return;
        }

        const now = Date.now();
        const batchId = data.pools.length > 1 ? crypto.randomUUID() : undefined;
        const draws: ActiveDraw[] = [];
        const historyEntries: DrawHistoryItem[] = [];
        let hasBusyPool = false;

        for (const pool of data.pools) {
          if (this.isPoolBusy(pool, now)) {
            hasBusyPool = true;
            continue;
          }

          this.applyPendingDisables({ poolId: pool.id });

          const displayTitle =
            pool.title.trim() || (pool.mode === 'lots' ? '灵签摇筒' : '炫彩轮盘');

          const draw = createDrawPlan({
            poolId: pool.id,
            poolTitle: displayTitle,
            batchId,
            mode: pool.mode,
            options: pool.options,
            probabilityMode: pool.probabilityMode,
            currentRotation: pool.currentRotation,
            triggeredById: att.id,
            triggeredByName: att.name,
            now,
          });

          if (!draw) continue;

          if (draw.wheel) {
            pool.currentRotation = draw.wheel.finalRotation;
          }
          pool.activeDraw = draw;
          draws.push(draw);
          historyEntries.push({
            drawId: draw.drawId,
            ...(batchId ? { batchId } : {}),
            poolId: draw.poolId,
            poolTitle: draw.poolTitle,
            mode: draw.mode,
            winnerId: draw.winnerId,
            winnerLabel: draw.winnerLabel,
            winnerColor: draw.winnerColor,
            probability: draw.winnerProbability,
            triggeredByName: draw.triggeredByName,
            timestamp: draw.startedAt + draw.durationMs,
          });

          if (pool.removeAfterDraw) {
            data.pendingDisables.push({
              poolId: pool.id,
              optionId: draw.winnerId,
              dueAt: draw.startedAt + draw.durationMs + 500,
            });
          }
        }

        if (draws.length === 0) {
          this.send(ws, {
            type: 'error',
            code: hasBusyPool ? 'SPIN_IN_PROGRESS' : 'NO_OPTIONS',
            message: hasBusyPool
              ? '当前所有转盘与摇签均正在开奖中'
              : '请至少保留一个包含有效签项的转盘或摇签',
          });
          return;
        }

        data.history = [...historyEntries.reverse(), ...data.history].slice(0, MAX_HISTORY);
        await this.scheduleNextDisableAlarm();
        this.saveData();

        this.broadcast({
          type: 'draw_started',
          draws,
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
