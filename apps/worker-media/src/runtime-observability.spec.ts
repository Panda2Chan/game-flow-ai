import { createWorkerLogger, deriveWorkerJobContext } from './runtime-observability';

describe('Media worker observability', () => {
  it('从队列 payload 派生完整上下文并写入脱敏 JSON', async () => {
    const lines: string[] = [];
    const logger = createWorkerLogger({
      service: 'worker-media',
      context: deriveWorkerJobContext({
        requestId: 'request-1',
        projectId: 'project-1',
        runId: 'run-1',
        stageRunId: 'stage-1',
        jobId: 'job-1',
      }),
      sink: {
        write: (line) => {
          lines.push(line);
        },
      },
    });

    await logger.error('media.render_failed', {
      service: 'worker-media',
      audioBytes: new Uint8Array([1, 2, 3]),
      authorization: 'Bearer secret-token',
    });

    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
      event: 'media.render_failed',
      requestId: 'request-1',
      projectId: 'project-1',
      runId: 'run-1',
      stageRunId: 'stage-1',
      jobId: 'job-1',
    });
    expect(lines[0]).not.toContain('secret-token');
    expect(lines[0]).not.toContain('1,2,3');
  });
});
