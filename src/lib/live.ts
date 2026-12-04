import { io, type Socket } from 'socket.io-client';
export type LiveChange = { table?: string; eventType?: string; new: Record<string, unknown>; old: Record<string, unknown>; event_id?: string; payload?: Record<string, unknown> };
let socket: Socket | undefined, cursor: string | null = null;
const seen = new Set<string>(), listeners = new Set<(change: LiveChange) => void>(), presenceListeners = new Set<(ids: string[]) => void>();
const rooms = new Map<string, number>();
let online: string[] = [];
let activeUser: string | undefined;
function deliver(change: LiveChange) {
  if (change.event_id) {
    if (seen.has(change.event_id)) return;
    seen.add(change.event_id); if (seen.size > 1000) seen.delete(seen.values().next().value!);
  }
  listeners.forEach(listener => listener(change));
  if (change.table === 'messages' && change.new.id && change.new.sender_id !== activeUser && !change.new.delivered_at) void liveRequest('message:delivered', { conversation_id: change.new.conversation_id, ids: [change.new.id] }).catch(() => {});
  window.dispatchEvent(new CustomEvent('vibify:changed', { detail: change.table }));
}
export function liveRequest<T>(name: string, payload: unknown): Promise<T> {
  if (!socket?.connected) return Promise.reject(new Error('Live connection unavailable'));
  return new Promise((resolve, reject) => socket!.timeout(8000).emit(name, payload, (error: Error | null, result: { ok: boolean; data: T; error?: string }) => {
    if (error) reject(new Error('Live request timed out')); else if (!result?.ok) reject(new Error(result?.error || 'Action failed')); else resolve(result.data);
  }));
}
export function startLive(userId: string) {
  if (socket) return;
  activeUser = userId;
  socket = io({ withCredentials: true, transports: ['websocket', 'polling'], tryAllTransports: true, reconnectionDelay: 1000, reconnectionDelayMax: 10000 });
  socket.on('change', deliver);
  socket.on('presence:update', ({ users }: { users: string[] }) => { online = users; presenceListeners.forEach(fn => fn(online)); });
  socket.on('disconnect', () => { online = []; presenceListeners.forEach(fn => fn(online)); window.dispatchEvent(new Event('vibify:offline')); });
  socket.on('connect', async () => {
    try {
      for (const conversation_id of rooms.keys()) await liveRequest('conversation:join', { conversation_id });
      let more = true;
      while (more && socket?.connected) {
        const page = await liveRequest<{ events: LiveChange[]; cursor: string | null; more: boolean }>('sync', { cursor });
        page.events.forEach(deliver); cursor = page.cursor; more = page.more;
      }
    } catch { /* Full invalidation also recovers an expired replay window. */ }
    finally { deliver({ table: 'resync', new: {}, old: {} }); window.dispatchEvent(new Event('vibify:online')); }
  });
}
export function stopLive() { socket?.disconnect(); socket = undefined; cursor = null; seen.clear(); rooms.clear(); online = []; presenceListeners.forEach(fn => fn([])); }
export function onLive(listener: (change: LiveChange) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function onPresence(listener: (ids: string[]) => void) { presenceListeners.add(listener); listener(online); return () => { presenceListeners.delete(listener); }; }
export function joinConversation(id: string) {
  rooms.set(id, (rooms.get(id) || 0) + 1); void liveRequest('conversation:join', { conversation_id: id }).catch(() => {});
  return () => { const count = (rooms.get(id) || 1) - 1; if (count) rooms.set(id, count); else { rooms.delete(id); void liveRequest('typing:stop', { conversation_id: id }).catch(() => {}); void liveRequest('conversation:leave', { conversation_id: id }).catch(() => {}); } };
}
