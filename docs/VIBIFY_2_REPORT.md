# Vibify 2.0 implementation report

Implemented on 3 December 2026. The application uses the existing local MongoDB 9.0.8 Windows service, database `vibify`, at `mongodb://127.0.0.1:27017/vibify`. No Docker, Redis, cloud database, or replica-set reconfiguration was introduced.

## Architecture and preserved behavior

The original Supabase application had already been migrated to React/TypeScript/Vite → authenticated Express REST APIs → Mongoose/MongoDB and GridFS. This upgrade adds modular discovery, analytics, story lifecycle, and Socket.IO services to that architecture. Existing UUIDs, registration/login, bcrypt passwords, HttpOnly session cookies, profiles/privacy, feed, post editing/deletion, likes, comments/replies, follows/vibe requests, saved posts, image/voice messaging, and Gemini AI remain in place. Existing theme, layouts, navigation patterns, animations, and the requested 3.5-second startup hold are retained. New views reuse the existing visual components.

Browser code never receives database or AI credentials. All durable application state, including recommendation caches, embeddings, history, notifications, and replay events, resides in MongoDB. Socket membership, online presence, typing, and active request coordination are transient process state. Bloom, Promptify, and community entities are absent from this checkout; no private device-local wellness data was collected or centralized.

## Six modules

| Module | Implemented behavior |
| --- | --- |
| VibeMatch | User/post recommendations from interests, skills, biography/content, actual interactions, shared-like peers, connections, recency, and embeddings. Cold-start discovery; explanations; dismiss/reset; personalization toggle. |
| VibeStories | Text/image/video stories; server-enforced 24-hour expiry; public/profile-private/follower audiences; grouped viewed indicators; previous/next, progress, keyboard, pause and background-tab pause; unique viewers, completion, reactions, idempotent replies, owner activity and deletion; GridFS cleanup. |
| VibeTrends | MongoDB aggregation of distinct valid likes, commenters, sharers and savers; time decay; optional interest relevance; hashtags/topics/categories; 1/7/30-day filters; bounded cached pagination and infinite loading. |
| VibePulse | Owner-only 7/30/90-day analytics: impressions, reach, profile views, interactions, engagement, followers/net growth, story completion, daily series, active hours and top posts. Recharts renders genuine data and explicit empty states. |
| VibeSearch | Debounced keyword/prefix/semantic search for people, posts, hashtags, skills and interests; natural-language queries; actual-data suggestions; per-user history and clearing; stable cached cursors; server-side privacy checks before ranking and hydration. |
| VibeLive | Authenticated Socket.IO with user/conversation rooms, persistent messages and notifications, delivered/read receipts, ephemeral typing/presence, live likes/comments/stories, idempotent sends, and MongoDB replay plus full refresh after reconnect. |

## Models, relationships, indexes, and retention

All public application IDs remain UUID strings. Models use strict schemas, timestamps, field validation, and unique constraints; API inputs additionally pass strict Zod validation. Existing user/profile/post/conversation relationships are preserved as references. Mongoose builds indexes on startup; the upgrade adds TTL to the existing story expiry index using `collMod`.

