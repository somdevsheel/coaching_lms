import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  mixin,
  NestInterceptor,
  PayloadTooLargeException,
  Type,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import multer, { MulterError } from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { finalize, Observable } from 'rxjs';
import { AppConfig } from '../config/app-config.service';

export type UploadLimit = 'document' | 'video';

/**
 * Streams one multipart file (field `file`) to the scratch directory with a size cap, and removes
 * it once the request finishes. Runs after the auth guard, so anonymous clients cannot make the
 * server buffer anything. Content is validated afterwards by sniffing, never by its declared type.
 */
export function FileUpload(limit: UploadLimit): Type<NestInterceptor> {
  @Injectable()
  class FileUploadInterceptor implements NestInterceptor {
    private readonly handler: ReturnType<ReturnType<typeof multer>['single']>;
    private readonly maxMb: number;

    constructor(config: AppConfig) {
      this.maxMb =
        limit === 'video'
          ? config.get('UPLOAD_MAX_VIDEO_MB')
          : config.get('UPLOAD_MAX_DOCUMENT_MB');
      const dir = resolve(config.get('UPLOAD_TMP_DIR'), 'uploads');
      mkdirSync(dir, { recursive: true });
      this.handler = multer({
        storage: multer.diskStorage({
          destination: dir,
          filename: (_req, _file, cb) => cb(null, randomUUID()),
        }),
        limits: { fileSize: this.maxMb * 1024 * 1024, files: 1, fields: 10, fieldSize: 10_000 },
      }).single('file');
    }

    async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      const http = ctx.switchToHttp();
      const req = http.getRequest<Request>();
      const res = http.getResponse<Response>();
      await new Promise<void>((ok, fail) =>
        this.handler(req, res, (err: unknown) => {
          if (!err) return ok();
          if (err instanceof MulterError && err.code === 'LIMIT_FILE_SIZE')
            return fail(new PayloadTooLargeException(`The file is larger than ${this.maxMb} MB`));
          if (err instanceof MulterError)
            return fail(new BadRequestException(`Upload rejected: ${err.message}`));
          fail(err);
        }),
      );
      const file = req.file;
      if (!file) throw new BadRequestException('Attach the file in a form field named "file"');
      return next.handle().pipe(finalize(() => void unlink(file.path).catch(() => undefined)));
    }
  }
  return mixin(FileUploadInterceptor);
}

/** Display name from the client, cleaned for storage and Content-Disposition. */
export function cleanFileName(name: string | undefined, ext: string): string {
  // Multer decodes header names as latin1; most browsers send UTF-8.
  const decoded = Buffer.from(name ?? '', 'latin1').toString('utf8');
  const base = [...decoded]
    .map((ch) => {
      const c = ch.codePointAt(0)!;
      return c < 0x20 || c === 0x7f || ch === '/' || ch === '\\' ? '_' : ch;
    })
    .join('')
    .trim()
    .slice(0, 180);
  if (!base) return `file.${ext}`;
  return base;
}
