import { DurableObject } from 'cloudflare:workers';
import {
  applyBid,
  applyPass,
  applyPlay,
  buildTableView,
  countHumanSeats,
  createAiSeat,
  createInitialDdzState,
  executeAiTurn,
  findHumanSeat,
  seatHumanAt,
  startNewRound,
  type DdzInternalState,
} from '../shared/ddz/engine';
import type {
  DdzClientMessage,
  DdzServerMessage,
  DdzSpectator,
  SeatIndex,
} from '../shared/ddz/types';

interface DdzSocketAttachment {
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

const AI_THINK_MS = 900;
const MULTIPLAYER_TURN_MS = 35_000;

export class DdzRoom extends DurableObject {
  private data: DdzInternalState | null = null;
  private sqlReady = false;

  private ensureSql(): void {
    if (this.sqlReady) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS ddz_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    this.sqlReady = true;
  }

  private loadData(fallbackRoomId = 'DDZ'): DdzInternalState {
    if (this.data) return this.data;
    this.ensureSql();
    const rows = this.ctx.storage.sql
      .exec<{ value: string }>(`SELECT value FROM ddz_kv WHERE key = 'state'`)
      .toArray();

    if (rows.length > 0) {
      try {
        const parsed = JSON.parse(rows[0].value) as DdzInternalState;
        if (parsed && Array.isArray(parsed.seats) && parsed.seats.length === 3) {
          this.data = parsed;
          return this.data;
        }
      } catch {
        // fallback to fresh state
      }
    }

    this.data = createInitialDdzState(fallbackRoomId, null);
    this.saveData();
    return this.data;
  }