| Collection group | Relationships and important indexes |
| --- | --- |
| `users`, `profiles` | Unique user ID, email/Google subject where present, profile user ID and username. Profiles add interests, skills, personalization, indexed search tokens and privacy. |
| `posts` | Author reference, category, hashtags, tokens, denormalized author privacy. Author/date, creation date, category/date, hashtag/date, token/date, privacy/date indexes. |
| `likes`, `saved_posts`, `shares`, `comments`, `follows` | User/post references; unique user/post reactions, saves and shares; unique follower/following pair; post/date comment indexes; comment parent stays within its post. |
| `conversations`, `messages` | Unique sorted participant pair; conversation/date/read indexes; unique sender/request ID; delivered/read timestamps; optional shared-post reference. |
| `stories` | Author, audience, media type, GridFS URL, expiry. TTL on `expires_at`; author/date and privacy/expiry indexes. |
| `story_views`, `story_reactions`, `story_replies` | Story, actor, owner references; unique viewer/reaction per story; unique reply actor/request ID; TTL matching story expiry. |
| `story_cleanup` | Unique story ID, owner/media reference, indexed due time. Kept independently of the story TTL until cleanup succeeds. |
| `analytics_events` | Actor/owner/resource, server-generated time, unique dedupe key, hashed session identifier. Owner/time/type, actor/time, resource/type indexes; 400-day TTL. |
| `notifications` | Owner/actor/resource, unique dedupe key, persisted read time; owner/date and owner/read indexes. Historical notices can refer to deleted content. |
| `live_events` | Unique event key, resource/actor/owner/recipient/conversation references; ordered MongoDB IDs for replay; 7-day TTL. Replay rechecks current access and does not retain message bodies. |
| `content_embeddings` | Unique resource type/ID/model/version, source hash, normalized vector, status/retry metadata; indexed pending jobs. Public-content embeddings persist; query embeddings expire after one hour. |
| `recommendations` | Per-user ranking cache for match/search/trends; unique user/key; default 120-second TTL; entries bounded to 200 by default, maximum 500. |
| `recommendation_feedback`, `search_history` | User-owned unique feedback/search entries; 90-day TTL; user/date history index. Clearing search history also removes the user's query embeddings and search caches. |
| `blocks`, `job_state` | Unique directed block pair and reverse lookup; unique migration/job name. Blocking applies in both directions to discovery, media, messaging, presence and events. |
| Existing infrastructure | `sessions`, `password_resets`, `oauth_states` retain TTL; `ai_turns` retains unique user/request ID; legacy `ai_messages` stays readable; `media.files` / `media.chunks` store media bytes in GridFS. |

Story reads reject expired records immediately, independent of MongoDB's asynchronous TTL monitor. A worker runs every 15 seconds, deleting associated activity and only unreferenced story media owned by that story's author. Failed work is retried; abandoned story uploads expire after 25 hours. Other media buckets and media still referenced by posts/messages/stories are protected.

## Ranking and embeddings

VibeMatch defaults to `0.40 semantic + 0.25 interests + 0.20 interactions/collaborative + 0.10 social + 0.05 recency`, normalized by the configured weight total. Each component is bounded to 0–1. Own/already-followed/dismissed people and own/dismissed/already-liked-or-saved posts are excluded as applicable. Private or blocked candidates are filtered before ranking and again when returning cached results. Preference changes generate different cache keys.

VibeTrends starts with `(likes + 3 × distinct commenters + 5 × distinct sharers + 4 × distinct savers) / (ageHours + 2)^1.5`. Bounded unique-actor and optional interest-relevance boosts apply afterward. Own engagement is excluded; repeated comments from one actor do not multiply rank. Weights, decay, cache duration and candidate bounds are environment configurable. A cache can be up to two minutes behind new engagement; live post counts update independently.

Gemini `gemini-embedding-001` generates real 768-dimensional vectors server-side with the configured key. Public profile/post embeddings are queued only when source content changes; jobs run in bounded batches with retries and backoff. Query embeddings are coalesced and cached per user. Search combines keyword relevance and cosine similarity over bounded indexed candidate sets. Provider errors return working keyword/interest/activity results without fake embeddings. No Atlas-only vector index is required. This is bounded local retrieval, not an exhaustive nearest-neighbor scan of every record.

## Analytics and live delivery

Analytics are derived from successful authorized writes and qualified visible content views. Own views and known crawler/headless agents are excluded. Repeated impressions/profile views deduplicate per actor/resource/30-minute window; interactions deduplicate by actor/action/resource/day in aggregation. Counts, unique reach, daily series, top posts and active hours use MongoDB aggregation. Regular indexed collections permit unique event keys and reversible event state; a time-series collection is not needed for these semantics. Historical view counts are not invented. Percentage comparisons remain unavailable until enough prior tracking exists. Calendar boundaries use UTC.

Socket.IO validates the existing session cookie and allowed origin, checks membership/blocks on every protected operation, limits event rate/payload size, and rechecks session validity. Sender/recipient IDs and rooms cannot be chosen to impersonate another user. Message request IDs make socket/REST retries idempotent. MongoDB stores events before publishing; reconnects replay up to 200 events per page, rejoin active conversations, deduplicate event IDs, and refresh current resources. Clients acknowledge delivered/read messages; offline messages remain available through MongoDB. Notifications are fetched again even if their transient broadcast was missed. This local deployment uses one API process; no multi-process broadcast adapter is configured.

## API surface

All routes below require authentication; writes also require same-origin protection and `X-Vibify-Request: 1`.

