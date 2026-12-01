import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createDefaultOptions,
  createDrawPlan,
  createDrawPool,
  MAX_POOLS,
} from '../../shared/probability';
import type {
  ActiveDraw,
  ClientMessage,
  DrawHistoryItem,
  DrawMode,
  DrawOption,
  DrawPool,
  PoolConfigPatch,
  RoomInitPayload,
  RoomPermission,
  RoomState,
  ServerMessage,
} from '../../shared/types';

const STORAGE_KEY_LOCAL = 'lucksync_local_state_v2';
const STORAGE_KEY_LOCAL_LEGACY = 'lucksync_local_state_v1';
const STORAGE_KEY_IDENTITY = 'lucksync_identity_v1';

interface StoredIdentity {
  clientId: string;
  name: string;
}

export type ConnectionStatus = 'local' | 'connecting' | 'connected' | 'reconnecting';

function loadOrCreateIdentity(): StoredIdentity {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_IDENTITY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredIdentity>;
      if (parsed.clientId && parsed.name) {
        return { clientId: parsed.clientId, name: parsed.name };
      }
    }
  } catch {
    // ignore storage errors
  }

  const randomTag = Math.random().toString(36).slice(2, 6).toUpperCase();
  const identity: StoredIdentity = {
    clientId: crypto.randomUUID(),
    name: `星旅者_${randomTag}`,
  };
  try {
    localStorage.setItem(STORAGE_KEY_IDENTITY, JSON.stringify(identity));
  } catch {
    // ignore
  }
  return identity;
}

function createInitialLocalState(self: StoredIdentity): RoomState {
  const selfMember = {
    id: self.clientId,
    name: self.name,
    avatarColor: '#f59e0b',
    isHost: true,
    joinedAt: Date.now(),
  };

  try {
    const rawV2 = localStorage.getItem(STORAGE_KEY_LOCAL);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<RoomState>;
      if (Array.isArray(parsed.pools) && parsed.pools.length > 0) {
        const pools: DrawPool[] = parsed.pools.slice(0, MAX_POOLS).map((p, idx) => ({
          id: p.id || `pool_${idx + 1}`,
          title:
            typeof p.title === 'string'
              ? p.title
              : p.mode === 'lots'
                ? `灵签摇筒 ${idx + 1}`
                : `炫彩轮盘 ${idx + 1}`,
          mode: p.mode === 'lots' ? 'lots' : 'wheel',
          probabilityMode: p.probabilityMode === 'manual' ? 'manual' : 'equal',
          removeAfterDraw: Boolean(p.removeAfterDraw),
          options:
            Array.isArray(p.options) && p.options.length > 0
              ? p.options
              : createDefaultOptions(),
          currentRotation: typeof p.currentRotation === 'number' ? p.currentRotation : 0,
          activeDraw: null,
        }));

        const fallbackPool = pools[0];
        const history: DrawHistoryItem[] = Array.isArray(parsed.history)
          ? parsed.history.slice(0, 160).map((h) => ({
              ...h,
              poolId: h.poolId || fallbackPool.id,
              poolTitle: h.poolTitle || fallbackPool.title,
            }))
          : [];

        return {
          roomId: '',
          permission: 'everyone',
          hostId: self.clientId,
          pools,
          history,
          members: [selfMember],
          updatedAt: Date.now(),
        };
      }
    }

    // Transparently migrate legacy v1 single-pool storage
    const rawLegacy = localStorage.getItem(STORAGE_KEY_LOCAL_LEGACY);
    if (rawLegacy) {
      const parsed = JSON.parse(rawLegacy) as {
        title?: string;
        mode?: DrawMode;
        probabilityMode?: DrawPool['probabilityMode'];
        removeAfterDraw?: boolean;
        options?: DrawOption[];
        currentRotation?: number;
        history?: Array<Partial<DrawHistoryItem>>;
      };
      if (Array.isArray(parsed.options) && parsed.options.length > 0) {
        const poolId = 'pool_1';
        const poolTitle = parsed.title || '今天吃什么？';
        const migratedPool: DrawPool = {
          id: poolId,
          title: poolTitle,
          mode: parsed.mode === 'lots' ? 'lots' : 'wheel',
          probabilityMode: parsed.probabilityMode === 'manual' ? 'manual' : 'equal',
          removeAfterDraw: Boolean(parsed.removeAfterDraw),
          options: parsed.options,
          currentRotation:
            typeof parsed.currentRotation === 'number' ? parsed.currentRotation : 0,
          activeDraw: null,
        };
        const history: DrawHistoryItem[] = Array.isArray(parsed.history)
          ? parsed.history.slice(0, 160).map((h) => ({
              drawId: h.drawId || crypto.randomUUID(),
              poolId: h.poolId || poolId,
              poolTitle: h.poolTitle || poolTitle,
              mode: h.mode === 'lots' ? 'lots' : 'wheel',
              winnerId: h.winnerId || '',
              winnerLabel: h.winnerLabel || '',
              winnerColor: h.winnerColor || '#f59e0b',
              probability: typeof h.probability === 'number' ? h.probability : 0,
              triggeredByName: h.triggeredByName || self.name,
              timestamp: typeof h.timestamp === 'number' ? h.timestamp : Date.now(),
            }))
          : [];

        return {
          roomId: '',
          permission: 'everyone',
          hostId: self.clientId,
          pools: [migratedPool],
          history,
          members: [selfMember],
          updatedAt: Date.now(),
        };
      }
    }
  } catch {
    // ignore storage errors
  }

  return {
    roomId: '',
    permission: 'everyone',
    hostId: self.clientId,
    pools: [createDrawPool({ id: 'pool_1', mode: 'wheel', presetIndex: 0 })],
    history: [],
    members: [selfMember],
    updatedAt: Date.now(),
  };
}

function getRoomIdFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  return clean.length >= 3 && clean.length <= 24 ? clean : null;
}

function setRoomIdInUrl(roomId: string | null): void {
  const url = new URL(window.location.href);
  if (roomId) {
    url.searchParams.set('room', roomId);
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState({}, '', url.toString());
}

export interface AddPoolParams {
  mode: DrawMode;
  title?: string;
  presetId?: string;
  duplicateFromPoolId?: string;
}

export interface UseDrawRoomResult {
  state: RoomState;
  selfId: string;
  selfName: string;
  roomId: string | null;
  status: ConnectionStatus;
  latencyMs: number | null;
  clockOffsetMs: number;
  isHost: boolean;
  canOperate: boolean;
  toastError: string | null;
  clearToastError: () => void;
  setSelfName: (name: string) => void;
  createRoom: () => Promise<string | null>;
  joinRoom: (code: string) => void;
  leaveRoom: () => void;
  updatePermission: (permission: RoomPermission) => void;
  updatePool: (poolId: string, patch: PoolConfigPatch) => void;
  addPool: (params: AddPoolParams) => string | null;
  removePool: (poolId: string) => void;
  triggerDraw: (poolId: string) => void;
  triggerDrawAll: () => void;
  clearHistory: (poolId?: string) => void;
  restoreAllOptions: (poolId: string) => void;
  disableOption: (poolId: string, optionId: string) => void;
}

export function useDrawRoom(): UseDrawRoomResult {
  const [identity, setIdentity] = useState<StoredIdentity>(() => loadOrCreateIdentity());
  const [roomId, setRoomId] = useState<string | null>(() => getRoomIdFromUrl());
  const [state, setState] = useState<RoomState>(() => createInitialLocalState(identity));
  const [status, setStatus] = useState<ConnectionStatus>(() =>
    getRoomIdFromUrl() ? 'connecting' : 'local',
  );
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [toastError, setToastError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const localDisableTimersRef = useRef<Map<string, number>>(new Map());
  const stateRef = useRef<RoomState>(state);
  const identityRef = useRef<StoredIdentity>(identity);

  stateRef.current = state;
  identityRef.current = identity;

  const showError = useCallback((message: string) => {
    setToastError(message);
  }, []);

  const clearToastError = useCallback(() => setToastError(null), []);

  useEffect(() => {
    if (!toastError) return;
    const t = window.setTimeout(() => setToastError(null), 3500);
    return () => window.clearTimeout(t);
  }, [toastError]);

  // Clear local timers on unmount
  useEffect(() => {
    const timers = localDisableTimersRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

  // Persist local solo state to localStorage
  useEffect(() => {
    if (roomId) return;
    try {
      const persist = {
        pools: state.pools.map((p) => ({
          id: p.id,
          title: p.title,
          mode: p.mode,
          probabilityMode: p.probabilityMode,
          removeAfterDraw: p.removeAfterDraw,
          options: p.options,
          currentRotation: p.currentRotation,
        })),
        history: state.history,
      };
      localStorage.setItem(STORAGE_KEY_LOCAL, JSON.stringify(persist));
    } catch {
      // ignore quota errors
    }
  }, [roomId, state]);

  const sendWs = useCallback((msg: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  // Manage WebSocket connection whenever roomId changes
  useEffect(() => {
    if (!roomId) {
      if (wsRef.current) {
        wsRef.current.close(1000, 'Left room');
        wsRef.current = null;
      }
      setStatus('local');
      setLatencyMs(null);
      setClockOffsetMs(0);
      return;
    }

    let disposed = false;
    let attempt = 0;

    const cleanupTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current !== null) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      cleanupTimers();
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const { clientId, name } = identityRef.current;
      const wsUrl = `${proto}//${window.location.host}/api/rooms/${encodeURIComponent(
        roomId,
      )}/ws?clientId=${encodeURIComponent(clientId)}&name=${encodeURIComponent(name)}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus('connected');
        ws.send(JSON.stringify({ type: 'ping', clientTime: Date.now() } satisfies ClientMessage));
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({ type: 'ping', clientTime: Date.now() } satisfies ClientMessage),
            );
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        if (disposed || typeof event.data !== 'string') return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'welcome': {
            setClockOffsetMs(msg.serverTime - Date.now());
            setState(msg.state);
            break;
          }
          case 'state_sync': {
            setClockOffsetMs((prev) =>
              Math.round(prev * 0.7 + (msg.serverTime - Date.now()) * 0.3),
            );
            setState(msg.state);
            break;
          }
          case 'draw_started': {
            setClockOffsetMs((prev) =>
              Math.round(prev * 0.5 + (msg.serverTime - Date.now()) * 0.5),
            );
            setState(msg.state);
            break;
          }
          case 'members_updated': {
            setState((prev) => ({
              ...prev,
              members: msg.members,
              hostId: msg.hostId,
            }));
            break;
          }
          case 'pong': {
            const now = Date.now();
            const rtt = Math.max(0, now - msg.clientTime);
            setLatencyMs(rtt);
            const estimatedServerNow = msg.serverTime + rtt / 2;
            setClockOffsetMs(Math.round(estimatedServerNow - now));
            break;
          }
          case 'error': {
            showError(msg.message);
            break;
          }
        }
      };

      ws.onclose = () => {
        cleanupTimers();
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (disposed) return;
        attempt += 1;
        const delay = Math.min(8000, 800 * Math.pow(1.6, Math.min(attempt, 5)));
        setStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // onclose will trigger reconnect
      };
    };

    connect();

    return () => {
      disposed = true;
      cleanupTimers();
      if (wsRef.current) {
        wsRef.current.close(1000, 'Switching room');
        wsRef.current = null;
      }
    };
  }, [roomId, showError]);

  const setSelfName = useCallback(
    (rawName: string) => {
      const clean = rawName.trim().slice(0, 20);
      if (!clean) return;
      const next: StoredIdentity = { ...identityRef.current, name: clean };
      setIdentity(next);
      try {
        localStorage.setItem(STORAGE_KEY_IDENTITY, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (roomId) {
        sendWs({ type: 'rename', name: clean });
      } else {
        setState((prev) => ({
          ...prev,
          members: prev.members.map((m) =>
            m.id === next.clientId ? { ...m, name: clean } : m,
          ),
        }));
      }
    },
    [roomId, sendWs],
  );

  const createRoom = useCallback(async (): Promise<string | null> => {
    try {
      const current = stateRef.current;
      const seed: RoomInitPayload = {
        permission: 'everyone',
        pools: current.pools.map((p) => ({
          id: p.id,
          title: p.title,
          mode: p.mode,
          probabilityMode: p.probabilityMode,
          removeAfterDraw: p.removeAfterDraw,
          options: p.options,
          currentRotation: p.currentRotation,
        })),
      };
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(seed),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { roomId: string };
      setRoomIdInUrl(data.roomId);
      setRoomId(data.roomId);
      return data.roomId;
    } catch {
      showError('创建同步房间失败，请确认 Worker 服务已运行');
      return null;
    }
  }, [showError]);

  const joinRoom = useCallback(
    (rawCode: string) => {
      const clean = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (clean.length < 3 || clean.length > 24) {
        showError('请输入 3~24 位有效房间号');
        return;
      }
      setRoomIdInUrl(clean);
      setRoomId(clean);
    },
    [showError],
  );

  const leaveRoom = useCallback(() => {
    for (const timerId of localDisableTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    localDisableTimersRef.current.clear();
    setRoomIdInUrl(null);
    setRoomId(null);
    setState(createInitialLocalState(identityRef.current));
  }, []);

  const updatePermission = useCallback(
    (permission: RoomPermission) => {
      if (roomId) {
        setState((prev) => ({ ...prev, permission }));
        sendWs({ type: 'update_permission', permission });
        return;
      }
      setState((prev) => ({ ...prev, permission, updatedAt: Date.now() }));
    },
    [roomId, sendWs],
  );

  const updatePool = useCallback(
    (poolId: string, patch: PoolConfigPatch) => {
      const applyLocalPatch = (pools: DrawPool[]): DrawPool[] =>
        pools.map((p) => {
          if (p.id !== poolId) return p;
          const modeChanged = patch.mode !== undefined && patch.mode !== p.mode;
          const nextActiveDraw =
            modeChanged &&
            p.activeDraw &&
            Date.now() >= p.activeDraw.startedAt + p.activeDraw.durationMs
              ? null
              : p.activeDraw;
          return {
            ...p,
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
            ...(patch.probabilityMode !== undefined
              ? { probabilityMode: patch.probabilityMode }
              : {}),
            ...(patch.removeAfterDraw !== undefined
              ? { removeAfterDraw: patch.removeAfterDraw }
              : {}),
            ...(patch.options !== undefined ? { options: patch.options } : {}),
            activeDraw: nextActiveDraw,
          };
        });

      setState((prev) => ({
        ...prev,
        pools: applyLocalPatch(prev.pools),
        updatedAt: Date.now(),
      }));

      if (roomId) {
        sendWs({ type: 'update_pool', poolId, patch });
      }
    },
    [roomId, sendWs],
  );

  const addPool = useCallback(
    (params: AddPoolParams): string | null => {
      const cur = stateRef.current;
      if (cur.pools.length >= MAX_POOLS) {
        showError(`最多同时设置 ${MAX_POOLS} 组转盘或摇签`);
        return null;
      }

      if (roomId) {
        if (
          !sendWs({
            type: 'add_pool',
            mode: params.mode,
            title: params.title,
            presetId: params.presetId,
            duplicateFromPoolId: params.duplicateFromPoolId,
          })
        ) {
          showError('房间连接中，请稍后再试');
        }
        return null;
      }

      let newPool: DrawPool;
      if (params.duplicateFromPoolId) {
        const source = cur.pools.find((p) => p.id === params.duplicateFromPoolId);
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
            mode: params.mode,
            title: params.title,
            presetId: params.presetId,
            presetIndex: cur.pools.length,
          });
        }
      } else {
        newPool = createDrawPool({
          mode: params.mode,
          title: params.title,
          presetId: params.presetId,
          presetIndex: cur.pools.length,
        });
      }

      setState((prev) => ({
        ...prev,
        pools: [...prev.pools, newPool],
        updatedAt: Date.now(),
      }));
      return newPool.id;
    },
    [roomId, sendWs, showError],
  );

  const removePool = useCallback(
    (poolId: string) => {
      const cur = stateRef.current;
      if (cur.pools.length <= 1) {
        showError('至少需要保留一组抽签');
        return;
      }

      const existingTimer = localDisableTimersRef.current.get(poolId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        localDisableTimersRef.current.delete(poolId);
      }

      if (roomId) {
        sendWs({ type: 'remove_pool', poolId });
        return;
      }

      setState((prev) => ({
        ...prev,
        pools: prev.pools.filter((p) => p.id !== poolId),
        updatedAt: Date.now(),
      }));
    },
    [roomId, sendWs, showError],
  );

  const scheduleLocalDisable = useCallback((poolId: string, optionId: string, delayMs: number) => {
    const existing = localDisableTimersRef.current.get(poolId);
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }
    const timer = window.setTimeout(() => {
      localDisableTimersRef.current.delete(poolId);
      setState((prev) => ({
        ...prev,
        pools: prev.pools.map((p) =>
          p.id === poolId
            ? {
                ...p,
                options: p.options.map((o: DrawOption) =>
                  o.id === optionId ? { ...o, enabled: false } : o,
                ),
              }
            : p,
        ),
      }));
    }, delayMs);
    localDisableTimersRef.current.set(poolId, timer);
  }, []);

  const triggerDraw = useCallback(
    (poolId: string) => {
      if (roomId) {
        if (!sendWs({ type: 'trigger_draw', poolId })) {
          showError('房间连接中，请稍后再试');
        }
        return;
      }

      const cur = stateRef.current;
      const pool = cur.pools.find((p) => p.id === poolId);
      if (!pool) return;

      const now = Date.now();
      if (
        pool.activeDraw &&
        now < pool.activeDraw.startedAt + pool.activeDraw.durationMs - 200
      ) {
        return;
      }

      const displayTitle =
        pool.title.trim() || (pool.mode === 'lots' ? '灵签摇筒' : '炫彩轮盘');

      const draw: ActiveDraw | null = createDrawPlan({
        poolId: pool.id,
        poolTitle: displayTitle,
        mode: pool.mode,
        options: pool.options,
        probabilityMode: pool.probabilityMode,
        currentRotation: pool.currentRotation,
        triggeredById: identityRef.current.clientId,
        triggeredByName: identityRef.current.name,
        now,
      });

      if (!draw) {
        showError(`「${displayTitle}」请至少保留一个有效签项后再开始抽签`);
        return;
      }

      const historyEntry: DrawHistoryItem = {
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
      };

      setState((prev) => ({
        ...prev,
        pools: prev.pools.map((p) =>
          p.id === poolId
            ? {
                ...p,
                currentRotation: draw.wheel ? draw.wheel.finalRotation : p.currentRotation,
                activeDraw: draw,
              }
            : p,
        ),
        history: [historyEntry, ...prev.history].slice(0, 160),
        updatedAt: now,
      }));

      if (pool.removeAfterDraw) {
        scheduleLocalDisable(pool.id, draw.winnerId, draw.durationMs + 450);
      }
    },
    [roomId, sendWs, showError, scheduleLocalDisable],
  );

  const triggerDrawAll = useCallback(() => {
    if (roomId) {
      if (!sendWs({ type: 'trigger_draw_all' })) {
        showError('房间连接中，请稍后再试');
      }
      return;
    }

    const cur = stateRef.current;
    const now = Date.now();
    const batchId = cur.pools.length > 1 ? crypto.randomUUID() : undefined;
    const drawMap = new Map<string, ActiveDraw>();
    const historyEntries: DrawHistoryItem[] = [];
    let hasBusy = false;

    for (const pool of cur.pools) {
      if (
        pool.activeDraw &&
        now < pool.activeDraw.startedAt + pool.activeDraw.durationMs - 200
      ) {
        hasBusy = true;
        continue;
      }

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
        triggeredById: identityRef.current.clientId,
        triggeredByName: identityRef.current.name,
        now,
      });

      if (!draw) continue;
      drawMap.set(pool.id, draw);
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
        scheduleLocalDisable(pool.id, draw.winnerId, draw.durationMs + 450);
      }
    }

    if (drawMap.size === 0) {
      showError(
        hasBusy
          ? '当前所有转盘与摇签均正在开奖中'
          : '请至少保留一个包含有效签项的转盘或摇签',
      );
      return;
    }

    setState((prev) => ({
      ...prev,
      pools: prev.pools.map((p) => {
        const draw = drawMap.get(p.id);
        if (!draw) return p;
        return {
          ...p,
          currentRotation: draw.wheel ? draw.wheel.finalRotation : p.currentRotation,
          activeDraw: draw,
        };
      }),
      history: [...historyEntries.reverse(), ...prev.history].slice(0, 160),
      updatedAt: now,
    }));
  }, [roomId, sendWs, showError, scheduleLocalDisable]);

  const clearHistory = useCallback(
    (poolId?: string) => {
      if (roomId) {
        sendWs({ type: 'clear_history', poolId });
        return;
      }
      setState((prev) => ({
        ...prev,
        history: poolId ? prev.history.filter((h) => h.poolId !== poolId) : [],
        updatedAt: Date.now(),
      }));
    },
    [roomId, sendWs],
  );

  const restoreAllOptions = useCallback(
    (poolId: string) => {
      const existing = localDisableTimersRef.current.get(poolId);
      if (existing !== undefined) {
        window.clearTimeout(existing);
        localDisableTimersRef.current.delete(poolId);
      }
      if (roomId) {
        sendWs({ type: 'restore_all_options', poolId });
        return;
      }
      setState((prev) => ({
        ...prev,
        pools: prev.pools.map((p) =>
          p.id === poolId
            ? { ...p, options: p.options.map((o) => ({ ...o, enabled: true })) }
            : p,
        ),
        updatedAt: Date.now(),
      }));
    },
    [roomId, sendWs],
  );

  const disableOption = useCallback(
    (poolId: string, optionId: string) => {
      if (roomId) {
        sendWs({ type: 'disable_option', poolId, optionId });
        return;
      }
      setState((prev) => ({
        ...prev,
        pools: prev.pools.map((p) =>
          p.id === poolId
            ? {
                ...p,
                options: p.options.map((o) =>
                  o.id === optionId ? { ...o, enabled: false } : o,
                ),
              }
            : p,
        ),
        updatedAt: Date.now(),
      }));
    },
    [roomId, sendWs],
  );

  const isHost = useMemo(() => {
    if (!roomId) return true;
    return state.hostId === identity.clientId;
  }, [roomId, state.hostId, identity.clientId]);

  const canOperate = useMemo(() => {
    if (!roomId) return true;
    if (state.permission === 'everyone') return true;
    return isHost;
  }, [roomId, state.permission, isHost]);

  return {
    state,
    selfId: identity.clientId,
    selfName: identity.name,
    roomId,
    status,
    latencyMs,
    clockOffsetMs,
    isHost,
    canOperate,
    toastError,
    clearToastError,
    setSelfName,
    createRoom,
    joinRoom,
    leaveRoom,
    updatePermission,
    updatePool,
    addPool,
    removePool,
    triggerDraw,
    triggerDrawAll,
    clearHistory,
    restoreAllOptions,
    disableOption,
  };
}
