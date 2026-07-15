import { z } from 'zod';

export const voiceStyleRequestSchema = z
  .object({
    wordsPerMinuteRange: z
      .tuple([z.number().int().min(0).max(400), z.number().int().min(0).max(400)])
      .refine(([minimum, maximum]) => maximum >= minimum, {
        message: 'words per minute range is invalid',
      }),
    energy: z.enum(['LOW', 'MEDIUM', 'HIGH']),
    pauseStyle: z.enum(['SHORT', 'MEDIUM', 'LONG']),
    emphasis: z.enum(['LIGHT', 'MEDIUM', 'STRONG']),
    emotion: z.enum(['NEUTRAL', 'CALM', 'EXCITED', 'DRAMATIC', 'PLAYFUL']),
  })
  .strict();

export type VoiceStyleRequest = z.infer<typeof voiceStyleRequestSchema>;

export interface VoiceCatalog {
  neutral: string;
  energetic: string;
  calm: string;
}

export interface ResolvedVoicePreset {
  voiceCatalogId: string;
  speed: number;
  instructions: string;
}

const instructionValue = {
  energy: { LOW: 'low energy', MEDIUM: 'medium energy', HIGH: 'high energy' },
  pauseStyle: { SHORT: 'short pauses', MEDIUM: 'medium pauses', LONG: 'long pauses' },
  emphasis: { LIGHT: 'light emphasis', MEDIUM: 'medium emphasis', STRONG: 'strong emphasis' },
  emotion: {
    NEUTRAL: 'neutral delivery',
    CALM: 'calm delivery',
    EXCITED: 'excited delivery',
    DRAMATIC: 'dramatic delivery',
    PLAYFUL: 'playful delivery',
  },
} as const;

export class VoiceStylePresetResolver {
  constructor(private readonly catalog: VoiceCatalog) {
    for (const voiceCatalogId of Object.values(catalog)) {
      if (!voiceCatalogId.trim()) {
        throw new Error('Voice catalog IDs must be configured');
      }
    }
  }

  resolve(request: VoiceStyleRequest): ResolvedVoicePreset {
    const input = voiceStyleRequestSchema.parse(request);
    const averageWordsPerMinute = (input.wordsPerMinuteRange[0] + input.wordsPerMinuteRange[1]) / 2;

    return {
      voiceCatalogId: this.selectVoice(input),
      speed: this.selectSpeed(averageWordsPerMinute),
      instructions: [
        instructionValue.energy[input.energy],
        instructionValue.pauseStyle[input.pauseStyle],
        instructionValue.emphasis[input.emphasis],
        instructionValue.emotion[input.emotion],
      ].join('; '),
    };
  }

  private selectVoice(input: VoiceStyleRequest): string {
    if (input.energy === 'HIGH' || input.emotion === 'EXCITED') {
      return this.catalog.energetic;
    }
    if (input.energy === 'LOW' || input.emotion === 'CALM') {
      return this.catalog.calm;
    }
    return this.catalog.neutral;
  }

  private selectSpeed(wordsPerMinute: number): number {
    if (wordsPerMinute >= 220) return 1.2;
    if (wordsPerMinute >= 180) return 1.1;
    if (wordsPerMinute <= 140) return 0.9;
    return 1;
  }
}
