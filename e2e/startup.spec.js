import { test, expect } from '@playwright/test';

test('startup reveals usable forms and does not replay on auth navigation', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let releaseSession;
  const sessionGate = new Promise(resolve => { releaseSession = resolve; });
  await page.route('**/api/auth/session', async route => {
    const response = await route.fetch();
    await sessionGate;
    await route.fulfill({ response });
  });
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const intro = page.getByRole('status', { name: 'Opening Vibify' });
  await expect(intro).toBeVisible();
  // The form must not receive focus while covered by the intro.
  await page.keyboard.press('Tab');
  expect(await page.getByPlaceholder('Email address').evaluate(el => el === document.activeElement)).toBe(false);
  await page.screenshot({ path: 'artifacts/startup-desktop-intro.png', animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'artifacts/startup-mobile-intro.png', animations: 'disabled' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  releaseSession();
  // Allow for the deliberately delayed session response as well as the logo hold.
  await expect(intro).toBeHidden({ timeout: 12000 });
  await page.getByPlaceholder('Email address').fill('startup-check@example.test');
  await page.getByRole('link', { name: 'Sign up', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Opening Vibify' })).toHaveCount(0);
  await page.getByPlaceholder('Full Name').fill('Startup check');
  await page.getByRole('link', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Opening Vibify' })).toHaveCount(0);
  await expect(page.getByPlaceholder('Email address')).toBeVisible();
  expect(errors).toEqual([]);
});

test('reduced motion skips the intro delay and keeps the background static', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await expect(page.locator('.brand-intro')).toHaveCount(0, { timeout: 1200 });
  await page.getByPlaceholder('Email address').fill('reduced-motion@example.test');
  expect(await page.locator('.auth-card-enter').evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  expect(await page.locator('.startup-content').evaluate(el => el.inert)).toBe(false);
  const frame = () => page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 80 } });
  const first = await frame();
  await page.waitForTimeout(180);
  expect(await frame()).toEqual(first);
});

test('login remains usable without WebGL and fits a small viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : original.call(this, kind, ...args);
    };
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/login');
  await expect(page.locator('.brand-intro')).toHaveCount(0, { timeout: 7000 });
  await page.getByPlaceholder('Email address').fill('fallback@example.test');
  await page.getByPlaceholder('Password', { exact: true }).fill('NotSubmitted123');
  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'artifacts/startup-mobile-login.png' });
  expect(errors).toEqual([]);
});
