import { expect, test } from '@playwright/test';

test('creator workbench stays usable across the configured viewport', async ({
  page,
}, testInfo) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: '项目', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '上传视频' })).toBeVisible();

  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasHorizontalOverflow).toBe(false);

  await page.getByRole('link', { name: '上传视频' }).click();
  await expect(page).toHaveURL(/\/upload$/);
  await expect(
    page.getByRole('heading', { level: 1, name: '上传视频', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('选择源游戏录屏')).toBeAttached();
  await expect(page.getByLabel('选择借鉴视频（可选）')).toBeAttached();
  await expect(page.getByText('使用借鉴视频时必须确认自有、已授权或属于公共领域。')).toBeVisible();

  await page.getByRole('button', { name: '切换主题' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', /light|dark/);

  if (testInfo.project.name === 'mobile-chromium') {
    const navigation = page.getByRole('navigation', { name: '移动端主导航' });
    const navigationBox = await navigation.boundingBox();
    expect(navigationBox?.y).toBeGreaterThanOrEqual(740);
    const continueButton = page.getByRole('button', { name: '创建并上传' });
    await continueButton.scrollIntoViewIfNeeded();
    const buttonBox = await continueButton.boundingBox();
    const updatedNavigationBox = await navigation.boundingBox();
    expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(updatedNavigationBox!.y);
    await page.locator('main').evaluate((main) => main.parentElement?.scrollTo(0, 0));
  }

  await page.screenshot({
    fullPage: true,
    path: testInfo.outputPath('upload-workbench.png'),
  });
});

test('upload workbench renders in both supported themes', async ({ page }, testInfo) => {
  for (const theme of ['light', 'dark'] as const) {
    await page.addInitScript((selectedTheme) => {
      window.localStorage.setItem('gameflow-theme', selectedTheme);
    }, theme);
    await page.goto('/upload');

    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(
      page.getByRole('heading', { level: 1, name: '上传视频', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '创建并上传' })).toBeVisible();

    await page.screenshot({
      fullPage: true,
      path: testInfo.outputPath(`upload-${theme}.png`),
    });
  }
});
