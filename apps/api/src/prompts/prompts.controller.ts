import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';

import { PromptsService } from './prompts.service';

@Controller('v1/prompt-templates')
export class PromptsController {
  constructor(@Inject(PromptsService) private readonly prompts: PromptsService) {}

  @Post('seed')
  seed() {
    return this.prompts.seed();
  }

  @Get(':key/active')
  getActive(@Param('key') key: string) {
    return this.prompts.getActive(key);
  }

  @Post(':key/versions')
  createVersion(@Param('key') key: string, @Body() body: unknown) {
    return this.prompts.createVersion(key, body);
  }

  @Post('versions/:versionId/activate')
  activate(@Param('versionId') versionId: string) {
    return this.prompts.activate(versionId);
  }

  @Post(':key/test')
  test(@Param('key') key: string, @Body() body: unknown) {
    return this.prompts.test(key, body);
  }
}
