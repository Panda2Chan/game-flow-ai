import { EventEmitter } from 'node:events';

import { ApiRequestContextStore, createApiRequestMiddleware } from './api-request-observability';

class FakeResponse extends EventEmitter {
  readonly headers = new Map<string, string>();
  statusCode = 200;

  setHeader(name: string, value: string): void {
    this.headers.set(name.toLowerCase(), value);
  }
}

describe('API request observability', () => {
  it('接受合法 requestId、回传响应头并输出脱敏结构化请求日志', () => {
    const lines: string[] = [];
    const store = new ApiRequestContextStore();
    const middleware = createApiRequestMiddleware({
      contextStore: store,
      sink: {
        write: (line) => {
          lines.push(line);
        },
      },
      requestIdFactory: () => 'generated-request-id',
      now: () => new Date('2030-01-02T03:04:05.000Z'),
    });
    const response = new FakeResponse();
    let activeRequestId: string | undefined;

    middleware(
      {
        headers: {
          'x-request-id': 'request-client-1',
          authorization: 'Bearer secret-authorization',
        },
        method: 'GET',
        originalUrl: '/v1/export?X-Amz-Signature=secret-signature&token=secret-token',
      },
      response,
      () => {
        activeRequestId = store.get()?.requestId;
      },
    );
    response.statusCode = 500;
    response.emit('finish');

    expect(activeRequestId).toBe('request-client-1');
    expect(response.headers.get('x-request-id')).toBe('request-client-1');
    expect(lines).toHaveLength(2);
    const completed = JSON.parse(lines[1] ?? '{}');
    expect(completed).toMatchObject({
      event: 'http.request.failed',
      requestId: 'request-client-1',
      fields: { method: 'GET', statusCode: 500 },
    });
    expect(lines.join('\n')).not.toContain('secret-signature');
    expect(lines.join('\n')).not.toContain('secret-token');
    expect(lines.join('\n')).not.toContain('secret-authorization');
  });

  it('非法 requestId 不回显，改用服务端生成值', () => {
    const response = new FakeResponse();
    const middleware = createApiRequestMiddleware({
      contextStore: new ApiRequestContextStore(),
      sink: { write: jest.fn() },
      requestIdFactory: () => 'generated-request-id',
    });

    middleware(
      {
        headers: { 'x-request-id': 'sk-proj-invalid-secret-request-id' },
        method: 'POST',
        originalUrl: '/v1/projects',
      },
      response,
      jest.fn(),
    );

    expect(response.headers.get('x-request-id')).toBe('generated-request-id');
  });
});
