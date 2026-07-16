import { VoiceStylePresetResolver, voiceStyleRequestSchema } from '../src';

describe('VoiceStylePresetResolver', () => {
  const resolver = new VoiceStylePresetResolver({
    neutral: 'voice-neutral-approved',
    energetic: 'voice-energetic-approved',
    calm: 'voice-calm-approved',
  });

  it('maps high-energy fast narration to a controlled preset', () => {
    expect(
      resolver.resolve({
        wordsPerMinuteRange: [220, 280],
        energy: 'HIGH',
        pauseStyle: 'SHORT',
        emphasis: 'STRONG',
        emotion: 'EXCITED',
      }),
    ).toEqual({
      voiceCatalogId: 'voice-energetic-approved',
      speed: 1.2,
      instructions: 'high energy; short pauses; strong emphasis; excited delivery',
    });
  });

  it('maps calm delivery without inventing a voice identity', () => {
    const result = resolver.resolve({
      wordsPerMinuteRange: [100, 140],
      energy: 'LOW',
      pauseStyle: 'LONG',
      emphasis: 'LIGHT',
      emotion: 'CALM',
    });

    expect(result.voiceCatalogId).toBe('voice-calm-approved');
    expect(result.speed).toBe(0.9);
    expect(result).not.toHaveProperty('speakerEmbedding');
  });

  it.each(['referenceAudio', 'speakerEmbedding', 'realPersonIdentity'])(
    'rejects prohibited %s input before provider invocation',
    (field) => {
      expect(
        voiceStyleRequestSchema.safeParse({
          wordsPerMinuteRange: [140, 180],
          energy: 'MEDIUM',
          pauseStyle: 'MEDIUM',
          emphasis: 'MEDIUM',
          emotion: 'NEUTRAL',
          [field]: 'prohibited',
        }).success,
      ).toBe(false);
    },
  );
});
