import { expect, test } from '@playwright/test';

const login = (page: import('@playwright/test').Page) =>
  page.getByRole('button', { name: /\/auth\/login/ });

test('pick an action, step through it, read the code, open it in the editor', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Pick an action to light its path.')).toBeVisible();

  await login(page).click();
  await expect(page.locator('[data-node-id]').first()).toBeVisible();
  await expect(page.getByText(/step 0 \/ \d+/)).toBeVisible();

  await page.keyboard.press('j');
  await expect(page.getByText(/step 1 \/ \d+/)).toBeVisible();
  await expect(page).toHaveURL(/[?&]s=1\b/);

  await expect(page.locator('[data-code-line]').first()).toBeVisible();
  await expect(page.locator('[data-code-line][data-in="true"]').first()).toBeVisible();

  const opened = page.waitForResponse(
    (response) => response.url().endsWith('/api/open') && response.request().method() === 'POST',
  );
  await page.keyboard.press('o');
  expect((await opened).status()).toBe(204);
  await expect(page.getByText("Couldn't open the editor.")).toHaveCount(0);

  await page.keyboard.press('k');
  await expect(page.getByText(/step 0 \/ \d+/)).toBeVisible();
});

test('a reload keeps the action and the step', async ({ page }) => {
  await page.goto('/');
  await login(page).click();
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(page.getByText(/step 2 \/ \d+/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/step 2 \/ \d+/)).toBeVisible();
});

test('the server will not hand out files from outside the project', async ({ request }) => {
  for (const file of ['../../package.json', '%2e%2e/%2e%2e/package.json', '/etc/passwd']) {
    const response = await request.get(`/api/source?file=${file}`);
    expect(response.status()).toBe(400);
  }
});

test.describe('screens', () => {
  test.skip(
    process.platform !== 'win32',
    'Baselines are taken on Windows; other systems draw text differently.',
  );

  test('overview', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Pick an action to light its path.')).toBeVisible();
    await expect(page).toHaveScreenshot('overview.png');
  });

  test('a path lit, with code', async ({ page }) => {
    await page.goto('/');
    await login(page).click();
    await page.keyboard.press('j');
    await page.keyboard.press('j');
    await expect(page.locator('[data-code-line]').first()).toBeVisible();
    await expect(page.locator('[data-token]').first()).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot('path-with-code.png');
  });

  test('the path list on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 900 });
    await page.goto('/');
    await login(page).click();
    await expect(page.locator('[data-node-id]').first()).toBeVisible();
    await expect(page).toHaveScreenshot('narrow.png');
  });
});

test('the policy the server sends stops an inline script from running', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });
  await page.goto('/');
  await expect(page.getByText('Pick an action to light its path.')).toBeVisible();
  await page.evaluate(
    "document.head.append(Object.assign(document.createElement('script'), { textContent: 'window.__injected = true' }))",
  );
  expect(await page.evaluate('window.__injected')).toBeUndefined();
  expect(violations.length).toBeGreaterThan(0);
});

test('the theme script in the page still runs under the policy', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('clario-theme', 'dark'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
