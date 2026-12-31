import { expect, type Page, test } from '@playwright/test';

function attachErrorCollectors(page: Page): {
  consoleErrors: string[];
  pageErrors: string[];
} {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.stack ?? err.message);
  });

  return { consoleErrors, pageErrors };
}

async function waitFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let remaining = n;
        const step = () => {
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
          } else {
            requestAnimationFrame(step);
          }
        };
        requestAnimationFrame(step);
      }),
    count
  );
}

async function waitForGameReady(page: Page): Promise<void> {
  const canvas = page.locator('#game');
  await expect(canvas).toBeVisible();
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('#hud-zone')).toBeVisible();

  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const el = document.getElementById('game') as HTMLCanvasElement | null;
        if (!el || el.width <= 0 || el.height <= 0) return false;
        return Boolean(el.getContext('webgl2') || el.getContext('webgl'));
      });
    })
    .toBe(true);

  await waitFrames(page, 2);
}

test.describe('Horizon Drift WebGL Smoke Suite', () => {
  test('boots 3D WebGL canvas and HUD cleanly with zero errors', async ({ page }) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);

    await page.goto('/');
    await waitForGameReady(page);

    const canvasBox = await page.locator('#game').boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(canvasBox!.width).toBeGreaterThan(300);
    expect(canvasBox!.height).toBeGreaterThan(200);

    await expect(page.locator('#hud-zone')).toHaveText('NEO METRO DOWNTOWN');
    await expect(page.locator('#hud-score')).toBeVisible();
    await expect(page.locator('#hud-speed')).toBeVisible();
    await expect(page.locator('#hud-minimap')).toBeVisible();
    await expect(page.locator('#hud-fps')).toHaveText(/\d+\s+FPS/);

    expect(consoleErrors, 'Expected zero console.error messages').toEqual([]);
    expect(pageErrors, 'Expected zero uncaught pageerror exceptions').toEqual([]);
  });

  test('opens/closes Pause & Settings dialog (O / Esc) and persists preset across reload', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);

    await page.goto('/');
    await waitForGameReady(page);

    const dialog = page.locator('#settings-dialog');
    const presetBadge = page.locator('#settings-preset-badge');
    const lowPresetBtn = dialog.locator('[data-setting="preset"][data-value="low"]');

    await expect(dialog).not.toBeVisible();

    // Open with O
    await page.keyboard.press('KeyO');
    await expect(dialog).toBeVisible();
    await expect(presetBadge).toHaveText('HIGH');

    // Close with Esc
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();

    // Wait past the 2-frame Escape reopen guard, then open with Esc
    await waitFrames(page, 3);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();

    // Switch graphics preset to Low and verify active state
    await lowPresetBtn.click();
    await expect(presetBadge).toHaveText('LOW');
    await expect(lowPresetBtn).toHaveAttribute('aria-pressed', 'true');

    // Close with O
    await page.keyboard.press('KeyO');
    await expect(dialog).not.toBeVisible();

    // Reload and verify preset persisted via localStorage
    await page.reload();
    await waitForGameReady(page);

    await page.keyboard.press('KeyO');
    await expect(dialog).toBeVisible();
    await expect(presetBadge).toHaveText('LOW');
    await expect(lowPresetBtn).toHaveAttribute('aria-pressed', 'true');

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();

    expect(consoleErrors, 'Expected zero console.error messages').toEqual([]);
    expect(pageErrors, 'Expected zero uncaught pageerror exceptions').toEqual([]);
  });

  test('fast-travels cleanly across City, Bridge, Alps, and Canyon (keys 1-4)', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);

    await page.goto('/');
    await waitForGameReady(page);

    const zone = page.locator('#hud-zone');
    const toast = page.locator('#hud-toast');

    // 2 -> Golden Bay Suspension Bridge
    await page.keyboard.press('Digit2');
    await expect(zone).toHaveText('GOLDEN BAY BRIDGE');
    await expect(toast).toContainText('GOLDEN BAY SUSPENSION BRIDGE');
    await waitFrames(page, 2);

    // 3 -> Alpine Mountain Highway
    await page.keyboard.press('Digit3');
    await expect(zone).toHaveText('ALPINE PEAKS');
    await expect(toast).toContainText('ALPINE MOUNTAIN HIGHWAY');
    await waitFrames(page, 2);

    // 4 -> Red-Rock Canyon
    await page.keyboard.press('Digit4');
    await expect(zone).toHaveText('RED-ROCK CANYON');
    await expect(toast).toContainText('RED-ROCK CANYON');
    await waitFrames(page, 2);

    // 1 -> Back to Neo Metro City Circuit
    await page.keyboard.press('Digit1');
    await expect(zone).toHaveText('NEO METRO DOWNTOWN');
    await expect(toast).toContainText('NEO METRO CITY CIRCUIT');
    await waitFrames(page, 2);

    expect(consoleErrors, 'Expected zero console.error messages').toEqual([]);
    expect(pageErrors, 'Expected zero uncaught pageerror exceptions').toEqual([]);
  });
});
