import { HealthService, type ApiReadinessProbePort } from './health.service';

describe('HealthService', () => {
  it('依赖缺失时 readiness=false，但 liveness 始终为 true', async () => {
    const probe: ApiReadinessProbePort = {
      check: jest.fn().mockResolvedValue({
        environment: false,
        postgresql: false,
        redis: true,
        s3: false,
      }),
    };
    const health = new HealthService(probe);

    expect(health.getLiveness()).toEqual({
      service: 'api',
      live: true,
    });
    await expect(health.getReadiness()).resolves.toEqual({
      service: 'api',
      ready: false,
      checks: {
        environment: false,
        postgresql: false,
        redis: true,
        s3: false,
      },
    });
  });

  it('readiness 响应只包含布尔检查结果，不泄露连接串或密钥', async () => {
    const secret = 'postgresql://user:password@db.internal/gameflow';
    const probe: ApiReadinessProbePort = {
      check: jest.fn().mockResolvedValue({
        environment: true,
        postgresql: true,
        redis: true,
        s3: true,
      }),
    };
    const result = await new HealthService(probe).getReadiness();

    expect(result.ready).toBe(true);
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toMatch(/url|key|secret|password/iu);
  });
});
