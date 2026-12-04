import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import 'dotenv/config';

const prefix = `ai_ui_${randomUUID().slice(0, 8)}`;
const ids = [];
test.beforeEach(async ({ page, context }) => {
  const request = context.request;
  const username = `${prefix}_${ids.length}`;
  const response = await request.post('/api/auth/register', { headers: { 'X-Vibify-Request': '1' },
    data: { email: `${username}@example.test`, username, display_name: 'AI UI test', password: 'AI-browser-test-password-42' } });
  expect(response.status()).toBe(201); ids.push((await response.json()).user.id);
  await page.emulateMedia({ reducedMotion: 'reduce' });
});
test.afterAll(async () => {
  const client = await MongoClient.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/vibify');
  try {
    const db = client.db();
    const owned = await db.collection('users').find({ id: { $in: ids }, email: { $regex: `^${prefix}` } }).toArray();
    const userIds = owned.map(user => user.id);
    for (const name of ['profiles', 'sessions', 'ai_messages', 'ai_turns']) await db.collection(name).deleteMany({ user_id: { $in: userIds } });
    await db.collection('users').deleteMany({ id: { $in: userIds } });
  } finally { await client.close(); }
});

// Provider fixtures are confined to this browser context. MongoDB persistence is
// independently tested by server/tests/ai.test.js against a disposable database.
test('chat separates errors from answers, retries one request and renders Markdown safely on mobile', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  let history = [], attempts = 0; const requests = [];
  await page.route('**/api/chat', async route => {
    const method = route.request().method();
    if (method === 'GET') return route.fulfill({ json: { data: history, configured: true } });
    if (method === 'DELETE') { history = []; return route.fulfill({ json: { ok: true } }); }
    attempts++; const body = route.request().postDataJSON(); requests.push(body);
    if (attempts === 1) return route.fulfill({ contentType: 'text/event-stream', body:
      'data: {"type":"delta","content":"Unfinished test reply"}\n\ndata: {"type":"error","error":"Test connection interrupted. Please retry."}\n\n' });
    history = [{ id: 'fixture-user', role: 'user', content: body.message },
      { id: 'fixture-assistant', role: 'assistant', content: '**Fixture reply:** Here is an example.\n\n```js\nconst hello = "Vibify";\n```\n<script>window.aiUnsafe = true</script>' }];
    return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ type: 'complete', messages: history })}\n\n` });
  });
  await page.goto('/ai-chat');
  await page.getByRole('textbox', { name: 'Message Vibify AI' }).fill('Explain recursion with JavaScript');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('alert')).toContainText('Test connection interrupted');
  await expect(page.locator('[data-chat-role]')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Message Vibify AI' })).toHaveValue('Explain recursion with JavaScript');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('[data-chat-role="assistant"] strong')).toHaveText('Fixture reply:');
  expect(requests[0].request_id).toBe(requests[1].request_id); expect(requests[1].messages).toBeUndefined();
  await expect(page.locator('[data-chat-role="assistant"] pre code')).toContainText('const hello');
  expect(await page.evaluate(() => window.aiUnsafe)).toBeUndefined();
  await page.reload();
  await expect(page.locator('[data-chat-role]')).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Message Vibify AI' })).toBeInViewport();
  const sendBox = await page.getByRole('button', { name: 'Send message' }).boundingBox();
  const navBox = await page.locator('nav:visible').last().boundingBox();
  expect(sendBox.y + sendBox.height).toBeLessThan(navBox.y);
  await page.screenshot({ path: 'artifacts/ai-chat-mobile-fixture.png' });
  await page.getByRole('button', { name: 'Clear conversation' }).click();
  await expect(page.locator('[data-chat-role]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('stop restores the question and history failures can be retried', async ({ page }) => {
  let historyReads = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/chat', async route => {
    if (route.request().method() === 'GET') {
      historyReads++;
      return route.fulfill(historyReads === 1 ? { status: 503, json: { error: 'Test history unavailable.' } }
        : { json: { data: [], configured: true } });
    }
    await gate;
    await route.abort().catch(() => {});
  });
  await page.goto('/ai-chat');
  await expect(page.getByRole('alert')).toContainText('Test history unavailable');
  await page.getByRole('button', { name: 'Reload', exact: true }).click();
  await page.getByRole('textbox', { name: 'Message Vibify AI' }).fill('Tell me something interesting');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('button', { name: 'Clear conversation' })).toBeDisabled();
  await page.getByRole('button', { name: 'Stop reply' }).click();
  await expect(page.getByRole('alert')).toContainText('Stopped.');
  await expect(page.getByRole('textbox', { name: 'Message Vibify AI' })).toHaveValue('Tell me something interesting');
  await expect(page.locator('[data-chat-role]')).toHaveCount(0);
  release();
});

test('real local API reports missing configuration without a fabricated answer', async ({ page }) => {
  const request = page.request;
  const result = await request.get('/api/chat');
  expect(result.status()).toBe(200);
  test.skip((await result.json()).configured, 'A real provider has now been configured; do not consume its quota in a missing-provider test.');
  await page.goto('/ai-chat');
  await expect(page.getByText('Vibify AI is not connected yet.', { exact: false })).toBeVisible();
  await page.getByRole('textbox', { name: 'Message Vibify AI' }).fill('What is 2 + 2?');
  await expect(page.getByRole('button', { name: 'Send message' })).toBeDisabled();
  await expect(page.locator('[data-chat-role="assistant"]')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/ai-provider-required.png' });
});
