# Vibify migration report

Verified on 2 December 2026 (Asia/Calcutta).

## Result

The local application is running on MongoDB. React now uses an authenticated Express/Mongoose API, and MongoDB is the sole server-side application database. MongoDB Compass is open to the saved connection **Vibify Local MongoDB**, database **vibify**.

The accessible data migration, local application workflows, browser checks, build and security checks passed. Full acceptance remains conditional on access to protected source data, external integration credentials and administrator permission for a restart of the Windows MongoDB service. These unavailable checks are not marked as passed.

## Architecture and connection

- Previous: React → Supabase Auth / PostgreSQL / Storage / Realtime; AI through a Supabase Deno function and Lovable gateway.
- Updated: React → same-origin REST / authenticated SSE → Express 5 / Mongoose → local MongoDB and GridFS. Provider credentials stay on the server.
- Installed MongoDB: **9.0.8**, existing Windows service `MongoDB`, running and automatically started by Windows. No MongoDB reinstall, Docker or cloud database was introduced.
- URI: `mongodb://127.0.0.1:27017/vibify`; database: `vibify`.
- Backend: `http://127.0.0.1:3001`; frontend: `http://localhost:8080`; health: `/api/health`.
- Pool: 1–20 connections; bounded startup retries and timeouts, driver reconnection, graceful backend shutdown and active health pings.

## Imported data

| Source records | Exported | Present and validated |
| --- | ---: | ---: |
| Profiles | 8 | 8 |
| Posts | 1 | 1 |
| Likes | 4 | 4 |
| Comments | 3 | 3 |
| Follows | 13 | 13 |
| Conversations / messages / stories / vibe requests | No rows visible to the supplied key | No claim of a complete private export |

There are **29 imported social records**, plus **8 reserved user identities** preserving the original user UUIDs. The administrative auth export returned HTTP 403. Passwords and private records were not invented or replaced.

**9 media files (6,726,118 bytes)** were copied to GridFS, stored in 32 chunks. All nine SHA-256 checksums were verified against the backed-up bytes. Source field values, timestamps, record counts and relationships passed validation with **zero integrity errors**. Repeated imports inserted **zero duplicates**.

The original database was never changed. The original checkout is in `.migration/original-project.zip`. The initial source export, media copies, target backup and write journal are in `.migration/2026-12-01T15-33-04-822Z/`. The final repeated import and validation are in `.migration/2026-12-02T03-39-58-954Z/`. Backup files may contain private configuration or data and are Git-ignored.

## Models and security

Collections: `users`, `profiles`, `posts`, `likes`, `comments`, `follows`, `conversations`, `messages`, `stories`, `vibe_requests`, `saved_posts`, `sessions`, `password_resets`, `oauth_states`, `ai_messages`, `ai_turns`, `media.files`, `media.chunks`.

Unique indexes protect UUIDs, normalized usernames/emails, social pairs, conversation pairs and saved/liked posts. Reference checks preserve user/post/conversation relationships; post deletion removes dependent likes/comments/saves. Sessions and one-time credentials have TTL indexes. Feed, conversation, unread, search and media lookup indexes are documented in [ARCHITECTURE.md](ARCHITECTURE.md).

Passwords use bcrypt cost 12. Sessions use random HttpOnly SameSite cookies with hashed tokens in MongoDB and Secure in production. Ownership, private-profile visibility and message membership are enforced on the server, including media requests. Strict schemas, bounded input and uploads, literal escaped search, CSRF headers, origin checks, rate limiting and Helmet protect the APIs. Browser code has no database or provider credentials.

Imported identities without hashes remain locked until verified. A temporary claim workflow validates the original confirmed account identity using the original credentials and matching UUID, then stores a local bcrypt hash. Password recovery uses one-time tokens and requires configured email delivery. Google OAuth uses state and PKCE. Live external login/recovery was not tested without user credentials.

## Verification

| Check | Result |
| --- | --- |
| TypeScript frontend and Vite configuration | Passed |
| ESLint frontend and backend | Passed, 0 errors; 10 existing/compatibility warnings |
| Existing Vitest suite | 1 test passed |
| Real MongoDB API and migration suite | 12 tests passed |
| Production build | Passed; non-blocking bundle-size advisory |
| Production server smoke check | Passed startup, MongoDB health, SPA routing, built JavaScript delivery, security headers and unauthorized API rejection |
| Dependency audit | 0 known vulnerabilities |
| Browser registration, logout/login and session persistence | Passed |
| Feed, image uploads, comments, likes and saves across reloads | Passed |
| Profile, avatar editing, saved grid and literal user search | Passed |
| Stories upload/viewing | Passed |
| Two-account live messaging, media and voice recording/upload | Passed using Chromium's synthetic microphone |
| Notifications and mobile layout | Passed |
| Browser console and local API network failures during successful workflow | None unexpected |
| Unauthorized access, private data/media, duplicates, invalid inputs, NoSQL operators, CSRF | Rejected as expected |
| Comments/replies, post editing/deletion and dependent-record cleanup | Passed API tests |
| Missing AI configuration | Explicit 503 configuration error, no fabricated answer |
| Database unavailable / reconnect | Health returned 503, recovered after reconnect |
| Actual backend process restart | Existing session, post and GridFS bytes remained available |
| Repeat import and guarded rollback | Passed in isolated test databases |
| Actual system MongoDB service restart | Blocked by Windows service-control permissions; service remains running |

