import { InMemoryStorageFake } from '../src';
import { storageContractTests } from './storage.contract';

const storage = new InMemoryStorageFake({ now: () => new Date('2026-01-01T00:00:00.000Z') });

storageContractTests('InMemoryStorageFake', {
  createPort: () => storage,
  uploadSignedPart: (request, bytes) => storage.uploadSignedPart(request.url, bytes),
  downloadSigned: (request) => storage.downloadSigned(request.url),
});

describe('InMemoryStorageFake signing', () => {
  it('生成确定性签名信息且不暴露媒体字节', async () => {
    const first = await storage.createMultipartUpload({
      bucket: 'gameflow-private',
      key: 'quarantine/project-2/video.mp4',
      contentType: 'video/mp4',
    });
    const signed = await storage.signUploadPart({
      bucket: 'gameflow-private',
      key: 'quarantine/project-2/video.mp4',
      uploadId: first.uploadId,
      partNumber: 1,
      expiresInSeconds: 60,
    });

    expect(signed.url).toContain('memory://storage/');
    expect(signed.expiresAt).toBe('2026-01-01T00:01:00.000Z');
    expect(JSON.stringify(signed)).not.toContain('video bytes');
  });
});
