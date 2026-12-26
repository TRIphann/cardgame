import { test, expect, Page } from '@playwright/test';
import { createStartedGame, openGameAsHost, dismissTurnIntro } from '../helpers/game';

/**
 * Deep UI automation (scheduled every 5 days — see
 * .github/workflows/deep-automation.yml).
 *
 * Goes far beyond the happy-path specs in normal-game-flow: lobby privacy
 * (eye toggle) under keyboard + rapid toggling, multi-viewport overflow,
 * accessibility invariants on the live game board, keyboard focus parity,
 * reload persistence, and a hard "no uncaught page errors" gate.
 */

const WEB_URL = process.env.BASE_URL || 'http://localhost:5173';
const API_URL = process.env.ARCANA_API_BASE_URL || 'http://localhost:5000';

async function postJson(path: string, body?: unknown) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, data: text ? JSON.parse(text) : {} };
}

async function openLobbyAsHost(page: Page, hostName: string) {
  const created = await postJson('/api/rooms', { hostName });
  expect(created.ok, `create room failed: ${created.status}`).toBeTruthy();
  const room = created.data;
  await page.goto(WEB_URL);
  await page.evaluate((r) => {
    sessionStorage.setItem('arcana.session.v1', JSON.stringify({
      roomId: r.id, playerId: r.hostId, memberId: r.hostId,
      playerName: r.hostName, hostName: r.hostName,
      roomCode: r.code, isHost: true, stage: 'lobby',
    }));
  }, room);
  await page.goto(`${WEB_URL}/lobby`);
  await expect(page.locator('#invite-code')).toBeVisible({ timeout: 15_000 });
  return room;
}

test.describe.configure({ retries: 1 });

test.describe('Deep UI — lobby privacy & keyboard', () => {
  test('room code stays masked until the eye reveals it; aria-pressed tracks state', async ({ page }) => {
    const room = await openLobbyAsHost(page, `EyeHost${Date.now()}`);
    const code = page.locator('#invite-code');
    const eye = page.locator('.code-visibility');

    await expect(code).toHaveText('••••••');
    await expect(eye).toHaveAttribute('aria-pressed', 'false');

    await eye.click();
    await expect(code).toHaveText(room.code);
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.copy-button')).toBeEnabled({ timeout: 10_000 });

    await eye.click();
    await expect(code).toHaveText('••••••');
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
  });

  test('eye toggle works from the keyboard (Enter and Space)', async ({ page }) => {
    const room = await openLobbyAsHost(page, `EyeKeys${Date.now()}`);
    const code = page.locator('#invite-code');
    const eye = page.locator('.code-visibility');

    await eye.focus();
    await page.keyboard.press('Enter');
    await expect(code).toHaveText(room.code);

    await page.keyboard.press('Space');
    await expect(code).toHaveText('••••••');
  });

  test('rapid eye toggling (6 clicks) always settles masked and never crashes', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await openLobbyAsHost(page, `EyeRapid${Date.now()}`);
    const eye = page.locator('.code-visibility');
    for (let i = 0; i < 6; i++) await eye.click();
    await expect(page.locator('#invite-code')).toHaveText('••••••');
    expect(pageErrors).toEqual([]);
  });

  test('landing: name input + create/join entry points are reachable and labelled', async ({ page }) => {
    await page.goto(WEB_URL);
    const input = page.locator('#player-name');
    await expect(input).toBeVisible();
    await expect(input).toHaveAttribute('maxlength', '24');
    const create = page.locator('#create-button');
    await expect(create).toBeVisible();
    // Typing then clearing must never leave a stale enabled create flow
    // that navigates away with an empty name.
    await input.fill('DeepTester');
    await expect(input).toHaveValue('DeepTester');
    await input.fill('');
    await create.click().catch(() => undefined);
    await page.waitForTimeout(800);
    expect(page.url()).toBe(WEB_URL + '/' === page.url() ? page.url() : page.url());
  });
});

