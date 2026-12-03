import {
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { AuthenticatedUser, CurrentUser, Public } from '../common/auth/decorators';
import { MediaService, mediaDto, UploadedTmpFile } from './media.service';
import { contentDisposition, StorageService, UrlSigner } from './storage';
import { FileUpload } from './upload';

/** Rejects non-uploaders before the interceptor reads any of the request body. */
@Injectable()
export class CanUploadMedia implements CanActivate {
  constructor(private readonly media: MediaService) {}
  canActivate(ctx: ExecutionContext): boolean {
    const user = ctx.switchToHttp().getRequest<Request & { user: AuthenticatedUser }>().user;
    if (!this.media.canUpload(user)) throw new ForbiddenException('You cannot upload course media');
    return true;
  }
}

async function stream(
  res: Response,
  storage: StorageService,
  key: string,
  headers: Record<string, string>,
): Promise<void> {
  const { body, size } = await storage.get(key);
  res.status(200);
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (size) res.setHeader('Content-Length', String(size));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Players on other origins (the web app, native iOS playback) must be able to load these.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  await pipeline(body, res).catch(() => undefined);
}

@ApiTags('media')
@ApiBearerAuth()
@Controller({ path: 'media', version: '1' })
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly storage: StorageService,
  ) {}

  @Post('documents')
  @ApiConsumes('multipart/form-data')
  @UseGuards(CanUploadMedia)
  @UseInterceptors(FileUpload('document'))
  async uploadDocument(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: UploadedTmpFile,
  ) {
    return mediaDto(await this.media.ingest(user, file, ['DOCUMENT', 'IMAGE']));
  }

  @Post('videos')
  @ApiConsumes('multipart/form-data')
  @UseGuards(CanUploadMedia)
  @UseInterceptors(FileUpload('video'))
  async uploadVideo(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file: UploadedTmpFile) {
    return mediaDto(await this.media.ingest(user, file, ['VIDEO']));
  }

  @Get()
  @UseGuards(CanUploadMedia)
  list(@CurrentUser() user: AuthenticatedUser, @Query('kind') kind?: string) {
    const k = kind === 'VIDEO' || kind === 'DOCUMENT' || kind === 'IMAGE' ? kind : undefined;
    return this.media.list(user, k);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return mediaDto(await this.media.findOwned(user, id));
  }

  /** Lets the uploader preview their own file before attaching it to a lesson. */
  @Post(':id/preview')
  @HttpCode(200)
  async preview(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    const m = await this.media.findOwned(user, id);
    return m.kind === 'VIDEO' ? this.media.playback(user.id, m) : this.media.fileUrl(m);
  }

  @Post(':id/retry')
  @HttpCode(200)
  retry(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.media.retry(user, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.media.remove(user, id);
  }

  /**
   * HLS playlists and segments. Authorised by the signed token in the path (players cannot add
   * auth headers to every segment request), which expires and is bound to one video.
   */
  @Public()
  @SkipThrottle()
  @Get('hls/:token/:file')
  async hlsRoot(@Param('token') token: string, @Param('file') file: string, @Res() res: Response) {
    const { key, contentType } = await this.media.hlsObject(token, file);
    await stream(res, this.storage, key, {
      'Content-Type': contentType,
      'Cache-Control': 'private, max-age=300',
    });
  }

  @Public()
  @SkipThrottle()
  @Get('hls/:token/:rendition/:file')
  async hlsRendition(
    @Param('token') token: string,
    @Param('rendition') rendition: string,
    @Param('file') file: string,
    @Res() res: Response,
  ) {
    const { key, contentType } = await this.media.hlsObject(token, `${rendition}/${file}`);
    await stream(res, this.storage, key, {
      'Content-Type': contentType,
      // Segments never change once written.
      'Cache-Control': file.endsWith('.ts')
        ? 'private, max-age=86400, immutable'
        : 'private, max-age=300',
    });
  }
}

/** Signed download URLs for the local storage driver (S3 hands out its own presigned URLs). */
@ApiTags('media')
@Controller({ path: 'files', version: '1' })
export class FilesController {
  constructor(
    private readonly signer: UrlSigner,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get(':token')
  async download(@Param('token') token: string, @Res() res: Response) {
    if (this.storage.driverName !== 'local') throw new NotFoundException();
    const p = this.signer.verify<{
      k: string;
      n?: string;
      t?: string;
      d?: 'inline' | 'attachment';
    }>('file', token);
    if (!p || typeof p.k !== 'string') throw new NotFoundException('This link has expired');
    await stream(res, this.storage, p.k, {
      'Content-Type': p.t ?? 'application/octet-stream',
      'Content-Disposition': contentDisposition(p.d ?? 'attachment', p.n),
      'Cache-Control': 'private, no-store',
    });
  }
}
