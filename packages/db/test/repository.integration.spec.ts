import {
  createGameFlowDatabase,
  RepositoryConflictError,
  RepositoryValidationError,
  type GameFlowDatabase,
} from '../src';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase('GameFlow repository', () => {
  let database: GameFlowDatabase;

  beforeAll(async () => {
    database = createGameFlowDatabase({ databaseUrl: testDatabaseUrl! });
    await database.connect();
  });

  beforeEach(async () => {
    await database.resetForTests();
  });

  afterAll(async () => {
    await database.disconnect();
  });

  it('creates projects and upload confirmations idempotently without replacing an occupied role', async () => {
    const projectConfig = {
      maxVariants: 2,
      scriptStyle: 'CONCISE',
      targetDurationsSeconds: [30],
      promotionBrief: {
        schemaVersion: '1',
        gameName: '合成大作战',
        gameCategory: 'H5_MINI_GAME',
        conversionObjective: 'OPEN_H5_GAME',
        targetAudience: '喜欢轻量合成玩法的休闲玩家',
        targetPlatforms: ['DOUYIN', 'WECHAT_CHANNELS'],
      },
    };
    const firstProject = await database.repository.createProject({
      config: projectConfig,
      idempotencyKey: 'project-request-1',
      name: 'First project',
    });
    const repeatedProject = await database.repository.createProject({
      config: projectConfig,
      idempotencyKey: 'project-request-1',
      name: 'First project',
    });
    expect(repeatedProject).toEqual(firstProject);
    expect(firstProject.config).toEqual(projectConfig);
    await expect(
      database.repository.createProject({
        config: projectConfig,
        idempotencyKey: 'project-request-1',
        name: 'Changed project name',
      }),
    ).rejects.toBeInstanceOf(RepositoryConflictError);

    const upload = await database.repository.createUploadSession({
      contentType: 'video/mp4',
      expectedBytes: 1_024n,
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      objectKey: `quarantine/${firstProject.id}/source-1.mp4`,
      originalName: 'source.mp4',
      projectId: firstProject.id,
      role: 'SOURCE_VIDEO',
    });
    const asset = await database.repository.completeUpload({
      checksumSha256: 'a'.repeat(64),
      contentType: 'video/mp4',
      kind: 'SOURCE_VIDEO',
      sizeBytes: 1_024n,
      uploadSessionId: upload.id,
    });
    const repeatedAsset = await database.repository.completeUpload({
      checksumSha256: 'a'.repeat(64),
      contentType: 'video/mp4',
      kind: 'SOURCE_VIDEO',
      sizeBytes: 1_024n,
      uploadSessionId: upload.id,
    });
    expect(repeatedAsset).toEqual(asset);

    await expect(
      database.repository.createUploadSession({
        contentType: 'video/mp4',
        expectedBytes: 2_048n,
        expiresAt: new Date('2030-01-01T00:00:00.000Z'),
        objectKey: `quarantine/${firstProject.id}/source-2.mp4`,
        originalName: 'replacement.mp4',
        projectId: firstProject.id,
        role: 'SOURCE_VIDEO',
      }),
    ).rejects.toBeInstanceOf(RepositoryConflictError);
  });

  it('persists idempotent pipeline runs and rejects duplicate dispatch records', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 1 },
      idempotencyKey: 'pipeline-project',
      name: 'Pipeline project',
    });
    const firstRun = await database.repository.createPipelineRun({
      configSnapshot: { maxVariants: 1, targetDurationsSeconds: [30] },
      idempotencyKey: 'run-request-1',
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    const repeatedRun = await database.repository.createPipelineRun({
      configSnapshot: { maxVariants: 1, targetDurationsSeconds: [30] },
      idempotencyKey: 'run-request-1',
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    expect(repeatedRun).toEqual(firstRun);
    await expect(
      database.repository.createPipelineRun({
        configSnapshot: { maxVariants: 1, targetDurationsSeconds: [30] },
        idempotencyKey: 'run-request-1',
        pipelineVersion: 'v2',
        projectId: project.id,
      }),
    ).rejects.toBeInstanceOf(RepositoryConflictError);

    const stage = await database.repository.createStageRun({
      attempt: 1,
      inputHash: 'c'.repeat(64),
      pipelineRunId: firstRun.id,
      scopeId: project.id,
      scopeType: 'PROJECT',
      stageKey: 'probe-and-validate',
      stageVersion: '1',
    });
    const dispatch = await database.repository.createJobDispatch({
      attempt: 1,
      payload: { stageRunId: stage.id },
      queueName: 'media',
      stageRunId: stage.id,
    });
    expect(dispatch.jobId).toBe(`${stage.id}:1`);

    await expect(
      database.repository.createJobDispatch({
        attempt: 1,
        payload: { stageRunId: stage.id },
        queueName: 'media',
        stageRunId: stage.id,
      }),
    ).rejects.toBeInstanceOf(RepositoryConflictError);
  });

  it('lists projects with stable createdAt and id cursor ordering', async () => {
    for (let index = 1; index <= 3; index += 1) {
      await database.repository.createProject({
        config: { order: index },
        idempotencyKey: `listed-project-${index}`,
        name: `Listed project ${index}`,
      });
    }

    const fullPage = await database.repository.listProjects({ limit: 10 });
    const firstPage = await database.repository.listProjects({ limit: 2 });
    expect(firstPage.nextCursor).not.toBeNull();
    const secondPage = await database.repository.listProjects({
      cursor: firstPage.nextCursor!,
      limit: 2,
    });

    expect([...firstPage.items, ...secondPage.items].map(({ id }) => id)).toEqual(
      fullPage.items.map(({ id }) => id),
    );
    expect(new Set(fullPage.items.map(({ id }) => id)).size).toBe(3);
  });

  it('keeps variant outcomes independent and rejects invalid highlight ranges', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 2 },
      idempotencyKey: 'variant-project',
      name: 'Variant project',
    });
    const run = await database.repository.createPipelineRun({
      configSnapshot: { maxVariants: 2 },
      idempotencyKey: 'variant-run',
      pipelineVersion: 'v1',
      projectId: project.id,
    });

    await expect(
      database.repository.createHighlight({
        endMs: 1_000,
        evidence: { ids: ['event-1'] },
        pipelineRunId: run.id,
        rank: 1,
        reason: 'invalid range',
        score: 0.8,
        startMs: 1_000,
      }),
    ).rejects.toBeInstanceOf(RepositoryValidationError);

    const highlight = await database.repository.createHighlight({
      endMs: 8_000,
      evidence: { ids: ['event-1'] },
      pipelineRunId: run.id,
      rank: 1,
      reason: 'decisive round',
      score: 0.9,
      startMs: 1_000,
    });
    const successful = await database.repository.createVariant({
      highlightId: highlight.id,
      pipelineRunId: run.id,
      scriptStyle: 'CONCISE',
      targetDurationSeconds: 15,
    });
    const failed = await database.repository.createVariant({
      highlightId: highlight.id,
      pipelineRunId: run.id,
      scriptStyle: 'CONCISE',
      targetDurationSeconds: 30,
    });

    await database.repository.updateVariantStatus(successful.id, 'SUCCEEDED');
    await database.repository.updateVariantStatus(failed.id, 'FAILED');
    await expect(database.repository.getVariant(successful.id)).resolves.toMatchObject({
      status: 'SUCCEEDED',
    });
    await expect(database.repository.getVariant(failed.id)).resolves.toMatchObject({
      status: 'FAILED',
    });
  });

  it('appends prompt versions while historical generations retain their original prompt', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 1 },
      idempotencyKey: 'prompt-project',
      name: 'Prompt project',
    });
    const run = await database.repository.createPipelineRun({
      configSnapshot: { maxVariants: 1 },
      idempotencyKey: 'prompt-run',
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    await database.repository.upsertPromptTemplate({
      description: 'Generate scripts from source evidence',
      key: 'generate-script',
      variableSchema: { required: ['sourceEvidence'] },
    });
    const versionOne = await database.repository.createPromptVersion(
      'generate-script',
      'Use source evidence only: {{sourceEvidence}}',
    );
    await database.repository.activatePromptVersion(versionOne.id);
    const generation = await database.repository.recordGeneration({
      inputHash: 'd'.repeat(64),
      kind: 'SCRIPT',
      modelId: 'fake-script-v1',
      pipelineRunId: run.id,
      promptVersionId: versionOne.id,
      provider: 'fake',
      requestMetadata: { fixture: true },
      responseMetadata: { schemaValid: true },
    });

    const versionTwo = await database.repository.createPromptVersion(
      'generate-script',
      'Use verified source evidence only: {{sourceEvidence}}',
    );
    await database.repository.activatePromptVersion(versionTwo.id);

    await expect(
      database.repository.getActivePromptVersion('generate-script'),
    ).resolves.toMatchObject({
      id: versionTwo.id,
      version: 2,
    });
    await expect(database.repository.getGeneration(generation.id)).resolves.toMatchObject({
      promptVersion: {
        content: 'Use source evidence only: {{sourceEvidence}}',
        id: versionOne.id,
        version: 1,
      },
    });
  });

  it('requires active reference rights and stores only allowlisted style profile dimensions', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 1 },
      idempotencyKey: 'reference-project',
      name: 'Reference project',
    });
    const run = await database.repository.createPipelineRun({
      configSnapshot: { maxVariants: 1 },
      idempotencyKey: 'reference-run',
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    const highlight = await database.repository.createHighlight({
      endMs: 6_000,
      evidence: { ids: ['source-event-1'] },
      pipelineRunId: run.id,
      rank: 1,
      reason: 'source event',
      score: 0.8,
      startMs: 1_000,
    });
    const variant = await database.repository.createVariant({
      highlightId: highlight.id,
      pipelineRunId: run.id,
      scriptStyle: 'CONCISE',
      targetDurationSeconds: 30,
    });
    const upload = await database.repository.createUploadSession({
      contentType: 'video/mp4',
      expectedBytes: 4_096n,
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      objectKey: `quarantine/${project.id}/reference.mp4`,
      originalName: 'reference.mp4',
      projectId: project.id,
      role: 'REFERENCE_VIDEO',
    });
    const referenceAsset = await database.repository.completeUpload({
      checksumSha256: 'e'.repeat(64),
      contentType: 'video/mp4',
      kind: 'REFERENCE_VIDEO',
      rights: {
        acknowledgedAt: new Date('2026-01-01T00:00:00.000Z'),
        basis: 'OWNED',
        termsVersion: '2026-01',
      },
      sizeBytes: 4_096n,
      uploadSessionId: upload.id,
    });
    const safeProfile = {
      audioMix: { narration: 'foreground' },
      copyStyle: { sentenceLength: 'short' },
      narration: { energy: 'high' },
      opening: { hookType: 'result-first' },
      pacing: { cutDensity: 'high' },
      scriptStructure: { order: ['hook', 'context', 'payoff'] },
      visualStyle: { subtitleDensity: 'medium' },
    } as const;

    await expect(
      database.repository.createReferenceStyleProfile({
        analyzerVersion: '1',
        confidence: { overall: 0.9 },
        evidence: [],
        ignoredTraits: [],
        inputHash: 'f'.repeat(64),
        profile: { ...safeProfile, rawTranscript: 'must not be persisted' },
        referenceAssetId: referenceAsset.id,
        schemaVersion: '1',
        supportedTraits: ['opening', 'pacing'],
        version: 1,
      }),
    ).rejects.toBeInstanceOf(RepositoryValidationError);

    const profile = await database.repository.createReferenceStyleProfile({
      analyzerVersion: '1',
      confidence: { overall: 0.9 },
      evidence: [
        {
          category: 'opening',
          confidence: 0.9,
          descriptor: 'result-first hook',
          endMs: 2_000,
          startMs: 0,
        },
      ],
      ignoredTraits: ['speakerIdentity'],
      inputHash: 'f'.repeat(64),
      profile: safeProfile,
      referenceAssetId: referenceAsset.id,
      schemaVersion: '1',
      supportedTraits: ['opening', 'pacing'],
      version: 1,
    });
    expect(profile).toMatchObject({ referenceAssetId: referenceAsset.id, version: 1 });

    const assessment = await database.repository.createOriginalityAssessment({
      attempt: 1,
      checkerVersion: '1',
      decision: 'PASS',
      inputHash: '1'.repeat(64),
      provenanceRisk: { referenceMediaInLineage: false },
      reasons: [],
      referenceAssetId: referenceAsset.id,
      semanticRisk: { score: 0.2 },
      textOverlap: { longestMatch: 3 },
      variantId: variant.id,
      voiceRisk: { clonedVoice: false },
    });
    expect(assessment).toMatchObject({
      attempt: 1,
      checkerVersion: '1',
      decision: 'PASS',
      referenceAssetId: referenceAsset.id,
      variantId: variant.id,
    });
  });
});
