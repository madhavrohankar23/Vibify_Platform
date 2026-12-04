import { toast } from 'sonner';
import type { Rows } from './records';
import { onLive, onPresence, joinConversation, liveRequest, type LiveChange } from './live';
export interface AuthUser { id: string; email: string | null }
type Result<T> = { data: T | null; error: { message: string } | null; count?: number };
type Spec = { fields?: string; filters: [string, string, unknown][]; or?: string; search?: string; order?: string; ascending?: boolean; limit?: number; offset?: number; count?: boolean; head?: boolean };
export async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...options, credentials: 'include', headers: { 'X-Vibify-Request': '1', ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const data = await response.json().catch(() => ({ error: 'Invalid server response' }));
  if (!response.ok) { if (response.status === 401) window.dispatchEvent(new Event('vibify:unauthorized')); throw new Error(data.error || `Request failed (${response.status})`); }
  return data;
}
class Query<T> implements PromiseLike<Result<T[]>> {
  private spec: Spec = { filters: [] };
  private method = 'GET'; private body?: unknown; private promise?: Promise<Result<T[]>>;
  constructor(private table: string) {}
  select(fields = '*', options?: { count?: string; head?: boolean }) { this.spec.fields = fields; this.spec.count = options?.count === 'exact'; this.spec.head = !!options?.head; return this; }
  eq(key: string, value: unknown) { this.spec.filters.push([key, 'eq', value]); return this; }
  neq(key: string, value: unknown) { this.spec.filters.push([key, 'neq', value]); return this; }
  in(key: string, value: unknown[]) { this.spec.filters.push([key, 'in', value]); return this; }
  is(key: string, value: null) { this.spec.filters.push([key, 'is', value]); return this; }
  gt(key: string, value: unknown) { this.spec.filters.push([key, 'gt', value]); return this; }
  gte(key: string, value: unknown) { this.spec.filters.push([key, 'gte', value]); return this; }
  or(expression: string) { this.spec.or = expression; return this; }
  search(value: string) { this.spec.search = value; return this; }
  order(key: string, options?: { ascending?: boolean }) { this.spec.order = key; this.spec.ascending = options?.ascending ?? true; return this; }
  limit(count: number) { this.spec.limit = count; return this; }
  range(start: number, end: number) { this.spec.offset = start; this.spec.limit = end - start + 1; return this; }
  insert(data: Partial<T>) { this.method = 'POST'; this.body = data; return this; }
  update(data: Partial<T>) { this.method = 'PATCH'; this.body = data; return this; }
  delete() { this.method = 'DELETE'; return this; }
  private async execute(): Promise<Result<T[]>> {
    try {
      const unlimited = this.method === 'GET' && this.spec.limit === undefined && !this.spec.head;
      const spec = { ...this.spec, limit: this.spec.limit || 500 };
      const result = await request<Result<T[]>>(`/api/data/${this.table}?q=${encodeURIComponent(JSON.stringify(spec))}`, { method: this.method, ...(this.body ? { body: JSON.stringify(this.body) } : {}) });
      if (unlimited) {
        let page = result.data;
        while (page?.length === 500) { spec.offset = (spec.offset || 0) + 500; const next = await request<Result<T[]>>(`/api/data/${this.table}?q=${encodeURIComponent(JSON.stringify(spec))}`); page = next.data; result.data?.push(...(page || [])); }
      }
      if (this.method !== 'GET') window.dispatchEvent(new CustomEvent('vibify:changed', { detail: this.table }));
      return result;
    } catch (error) { const message = error instanceof Error ? error.message : 'Request failed'; toast.error(message, { id: message }); return { data: null, error: { message }, count: 0 }; }
  }
  then<R1 = Result<T[]>, R2 = never>(onfulfilled?: (value: Result<T[]>) => R1 | PromiseLike<R1>, onrejected?: (reason: unknown) => R2 | PromiseLike<R2>): PromiseLike<R1 | R2> { this.promise ||= this.execute(); return this.promise.then(onfulfilled, onrejected); }
  async single(): Promise<Result<T>> { const result = await this; return { ...result, data: result.data?.[0] || null }; }
  async maybeSingle(): Promise<Result<T>> { return this.single(); }
}
type EventPayload = LiveChange;
type Listener = { type: string; options: { event: string; table?: string; filter?: string; schema?: string }; callback: (payload: EventPayload) => void };
class Channel {
  private listeners: Listener[] = []; private cleanup: (() => void)[] = []; private lastTyping = 0;
  private presence: Record<string, { user_id: string }[]> = {};
  constructor(private name: string) {}
  on(type: string, options: Listener['options'], callback: Listener['callback']) { this.listeners.push({ type, options, callback }); return this; }
  receive(payload: EventPayload) {
    for (const { type, options, callback } of this.listeners) {
      if (type === 'broadcast' && payload.table === 'typing' && this.name === `typing-${payload.new.conversation_id}`) callback({ ...payload, payload: payload.new });
      if (type !== 'change') continue;
      if (payload.table === 'resync') { callback(payload); continue; }
      if (options.table !== payload.table || (options.event !== '*' && options.event !== payload.eventType)) continue;
      if (options.filter) { const [field, value] = options.filter.split('=eq.'); if ((payload.eventType === 'DELETE' ? payload.old : payload.new)[field] !== value) continue; }
      callback(payload);
    }
  }
  subscribe(callback?: (status: string) => void) {
    this.cleanup.push(onLive(payload => this.receive(payload))); callback?.('SUBSCRIBED');
    if (this.name.startsWith('typing-')) this.cleanup.push(joinConversation(this.name.slice(7)));
    if (this.listeners.some(l => l.type === 'presence')) {
      this.cleanup.push(onPresence(ids => { this.presence = Object.fromEntries(ids.map(id => [id, [{ user_id: id }]])); this.listeners.filter(l => l.type === 'presence').forEach(l => l.callback({ new: {}, old: {} })); }));
    }
    return this;
  }
  track(_state: unknown) { return Promise.resolve(); }
  presenceState() { return this.presence; }
  send(_payload: unknown) { if (this.name.startsWith('typing-') && Date.now() - this.lastTyping > 1200) { this.lastTyping = Date.now(); void liveRequest('typing:start', { conversation_id: this.name.slice(7) }).catch(() => {}); } }
  close() { this.cleanup.forEach(fn => fn()); this.cleanup = []; }
}
const urls = new Map<string, string>();
export const api = {
  from: <K extends keyof Rows>(table: K) => new Query<Rows[K]>(table),
  channel: (name: string, _options?: unknown) => new Channel(name),
  removeChannel: (channel: Channel) => channel.close(),
  auth: { getUser: async () => ({ data: await request<{ user: AuthUser }>('/api/auth/session') }) },
  storage: { from: (bucket: string) => ({
    upload: async (path: string, file: Blob, _options?: unknown) => {
      try { const form = new FormData(); form.append('file', file, file instanceof File ? file.name : path); const result = await request<Result<{ path: string; publicUrl: string }>>(`/api/media/${bucket}`, { method: 'POST', body: form }); if (result.data) urls.set(`${bucket}/${path}`, result.data.publicUrl); return result; }
      catch (error) { return { data: null, error: { message: error instanceof Error ? error.message : 'Upload failed' } }; }
    },
    getPublicUrl: (path: string) => ({ data: { publicUrl: path.startsWith('/api/media/') ? path : urls.get(`${bucket}/${path}`) || '' } }),
  }) },
};