| Routes | Purpose |
| --- | --- |
| `GET /api/v2/match`; `POST/DELETE /match/feedback` | Recommendations, dismissal and reset |
| `GET /api/v2/search`; `GET/POST/DELETE /search/history` | Hybrid search and private history |
| `GET /api/v2/trends`; `POST /posts/:id/share` | Trending aggregation and unique share tracking |
| `GET /api/v2/pulse`; `POST /track` | Private analytics and validated views |
| `GET /api/v2/stories`, `/stories/:id`, `/stories/:id/activity` | Visible stories and owner activity |
| `POST /api/v2/stories/:id/view`, `/reaction`, `/replies` | Story activity |
| `GET /api/v2/notifications`; `POST /notifications/read` | Durable notifications and reads |
| `GET /api/v2/blocks`; `POST/DELETE /blocks/:id` | Block management |
| Existing `/api/data/:resource`, `/api/media/:bucket`, `/api/media/:id` | Authorized CRUD, uploads and range-capable retrieval |

Socket client events: `conversation:join`, `conversation:leave`, `message:send`, `message:delivered`, `message:read`, `typing:start`, `typing:stop`, `sync`. Server events include `change`, `presence:update`, `message:received`, receipt updates, `post:liked`, `post:commented`, `notification:new`, `follower:update`, `story:created`, and `story:expired`. The legacy authenticated SSE endpoint remains compatible.

## Backup, upgrade and recovery

Before this upgrade, application writes were stopped and `.migration/v2-backup-2026-12-03T06-48-09.227Z` saved 162 source files, 18 collections and 93 documents, including GridFS chunks, indexes and BSON types. SHA-256 checksums and an actual restore into a fresh temporary database verified the backup. A separate recovery test restored all 93 records and confirmed that the recovery utility refuses existing database names. Original records were never overwritten or removed by the upgrade.

The upgraded database contains 32 collections. An audit compared all 91 original non-session documents: zero missing IDs, zero changed creation timestamps and zero changed media chunks. Existing session records remain managed by their original expiry policy. Two derived embedding-cache records from deleted early test accounts were archived and cleaned; no user record was removed. Actual current counts and all indexes are in `.migration/v2-runtime-verification.json`.

`npm run db:upgrade` backfills search/privacy metadata, cleanup journals and historical follower notices, and creates indexes without changing original IDs or creation times. It is idempotent and was run twice in an isolated integration test. For a manual upgrade, first stop writes and run `npm run db:backup`. Recovery creates a new database; it never restores destructively over `vibify`:

```powershell
npm run db:backup
npm run db:upgrade
npm run db:check
npm run db:restore -- .migration/<verified-backup> vibify_recovery_review
```

The original Supabase migration's separate journaled rollback remains available as documented in `MIGRATION.md`. The original source remains untouched. Protected source tables and original password hashes were unavailable; the previously imported 8 accounts remain reserved pending verified identity claims/recovery. Google OAuth and email password recovery still require their respective external credentials.

## Run locally

```powershell
npm install
npm run dev
```

Frontend: http://localhost:8080. API health: http://127.0.0.1:3001/api/health. Use `localhost:8080` consistently because the configured browser origin controls cookies/CORS/socket access. Separate commands: `npm run dev:server` and `npm run dev:client`. Production: `npm run build`, then `npm start` with `NODE_ENV=production` and an HTTPS `APP_ORIGIN` behind the deployment's TLS endpoint. Do not start duplicate servers on occupied ports.

Validation commands: `npm run test:server`, `npm run test:e2e`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run db:check`. Server/browser tests use real isolated MongoDB databases; browser tests start dedicated servers on 3012/8082 and remove the temporary database afterward. Browser artifacts are under `artifacts/`. Test execution results are recorded below after the final run.

## Operational limits

The local MongoDB service is standalone. Persistence was tested across API recreation/restart and MongoDB client reconnection, and backup recovery was tested against real MongoDB. Restarting the Windows MongoDB service requires administrator rights unavailable to the execution process; an OS service restart is not claimed. Multi-document operations use ordered, idempotent writes and recovery/refresh on this standalone installation; replica-set transactions and change streams are not claimed. Analytics cannot prove that every client-reported view is human. Discovery is intentionally bounded and historical analytics only cover genuinely recorded events.
