# Vibify

React, TypeScript and Vite frontend with a local Express/Mongoose backend. Application records, sessions, AI history and uploaded media are persisted in MongoDB. The original visual design is preserved.

## Local startup

Use Node.js 24+, npm and the existing local MongoDB service. No Docker or cloud database is required.

```powershell
npm install
# If .env does not exist, copy .env.example to .env and configure it.
npm run dev
```

Open [Vibify](http://localhost:8080). The API listens at [127.0.0.1:3001](http://127.0.0.1:3001/api/health). Use localhost consistently in the browser because APP_ORIGIN defaults to http://localhost:8080. MongoDB defaults to mongodb://127.0.0.1:27017/vibify. Credentials are server-only; no VITE_* database or AI keys are needed.

Separate processes are available with npm run dev:server and npm run dev:client. If port 8080 or 3001 is already in use, stop the existing Vibify process before starting another.

## Validation

```powershell
npm run typecheck
npm run lint
npm test
npm run test:server
npm run build
npm run db:check
npm audit
# Browser tests start their own isolated API/frontend:
npx playwright install chromium
npm run test:e2e
```

Server tests use real MongoDB in isolated test databases and remove them afterwards. Browser tests automatically start an isolated API on port 3012 and frontend on 8082, using a new `vibify_browser_test_*` database that is removed on completion. Your running application and `vibify` records are separate. Microphone tests use Chromium's synthetic microphone. Screenshots and test results are saved under artifacts/.

## Optional integrations

Set `GEMINI_API_KEY`, `LOVABLE_API_KEY`, or `N8N_WEBHOOK_URL` in the server's local `.env` for live AI, then restart the backend. Supply your own provider key; this repository does not include credentials. `AI_MODEL` overrides the provider's default model. If multiple providers are configured, n8n takes precedence, followed by Gemini, then Lovable.

Vibify AI handles general questions with a clear, friendly, lightly playful personality, remembers the current user's saved conversation, streams replies, and supports stop/retry. Failed replies are shown as errors rather than assistant messages. Completed question/answer pairs are atomically saved in `ai_turns`; earlier `ai_messages` remain readable. Request IDs prevent duplicate saved exchanges when retrying a response lost in transit. The provider receives at most 40 prior messages, bounded to 60,000 characters; older history stays in MongoDB. The chat displays the latest 200 messages. AI has no live web browsing or ability to act on accounts.

The n8n webhook receives `messages`, `userId`, and `systemPrompt`. Configure its AI node to use those instructions and conversation messages. It must return JSON containing an `output`, `text`, or `message` string (a one-item array is also accepted). `N8N_WEBHOOK_TOKEN` is optional. Gemini/Lovable use streaming OpenAI-compatible responses. No client receives API keys. Missing credentials show an honest unavailable state; no fake AI responses are generated. AI tests use isolated provider fixtures and real disposable MongoDB databases, so passing them does not certify a live provider connection or answer quality.

Use `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for Google sign-in, and `SMTP_URL` plus `MAIL_FROM` for email password recovery.

Registration, local login, profiles, posts, likes/comments, social connections, messages, stories, saves and GridFS work without those external services. Existing imported accounts require verified ownership before local access.

## Production build

Run npm run build, then set NODE_ENV=production, APP_ORIGIN to your HTTPS origin, PORT and HOST as appropriate, and run npm start. Express serves dist and /api together; configure HTTPS in your hosting environment. The old static-only Vercel configuration cannot host the local backend and has been archived with the original checkout.

## Migration documentation

Vibify 2.0 adds VibeMatch, VibeStories, VibeTrends, VibePulse, VibeSearch, and VibeLive. Discovery is under Explore; analytics and interests are also linked from your profile. See [Vibify 2.0 implementation and verification](docs/VIBIFY_2_REPORT.md) for models, ranking, retention, APIs, socket events, and test results.

- [Architecture, collections and security](docs/ARCHITECTURE.md)
- [Migration, backups, rollback and account recovery](docs/MIGRATION.md)
- [Migration report and verification results](docs/MIGRATION_REPORT.md)

This checkout does not contain Bloom or Promptify. No private device-local wellness records have been centralized.
