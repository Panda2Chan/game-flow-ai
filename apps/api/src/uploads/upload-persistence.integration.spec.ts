import { createHash, randomUUID } from 'node:crypto';

import { createGameFlowDatabase, type GameFlowDatabase } from '@gameflow/db';
import { S3StorageAdapter, StorageObjectNotFoundError } from '@gameflow/storage';

import { DbUploadRepositoryAdapter } from './db-upload-repository.adapter';
import type { UploadPolicy } from './uploads.ports';
import { UploadsService } from './uploads.service';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const runIntegration =
  process.env.RUN_UPLOAD_PERSISTENCE_INTEGRATION === '1' && Boolean(testDatabaseUrl);
const describeUploadPersistence = runIntegration ? describe : describe.skip;

describeUploadPersistence('PostgreSQL and MinIO upload persistence', () => {
  const bucket = process.env.S3_BUCKET ?? 'gameflow-private';
  const storage = new S3StorageAdapter({
    endpoint: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000',
    forcePathStyle: true,
    region: process.env.S3_REGION ?? 'us-east-1',
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY ?? 'gameflow',
      secretAccessKey: process.env.S3_SECRET_KEY ?? 'gameflow-local-secret',
    },
  });
  const policy: UploadPolicy = {
    bucket,
    multipartPartSizeBytes: 5_242_880,
    referenceMaxBytes: 10_000_000,
    sessionTtlSeconds: 3_600,
    signedUrlTtlSeconds: 300,
    sourceMaxBytes: 10_000_000,
  };
  let database: GameFlowDatabase;
  let repository: DbUploadRepositoryAdapter;
  let service: UploadsService;
  const objectKeys = new Set<string>();

  beforeAll(async () => {
    database = createGameFlowDatabase({ databaseUrl: testDatabaseUrl! });
    await database.connect();
    repository = new DbUploadRepositoryAdapter(database.repository);
    service = new UploadsService(
      repository,
      storage,
      policy,
      { now: () => new Date('2030-01-01T00:00:00.000Z') },
      { next: () => randomUUID() },
    );
  });

  beforeEach(async () => {
    await database.resetForTests();
    objectKeys.clear();
  });

  afterEach(async () => {
    await Promise.all([...objectKeys].map((key) => storage.deleteObject({ bucket, key })));
  });

  afterAll(async () => {
    await database.disconnect();
  });

  async function createProject(key: string): Promise<string> {
    const project = await database.repository.createProject({
      config: { maxVariants: 1 },
      idempotencyKey: key,
      name: key,
    });
    return project.id;
  }

  async function uploadOnePart(session: { id: string; objectKey: string }, bytes: Buffer) {
    objectKeys.add(session.objectKey);
    const signed = await service.signPart(session.id, '1');
    const response = await fetch(signed.url, {
      body: bytes.toString('utf8'),
      headers: { ...signed.headers },
      method: signed.method,
    });
    expect(response.ok).toBe(true);
    const etag = response.headers.get('etag')?.replace(/^"|"$/gu, '');
    expect(etag).toBeTruthy();
    return etag!;
  }

  it('persists direct upload completion and returns the same Asset for a repeated confirmation', async () => {
    const projectId = await createProject('source-upload-project');
    const bytes = Buffer.from('gameflow-source-fixture');
    const session = await service.createSession(projectId, {
      contentType: 'video/mp4',
      filename: 'source.mp4',
      role: 'SOURCE_VIDEO',
      sizeBytes: bytes.length,
    });
    const etag = await uploadOnePart(session, bytes);
    const completion = {
      checksumSha256: createHash('sha256').update(bytes).digest('hex'),
      parts: [{ etag, partNumber: 1 }],
    };

    const [first, concurrent] = await Promise.all([
      service.complete(session.id, completion),
      service.complete(session.id, completion),
    ]);
    const repeated = await service.complete(session.id, completion);

    expect(concurrent).toEqual(first);
    expect(repeated).toEqual(first);
    await expect(repository.findSession(session.id)).resolves.toMatchObject({
      asset: { id: first.asset.id, sizeBytes: bytes.length },
      status: 'COMPLETED',
    });
  });

  it('persists cancellation without creating an Asset', async () => {
    const projectId = await createProject('cancel-upload-project');
    const session = await service.createSession(projectId, {
      contentType: 'video/mp4',
      filename: 'cancelled.mp4',
      role: 'SOURCE_VIDEO',
      sizeBytes: 128,
    });

    await service.cancel(session.id);

    await expect(repository.findSession(session.id)).resolves.toMatchObject({
      asset: null,
      status: 'CANCELLED',
    });
  });

  it('allows only one concurrent active upload for the same project role', async () => {
    const projectId = await createProject('concurrent-upload-project');
    const request = {
      contentType: 'video/mp4',
      filename: 'concurrent.mp4',
      role: 'SOURCE_VIDEO',
      sizeBytes: 128,
    } as const;

    const outcomes = await Promise.allSettled([
      service.createSession(projectId, request),
      service.createSession(projectId, request),
    ]);
    const fulfilled = outcomes.filter(
      (
        outcome,
      ): outcome is PromiseFulfilledResult<Awaited<ReturnType<typeof service.createSession>>> =>
        outcome.status === 'fulfilled',
    );
    const rejected = outcomes.filter(
      (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({
      response: { code: 'UPLOAD_ROLE_CONFLICT' },
    });
    await service.cancel(fulfilled[0]!.value.id);
  });

  it('confirms, authorizes and withdraws reference-video rights', async () => {
    const projectId = await createProject('reference-upload-project');
    const bytes = Buffer.from('gameflow-reference-fixture');
    const session = await service.createSession(projectId, {
      contentType: 'video/mp4',
      filename: 'reference.mp4',
      role: 'REFERENCE_VIDEO',
      sizeBytes: bytes.length,
    });
    const etag = await uploadOnePart(session, bytes);
    await service.complete(session.id, {
      checksumSha256: createHash('sha256').update(bytes).digest('hex'),
      parts: [{ etag, partNumber: 1 }],
    });

    await service.confirmReferenceRights(session.id, {
      acknowledged: true,
      basis: 'OWNED',
      termsVersion: '2026-01',
    });
    await expect(service.authorizeReferenceAnalysis(projectId)).resolves.toMatchObject({
      basis: 'OWNED',
      termsVersion: '2026-01',
    });

    await service.withdrawReference(projectId);
    objectKeys.delete(session.objectKey);

    await expect(service.authorizeReferenceAnalysis(projectId)).rejects.toMatchObject({
      response: { code: 'REFERENCE_RIGHTS_WITHDRAWN' },
    });
    await expect(storage.headObject({ bucket, key: session.objectKey })).rejects.toBeInstanceOf(
      StorageObjectNotFoundError,
    );

    const replacement = await service.createSession(projectId, {
      contentType: 'video/mp4',
      filename: 'replacement-reference.mp4',
      role: 'REFERENCE_VIDEO',
      sizeBytes: 128,
    });
    await service.cancel(replacement.id);
  });

  it('releases an unconfirmed reference role when the upload is withdrawn', async () => {
    const projectId = await createProject('unconfirmed-reference-withdrawal-project');
    const firstBytes = Buffer.from('unconfirmed-reference-fixture');
    const first = await service.createSession(projectId, {
      contentType: 'video/mp4',
      filename: 'unconfirmed-reference.mp4',
      role: 'REFERENCE_VIDEO',
      sizeBytes: firstBytes.length,
    });
    const firstEtag = await uploadOnePart(first, firstBytes);
    await service.complete(first.id, {
      checksumSha256: createHash('sha256').update(firstBytes).digest('hex'),
      parts: [{ etag: firstEtag, partNumber: 1 }],
    });

    await service.withdrawReference(projectId);
    objectKeys.delete(first.objectKey);

    const replacementBytes = Buffer.from('replacement-reference-fixture');
    const replacement = await service.createSession(projectId, {
      contentType: 'video/mp4',
      filename: 'replacement-reference.mp4',
      role: 'REFERENCE_VIDEO',
      sizeBytes: replacementBytes.length,
    });
    const replacementEtag = await uploadOnePart(replacement, replacementBytes);

    await expect(
      service.complete(replacement.id, {
        checksumSha256: createHash('sha256').update(replacementBytes).digest('hex'),
        parts: [{ etag: replacementEtag, partNumber: 1 }],
      }),
    ).resolves.toMatchObject({
      role: 'REFERENCE_VIDEO',
      status: 'COMPLETED',
    });
  });
});
