import sharp from 'sharp';

const CANVAS_WIDTH = 1_080;
const CANVAS_HEIGHT = 1_920;

export type PromotionTextLayerKind = 'HOOK' | 'SUBTITLE' | 'CTA';

const layoutByKind: Record<
  PromotionTextLayerKind,
  { readonly fontSize: number; readonly panelHeight: number; readonly panelTop: number }
> = {
  HOOK: { fontSize: 68, panelHeight: 260, panelTop: 150 },
  SUBTITLE: { fontSize: 54, panelHeight: 300, panelTop: 1_250 },
  CTA: { fontSize: 58, panelHeight: 220, panelTop: 1_400 },
};

const escapeMarkup = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function wrapPromotionText(
  value: string,
  preferredCharsPerLine = 16,
  maximumLines = 3,
): string[] {
  const characters = [...value.trim()];
  if (characters.length === 0) throw new Error('Promotion text must not be empty');
  const capacity = Math.max(preferredCharsPerLine, Math.ceil(characters.length / maximumLines));
  const lines: string[] = [];
  for (let index = 0; index < characters.length; index += capacity) {
    lines.push(characters.slice(index, index + capacity).join(''));
  }
  return lines;
}

async function createTextImage(input: {
  readonly fontSize: number;
  readonly height: number;
  readonly lines: readonly string[];
  readonly width: number;
}): Promise<Buffer> {
  const longestLine = Math.max(...input.lines.map((line) => [...line].length));
  const adjustedFontSize = Math.max(
    38,
    Math.min(input.fontSize, Math.floor((input.fontSize * 16) / Math.max(16, longestLine))),
  );
  const markup = `<span foreground="#FFFFFF" font_desc="sans-serif Bold ${adjustedFontSize}">${escapeMarkup(
    input.lines.join('\n'),
  )}</span>`;
  return sharp({
    text: {
      align: 'centre',
      font: 'sans-serif',
      height: input.height,
      rgba: true,
      spacing: 10,
      text: markup,
      width: input.width,
    },
  })
    .png()
    .toBuffer();
}

export async function renderPromotionTextLayer(input: {
  readonly kind: PromotionTextLayerKind;
  readonly text: string;
}): Promise<Uint8Array> {
  const layout = layoutByKind[input.kind];
  const panelLeft = 72;
  const panelWidth = CANVAS_WIDTH - panelLeft * 2;
  const lines = wrapPromotionText(input.text, input.kind === 'SUBTITLE' ? 16 : 14, 3);
  const panel = await sharp({
    create: {
      background: { r: 12, g: 15, b: 18, alpha: input.kind === 'SUBTITLE' ? 0.72 : 0.84 },
      channels: 4,
      height: layout.panelHeight,
      width: panelWidth,
    },
  })
    .png()
    .toBuffer();
  const accent = await sharp({
    create: {
      background: { r: 67, g: 209, b: 172, alpha: 1 },
      channels: 4,
      height: layout.panelHeight,
      width: 8,
    },
  })
    .png()
    .toBuffer();
  const textImage = await createTextImage({
    fontSize: layout.fontSize,
    height: layout.panelHeight - 44,
    lines,
    width: panelWidth - 104,
  });

  return sharp({
    create: {
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      channels: 4,
      height: CANVAS_HEIGHT,
      width: CANVAS_WIDTH,
    },
  })
    .composite([
      { input: panel, left: panelLeft, top: layout.panelTop },
      { input: accent, left: panelLeft, top: layout.panelTop },
      { input: textImage, left: panelLeft + 60, top: layout.panelTop + 22 },
    ])
    .png()
    .toBuffer();
}

export async function renderPromotionCover(input: {
  readonly callToAction: string;
  readonly frame: Uint8Array;
  readonly title: string;
}): Promise<Uint8Array> {
  const [hookLayer, ctaLayer, shade] = await Promise.all([
    renderPromotionTextLayer({ kind: 'HOOK', text: input.title }),
    renderPromotionTextLayer({ kind: 'CTA', text: input.callToAction }),
    sharp({
      create: {
        background: { r: 0, g: 0, b: 0, alpha: 0.28 },
        channels: 4,
        height: CANVAS_HEIGHT,
        width: CANVAS_WIDTH,
      },
    })
      .png()
      .toBuffer(),
  ]);

  return sharp(input.frame)
    .resize(CANVAS_WIDTH, CANVAS_HEIGHT, { fit: 'cover', position: 'centre' })
    .removeAlpha()
    .composite([
      { input: shade },
      { input: Buffer.from(hookLayer) },
      { input: Buffer.from(ctaLayer) },
    ])
    .flatten({ background: { r: 0, g: 0, b: 0 } })
    .toColourspace('srgb')
    .png({ compressionLevel: 9 })
    .toBuffer();
}
