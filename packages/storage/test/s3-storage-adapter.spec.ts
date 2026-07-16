import { S3StorageAdapter } from '../src';

describe('S3StorageAdapter 安全边界', () => {
  const adapter = new S3StorageAdapter({
    region: 'us-east-1',
    endpoint: 'http://127.0.0.1:9',
    forcePathStyle: true,
    credentials: { accessKeyId: 'test', secretAccessKey: 'test-secret' },
  });

  it.each([
    '/root.mp4',
    'C:/root.mp4',
    's3://other/root.mp4',
    '../root.mp4',
    'safe\\root.mp4',
    'safe\u0000root.mp4',
  ])('在 AWS SDK 或签名器执行前拒绝 %p', async (key) => {
    await expect(
      adapter.signDownload({
        bucket: 'gameflow-private',
        key,
        expiresInSeconds: 60,
      }),
    ).rejects.toMatchObject({ name: 'InvalidStorageLocationError' });
  });

  it('使用独立公开端点生成浏览器可访问的签名 URL', async () => {
    const publicAdapter = new S3StorageAdapter({
      region: 'us-east-1',
      endpoint: 'http://minio:9000',
      publicEndpoint: 'http://127.0.0.1:9000',
      forcePathStyle: true,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test-secret' },
    });

    const request = await publicAdapter.signDownload({
      bucket: 'gameflow-private',
      key: 'exports/video.mp4',
      expiresInSeconds: 60,
    });

    expect(new URL(request.url).origin).toBe('http://127.0.0.1:9000');
  });
});
