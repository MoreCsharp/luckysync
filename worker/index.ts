import { DrawRoom } from './DrawRoom';
import { DdzRoom } from './DdzRoom';

export { DrawRoom, DdzRoom };

export interface Env {
  DRAW_ROOM: DurableObjectNamespace<DrawRoom>;
  DDZ_ROOM: DurableObjectNamespace<DdzRoom>;
  ASSETS: Fetcher;
}

const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

function sanitizeRoomId(raw: string): string | null {
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (clean.length < 3 || clean.length > 24) return null;
  return clean;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health check endpoint
    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, service: 'lucksync', time: Date.now() });
    }

    // Create a new sync room (optionally seeded with the caller's current wheel config)
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const roomId = generateRoomCode(6);
      const id = env.DRAW_ROOM.idFromName(roomId);
      const stub = env.DRAW_ROOM.get(id);

      const bodyText = await request.text();
      await stub.fetch(`https://room.internal/init?roomId=${encodeURIComponent(roomId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyText || '{}',
      });

      return Response.json({ roomId });
    }

    // WebSocket room connection: /api/rooms/:roomId/ws
    const wsMatch = url.pathname.match(/^\/api\/rooms\/([^/]+)\/ws$/);
    if (wsMatch) {
      const roomId = sanitizeRoomId(decodeURIComponent(wsMatch[1]));
      if (!roomId) {
        return new Response('Invalid room code', { status: 400 });
      }
      const id = env.DRAW_ROOM.idFromName(roomId);
      const stub = env.DRAW_ROOM.get(id);

      const forwardUrl = new URL(request.url);
      forwardUrl.searchParams.set('roomId', roomId);
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }

    // Create a new Dou Dizhu multiplayer room: POST /api/ddz/rooms
    if (url.pathname === '/api/ddz/rooms' && request.method === 'POST') {
      const roomId = generateRoomCode(6);
      const id = env.DDZ_ROOM.idFromName(roomId);
      const stub = env.DDZ_ROOM.get(id);

      await stub.fetch(`https://ddz.internal/init?roomId=${encodeURIComponent(roomId)}`, {
        method: 'POST',
      });

      return Response.json({ roomId });
    }

    // Dou Dizhu WebSocket room connection: /api/ddz/rooms/:roomId/ws
    const ddzWsMatch = url.pathname.match(/^\/api\/ddz\/rooms\/([^/]+)\/ws$/);
    if (ddzWsMatch) {
      const roomId = sanitizeRoomId(decodeURIComponent(ddzWsMatch[1]));
      if (!roomId) {
        return new Response('Invalid room code', { status: 400 });
      }
      const id = env.DDZ_ROOM.idFromName(roomId);
      const stub = env.DDZ_ROOM.get(id);

      const forwardUrl = new URL(request.url);
      forwardUrl.searchParams.set('roomId', roomId);
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }

    // Fallback to static SPA assets
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
