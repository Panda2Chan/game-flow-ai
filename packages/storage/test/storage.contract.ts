import type { SignedStorageRequest, StoragePort } from '../src';

export interface StorageContractHarness {
  readonly createPort: () => Promise<StoragePort> | StoragePort;
  readonly uploadSignedPart: (
    request: SignedStorageRequest,
    bytes: Uint8Array,
  ) => Promise<{ etag: string }>;
  readonly downloadSigned: (request: SignedStorageRequest) => Promise<Uint8Array>;
}

const collect = async (stream: NodeJS.ReadableStream): Promise<Uint8Array> => {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(
      typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk),
    );
  }
  const length = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
};

export const storageContractTests = (
  name: string,
  harness: StorageContractHarness,
  suite: jest.Describe = describe,
): void => {
  suite(`StoragePort contract: ${name}`, () => {
    const bucket = 'gameflow-storage-contract';
    const key = 'quarantine/project-1/source-video.mp4';

    const uploadObject = async (
      port: StoragePort,
      objectKey: string,
      bytes: Uint8Array,
    ): Promise<void> => {
      const upload = await port.createMultipartUpload({
        bucket,
        key: objectKey,
        contentType: 'application/octet-stream',
      });
      const request = await port.signUploadPart({
        bucket,
        key: objectKey,
        uploadId: upload.uploadId,
        partNumber: 1,
        expiresInSeconds: 300,
      });
      const part = await harness.uploadSignedPart(request, bytes);
      await port.completeMultipartUpload({
        bucket,
        key: objectKey,
        uploadId: upload.uploadId,
        parts: [{ partNumber: 1, etag: part.etag }],
      });
    };

    it('完成签名分片上传并通过 HEAD 与流读取返回一致对象', async () => {
      const port = await harness.createPort();
      const upload = await port.createMultipartUpload({
        bucket,
        key,
        contentType: 'video/mp4',
        metadata: { 'project-id': 'project-1' },
      });
      const firstBytes = new Uint8Array(5 * 1_024 * 1_024).fill(7);
      const secondBytes = new TextEncoder().encode('gameflow-tail');
      const firstRequest = await port.signUploadPart({
        bucket,
        key,
        uploadId: upload.uploadId,
        partNumber: 1,
        expiresInSeconds: 300,
      });
      const secondRequest = await port.signUploadPart({
        bucket,
        key,
        uploadId: upload.uploadId,
        partNumber: 2,
        expiresInSeconds: 300,
      });
      const firstPart = await harness.uploadSignedPart(firstRequest, firstBytes);
      const secondPart = await harness.uploadSignedPart(secondRequest, secondBytes);

      const completed = await port.completeMultipartUpload({
        bucket,
        key,
        uploadId: upload.uploadId,
        parts: [
          { partNumber: 2, etag: secondPart.etag },
          { partNumber: 1, etag: firstPart.etag },
        ],
      });
      const head = await port.headObject({ bucket, key });
      const body = await collect(await port.readObject({ bucket, key }));

      expect(completed.sizeBytes).toBe(firstBytes.byteLength + secondBytes.byteLength);
      expect(head).toEqual(
        expect.objectContaining({
          bucket,
          key,
          sizeBytes: firstBytes.byteLength + secondBytes.byteLength,
          contentType: 'video/mp4',
          metadata: { 'project-id': 'project-1' },
        }),
      );
      expect(body.slice(0, 32)).toEqual(firstBytes.slice(0, 32));
      expect(body.slice(-secondBytes.byteLength)).toEqual(secondBytes);
      await port.deleteObject({ bucket, key });
    });

    it('签名下载返回对象且删除操作幂等', async () => {
      const port = await harness.createPort();
      const downloadKey = 'exports/project-1/download.bin';
      const expected = new TextEncoder().encode('independent signed download');
      await uploadObject(port, downloadKey, expected);
      const request = await port.signDownload({
        bucket,
        key: downloadKey,
        expiresInSeconds: 120,
      });
      const downloaded = await harness.downloadSigned(request);

      expect(downloaded).toEqual(expected);
      await port.deleteObject({ bucket, key: downloadKey });
      await port.deleteObject({ bucket, key: downloadKey });
      await expect(port.headObject({ bucket, key: downloadKey })).rejects.toMatchObject({
        name: 'StorageObjectNotFoundError',
      });
    });

    it('允许 Worker 直接写入并读取派生媒体对象', async () => {
      const port = await harness.createPort();
      const derivedKey = 'exports/project-1/preview.mp4';
      const expected = new TextEncoder().encode('rendered-video');

      const stored = await port.writeObject({
        body: expected,
        bucket,
        contentType: 'video/mp4',
        key: derivedKey,
        metadata: { 'pipeline-run-id': 'run-1' },
      });

      expect(stored).toMatchObject({
        bucket,
        key: derivedKey,
        sizeBytes: expected.byteLength,
        contentType: 'video/mp4',
      });
      expect(await collect(await port.readObject({ bucket, key: derivedKey }))).toEqual(expected);
      await port.deleteObject({ bucket, key: derivedKey });
    });

    it('取消未完成上传后不能再完成', async () => {
      const port = await harness.createPort();
      const pendingKey = 'quarantine/project-1/cancelled.mov';
      const upload = await port.createMultipartUpload({
        bucket,
        key: pendingKey,
        contentType: 'video/quicktime',
      });
      await port.abortMultipartUpload({
        bucket,
        key: pendingKey,
        uploadId: upload.uploadId,
      });

      await expect(
        port.completeMultipartUpload({
          bucket,
          key: pendingKey,
          uploadId: upload.uploadId,
          parts: [{ partNumber: 1, etag: 'missing-part' }],
        }),
      ).rejects.toMatchObject({ name: 'MultipartUploadNotFoundError' });
    });

    it.each([
      '/absolute/video.mp4',
      'C:/absolute/video.mp4',
      's3://other-bucket/video.mp4',
      '../video.mp4',
      'safe/../video.mp4',
      'safe\\video.mp4',
      'safe\u0000video.mp4',
      'safe\u001fvideo.mp4',
    ])('在存储调用前拒绝不安全对象键 %p', async (unsafeKey) => {
      const port = await harness.createPort();
      await expect(port.headObject({ bucket, key: unsafeKey })).rejects.toMatchObject({
        name: 'InvalidStorageLocationError',
      });
    });
  });
};
