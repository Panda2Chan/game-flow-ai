import { PipelineQueryService } from './pipeline-query.service';

describe('PipelineQueryService', () => {
  it('signs a download only for an eligible rendered output owned by the project', async () => {
    const signDownload = jest.fn(async (input) => ({
      method: 'GET' as const,
      url: `http://127.0.0.1:9000/${input.key.endsWith('.png') ? 'signed-cover' : 'signed-video'}`,
      headers: {},
      expiresAt: '2030-01-01T00:15:00.000Z',
    }));
    const repository = {
      getPipelineRunDetail: jest.fn(async () => ({
        run: {
          configSnapshot: {},
          createdAt: new Date('2030-01-01T00:00:00.000Z'),
          id: 'run-1',
          idempotencyKey: 'start-1',
          pipelineVersion: 'v1',
          projectId: 'project-1',
          status: 'SUCCEEDED' as const,
        },
        stages: [
          {
            attempt: 1,
            completedAt: new Date('2030-01-01T00:00:00.000Z'),
            createdAt: new Date('2030-01-01T00:00:00.000Z'),
            error: null,
            id: 'stage-1',
            inputHash: 'a'.repeat(64),
            pipelineRunId: 'run-1',
            result: {
              downloadEligible: true,
              composition: {
                coverGenerated: true,
                ctaVisible: true,
                hookVisible: true,
                subtitleBurnedIn: true,
                voiceMixed: true,
              },
              cover: { bucket: 'private', objectKey: 'exports/run-1/cover.png' },
              output: { bucket: 'private', objectKey: 'exports/run-1/final.mp4' },
              quality: { findings: [], passed: true },
              subtitles: { cueCount: 3 },
            },
            scopeId: 'run-1',
            scopeType: 'RUN',
            stageKey: 'render-promotion-video',
            stageVersion: '2',
            status: 'SUCCEEDED' as const,
          },
        ],
      })),
    };
    const service = new PipelineQueryService(repository, { signDownload }, 900);

    const result = await service.get('project-1', 'run-1');

    expect(signDownload).toHaveBeenNthCalledWith(1, {
      bucket: 'private',
      key: 'exports/run-1/final.mp4',
      expiresInSeconds: 900,
    });
    expect(signDownload).toHaveBeenNthCalledWith(2, {
      bucket: 'private',
      key: 'exports/run-1/cover.png',
      expiresInSeconds: 900,
    });
    expect(result).toMatchObject({
      output: { downloadUrl: 'http://127.0.0.1:9000/signed-video' },
      cover: { downloadUrl: 'http://127.0.0.1:9000/signed-cover' },
      quality: { passed: true },
      composition: {
        voiceMixed: true,
        subtitleBurnedIn: true,
        hookVisible: true,
        ctaVisible: true,
        coverGenerated: true,
      },
      subtitles: { cueCount: 3 },
    });
  });
});
