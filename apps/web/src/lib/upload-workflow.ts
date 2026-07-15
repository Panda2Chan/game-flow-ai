export type UploadRole = 'SOURCE_VIDEO' | 'REFERENCE_VIDEO';
export type TargetPlatform = 'DOUYIN' | 'KUAISHOU' | 'BILIBILI' | 'XIAOHONGSHU' | 'WECHAT_CHANNELS';

export interface PromotionBriefInput {
  schemaVersion: '1';
  gameName: string;
  gameCategory: 'H5_MINI_GAME';
  conversionObjective: 'OPEN_H5_GAME';
  targetAudience: string;
  targetPlatforms: TargetPlatform[];
}

export interface UploadSelection {
  file: File;
  role: UploadRole;
}

export interface UploadWorkflowInput {
  project: {
    name: string;
    targetDurationsSeconds: number[];
    scriptStyle: 'ENERGETIC' | 'TACTICAL' | 'HUMOROUS' | 'STORYTELLING' | 'CONCISE';
    maxVariants: number;
    promotionBrief: PromotionBriefInput;
  };
  source: File;
  reference?: File;
  referenceRightsBasis?: 'OWNED' | 'LICENSED' | 'PUBLIC_DOMAIN' | 'OTHER_AUTHORIZED';
}

export interface UploadProgress {
  role: UploadRole;
  uploadedBytes: number;
  totalBytes: number;
}

export interface UploadWorkflowResult {
  projectId: string;
  runId: string;
  sourceAssetId: string;
  referenceAssetId?: string;
}

interface ProjectResponse {
  id: string;
}

interface SessionResponse {
  id: string;
  multipartPartSizeBytes: number;
}

interface SignedPartResponse {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
}

interface CompleteResponse {
  asset: { id: string };
}

interface StartPipelineResponse {
  run: { id: string };
}

interface UploadedPart {
  partNumber: number;
  etag: string;
}

export interface UploadWorkflowDependencies {
  fetch?: typeof fetch;
  uploadPart?: typeof uploadPartWithProgress;
  digestSha256?: (file: File) => Promise<string>;
  idempotencyKey?: () => string;
}

export class UploadWorkflowError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'UploadWorkflowError';
  }
}

async function requestJson<T>(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<T> {
  const response = await fetchImpl(url, init);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      message?: string | string[];
    };
    const message = Array.isArray(body.message)
      ? body.message.join('；')
      : (body.message ?? `请求失败（${response.status}）`);
    throw new UploadWorkflowError(message, body.code ?? 'UPLOAD_REQUEST_FAILED', response.status);
  }
  return (await response.json()) as T;
}

async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function uploadPartWithProgress(input: {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  body: Blob;
  signal: AbortSignal;
  onProgress: (uploadedBytes: number) => void;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    const abort = () => xhr.abort();
    input.signal.addEventListener('abort', abort, { once: true });
    xhr.open(input.method, input.url);
    for (const [name, value] of Object.entries(input.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) input.onProgress(event.loaded);
    });
    xhr.addEventListener('load', () => {
      input.signal.removeEventListener('abort', abort);
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new UploadWorkflowError('对象存储分片上传失败。', 'PART_UPLOAD_FAILED', xhr.status));
        return;
      }
      const etag = xhr.getResponseHeader('etag')?.replace(/^"|"$/gu, '');
      if (!etag) {
        reject(new UploadWorkflowError('对象存储未返回 ETag。', 'PART_ETAG_MISSING', xhr.status));
        return;
      }
      resolve(etag);
    });
    xhr.addEventListener('error', () => {
      input.signal.removeEventListener('abort', abort);
      reject(new UploadWorkflowError('对象存储连接失败。', 'PART_UPLOAD_NETWORK_ERROR', 0));
    });
    xhr.addEventListener('abort', () => {
      input.signal.removeEventListener('abort', abort);
      reject(new DOMException('Upload cancelled', 'AbortError'));
    });
    xhr.send(input.body);
  });
}

