import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createDefaultOptions,
  createDrawPlan,
} from '../../shared/probability';
import type {
  ActiveDraw,
  ClientMessage,
  ConfigPatch,
  DrawHistoryItem,
  DrawOption,
  RoomState,
  ServerMessage,
} from '../../shared/types';

const STORAGE_KEY_LOCAL = 'lucksync_local_state_v1';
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
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LOCAL);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RoomState>;
      if (Array.isArray(parsed.options) && parsed.options.length > 0) {
        return {
          roomId: '',
          title: parsed.title || '今天吃什么？',
          mode: parsed.mode === 'lots' ? 'lots' : 'wheel',
          probabilityMode: parsed.probabilityMode === 'manual' ? 'manual' : 'equal',
          removeAfterDraw: Boolean(parsed.removeAfterDraw),
          permission: 'everyone',
          hostId: self.clientId,
          options: parsed.options,
          currentRotation: typeof parsed.currentRotation === 'number' ? parsed.currentRotation : 0,
          activeDraw: null,
          history: Array.isArray(parsed.history) ? parsed.history.slice(0, 80) : [],
          members: [
            {
              id: self.clientId,
              name: self.name,
              avatarColor: '#f59e0b',
              isHost: true,
              joinedAt: Date.now(),
            },
          ],
          updatedAt: Date.now(),
        };
      }
    }
  } catch {
    // ignore
  }

  return {
    roomId: '',
    title: '今天吃什么？',
    mode: 'wheel',
    probabilityMode: 'equal',
    removeAfterDraw: false,
    permission: 'everyone',
    hostId: self.clientId,
    options: createDefaultOptions(),
    currentRotation: 0,
    activeDraw: null,
    history: [],
    members: [
      {
        id: self.clientId,
        name: self.name,
        avatarColor: '#f59e0b',
        isHost: true,
        joinedAt: Date.now(),
      },
    ],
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
  updateConfig: (patch: ConfigPatch) => void;
  triggerDraw: () => void;
  clearHistory: () => void;
  restoreAllOptions: () => void;
  disableOption: (optionId: string) => void;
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
  const localDisableTimerRef = useRef<number | null>(null);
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

  // Persist local solo state to localStorage
  useEffect(() => {
    if (roomId) return;
    try {
      const persist = {
        title: state.title,
        mode: state.mode,
        probabilityMode: state.probabilityMode,
        removeAfterDraw: state.removeAfterDraw,
        options: state.options,
        currentRotation: state.currentRotation,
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
        // Initial ping to calibrate RTT and server clock offset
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
            setClockOffsetMs((prev) => Math.round(prev * 0.7 + (msg.serverTime - Date.now()) * 0.3));
            setState(msg.state);
            break;
          }
          case 'draw_started': {
            setClockOffsetMs((prev) => Math.round(prev * 0.5 + (msg.serverTime - Date.now()) * 0.5));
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
      const seed: ConfigPatch = {
        title: current.title,
        mode: current.mode,
        probabilityMode: current.probabilityMode,
        removeAfterDraw: current.removeAfterDraw,
        permission: 'everyone',
        options: current.options,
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
    if (localDisableTimerRef.current !== null) {
      window.clearTimeout(localDisableTimerRef.current);
      localDisableTimerRef.current = null;
    }
    setRoomIdInUrl(null);
    setRoomId(null);
    setState(createInitialLocalState(identityRef.current));
  }, []);

  const updateConfig = useCallback(
    (patch: ConfigPatch) => {
      if (roomId) {
        // Optimistic update for snappy UI while server validates & broadcasts
        setState((prev) => ({
          ...prev,
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
          ...(patch.probabilityMode !== undefined
            ? { probabilityMode: patch.probabilityMode }
            : {}),
          ...(patch.removeAfterDraw !== undefined
            ? { removeAfterDraw: patch.removeAfterDraw }
            : {}),
          ...(patch.permission !== undefined ? { permission: patch.permission } : {}),
          ...(patch.options !== undefined ? { options: patch.options } : {}),
        }));
        sendWs({ type: 'update_config', patch });
        return;
      }

      setState((prev) => ({
        ...prev,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
        ...(patch.probabilityMode !== undefined
          ? { probabilityMode: patch.probabilityMode }
          : {}),
        ...(patch.removeAfterDraw !== undefined
          ? { removeAfterDraw: patch.removeAfterDraw }
          : {}),
        ...(patch.permission !== undefined ? { permission: patch.permission } : {}),
        ...(patch.options !== undefined ? { options: patch.options } : {}),
        updatedAt: Date.now(),
      }));
    },
    [roomId, sendWs],
  );

  const triggerDraw = useCallback(() => {
    if (roomId) {
      if (!sendWs({ type: 'trigger_draw' })) {
        showError('房间连接中，请稍后再试');
      }
      return;
    }

    const cur = stateRef.current;
    const now = Date.now();
    if (
      cur.activeDraw &&
      now < cur.activeDraw.startedAt + cur.activeDraw.durationMs - 200
    ) {
      return;
    }

    const draw: ActiveDraw | null = createDrawPlan({
      mode: cur.mode,
      options: cur.options,
      probabilityMode: cur.probabilityMode,
      currentRotation: cur.currentRotation,
      triggeredById: identityRef.current.clientId,
      triggeredByName: identityRef.current.name,
      now,
    });

    if (!draw) {
      showError('请至少保留一个有效签项后再开始抽签');
      return;
    }

    const historyEntry: DrawHistoryItem = {
      drawId: draw.drawId,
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
      currentRotation: draw.wheel ? draw.wheel.finalRotation : prev.currentRotation,
      activeDraw: draw,
      history: [historyEntry, ...prev.history].slice(0, 80),
      updatedAt: now,
    }));

    if (cur.removeAfterDraw) {
      if (localDisableTimerRef.current !== null) {
        window.clearTimeout(localDisableTimerRef.current);
      }
      localDisableTimerRef.current = window.setTimeout(() => {
        setState((prev) => ({
          ...prev,
          options: prev.options.map((o: DrawOption) =>
            o.id === draw.winnerId ? { ...o, enabled: false } : o,
          ),
        }));
      }, draw.durationMs + 450);
    }
  }, [roomId, sendWs, showError]);

  const clearHistory = useCallback(() => {
    if (roomId) {
      sendWs({ type: 'clear_history' });
      return;
    }
    setState((prev) => ({ ...prev, history: [], updatedAt: Date.now() }));
  }, [roomId, sendWs]);

  const restoreAllOptions = useCallback(() => {
    if (roomId) {
      sendWs({ type: 'restore_all_options' });
      return;
    }
    setState((prev) => ({
      ...prev,
      options: prev.options.map((o) => ({ ...o, enabled: true })),
      updatedAt: Date.now(),
    }));
  }, [roomId, sendWs]);

  const disableOption = useCallback(
    (optionId: string) => {
      if (roomId) {
        sendWs({ type: 'disable_option', optionId });
        return;
      }
      setState((prev) => ({
        ...prev,
        options: prev.options.map((o) =>
          o.id === optionId ? { ...o, enabled: false } : o,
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
    updateConfig,
    triggerDraw,
    clearHistory,
    restoreAllOptions,
    disableOption,
  };
}
