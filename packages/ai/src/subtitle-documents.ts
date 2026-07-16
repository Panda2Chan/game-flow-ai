export interface SubtitleDocumentSegment {
  readonly endMs: number;
  readonly startMs: number;
  readonly text: string;
}

const formatSrtTime = (milliseconds: number): string => {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1_000);
  const millis = milliseconds % 1_000;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')},${millis.toString().padStart(3, '0')}`;
};

const formatAssTime = (milliseconds: number): string => {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1_000);
  const centiseconds = Math.floor((milliseconds % 1_000) / 10);
  return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')}.${centiseconds.toString().padStart(2, '0')}`;
};

const escapeAssText = (value: string): string =>
  value
    .replaceAll('\\', '\\\\')
    .replaceAll('{', '｛')
    .replaceAll('}', '｝')
    .replaceAll('\n', '\\N');

export function createSubtitleDocuments(segments: readonly SubtitleDocumentSegment[]): {
  readonly ass: string;
  readonly srt: string;
} {
  const srt = segments
    .map(
      (segment, index) =>
        `${index + 1}\n${formatSrtTime(segment.startMs)} --> ${formatSrtTime(segment.endMs)}\n${segment.text}`,
    )
    .join('\n\n');
  const assHeader = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1080',
    'PlayResY: 1920',
    'WrapStyle: 2',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Noto Sans CJK SC,58,&H00FFFFFF,&H00FFFFFF,&H00101010,&H7A000000,-1,0,0,0,100,100,0,0,1,4,1,2,96,216,340,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ].join('\n');
  const events = segments
    .map(
      (segment) =>
        `Dialogue: 0,${formatAssTime(segment.startMs)},${formatAssTime(segment.endMs)},Default,,0,0,0,,${escapeAssText(segment.text)}`,
    )
    .join('\n');
  return { ass: `${assHeader}\n${events}`, srt };
}
