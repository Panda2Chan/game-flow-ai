import sharp from 'sharp';

import {
  renderPromotionCover,
  renderPromotionTextLayer,
  wrapPromotionText,
} from './promotion-graphics';

describe('promotion graphics', () => {
  it('wraps long Chinese copy without dropping characters', () => {
    const text = '关键时刻先稳住节奏再抓住空档完成逆转现在打开游戏立即试玩';
    const lines = wrapPromotionText(text, 12, 3);

    expect(lines).toHaveLength(3);
    expect(lines.join('')).toBe(text);
  });

  it.each(['HOOK', 'SUBTITLE', 'CTA'] as const)(
    'renders a transparent 1080x1920 %s layer',
    async (kind) => {
      const bytes = await renderPromotionTextLayer({
        kind,
        text: kind === 'CTA' ? '打开合成大作战，立即试玩。' : '最后一秒，还有机会吗？',
      });
      const metadata = await sharp(bytes).metadata();

      expect(metadata).toMatchObject({
        format: 'png',
        width: 1_080,
        height: 1_920,
        hasAlpha: true,
      });
    },
  );

  it('renders an opaque 1080x1920 cover from a source frame', async () => {
    const frame = await sharp({
      create: {
        width: 1_080,
        height: 1_920,
        channels: 3,
        background: { r: 34, g: 40, b: 49 },
      },
    })
      .png()
      .toBuffer();
    const bytes = await renderPromotionCover({
      callToAction: '立即试玩',
      frame,
      title: '合成大作战：最后一秒完成逆转',
    });
    const metadata = await sharp(bytes).metadata();

    expect(metadata).toMatchObject({
      format: 'png',
      width: 1_080,
      height: 1_920,
      hasAlpha: false,
      space: 'srgb',
    });
  });
});
