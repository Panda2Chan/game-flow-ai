import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
} from '@nestjs/common';

import { UploadsService } from './uploads.service';

@Controller('v1')
export class UploadsController {
  constructor(@Inject(UploadsService) private readonly uploads: UploadsService) {}

  @Post('projects/:projectId/uploads')
  createSession(@Param('projectId') projectId: string, @Body() body: unknown) {
    return this.uploads.createSession(projectId, body);
  }

  @Post('uploads/:uploadId/parts/:partNumber')
  signPart(@Param('uploadId') uploadId: string, @Param('partNumber') partNumber: string) {
    return this.uploads.signPart(uploadId, partNumber);
  }

  @Post('uploads/:uploadId/complete')
  complete(@Param('uploadId') uploadId: string, @Body() body: unknown) {
    return this.uploads.complete(uploadId, body);
  }

  @Delete('uploads/:uploadId')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancel(@Param('uploadId') uploadId: string) {
    return this.uploads.cancel(uploadId);
  }

  @Post('uploads/:uploadId/rights')
  confirmReferenceRights(@Param('uploadId') uploadId: string, @Body() body: unknown) {
    return this.uploads.confirmReferenceRights(uploadId, body);
  }

  @Post('projects/:projectId/reference/analysis-authorization')
  authorizeReferenceAnalysis(@Param('projectId') projectId: string) {
    return this.uploads.authorizeReferenceAnalysis(projectId);
  }

  @Delete('projects/:projectId/reference')
  @HttpCode(HttpStatus.NO_CONTENT)
  withdrawReference(@Param('projectId') projectId: string) {
    return this.uploads.withdrawReference(projectId);
  }
}
