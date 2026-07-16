import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

const runRealUpload = process.env.RUN_UPLOAD_BROWSER_INTEGRATION === '1';
const sourceFixture = resolve(__dirname, '../../../packages/media/test/fixtures/landscape.mp4');
const referenceFixture = resolve(__dirname, '../../../packages/media/test/fixtures/portrait.mp4');

test('browser uploads source and authorized reference directly to object storage', async ({
  page,
}, testInfo) => {
  test.skip(!runRealUpload, 'requires explicit PostgreSQL, MinIO and API integration environment');
  test.skip(testInfo.project.name !== 'desktop-chromium', 'real upload runs once');

  await page.goto('/upload');
  await page.getByRole('textbox', { name: '项目名称' }).fill(`浏览器直传-${Date.now()}`);
  await page.getByRole('textbox', { name: '游戏名称' }).fill('合成大作战');
  await page.getByRole('textbox', { name: '目标受众' }).fill('喜欢轻量合成玩法的休闲玩家');
  await page.getByRole('checkbox', { name: '抖音' }).check();
  await page.getByLabel('选择源游戏录屏').setInputFiles(sourceFixture);
  await page.getByLabel('选择借鉴视频（可选）').setInputFiles(referenceFixture);
  await page.getByRole('checkbox', { name: /确认拥有借鉴视频的使用权/ }).check();
  await page.getByRole('button', { name: '创建并上传' }).click();

  await expect(page.getByRole('status')).toContainText('视频已安全上传，等待媒体校验', {
    timeout: 30_000,
  });
  await expect(page.getByRole('link', { name: '查看任务' })).toBeVisible();
});