  private saveData(): void {
    if (!this.data) return;
    this.ensureSql();
    this.data.updatedAt = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO ddz_kv (key, value) VALUES ('state', ?)`,
      JSON.stringify(this.data),
    );
  }

  private send(ws: WebSocket, msg: DdzServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // socket may already be closed
    }
  }

  private getConnectedAttachments(): Array<{ ws: WebSocket; att: DdzSocketAttachment }> {
    const list: Array<{ ws: WebSocket; att: DdzSocketAttachment }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as DdzSocketAttachment | null;
      if (att) list.push({ ws, att });
    }
    return list;
  }

  private syncPresenceAndHost(data: DdzInternalState): DdzSpectator[] {
    const connected = this.getConnectedAttachments();
    const connectedById = new Map<string, DdzSocketAttachment>();
    for (const { att } of connected) {
      connectedById.set(att.id, att);
    }

    const seatedIds = new Set<string>();
    const isRoundIdle = data.phase === 'waiting' || data.phase === 'finished';

    for (let i = 0; i < 3; i++) {
      const idx = i as SeatIndex;
      const seat = data.seats[idx];
      if (seat.kind === 'human') {
        const active = connectedById.get(seat.id);
        if (active) {
          seat.connected = true;
          seat.name = active.name;
          seat.avatarColor = active.avatarColor;
          seatedIds.add(seat.id);
        } else if (isRoundIdle) {
          // Clean up disconnected human seat when round is not actively running
          data.seats[idx] = createAiSeat(idx, 0);
        } else {
          seat.connected = false;
          seatedIds.add(seat.id);
        }
      }
    }

    // Ensure hostId points to a connected human if any exist
    if (!data.hostId || !connectedById.has(data.hostId)) {
      const seatedOnline = data.seats.find((s) => s.kind === 'human' && s.connected);
      if (seatedOnline) {
        data.hostId = seatedOnline.id;
      } else if (connected.length > 0) {
        data.hostId = connected[0].att.id;
      } else {
        data.hostId = null;
      }
    }

    const spectators: DdzSpectator[] = [];
    const seenSpectator = new Set<string>();
    for (const { att } of connected) {
      if (!seatedIds.has(att.id) && !seenSpectator.has(att.id)) {
        seenSpectator.add(att.id);
        spectators.push({
          id: att.id,
          name: att.name,
          avatarColor: att.avatarColor,
        });
      }
    }
    return spectators;
  }

  private broadcastState(): void {
    const data = this.loadData();
    const spectators = this.syncPresenceAndHost(data);
    const now = Date.now();

    for (const { ws, att } of this.getConnectedAttachments()) {
      this.send(ws, {
        type: 'state_sync',
        state: buildTableView(data, att.id, spectators),
        serverTime: now,
      });
    }
  }

  private async scheduleNextTurnAlarm(): Promise<void> {
    const data = this.loadData();
    if (
      (data.phase !== 'bidding' && data.phase !== 'playing') ||
      data.currentTurn === null
    ) {
      data.turnDeadline = null;
      return;
    }

    // If nobody is connected at all, pause alarms so DO can hibernate cheaply
    if (this.getConnectedAttachments().length === 0) {
      data.turnDeadline = null;
      return;
    }

    const activeSeat = data.seats[data.currentTurn];
    const shouldAutoPlay =
      activeSeat.kind === 'ai' || !activeSeat.connected || activeSeat.trustee;

    if (shouldAutoPlay) {
      const due = Date.now() + AI_THINK_MS;
      data.turnDeadline = due;
      await this.ctx.storage.setAlarm(due);
      return;
    }

    if (countHumanSeats(data) >= 2) {
      const due = Date.now() + MULTIPLAYER_TURN_MS;
      data.turnDeadline = due;
      await this.ctx.storage.setAlarm(due);
      return;
    }

    data.turnDeadline = null;
  }

  override async alarm(): Promise<void> {
    const data = this.loadData();
    if (
      (data.phase !== 'bidding' && data.phase !== 'playing') ||
      data.currentTurn === null
    ) {
      data.turnDeadline = null;
      this.saveData();
      return;
    }

    if (this.getConnectedAttachments().length === 0) {
      data.turnDeadline = null;
      this.saveData();
      return;
    }

    const activeSeat = data.seats[data.currentTurn];
    const shouldAuto =
      activeSeat.kind === 'ai' || !activeSeat.connected || activeSeat.trustee;
    const timedOut =
      data.turnDeadline !== null && Date.now() >= data.turnDeadline - 120;

    if (!shouldAuto && !timedOut) {
      return;
    }

    executeAiTurn(data);
    await this.scheduleNextTurnAlarm();
    this.saveData();
    this.broadcastState();
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomId = (url.searchParams.get('roomId') || 'DDZ').toUpperCase();

    if (url.pathname === '/init' && request.method === 'POST') {
      const data = this.loadData(roomId);
      data.roomId = roomId;
      this.saveData();
      return Response.json({ ok: true, roomId: data.roomId });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const data = this.loadData(roomId);
    if (data.roomId !== roomId) {
      data.roomId = roomId;
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const clientId = (url.searchParams.get('clientId') || crypto.randomUUID()).slice(0, 48);
    const rawName = (url.searchParams.get('name') || '').trim();
    const safeName = rawName ? rawName.slice(0, 20) : `牌友${clientId.slice(-4).toUpperCase()}`;

    const colorSeed =
      Array.from(clientId).reduce((acc, ch) => acc + ch.charCodeAt(0), 0) %
      AVATAR_COLORS.length;

    const attachment: DdzSocketAttachment = {
      id: clientId,
      name: safeName,
      avatarColor: AVATAR_COLORS[colorSeed],
      joinedAt: Date.now(),
    };

    // Close stale duplicate socket for same clientId
    for (const existing of this.ctx.getWebSockets()) {
      const existingAtt = existing.deserializeAttachment() as DdzSocketAttachment | null;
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

    // Auto-seat player if they aren't seated yet and an AI seat is open (when idle or no humans yet)
    const existingSeat = findHumanSeat(data, clientId);
    if (existingSeat !== null) {
      const s = data.seats[existingSeat];
      s.connected = true;
      s.name = safeName;
      s.avatarColor = attachment.avatarColor;
    } else if (
      data.phase === 'waiting' ||
      data.phase === 'finished' ||
      countHumanSeats(data) === 0
    ) {
      const openAi = data.seats.find((s) => s.kind === 'ai');
      if (openAi) {
        seatHumanAt(data, openAi.seat, {
          id: clientId,
          name: safeName,
          avatarColor: attachment.avatarColor,
        });
      }
    }

    const spectators = this.syncPresenceAndHost(data);
    await this.scheduleNextTurnAlarm();
    this.saveData();

    const now = Date.now();
    this.send(server, {
      type: 'welcome',
      selfId: clientId,
      state: buildTableView(data, clientId, spectators),
      serverTime: now,
    });

    // Notify other connected clients
    for (const { ws, att } of this.getConnectedAttachments()) {
      if (ws === server) continue;
      this.send(ws, {
        type: 'state_sync',
        state: buildTableView(data, att.id, spectators),
        serverTime: now,
      });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(
    ws: WebSocket,
    rawMessage: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof rawMessage !== 'string') return;
    let msg: DdzClientMessage;
    try {
      msg = JSON.parse(rawMessage) as DdzClientMessage;
    } catch {
      return;
    }

    const att = ws.deserializeAttachment() as DdzSocketAttachment | null;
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

      case 'rename': {
        const clean = (msg.name || '').trim().slice(0, 20);
        if (!clean) return;
        att.name = clean;
        ws.serializeAttachment(att);
        const seatIdx = findHumanSeat(data, att.id);
        if (seatIdx !== null) {
          data.seats[seatIdx].name = clean;
        }
        this.saveData();
        this.broadcastState();
        return;
      }

      case 'take_seat': {
        const targetSeat = msg.seat;
        if (targetSeat !== 0 && targetSeat !== 1 && targetSeat !== 2) return;
        const target = data.seats[targetSeat];
        if (target.kind === 'human' && target.id !== att.id) {
          this.send(ws, {
            type: 'error',
            code: 'SEAT_TAKEN',
            message: '该座位已有牌友入座',
          });
          return;
        }

        const currentSeat = findHumanSeat(data, att.id);
        if (currentSeat === targetSeat) return;

        // Mid-game switching is only allowed if player isn't already seated (spectator taking over an AI seat)
        if (
          currentSeat !== null &&
          (data.phase === 'bidding' || data.phase === 'playing')
        ) {
          this.send(ws, {
            type: 'error',
            code: 'ROUND_IN_PROGRESS',
            message: '牌局进行中不能换座',
          });
          return;
        }

        if (currentSeat !== null) {
          data.seats[currentSeat] = createAiSeat(currentSeat, 0);
        }

        seatHumanAt(data, targetSeat, {
          id: att.id,
          name: att.name,
          avatarColor: att.avatarColor,
        });

        await this.scheduleNextTurnAlarm();
        this.saveData();
        this.broadcastState();
        return;
      }

      case 'leave_seat': {
        const currentSeat = findHumanSeat(data, att.id);
        if (currentSeat === null) return;
        if (data.phase === 'bidding' || data.phase === 'playing') {
          this.send(ws, {
            type: 'error',
            code: 'ROUND_IN_PROGRESS',
            message: '牌局进行中不可离座，可先开启「托管」',
          });
          return;
        }
        data.seats[currentSeat] = createAiSeat(currentSeat, 0);
        this.saveData();
        this.broadcastState();
        return;
      }

      case 'start_game': {
        if (data.phase === 'bidding' || data.phase === 'playing') {
          this.send(ws, {
            type: 'error',
            code: 'ALREADY_RUNNING',
            message: '当前牌局正在进行中',
          });
          return;
        }
        const seatIdx = findHumanSeat(data, att.id);
        if (data.hostId !== att.id && seatIdx === null) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '请先入座或由房主开始发牌',
          });
          return;
        }

        // Reset trustee flags on fresh round
        for (const s of data.seats) {
          if (s.kind === 'human') {
            s.trustee = false;
          }
        }

        startNewRound(data);
        await this.scheduleNextTurnAlarm();
        this.saveData();
        this.broadcastState();
        return;
      }

      case 'bid': {
        const seatIdx = findHumanSeat(data, att.id);
        if (seatIdx === null) {
          this.send(ws, {
            type: 'error',
            code: 'NOT_SEATED',
            message: '您当前处于旁观状态，无法叫分',
          });
          return;
        }
        const score = msg.score;
        if (score !== 0 && score !== 1 && score !== 2 && score !== 3) return;
        const res = applyBid(data, seatIdx, score);
        if (!res.ok) {
          this.send(ws, {
            type: 'error',
            code: 'INVALID_BID',
            message: res.error || '叫分无效',
          });
          return;
        }
        await this.scheduleNextTurnAlarm();
        this.saveData();
        this.broadcastState();
        return;
      }

      case 'play': {
        const seatIdx = findHumanSeat(data, att.id);
        if (seatIdx === null) {
          this.send(ws, {
            type: 'error',
            code: 'NOT_SEATED',
            message: '您当前处于旁观状态，无法出牌',
          });
          return;
        }
        const res = applyPlay(data, seatIdx, Array.isArray(msg.cardIds) ? msg.cardIds : []);
        if (!res.ok) {
          this.send(ws, {
            type: 'error',
            code: 'INVALID_PLAY',
            message: res.error || '出牌不合法',
          });
          return;
        }
        await this.scheduleNextTurnAlarm();
        this.saveData();
        this.broadcastState();
        return;
      }

      case 'pass': {
        const seatIdx = findHumanSeat(data, att.id);
        if (seatIdx === null) return;
        const res = applyPass(data, seatIdx);
        if (!res.ok) {
          this.send(ws, {
            type: 'error',
            code: 'INVALID_PASS',
            message: res.error || '不能不出',
          });
          return;
        }
        await this.scheduleNextTurnAlarm();
        this.saveData();
        this.broadcastState();
        return;
      }

      case 'toggle_trustee': {
        const seatIdx = findHumanSeat(data, att.id);
        if (seatIdx === null) return;
        const seat = data.seats[seatIdx];
        seat.trustee = typeof msg.enabled === 'boolean' ? msg.enabled : !seat.trustee;
        await this.scheduleNextTurnAlarm();
        this.saveData();
        this.broadcastState();
        return;
      }

      case 'reset_scores': {
        if (data.hostId !== att.id) {
          this.send(ws, {
            type: 'error',
            code: 'FORBIDDEN',
            message: '仅房主可重置本房积分',
          });
          return;
        }
        for (const s of data.seats) {
          s.score = 0;
        }
        data.roundNumber = 0;
        this.saveData();
        this.broadcastState();
        return;
      }
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // ignore
    }
    const data = this.loadData();
    this.syncPresenceAndHost(data);
    await this.scheduleNextTurnAlarm();
    this.saveData();
    this.broadcastState();
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, 'Socket error');
    } catch {
      // ignore
    }
    const data = this.loadData();
    this.syncPresenceAndHost(data);
    await this.scheduleNextTurnAlarm();
    this.saveData();
    this.broadcastState();
  }
}
