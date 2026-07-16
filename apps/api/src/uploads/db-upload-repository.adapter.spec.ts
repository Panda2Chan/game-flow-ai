import {
  RepositoryConflictError,
  type GameFlowRepository,
  type UploadControlSessionRecord,
} from '@gameflow/db';

import { DbUploadRepositoryAdapter } from './db-upload-repository.adapter';

const uploadId = '11111111-1111-4111-8111-111111111111';
const projectId = '22222222-2222-4222-8222-222222222222';

function makeSession(
  overrides: Partial<UploadControlSessionRecord> = {},
): UploadControlSessionRecord {
  return {
    asset: null,
    bucket: 'gameflow-private',
    completionFingerprint: null,
    contentType: 'video/mp4',
    expectedBytes: 128n,
    expiresAt: new Date('2030-01-01T01:00:00.000Z'),
    id: uploadId,
    multipartId: 'multipart-1',
    objectKey: `quarantine/${projectId}/source_video/${uploadId}.mp4`,
    originalName: 'source.mp4',
    projectId,
    rights: null,
    role: 'SOURCE_VIDEO',
    status: 'PENDING',
    ...overrides,
  };
}

describe('DbUploadRepositoryAdapter', () => {
  it('rejects persisted byte counts that cannot be represented safely by the API', async () => {
    const repository = {
      getUploadSession: jest
        .fn()
        .mockResolvedValue(makeSession({ expectedBytes: BigInt(Number.MAX_SAFE_INTEGER) + 1n })),
    } as unknown as GameFlowRepository;
    const adapter = new DbUploadRepositoryAdapter(repository);

    await expect(adapter.findSession(uploadId)).rejects.toMatchObject({
      response: { code: 'UPLOAD_INTEGER_OUT_OF_RANGE' },
    });
  });

  it('maps the database active-role constraint to a stable API conflict', async () => {
    const repository = {
      createUploadControlSession: jest
        .fn()
        .mockRejectedValue(new RepositoryConflictError('active role already exists')),
    } as unknown as GameFlowRepository;
    const adapter = new DbUploadRepositoryAdapter(repository);

    await expect(
      adapter.createSession({
        bucket: 'gameflow-private',
        contentType: 'video/mp4',
        expectedBytes: 128,
        expiresAt: new Date('2030-01-01T01:00:00.000Z'),
        id: uploadId,
        multipartId: 'multipart-1',
        objectKey: `quarantine/${projectId}/source_video/${uploadId}.mp4`,
        originalName: 'source.mp4',
        projectId,
        role: 'SOURCE_VIDEO',
      }),
    ).rejects.toMatchObject({
      response: { code: 'UPLOAD_ROLE_CONFLICT' },
    });
  });
});
