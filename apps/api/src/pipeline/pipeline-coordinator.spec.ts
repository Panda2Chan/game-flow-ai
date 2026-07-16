import type {
  CoordinatedStageRecord,
  CreateStageWithDispatchParams,
  PipelineRunRecord,
} from '@gameflow/db';

import { PipelineCoordinator } from './pipeline-coordinator';

const succeededStage = (
  stageKey: string,
  result: CoordinatedStageRecord['result'],
): CoordinatedStageRecord => ({
  attempt: 1,
  completedAt: new Date('2030-01-01T00:00:00.000Z'),
  configSnapshot: {
    project: {
      maxVariants: 1,
      promotionBrief: {
        schemaVersion: '1',
        gameName: '合成大作战',
        gameCategory: 'H5_MINI_GAME',
        conversionObjective: 'OPEN_H5_GAME',
        targetAudience: '休闲玩家',
        targetPlatforms: ['DOUYIN'],
      },
      scriptStyle: 'ENERGETIC',
      targetDurationsSeconds: [15],
    },
  },
  createdAt: new Date('2030-01-01T00:00:00.000Z'),
  error: null,
  id: `${stageKey}-id`,
  inputHash: 'a'.repeat(64),
  pipelineRunId: '22222222-2222-4222-8222-222222222222',
  projectId: '44444444-4444-4444-8444-444444444444',
  result,
  scopeId: '33333333-3333-4333-8333-333333333333',
  scopeType: 'ASSET',
  stageKey,
  stageVersion: '1',
  status: 'SUCCEEDED',
});

describe('PipelineCoordinator', () => {
  it('creates the Fake AI promotion content stage from a successful media probe', async () => {
    const created: CreateStageWithDispatchParams[] = [];
    const probeResult = {
      assetId: '33333333-3333-4333-8333-333333333333',
      checksumSha256: 'b'.repeat(64),
      durationMs: 20_000,
      source: {
        bucket: 'gameflow-private',
        checksumSha256: 'b'.repeat(64),
        contentType: 'video/mp4',
        objectKey: 'source/video.mp4',
        originalName: 'video.mp4',
      },
    };
    const repository = {
      createStageWithDispatch: jest.fn(async (input: CreateStageWithDispatchParams) => {
        created.push(input);
        return {} as never;
      }),
      listSucceededStagesForCoordination: jest.fn(async () => [
        succeededStage('probe-and-validate', probeResult),
      ]),
      updatePipelineRunStatus: jest.fn(async () => ({}) as PipelineRunRecord),
    };

    await new PipelineCoordinator(repository).runOnce();

    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      queueName: 'ai',
      stage: {
        stageKey: 'generate-promotion-content',
        stageVersion: '2',
        scopeType: 'RUN',
      },
      payload: {
        promotionBrief: { gameName: '合成大作战', targetPlatforms: ['DOUYIN'] },
        projectConfig: { scriptStyle: 'ENERGETIC', targetDurationsSeconds: [15] },
        probe: probeResult,
      },
    });
  });

  it('creates render work from content and marks a rendered run successful', async () => {
    const contentResult = {
      content: { narration: '马上开玩', subtitleAss: '[Script Info]', title: '合成大作战' },
      probe: { checksumSha256: 'b'.repeat(64), durationMs: 15_000 },
      source: {
        bucket: 'gameflow-private',
        checksumSha256: 'b'.repeat(64),
        contentType: 'video/mp4',
        objectKey: 'source/video.mp4',
        originalName: 'video.mp4',
      },
    };
    const createStageWithDispatch = jest.fn(async () => ({}) as never);
    const updatePipelineRunStatus = jest.fn(async () => ({}) as PipelineRunRecord);
    const repository = {
      createStageWithDispatch,
      listSucceededStagesForCoordination: jest.fn(async () => [
        succeededStage('generate-promotion-content', contentResult),
        succeededStage('render-promotion-video', {
          downloadEligible: true,
          composition: {
            coverGenerated: true,
            ctaVisible: true,
            hookVisible: true,
            subtitleBurnedIn: true,
            voiceMixed: true,
          },
          cover: { bucket: 'gameflow-private', objectKey: 'exports/run/cover.png' },
          output: { bucket: 'gameflow-private', objectKey: 'exports/run/preview.mp4' },
          quality: { findings: [], passed: true },
        }),
      ]),
      updatePipelineRunStatus,
    };

    await new PipelineCoordinator(repository).runOnce();

    expect(createStageWithDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        queueName: 'media',
        payload: contentResult,
        stage: expect.objectContaining({
          stageKey: 'render-promotion-video',
          stageVersion: '2',
        }),
      }),
    );
    expect(updatePipelineRunStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        pipelineRunId: '22222222-2222-4222-8222-222222222222',
        status: 'SUCCEEDED',
      }),
    );
  });

  it('marks the run failed when a render result is missing promotion requirements', async () => {
    const updatePipelineRunStatus = jest.fn(async () => ({}) as PipelineRunRecord);
    const repository = {
      createStageWithDispatch: jest.fn(async () => ({}) as never),
      listSucceededStagesForCoordination: jest.fn(async () => [
        succeededStage('render-promotion-video', {
          downloadEligible: true,
          output: { bucket: 'gameflow-private', objectKey: 'exports/run/final.mp4' },
          quality: { findings: ['SUBTITLE_MISSING'], passed: false },
        }),
      ]),
      updatePipelineRunStatus,
    };

    await new PipelineCoordinator(repository).runOnce();

    expect(updatePipelineRunStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'FAILED' }),
    );
  });
});
