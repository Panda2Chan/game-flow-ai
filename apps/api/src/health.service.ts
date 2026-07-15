import { Inject, Injectable } from '@nestjs/common';
import { parseEnv } from '@gameflow/config';

export interface ApiReadinessChecks {
  environment: boolean;
  postgresql: boolean;
  redis: boolean;
  s3: boolean;
}

export interface ApiReadinessProbePort {
  check(): Promise<ApiReadinessChecks>;
}

export const API_READINESS_PROBE = Symbol('API_READINESS_PROBE');

const hasUrlProtocol = (value: string | undefined, protocol: string): boolean => {
  if (!value) return false;
  try {
    return new URL(value).protocol === protocol;
  } catch {
    return false;
  }
};

export class EnvironmentApiReadinessProbe implements ApiReadinessProbePort {
  constructor(private readonly environment: NodeJS.ProcessEnv = process.env) {}

  async check(): Promise<ApiReadinessChecks> {
    let environment = true;
    try {
      parseEnv(this.environment);
    } catch {
      environment = false;
    }
    return {
      environment,
      postgresql: hasUrlProtocol(this.environment.DATABASE_URL, 'postgresql:'),
      redis: hasUrlProtocol(this.environment.REDIS_URL, 'redis:'),
      s3:
        hasUrlProtocol(this.environment.S3_ENDPOINT, 'http:') ||
        hasUrlProtocol(this.environment.S3_ENDPOINT, 'https:')
          ? Boolean(
              this.environment.S3_ACCESS_KEY &&
              this.environment.S3_SECRET_KEY &&
              this.environment.S3_BUCKET,
            )
          : false,
    };
  }
}

export interface ApiLivenessResponse {
  service: 'api';
  live: true;
}

export interface ApiReadinessResponse {
  service: 'api';
  ready: boolean;
  checks: ApiReadinessChecks;
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(API_READINESS_PROBE) private readonly readinessProbe: ApiReadinessProbePort,
  ) {}

  getLiveness(): ApiLivenessResponse {
    return { service: 'api', live: true };
  }

  async getReadiness(): Promise<ApiReadinessResponse> {
    const checks = await this.readinessProbe.check();
    return {
      service: 'api',
      ready: Object.values(checks).every(Boolean),
      checks,
    };
  }
}
