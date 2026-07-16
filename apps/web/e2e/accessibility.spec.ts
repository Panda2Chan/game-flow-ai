import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('workbench has no critical or serious accessibility violations', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await page.addInitScript((selectedTheme) => {
      window.localStorage.setItem('gameflow-theme', selectedTheme);
    }, theme);
    await page.goto('/upload');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('form', { name: '视频上传表单' })).toBeVisible();

    const result = await new AxeBuilder({ page }).analyze();
    const blocking = result.violations.filter(
      (violation) => violation.impact === 'critical' || violation.impact === 'serious',
    );
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
  }
});

test('upload configuration follows a stable keyboard path', async ({ page }) => {
  await page.goto('/upload');
  const name = page.getByRole('textbox', { name: '项目名称' });
  await name.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: '目标时长' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: '文案风格' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: '游戏名称' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: '目标受众' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox', { name: '抖音' })).toBeFocused();
  for (let index = 0; index < 5; index += 1) await page.keyboard.press('Tab');
  await expect(page.getByLabel('选择源游戏录屏')).toBeFocused();
});

test('reduced motion removes interaction transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/upload');

  const transitionDuration = await page
    .getByRole('button', { name: '创建并上传' })
    .evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(Number.parseFloat(transitionDuration)).toBeLessThanOrEqual(0.00001);
});