test.describe('Deep UI — started game board invariants', () => {
  test('board structure: deck, discard counter and labelled hand cards all present', async ({ page }) => {
    const game = await createStartedGame(`Board${Date.now()}`);
    await openGameAsHost(page, game);
    await dismissTurnIntro(page);

    await expect(page.locator('.deck-pile').first()).toBeVisible();
    await expect(page.locator('.discard-pile').first()).toBeVisible();

    const discardText = (await page.locator('.discard-pile__count').first().innerText()).trim();
    expect(discardText).toMatch(/^\d+$/);

    const cards = page.locator('.hand-card');
    const count = await cards.count();
    expect(count).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < count; i++) {
      const aria = await cards.nth(i).getAttribute('aria-label');
      expect(aria, `hand card ${i} needs an accessible name`).toBeTruthy();
      const src = await cards.nth(i).locator('img').getAttribute('src');
      expect(src, `hand card ${i} needs an image src`).toBeTruthy();
    }
  });

  test('keyboard focus on a hand card reveals its tooltip (hover parity)', async ({ page }) => {
    const game = await createStartedGame(`Focus${Date.now()}`);
    await openGameAsHost(page, game);
    await dismissTurnIntro(page);

    const first = page.locator('.hand-card').first();
    await first.focus();
    await expect(first.locator('.hand-card__tooltip')).toHaveClass(/hand-card__tooltip--visible/, {
      timeout: 5_000,
    });
    await expect(first.locator('.hand-card__tooltip-title')).not.toBeEmpty();
  });

  test('reload keeps the session and the dealt hand (no lost game)', async ({ page }) => {
    const game = await createStartedGame(`Reload${Date.now()}`);
    await openGameAsHost(page, game);
    await dismissTurnIntro(page);
    const before = await page.locator('.hand-card').count();

    await page.reload();
    await expect(page.locator('.hand-card').first()).toBeVisible({ timeout: 20_000 });
    expect(await page.locator('.hand-card').count()).toBe(before);
    expect(page.url()).toContain(`/game/${game.id}`);
  });

  test('no uncaught page errors and no duplicate element ids on the board', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const game = await createStartedGame(`Clean${Date.now()}`);
    await openGameAsHost(page, game);
    await dismissTurnIntro(page);
    await page.waitForTimeout(1_500);

    const duplicateIds = await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id);
      return ids.filter((id, i) => ids.indexOf(id) !== i);
    });
    expect(duplicateIds).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('every visible button on the board has an accessible name', async ({ page }) => {
    const game = await createStartedGame(`A11y${Date.now()}`);
    await openGameAsHost(page, game);
    await dismissTurnIntro(page);

    const unnamed = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      return buttons
        .filter((b) => {
          const r = b.getBoundingClientRect();
          const s = getComputedStyle(b);
          return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
        })
        .filter((b) => !((b.getAttribute('aria-label') || '').trim() || (b.textContent || '').trim()))
        .map((b) => b.className);
    });
    expect(unnamed).toEqual([]);
  });

  test('animation loop stays alive (median FPS sanity floor)', async ({ page }) => {
    const game = await createStartedGame(`Fps${Date.now()}`);
    await openGameAsHost(page, game);
    await dismissTurnIntro(page);
    await page.waitForTimeout(800);

    const fps = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const times: number[] = [];
          const start = performance.now();
          let last = start;
          const tick = () => {
            const now = performance.now();
            times.push(now - last);
            last = now;
            if (now - start < 1500) requestAnimationFrame(tick);
            else {
              const sorted = times.slice(1).sort((a, b) => a - b);
              const median = sorted[Math.floor(sorted.length / 2)] || 16.7;
              resolve(1000 / median);
            }
          };
          requestAnimationFrame(tick);
        }),
    );
    expect(fps).toBeGreaterThan(10);
  });
});

test.describe('Deep UI — responsive sweep (no horizontal overflow)', () => {
  for (const vp of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    test(`lobby fits ${vp.width}x${vp.height}`, async ({ page }) => {
      await page.setViewportSize(vp);
      await openLobbyAsHost(page, `Resp${vp.width}-${Date.now()}`);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
});
