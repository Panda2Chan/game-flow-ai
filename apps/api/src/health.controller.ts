import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';

import { HealthService } from './health.service';
import type { ApiLivenessResponse, ApiReadinessResponse } from './health.service';

interface StatusResponse {
  status(code: number): unknown;
}

@Controller()
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Get('health')
  getHealth(): ApiLivenessResponse {
    return this.healthService.getLiveness();
  }

  @Get('health/live')
  getLiveness(): ApiLivenessResponse {
    return this.healthService.getLiveness();
  }

  @Get('health/ready')
  async getReadiness(
    @Res({ passthrough: true }) response: StatusResponse,
  ): Promise<ApiReadinessResponse> {
    const readiness = await this.healthService.getReadiness();
    if (!readiness.ready) {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
    }
    return readiness;
  }
}