export async function createProjectAndUpload(
  input: UploadWorkflowInput,
  options: {
    signal: AbortSignal;
    onProgress: (progress: UploadProgress) => void;
  },
  dependencies: UploadWorkflowDependencies = {},
): Promise<UploadWorkflowResult> {
  const fetchImpl = dependencies.fetch ?? fetch;
  const uploadPart = dependencies.uploadPart ?? uploadPartWithProgress;
  const digest = dependencies.digestSha256 ?? sha256;
  const idempotencyKey = dependencies.idempotencyKey?.() ?? crypto.randomUUID();
  const activeSessions = new Set<string>();

  const cancelActiveSessions = async () => {
    await Promise.allSettled(
      [...activeSessions].map(async (uploadId) => {
        const cancelController = new AbortController();
        const timeout = window.setTimeout(() => cancelController.abort(), 5_000);
        try {
          await fetchImpl(`/api/v1/uploads/${uploadId}`, {
            method: 'DELETE',
            signal: cancelController.signal,
          });
        } finally {
          window.clearTimeout(timeout);
        }
      }),
    );
  };

  try {
    const project = await requestJson<ProjectResponse>(fetchImpl, '/api/v1/projects', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(input.project),
      signal: options.signal,
    });

    const uploadFile = async (selection: UploadSelection): Promise<string> => {
      const session = await requestJson<SessionResponse>(
        fetchImpl,
        `/api/v1/projects/${project.id}/uploads`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            role: selection.role,
            filename: selection.file.name,
            contentType: selection.file.type,
            sizeBytes: selection.file.size,
          }),
          signal: options.signal,
        },
      );
      activeSessions.add(session.id);

      const parts: UploadedPart[] = [];
      let completedBytes = 0;
      for (
        let offset = 0, partNumber = 1;
        offset < selection.file.size;
        offset += session.multipartPartSizeBytes, partNumber += 1
      ) {
        const body = selection.file.slice(offset, offset + session.multipartPartSizeBytes);
        const signed = await requestJson<SignedPartResponse>(
          fetchImpl,
          `/api/v1/uploads/${session.id}/parts/${partNumber}`,
          { method: 'POST', signal: options.signal },
        );
        const etag = await uploadPart({
          ...signed,
          body,
          signal: options.signal,
          onProgress: (partBytes) =>
            options.onProgress({
              role: selection.role,
              uploadedBytes: Math.min(completedBytes + partBytes, selection.file.size),
              totalBytes: selection.file.size,
            }),
        });
        completedBytes += body.size;
        parts.push({ partNumber, etag });
      }

      const completed = await requestJson<CompleteResponse>(
        fetchImpl,
        `/api/v1/uploads/${session.id}/complete`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            parts,
            checksumSha256: await digest(selection.file),
          }),
          signal: options.signal,
        },
      );
      activeSessions.delete(session.id);

      if (selection.role === 'REFERENCE_VIDEO') {
        await requestJson(fetchImpl, `/api/v1/uploads/${session.id}/rights`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            acknowledged: true,
            basis: input.referenceRightsBasis,
            termsVersion: 'v1',
          }),
          signal: options.signal,
        });
      }
      return completed.asset.id;
    };

    const sourceAssetId = await uploadFile({ file: input.source, role: 'SOURCE_VIDEO' });
    const referenceAssetId = input.reference
      ? await uploadFile({ file: input.reference, role: 'REFERENCE_VIDEO' })
      : undefined;
    const started = await requestJson<StartPipelineResponse>(
      fetchImpl,
      `/api/v1/projects/${project.id}/runs`,
      {
        method: 'POST',
        headers: { 'idempotency-key': `${idempotencyKey}:pipeline-v1` },
        signal: options.signal,
      },
    );

    return {
      projectId: project.id,
      runId: started.run.id,
      sourceAssetId,
      ...(referenceAssetId ? { referenceAssetId } : {}),
    };
  } catch (error) {
    await cancelActiveSessions();
    throw error;
  }
}