Browser screenshots and machine-readable test results are in `artifacts/`. Test accounts and their content were removed after testing; no demonstration data was left in `vibify`. Browser tests exercised the real local API, not mocked network responses.

## Files

The server, REST client, account recovery page, integration/migration tests and documentation were added. Existing data hooks and components were refactored to use the local API. Package scripts, dependencies, lockfile, Vite, Tailwind and environment examples were updated. Obsolete Supabase browser clients, Deno/SQL runtime files, unused mock data, stale Bun locks and the static-only Vercel configuration were removed after backup and validation.

See [FILE_CHANGES.md](FILE_CHANGES.md) for the full path-by-path inventory. The original styles and artwork remain intact. Minor functional repairs include using the existing application layout on Home, the missing 250 ms Tailwind duration, accessible dialog titles and persistent bookmarks.

## Startup

The backend and frontend are already running. For a later session, from this project directory:

```powershell
npm install
npm run dev
```

Open [Vibify](http://localhost:8080). Separate commands are `npm run dev:server` and `npm run dev:client`. `npm run db:check` audits the actual local database. See [README.md](../README.md) for production startup and test commands.

## Remaining external requirements

1. A Supabase service-role key or trusted administrative export is needed to migrate protected conversations/messages/stories/requests and account details that the supplied public key cannot read. Existing account password verification requires the actual account owner or a valid reset workflow.
2. Gemini AI is connected and live responses have been verified with the owner's server-only key. Google sign-in still needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; email recovery still needs `SMTP_URL` and `MAIL_FROM`. Those optional integrations remain unverified without credentials.
3. Windows administrator service-control permission is needed to restart the system MongoDB service and verify persistence across that specific restart. Reconnecting and restarting the backend have already been verified.
4. Bloom and Promptify are absent from this checkout. No private device-local wellness records were accessed or centralized. n8n had no existing workflow configuration in the source; an optional server webhook adapter is available.
5. This is a single local backend on a standalone MongoDB service. It does not claim multi-document transactions or multi-process SSE/rate-limit coordination.

Implementation references: [Mongoose connections](https://mongoosejs.com/docs/connections.html), [MongoDB GridFS](https://www.mongodb.com/docs/drivers/node/current/crud/gridfs/), [Express security](https://expressjs.com/en/advanced/best-practice-security/).

## AI chat follow-up — 2 December 2026

Vibify AI now has general-purpose instructions covering learning, coding, writing, planning and everyday conversation in a warm, lightly playful voice. The active UI retains its design and adds stop/retry, visible connection errors, safe Markdown, input limits, history-loading recovery, and mobile composer clearance above navigation. The dormant canned FAQ now links to the real AI page.

Successful exchanges are atomic `ai_turns` documents with owner/date and unique owner/request-ID indexes. Existing `ai_messages` remain readable. Provider errors, interrupted streams and failed MongoDB writes never become saved assistant replies. Retries reuse a request ID; a committed response can be recovered without another provider call. The single backend process serializes each user's active request and blocks clearing during a reply. The owner's Gemini key is stored only in the ignored local `.env`; no credential is embedded in source code or browser assets.

Verification: the backend/migration suite passed 23 tests before two additional AI cases were added; all 13 final targeted AI checks passed, including real MongoDB persistence after reconnection and application recreation, duplicate prevention, ownership, cancellation, malformed streams and simulated database write failure. Three browser AI checks passed, followed by a focused passing mobile-layout check. Type checking, the frontend test and production build passed; lint has zero errors and 10 existing warnings. The build retains its existing bundle-size advisory. `npm run db:check` reports valid relationships and no errors. Temporary fixture accounts and test databases were removed.

Automated provider fixtures remain confined to tests. Subsequent live verification on 2 December 2026 used the owner's Gemini key and `gemini-2.5-flash`. The bare key line in `.env` was corrected to a `GEMINI_API_KEY` assignment, and the API was restarted. Google's OpenAI-compatible endpoint accepted Bearer authentication and streamed real replies with the existing adapter.

Through the actual Vibify browser UI, Gemini explained APIs using the requested fictional app “Moon Mango”, then correctly recalled that name and wrote a playful launch caption. Both complete exchanges were verified in `vibify.ai_turns` (two documents, four displayed messages), with a valid owner relationship. After restarting the backend, both records remained and their question/answer SHA-256 hashes matched. The private local evidence is `.migration/live-ai-verification.json`; it contains no provider key. The API health check passed, backend error logs were empty, and a scan confirmed the key is absent from the production bundle and backend logs. This verifies these live interactions, not universal model accuracy. Lovable and n8n were not used or separately verified.
