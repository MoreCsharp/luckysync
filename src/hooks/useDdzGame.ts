import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyBid,
  applyPass,
  applyPlay,
  buildTableView,
  createInitialDdzState,
  executeAiTurn,
  seatHumanAt,
  startNewRound,
  type DdzInternalState,
} from '../../shared/ddz/engine';
import type {
  DdzClientMessage,
  DdzServerMessage,
  DdzTableView,
  SeatIndex,
} from '../../shared/ddz/types';
import type { ConnectionStatus } from './useDrawRoom';

const STORAGE_KEY_IDENTITY = 'lucksync_identity_v1';

interface StoredIdentity {
  clientId: string;
  name: string;
}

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
    // ignore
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

function getDdzRoomFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('ddzRoom')?.trim().toUpperCase();
    if (code && /^[A-Z0-9_-]{3,24}$/.test(code)) {
      return code;
    }
  } catch {
    // ignore
  }
  return null;
}

function syncDdzRoomToUrl(roomId: string | null): void {
  try {
    const url = new URL(window.location.href);
    if (roomId) {
      url.searchParams.set('tab', 'ddz');
      url.searchParams.set('ddzRoom', roomId);
    } else {
      url.searchParams.delete('ddzRoom');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore
  }
}

function createLocalSoloState(identity: StoredIdentity): DdzInternalState {
  const s = createInitialDdzState(null, identity.clientId);
  seatHumanAt(s, 0, {
    id: identity.clientId,
    name: identity.name,
    avatarColor: '#f59e0b',
  });
  return s;
}

export function useDdzGame(externalName?: string) {
  const [identity, setIdentity] = useState<StoredIdentity>(() => loadOrCreateIdentity());
  const [roomId, setRoomId] = useState<string | null>(() => getDdzRoomFromUrl());
  const [status, setStatus] = useState<ConnectionStatus>(() =>
    getDdzRoomFromUrl() ? 'connecting' : 'local',
  );
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [toastError, setToastError] = useState<string | null>(null);

  const localStateRef = useRef<DdzInternalState>(createLocalSoloState(identity));
  const [table, setTable] = useState<DdzTableView>(() =>
    buildTableView(localStateRef.current, identity.clientId),
  );

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const aiTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showError = useCallback((msg: string) => {
    setToastError(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastError(null);
    }, 3200);
  }, []);

  const clearToastError = useCallback(() => {
    setToastError(null);
  }, []);

  const commitLocal = useCallback(() => {
    setTable(buildTableView(localStateRef.current, identity.clientId));
  }, [identity.clientId]);

  const sendWs = useCallback((msg: DdzClientMessage): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  // Keep synced with externalName updates from App if user renames in DrawRoom bar
  useEffect(() => {
    if (!externalName || !externalName.trim() || externalName === identity.name) return;
    const clean = externalName.trim().slice(0, 20);
    setIdentity((prev) => ({ ...prev, name: clean }));
    if (!roomId) {
      const seat0 = localStateRef.current.seats[0];
      if (seat0.kind === 'human' && seat0.id === identity.clientId) {
        seat0.name = clean;
        commitLocal();
      }
    } else {
      sendWs({ type: 'rename', name: clean });
    }
  }, [externalName, identity.name, identity.clientId, roomId, commitLocal, sendWs]);

  // === LOCAL SOLO MODE AI DRIVER ===
  useEffect(() => {
    if (roomId !== null) return;
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }

    const st = localStateRef.current;
    if ((st.phase !== 'bidding' && st.phase !== 'playing') || st.currentTurn === null) {
      return;
    }

    const activeSeat = st.seats[st.currentTurn];
    const shouldAiAct = activeSeat.kind === 'ai' || activeSeat.trustee;
    if (!shouldAiAct) return;

    const delay = activeSeat.kind === 'ai' ? 820 : 650;
    aiTimerRef.current = window.setTimeout(() => {
      executeAiTurn(localStateRef.current);
      commitLocal();
    }, delay);

    return () => {
      if (aiTimerRef.current !== null) {
        window.clearTimeout(aiTimerRef.current);
        aiTimerRef.current = null;
      }
    };
  }, [roomId, table.actionSeq, table.phase, table.currentTurn, table.seats, commitLocal]);

  // === ONLINE WEBSOCKET CONNECTION ===
  useEffect(() => {
    if (!roomId) {
      setStatus('local');
      setLatencyMs(null);
      return;
    }

    let cancelled = false;
    let attempt = 0;

    const cleanup = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current !== null) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      if (wsRef.current) {
        try {
          wsRef.current.onclose = null;
          wsRef.current.onerror = null;
          wsRef.current.onmessage = null;
          wsRef.current.close(1000, 'Switching room');
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };

    const connect = () => {
      if (cancelled) return;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        clientId: identity.clientId,
        name: identity.name,
      });
      const wsUrl = `${proto}//${window.location.host}/api/ddz/rooms/${encodeURIComponent(roomId)}/ws?${qs.toString()}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setStatus('connected');
        ws.send(JSON.stringify({ type: 'ping', clientTime: Date.now() } satisfies DdzClientMessage));
        if (pingTimerRef.current !== null) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({ type: 'ping', clientTime: Date.now() } satisfies DdzClientMessage),
            );
          }
        }, 12_000);
      };

      ws.onmessage = (event) => {
        if (cancelled || typeof event.data !== 'string') return;
        let msg: DdzServerMessage;
        try {
          msg = JSON.parse(event.data) as DdzServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'welcome':
          case 'state_sync': {
            setClockOffsetMs(msg.serverTime - Date.now());
            setTable(msg.state);
            break;
          }
          case 'pong': {
            const now = Date.now();
            const rtt = Math.max(0, now - msg.clientTime);
            setLatencyMs(Math.round(rtt / 2));
            setClockOffsetMs(msg.serverTime - (msg.clientTime + rtt / 2));
            break;
          }
          case 'error': {
            showError(msg.message);
            break;
          }
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect
      };

      ws.onclose = () => {
        if (cancelled) return;
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        attempt += 1;
        setStatus('reconnecting');
        const delay = Math.min(8000, 800 * Math.pow(1.5, Math.min(attempt, 6)));
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [roomId, identity.clientId, showError]);

  // === ROOM & GAME ACTIONS ===
  const setSelfName = useCallback(
    (nextName: string) => {
      const clean = nextName.trim().slice(0, 20);
      if (!clean) return;
      const next = { ...identity, name: clean };
      setIdentity(next);
      try {
        localStorage.setItem(STORAGE_KEY_IDENTITY, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (roomId) {
        sendWs({ type: 'rename', name: clean });
      } else {
        const s0 = localStateRef.current.seats[0];
        if (s0.kind === 'human' && s0.id === identity.clientId) {
          s0.name = clean;
          commitLocal();
        }
      }
    },
    [identity, roomId, sendWs, commitLocal],
  );

  const createOnlineRoom = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/ddz/rooms', { method: 'POST' });
      if (!res.ok) {
        showError('创建联机牌桌失败，请确认后端服务已启动');
        return null;
      }
      const json = (await res.json()) as { roomId?: string };
      if (!json.roomId) {
        showError('服务器未返回有效房间号');
        return null;
      }
      setRoomId(json.roomId);
      syncDdzRoomToUrl(json.roomId);
      return json.roomId;
    } catch {
      showError('无法连接联机服务（单机人机模式仍可畅玩）');
      return null;
    }
  }, [showError]);

  const joinOnlineRoom = useCallback(
    (rawCode: string) => {
      const clean = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (clean.length < 3) {
        showError('请输入至少 3 位有效房间号');
        return;
      }
      setRoomId(clean);
      syncDdzRoomToUrl(clean);
    },
    [showError],
  );

  const leaveOnlineRoom = useCallback(() => {
    setRoomId(null);
    syncDdzRoomToUrl(null);
    localStateRef.current = createLocalSoloState(identity);
    setTable(buildTableView(localStateRef.current, identity.clientId));
  }, [identity]);

  const startGame = useCallback(() => {
    if (roomId) {
      sendWs({ type: 'start_game' });
      return;
    }
    const st = localStateRef.current;
    st.seats[0].trustee = false;
    startNewRound(st);
    commitLocal();
  }, [roomId, sendWs, commitLocal]);

  const bid = useCallback(
    (score: 0 | 1 | 2 | 3) => {
      if (roomId) {
        sendWs({ type: 'bid', score });
        return;
      }
      const res = applyBid(localStateRef.current, 0, score);
      if (!res.ok && res.error) showError(res.error);
      else commitLocal();
    },
    [roomId, sendWs, showError, commitLocal],
  );

  const playCards = useCallback(
    (cardIds: string[]) => {
      if (roomId) {
        sendWs({ type: 'play', cardIds });
        return;
      }
      const res = applyPlay(localStateRef.current, 0, cardIds);
      if (!res.ok && res.error) showError(res.error);
      else commitLocal();
    },
    [roomId, sendWs, showError, commitLocal],
  );

  const passTurn = useCallback(() => {
    if (roomId) {
      sendWs({ type: 'pass' });
      return;
    }
    const res = applyPass(localStateRef.current, 0);
    if (!res.ok && res.error) showError(res.error);
    else commitLocal();
  }, [roomId, sendWs, showError, commitLocal]);

  const toggleTrustee = useCallback(
    (enabled?: boolean) => {
      if (roomId) {
        sendWs({ type: 'toggle_trustee', enabled });
        return;
      }
      const s0 = localStateRef.current.seats[0];
      s0.trustee = typeof enabled === 'boolean' ? enabled : !s0.trustee;
      commitLocal();
    },
    [roomId, sendWs, commitLocal],
  );

  const takeSeat = useCallback(
    (seat: SeatIndex) => {
      if (!roomId) return;
      sendWs({ type: 'take_seat', seat });
    },
    [roomId, sendWs],
  );

  const leaveSeat = useCallback(() => {
    if (!roomId) return;
    sendWs({ type: 'leave_seat' });
  }, [roomId, sendWs]);

  const resetScores = useCallback(() => {
    if (roomId) {
      sendWs({ type: 'reset_scores' });
      return;
    }
    for (const s of localStateRef.current.seats) {
      s.score = 0;
    }
    localStateRef.current.roundNumber = 0;
    commitLocal();
  }, [roomId, sendWs, commitLocal]);

  const mySeatIndex = useMemo<SeatIndex | null>(() => {
    const found = table.seats.find(
      (s) => s.kind === 'human' && s.id === identity.clientId,
    );
    return found ? found.seat : null;
  }, [table.seats, identity.clientId]);

  const isHost = !roomId || table.hostId === identity.clientId;

  return {
    table,
    selfId: identity.clientId,
    selfName: identity.name,
    roomId,
    status,
    latencyMs,
    clockOffsetMs,
    mySeatIndex,
    isHost,
    toastError,
    clearToastError,
    setSelfName,
    createOnlineRoom,
    joinOnlineRoom,
    leaveOnlineRoom,
    startGame,
    bid,
    playCards,
    passTurn,
    toggleTrustee,
    takeSeat,
    leaveSeat,
    resetScores,
  };
}
