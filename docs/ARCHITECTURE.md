# Vibify local architecture

The original checkout is a React 18 / TypeScript / Vite application with no Node backend. React directly called Supabase Auth, PostgREST, Storage, Realtime and a Deno chat function. Nine SQL migrations describe profiles, posts, likes, comments, follows, conversations, messages, stories and vibe requests. Notifications are derived from follows and requests. The original private-post restriction existed in React rather than in the public posts policy.

The migrated application uses the same React components and styles. A small typed REST client sends authenticated requests to Express 5; only Express and administrative scripts access MongoDB through Mongoose. Vite proxies `/api` to the loopback backend. In production, Express can serve the built `dist` directory. Uploaded files live in MongoDB GridFS, including the original accessible uploads. SSE provides authenticated updates without requiring a MongoDB replica set. Messages survive disconnected clients and are fetched again when SSE reconnects.

```mermaid
flowchart LR
  React[React / Vite] -->|same-origin REST, HttpOnly cookie| Express[Express API]
  Express -->|Mongoose| Mongo[(Local MongoDB: vibify)]
  Express -->|GridFS streams| Mongo
  Express -->|authorized SSE events| React
  Express -->|optional server credentials| AI[Gemini / Lovable / n8n]
  Express -->|optional OAuth| Google[Google]
  Express -->|optional recovery mail| SMTP[SMTP]
```

## Server responsibilities

| Location | Responsibility |
| --- | --- |
| `server/config.js`, `server/db.js` | Environment, bounded connection pool, startup retries, driver reconnection, connection lifecycle |
| `server/models/index.js` | Validated schemas, timestamps, UUID identifiers, indexes |
| `server/controllers/` | Registration, login, reset, resource operations, ownership and relation checks |
| `server/routes/` | GridFS, Google OAuth, AI, SSE, typing, presence |
| `server/services/` | Visibility rules, safe filters, media authorization, integrity validation, events |
| `server/middleware/` | Session lookup, CSRF/origin checks, safe error responses |
| `server/scripts/` | Source export/import, backup, rollback, integrity audit |
| `server/tests/`, `e2e/` | Real MongoDB integration tests and Chromium workflows |

## Collections and relationships

Every application document has a unique public UUID `id` and MongoDB's internal `_id`. Existing UUIDs remain unchanged. Dates use BSON dates and serialize as ISO timestamps. `created_at` and `updated_at` are managed by Mongoose; import preserves source timestamps.

| Collection | Relationships / significant indexes |
| --- | --- |
| `users` | Unique partial email and Google subject; bcrypt hash never returned to clients; imported identities can require verification |
| `profiles` | Unique `user_id` -> users, unique normalized username, display name index; privacy, presence and notification read cursor |
| `posts` | `user_id` -> users; user/date and feed/date indexes; caption text index |
| `likes`, `saved_posts` | User and post references; unique `(user_id, post_id)` |
| `comments` | User, post, optional parent comment; post/date index; replies constrained to the same post |
| `follows` | Two users; unique directed pair; self-follow rejected |
| `vibe_requests` | Sender and recipient users; unique directed pair; recipient/status index; only recipient decides |
| `conversations` | Two users in canonical sorted order; unique pair; participant/date indexes |
| `messages` | Conversation and sender; conversation/date and unread indexes; only participants read, recipients acknowledge, senders delete |
| `stories` | User; user/date and expiration indexes; expired records hidden without destructive import-time deletion |
| `sessions` | User; unique SHA-256 token hash; expiry TTL; raw token exists only in the HttpOnly cookie |
| `password_resets`, `oauth_states` | Hashed one-time secrets; expiry TTL; OAuth uses state and PKCE |
| `ai_messages` | Legacy user-owned AI history, preserved and readable; user/date index |
| `ai_turns` | Atomic completed question/answer exchanges; user/date index and unique user/request ID for safe retries |
| `media.files`, `media.chunks` | GridFS indexes plus owner/bucket index and unique partial original-media URL; metadata retains source checksum |

Notifications remain projections of persisted follows and vibe requests, with the read timestamp in the profile. No separate mock notification database is used. Saves that were previously component-only state are now persistent.

## API and security

`GET/POST/PATCH/DELETE /api/data/:resource` uses an allowlisted resource name, projection, scalar filters, escaped literal search and bounded pagination. It does not accept MongoDB operators, arbitrary collections or unrestricted update documents. Results have `{ data, error, count }`. The query parameter `q` is encoded JSON; supported keys are `fields`, `filters`, `or`, `search`, `order`, `ascending`, `limit` (1–500), `offset`, `count` and `head`. The compatibility client preserves the existing component data flow; every operation goes through REST and server authorization.

All writes require `X-Vibify-Request: 1`. Browser origins must exactly match `APP_ORIGIN`. Cookies use HttpOnly and SameSite=Lax, with Secure enabled in production. Passwords use bcrypt cost 12 with a 72-byte upper bound; new passwords require 10 characters. Helmet, body/upload limits, auth and AI rate limiting, strict schemas, field allowlists and signature-checked uploads supplement access checks. Private media is authorized at retrieval, including byte-range requests for audio.

`/api/health` performs an actual MongoDB ping and returns 503 when unavailable. Session expiry is checked on every API request and during live connections. Database buffering is disabled so failures surface instead of silently queuing work. The driver reconnects after transient outages.

The default deployment is a single local Express process and the existing standalone MongoDB service. Multi-document writes use explicit ownership checks and compensating actions; standalone MongoDB does not provide cross-document transactions. SSE invalidations cover API writes; edits made directly in Compass require a refresh. Rate limits are process-local. A distributed deployment would require additional coordination and is outside this local migration.

## Scope and privacy

Bloom and Promptify do not exist in this checkout. There is no wellness schema, calendar route or private local wellness dataset to migrate. The migration never reads browser storage or uploads wellness records. n8n appeared only in the old README; a server-side webhook adapter is now available when configured. The old static FAQ chatbot now links to the same authenticated AI page. Active AI uses the configured provider and MongoDB history. Per-user in-flight coordination targets this single-process local backend; multiple backend workers would require a shared lock. The dormant Reels component is not a substitute for server persistence.

The original CSS, artwork, animations and navigation are retained. The home page now uses the existing AppLayout (it was missing in the original route), the missing 250 ms Tailwind duration is defined, and dialogs have invisible accessible titles. Account recovery adds the required authentication UI. No visual redesign was performed.
