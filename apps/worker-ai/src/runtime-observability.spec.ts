import { createWorkerLogger, deriveWorkerJobContext } from './runtime-observability';
import { createWorkerRuntime } from './worker-runtime';

describe('AI worker observability', () => {
  it('失败日志关联队列五个 ID，且不泄露 secret、转写或签名 URL', async () => {
    const lines: string[] = [];
    const context = deriveWorkerJobContext({
      requestId: 'request-1',
      projectId: 'project-1',
      runId: 'run-1',
      stageRunId: 'stage-1',
      jobId: 'job-1',
    });
    const logger = createWorkerLogger({
      service: 'worker-ai',
      context,
      sink: {
        write: (line) => {
          lines.push(line);
        },
      },
      now: () => new Date('2030-01-02T03:04:05.000Z'),
    });
    const runtime = createWorkerRuntime({
      service: 'worker-ai',
      logger,
      onStart: () => {
        throw new Error(
          'sk-proj-1234567890abcdefghij 完整转写：复制原台词 https://s3.test/a?X-Amz-Signature=secret-signature',
        );
      },
    });

    await expect(runtime.start()).rejects.toThrow();

    const failed = JSON.parse(lines.at(-1) ?? '{}');
    expect(failed).toMatchObject({
      event: 'worker.start_failed',
      requestId: 'request-1',
      projectId: 'project-1',
      runId: 'run-1',
      stageRunId: 'stage-1',
      jobId: 'job-1',
      fields: { service: 'worker-ai', errorName: 'Error' },
    });
    const serialized = lines.join('\n');
    expect(serialized).not.toContain('sk-proj-');
    expect(serialized).not.toContain('完整转写');
    expect(serialized).not.toContain('复制原台词');
    expect(serialized).not.toContain('secret-signature');
  });
});
