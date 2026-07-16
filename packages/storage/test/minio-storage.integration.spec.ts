import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';

import { S3StorageAdapter } from '../src';
import { storageContractTests } from './storage.contract';

const enabled = process.env.MINIO_TEST_ENABLED === 'true';
const endpoint = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000';
const credentials = {
  accessKeyId: process.env.S3_ACCESS_KEY ?? 'gameflow',
  secretAccessKey: process.env.S3_SECRET_KEY ?? 'gameflow-local-secret',
};
const client = new S3Client({
  region: process.env.S3_REGION ?? 'us-east-1',
  endpoint,
  forcePathStyle: true,
  credentials,
});
const adapter = new S3StorageAdapter({ client });

storageContractTests(
  'S3StorageAdapter + MinIO',
  {
    createPort: async () => {
      try {
        await client.send(new HeadBucketCommand({ Bucket: 'gameflow-storage-contract' }));
      } catch {
        await client.send(new CreateBucketCommand({ Bucket: 'gameflow-storage-contract' }));
      }
      return adapter;
    },
    uploadSignedPart: async (request, bytes) => {
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: new Blob([new Uint8Array(bytes)]),
      });
      if (!response.ok) {
        throw new Error(`signed part upload failed: ${response.status}`);
      }
      const etag = response.headers.get('etag');
      if (etag === null) {
        throw new Error('signed part upload did not return ETag');
      }
      return { etag };
    },
    downloadSigned: async (request) => {
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
      });
      if (!response.ok) {
        throw new Error(`signed download failed: ${response.status}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    },
  },
  enabled ? describe : describe.skip,
);
