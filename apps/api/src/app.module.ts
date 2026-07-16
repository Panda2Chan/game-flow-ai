import { Module } from '@nestjs/common';

import { HealthController } from './health.controller';
import { DispatchModule } from './dispatch/dispatch.module';
import { API_READINESS_PROBE, EnvironmentApiReadinessProbe, HealthService } from './health.service';
import { PipelineModule } from './pipeline/pipeline.module';
import { PromptsModule } from './prompts';
import { ProjectsModule } from './projects';
import { UploadsModule } from './uploads';

@Module({
  imports: [ProjectsModule, UploadsModule, PipelineModule, PromptsModule, DispatchModule],
  controllers: [HealthController],
  providers: [
    HealthService,
    {
      provide: API_READINESS_PROBE,
      useFactory: () => new EnvironmentApiReadinessProbe(process.env),
    },
  ],
})
export class AppModule {}
