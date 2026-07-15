import { createProjectAndUpload, type UploadWorkflowInput } from '@/lib/upload-workflow';

const jsonResponse = (body: unknown, status = 200) =>
  ({
    json: async () => body,
    ok: status >= 200 && status < 300,
    status,
  }) as Response;

const baseInput = (): UploadWorkflowInput => ({
  project: {
    name: '击杀集锦',
    targetDurationsSeconds: [30],
    scriptStyle: 'ENERGETIC',
    maxVariants: 1,
    promotionBrief: {
      schemaVersion: '1',
      gameName: '合成大作战',
      gameCategory: 'H5_MINI_GAME',
      conversionObjective: 'OPEN_H5_GAME',
      targetAudience: '喜欢轻量合成玩法的休闲玩家',
      targetPlatforms: ['DOUYIN', 'WECHAT_CHANNELS'],
    },
  },
  source: new File(['12345678'], 'source.mp4', { type: 'video/mp4' }),
});

describe('createProjectAndUpload', () => {
  it('创建项目后按服务端分片大小直传，并用真实字节数报告进度', async () => {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = jest.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
      const path = String(url);
      requests.push({ url: path, init });
      if (path === '/api/v1/projects') return jsonResponse({ id: 'project-1' }, 201);
      if (path.endsWith('/uploads')) {
        return jsonResponse({ id: 'upload-1', multipartPartSizeBytes: 5 }, 201);
      }
      if (path.endsWith('/parts/1')) {
        return jsonResponse({ url: 'https://storage/part-1', method: 'PUT', headers: {} }, 201);
      }
      if (path.endsWith('/parts/2')) {
        return jsonResponse({ url: 'https://storage/part-2', method: 'PUT', headers: {} }, 201);
      }
      if (path.endsWith('/complete')) return jsonResponse({ asset: { id: 'asset-1' } }, 201);
      if (path.endsWith('/runs')) return jsonResponse({ run: { id: 'run-1' } }, 201);
      throw new Error(`unexpected request ${path}`);
    }) as typeof fetch;
    const partSizes: number[] = [];
    const progress: number[] = [];

    const result = await createProjectAndUpload(
      baseInput(),
      {
        signal: new AbortController().signal,
        onProgress: (event) => progress.push(event.uploadedBytes),
      },
      {
        fetch: fetchImpl,
        idempotencyKey: () => 'idempotency-1',
        digestSha256: async () => 'a'.repeat(64),
        uploadPart: async ({ body, onProgress }) => {
          partSizes.push(body.size);
          onProgress(body.size);
          return `etag-${partSizes.length}`;
        },
      },
    );

    expect(result).toEqual({
      projectId: 'project-1',
      runId: 'run-1',
      sourceAssetId: 'asset-1',
    });
    expect(partSizes).toEqual([5, 3]);
    expect(progress).toEqual([5, 8]);
    expect(requests[0]).toMatchObject({
      init: { headers: expect.objectContaining({ 'idempotency-key': 'idempotency-1' }) },
    });
    expect(JSON.parse(String(requests[0]?.init.body))).toMatchObject({
      promotionBrief: {
        conversionObjective: 'OPEN_H5_GAME',
        gameName: '合成大作战',
        targetPlatforms: ['DOUYIN', 'WECHAT_CHANNELS'],
      },
    });
    const completion = requests.find(({ url }) => url.endsWith('/complete'));
    expect(JSON.parse(String(completion?.init.body))).toEqual({
      checksumSha256: 'a'.repeat(64),
      parts: [
        { partNumber: 1, etag: 'etag-1' },
        { partNumber: 2, etag: 'etag-2' },
      ],
    });
    expect(requests.find(({ url }) => url.endsWith('/runs'))?.init.headers).toEqual({
      'idempotency-key': 'idempotency-1:pipeline-v1',
    });
  });

  it('分片失败时取消仍处于活动状态的上传会话', async () => {
    const calls: string[] = [];
    const fetchImpl = jest.fn(async (url: string | URL | Request) => {
      const path = String(url);
      calls.push(path);
      if (path === '/api/v1/projects') return jsonResponse({ id: 'project-1' }, 201);
      if (path.endsWith('/uploads')) {
        return jsonResponse({ id: 'upload-1', multipartPartSizeBytes: 5 }, 201);
      }
      if (path.endsWith('/parts/1')) {
        return jsonResponse({ url: 'https://storage/part-1', method: 'PUT', headers: {} }, 201);
      }
      if (path.endsWith('/uploads/upload-1')) return jsonResponse({}, 204);
      throw new Error(`unexpected request ${path}`);
    }) as typeof fetch;

    await expect(
      createProjectAndUpload(
        baseInput(),
        { signal: new AbortController().signal, onProgress: () => undefined },
        {
          fetch: fetchImpl,
          idempotencyKey: () => 'idempotency-1',
          uploadPart: async () => {
            throw new Error('storage unavailable');
          },
        },
      ),
    ).rejects.toThrow('storage unavailable');
    expect(calls).toContain('/api/v1/uploads/upload-1');
  });
});
