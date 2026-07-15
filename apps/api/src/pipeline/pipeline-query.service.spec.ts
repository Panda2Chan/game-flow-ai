import { PipelineQueryService } from './pipeline-query.service';

describe('PipelineQueryService', () => {
  it('signs a download only for an eligible rendered output owned by the project', async () => {
    const signDownload = jest.fn(async () => ({
      method: 'GET' as const,
      url: 'http://127.0.0.1:9000/signed-preview',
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
              output: { bucket: 'private', objectKey: 'exports/run-1/preview.mp4' },
            },
            scopeId: 'run-1',
            scopeType: 'RUN',
            stageKey: 'render-promotion-video',
            stageVersion: '1',
            status: 'SUCCEEDED' as const,
          },
        ],
      })),
    };
    const service = new PipelineQueryService(repository, { signDownload }, 900);

    const result = await service.get('project-1', 'run-1');

    expect(signDownload).toHaveBeenCalledWith({
      bucket: 'private',
      key: 'exports/run-1/preview.mp4',
      expiresInSeconds: 900,
    });
    expect(result.output).toMatchObject({ downloadUrl: 'http://127.0.0.1:9000/signed-preview' });
  });
});
