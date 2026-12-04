import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
test('video story uploads to GridFS, plays, pauses and cleans up on deletion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const name = `video_${randomUUID().slice(0, 8)}`;
  const signup = await page.request.post('/api/auth/register', { headers: { 'X-Vibify-Request': '1' }, data: { email: `${name}@example.test`, username: name, display_name: 'Video story test', password: 'Video-story-test-password-42' } });
  expect(signup.status()).toBe(201); const user = (await signup.json()).user;
  await page.goto('/');
  // Generate a real small WebM fixture with Chromium's encoder.
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 240;
    const context = canvas.getContext('2d'), stream = canvas.captureStream(10);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' }), chunks = [];
    recorder.ondataavailable = event => chunks.push(event.data);
    const done = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start(); let frame = 0;
    const timer = setInterval(() => { context.fillStyle = '#8c5315'; context.fillRect(0, 0, 160, 240); context.fillStyle = '#ffe197'; context.beginPath(); context.arc(80, 100 + Math.sin(frame++ / 3) * 20, 25, 0, Math.PI * 2); context.fill(); }, 100);
    await new Promise(resolve => setTimeout(resolve, 1600)); recorder.stop(); await done; clearInterval(timer); stream.getTracks().forEach(track => track.stop());
    return Array.from(new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer()));
  });
  await page.getByRole('button', { name: /Your story Add story/ }).click();
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'vibe.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) });
  await expect(page.getByRole('dialog').locator('video')).toBeVisible();
  await page.getByRole('textbox', { name: 'Story caption' }).fill('Moving with the vibe');
  await page.getByRole('dialog').getByRole('button', { name: 'Share', exact: true }).click(); await expect(page.getByRole('dialog')).toBeHidden();
  const client = await MongoClient.connect(process.env.MONGODB_URI);
  try {
    const db = client.db(), story = await db.collection('stories').findOne({ user_id: user.id });
    expect(story.media_type).toBe('video'); expect(story.image_url).toMatch(/^\/api\/media\//);
    expect(await db.collection('media.files').countDocuments({ 'metadata.owner': user.id, 'metadata.bucket': 'stories' })).toBe(1);
    await page.getByRole('button', { name: 'Your story Your story' }).click();
    await expect(page.getByRole('dialog').locator('video')).toBeVisible();
    await expect.poll(() => page.getByRole('dialog').locator('video').evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
    await page.getByRole('button', { name: 'Pause story' }).click();
    await expect.poll(() => page.getByRole('dialog').locator('video').evaluate(video => video.paused)).toBe(true);
    await page.screenshot({ path: 'artifacts/v2-video-story.png' });
    await page.getByRole('button', { name: 'Delete story' }).click(); await expect(page.getByRole('dialog')).toBeHidden();
    await expect.poll(() => db.collection('stories').countDocuments({ id: story.id })).toBe(0);
    await expect.poll(() => db.collection('media.files').countDocuments({ 'metadata.owner': user.id, 'metadata.bucket': 'stories' })).toBe(0);
  } finally { await client.close(); }
});
