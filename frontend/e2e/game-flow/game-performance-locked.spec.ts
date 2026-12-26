import { test, expect } from '@playwright/test';

const WEB_URL = process.env.BASE_URL || 'http://localhost:5173';

test.describe('Gameplay Performance & Route Kill-Switch (Step 7 locked)', () => {
  test('Game route disables landing/lobby ambient animation and has no blur filters', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`${WEB_URL}/test`);
    await page.waitForFunction(() => {
      const host = document.querySelector('.member-card-section.host-section');
      if (!host || !host.querySelector('.btn-count-sm')) return false;
      const botsHeading = Array.from(document.querySelectorAll('h3'))
        .find((h) => /Bài của Bots/i.test(h.textContent || ''));
      if (!botsHeading) return false;
      return document.querySelectorAll('.member-card-section').length >= 5;
    }, { timeout: 30_000 });
    await page.locator('.btn-start').click();
    await page.waitForURL(/\/game\//, { timeout: 15_000 });
    await expect(page.locator('.deck-pile')).toBeVisible({ timeout: 20_000 });
    const intro = page.locator('.turn-intro__btn');
    if (await intro.isVisible({ timeout: 2_000 }).catch(() => false)) await intro.click();

    const audit = await page.evaluate(() => {
      const route = document.body.getAttribute('data-route');
      const blurred = Array.from(document.querySelectorAll('*')).filter((el) => {
        const s = getComputedStyle(el);
        return (s.backdropFilter && s.backdropFilter.includes('blur(')) ||
               (s.filter && s.filter.includes('blur('));
      }).length;
      const infinite = Array.from(document.querySelectorAll('*')).filter((el) =>
        getComputedStyle(el).animationIterationCount === 'infinite',
      ).length;
      return { route, blurred, infinite };
    });
    expect(audit.route).toBe('game');
    expect(audit.blurred).toBe(0);
    expect(audit.infinite).toBe(0);
  });

  test('Measured idle FPS in game room >= 45', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`${WEB_URL}/test`);
    await page.waitForFunction(() => {
      const host = document.querySelector('.member-card-section.host-section');
      if (!host || !host.querySelector('.btn-count-sm')) return false;
      const botsHeading = Array.from(document.querySelectorAll('h3'))
        .find((h) => /Bài của Bots/i.test(h.textContent || ''));
      if (!botsHeading) return false;
      return document.querySelectorAll('.member-card-section').length >= 5;
    }, { timeout: 30_000 });
    await page.locator('.btn-start').click();
    await page.waitForURL(/\/game\//, { timeout: 15_000 });
    await expect(page.locator('.deck-pile')).toBeVisible({ timeout: 20_000 });
    const intro = page.locator('.turn-intro__btn');
    if (await intro.isVisible({ timeout: 2_000 }).catch(() => false)) await intro.click();
    await page.waitForTimeout(1200);

    const fps = await page.evaluate(() => new Promise<number>((resolve) => {
      let frames = 0;
      const start = performance.now();
      const tick = () => {
        frames++;
        const elapsed = performance.now() - start;
        if (elapsed >= 2000) resolve((frames * 1000) / elapsed);
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    expect(fps).toBeGreaterThanOrEqual(45);
  });
});
