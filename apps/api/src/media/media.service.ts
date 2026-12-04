import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { MediaAsset, MediaKind, Prisma } from '@prisma/client';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { PERMISSIONS } from '@cip/shared-types';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../common/auth/decorators';
import { PrismaService } from '../common/prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { QUEUE_CONNECTION } from '../notifications/notifications.module';
import { sniffFile, SniffedKind } from './sniff';
import { StorageService, UrlSigner } from './storage';
import { probe, transcodeToHls } from './transcoder';
import { cleanFileName } from './upload';

export interface UploadedTmpFile {
  path: string;
  originalname: string;
  size: number;
}

/** Media fields safe to return to clients (BigInt converted, storage keys withheld). */
export function mediaDto(m: MediaAsset) {
  return {
    id: m.id,
    kind: m.kind,
    status: m.status,
    originalName: m.originalName,
    mimeType: m.mimeType,
    sizeBytes: Number(m.sizeBytes),
    durationSec: m.durationSec,
    width: m.width,
    height: m.height,
    error: m.error,
    uploadedById: m.uploadedById,
    createdAt: m.createdAt,
  };
}

export const mediaSummarySelect = {
  id: true,
  kind: true,
  status: true,
  originalName: true,
  mimeType: true,
  durationSec: true,
} satisfies Prisma.MediaAssetSelect;

const HLS_TYPES: Record<string, string> = {
  m3u8: 'application/vnd.apple.mpegurl',
  ts: 'video/mp2t',
};
/** Paths a playback token may read under an asset's HLS prefix. */
const HLS_PATH = /^(master\.m3u8|(\d{3,4})\/(index\.m3u8|seg_\d{4,6}\.ts))$/;

export function hlsContentType(path: string): string {
  return HLS_TYPES[path.split('.').pop() ?? ''] ?? 'application/octet-stream';
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

/** Placeholder checksum for files that arrive in storage without passing through this server. */
const PENDING_SHA256 = '0'.repeat(64);

@Injectable()
export class MediaService implements OnModuleDestroy {
  private readonly logger = new Logger('Media');
  private readonly queue: Queue;
  private readonly connection: Redis;
  private worker?: Worker;
  private readonly tmpRoot: string;
  private readonly readyListeners: ((mediaId: string) => Promise<void>)[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly signer: UrlSigner,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    @Inject(QUEUE_CONNECTION) connection: Redis,
  ) {
    this.tmpRoot = resolve(config.get('UPLOAD_TMP_DIR'));
    this.connection = connection.duplicate();
    const prefix = `${config.get('REDIS_KEY_PREFIX')}bull`;
    this.queue = new Queue('media', {
      connection: this.connection,
      prefix,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'fixed', delay: 30_000 },
        removeOnComplete: { age: 7 * 24 * 3600 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    });
    if (config.get('RUN_WORKERS') && !this.inline) {
      this.worker = new Worker(
        'media',
        async (job: Job<{ mediaId: string }>) => this.transcode(job.data.mediaId),
        // Transcoding is CPU-bound: one at a time per worker process; long lock for long videos.
        { connection: this.connection.duplicate(), prefix, concurrency: 1, lockDuration: 120_000 },
      );
      this.worker.on('failed', (job, err) =>
        this.logger.error({ err, mediaId: job?.data.mediaId }, 'Transcode failed'),
      );
    }
  }

  /** Tests transcode synchronously so assertions can see the result. */
  private get inline(): boolean {
    return this.config.get('NODE_ENV') === 'test';
  }

  canUpload(user: AuthenticatedUser): boolean {
    return user.permissions.has(PERMISSIONS.MEDIA_UPLOAD) || user.type === 'TEACHER';
  }

  /** Library managers (COURSES_UPDATE) see every upload; others only their own. */
  private canSeeAll(user: AuthenticatedUser): boolean {
    return user.permissions.has(PERMISSIONS.COURSES_UPDATE);
  }

  /**
   * Validates and stores an uploaded file. Returns the asset; videos start transcoding.
   * @param accept kinds allowed at this endpoint (checked against sniffed bytes).
   */
  async ingest(
    user: AuthenticatedUser,
    file: UploadedTmpFile,
    accept: SniffedKind[],
    keyPrefix = 'media',
  ): Promise<MediaAsset> {
    const sniffed = await sniffFile(file.path);
    if (!sniffed || !accept.includes(sniffed.kind)) {
      const allowed = accept
        .map((k) => ({ DOCUMENT: 'PDF', IMAGE: 'PNG/JPEG/WebP', VIDEO: 'MP4/MOV/WebM' })[k])
        .join(', ');
      throw new UnsupportedMediaTypeException(`Unsupported file type. Allowed: ${allowed}`);
    }
    const id = randomUUID();
    const now = new Date();
    const dir = `${keyPrefix}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}`;
    const storageKey = `${dir}/original.${sniffed.ext}`;
    const sha256 = await sha256File(file.path);
    await this.storage.putFile(storageKey, file.path, sniffed.mime);
    const isVideo = sniffed.kind === 'VIDEO';
    const asset = await this.prisma.$transaction(async (tx) => {
      const created = await tx.mediaAsset.create({
        data: {
          id,
          kind: sniffed.kind as MediaKind,
          status: isVideo ? 'UPLOADED' : 'READY',
          originalName: cleanFileName(file.originalname, sniffed.ext),
          mimeType: sniffed.mime,
          sizeBytes: BigInt(file.size),
          sha256,
          storageKey,
          uploadedById: user.id,
        },
      });
      await this.audit.log(
        {
          action: 'media.uploaded',
          entityType: 'media',
          entityId: id,
          after: { kind: created.kind, name: created.originalName, size: file.size },
        },
        tx,
      );
      return created;
    });
    if (isVideo) await this.enqueue(id);
    return asset;
  }

  /** Called after a video finishes transcoding (e.g. to publish a class recording). */
  onVideoReady(fn: (mediaId: string) => Promise<void>): void {
    this.readyListeners.push(fn);
  }

  /**
   * Registers a video that is already in storage (a LiveKit recording) and starts transcoding.
   * The checksum is filled in by the transcoder, which downloads the file anyway.
   */
  async registerStoredVideo(opts: {
    storageKey: string;
    name: string;
    sizeBytes: number;
    uploadedById: string;
  }): Promise<MediaAsset> {
    const asset = await this.prisma.mediaAsset.create({
      data: {
        kind: 'VIDEO',
        status: 'UPLOADED',
        originalName: opts.name.slice(0, 200),
        mimeType: 'video/mp4',
        sizeBytes: BigInt(opts.sizeBytes),
        sha256: PENDING_SHA256,
        storageKey: opts.storageKey,
        uploadedById: opts.uploadedById,
      },
    });
    await this.enqueue(asset.id);
    return asset;
  }

  private async enqueue(mediaId: string): Promise<void> {
    if (this.inline) {
      await this.transcode(mediaId).catch(() => undefined);
      return;
    }
    await this.queue.add('transcode', { mediaId }, { jobId: `transcode-${mediaId}-${Date.now()}` });
  }

  /** Worker body: source → ffprobe → HLS renditions → storage. */
  async transcode(mediaId: string): Promise<void> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: mediaId } });
    if (!asset || asset.deletedAt || asset.kind !== 'VIDEO' || asset.status === 'READY') return;
    await this.prisma.mediaAsset.update({
      where: { id: mediaId },
      data: { status: 'PROCESSING', error: null, attempts: { increment: 1 } },
    });
    const work = join(this.tmpRoot, 'transcode', mediaId);
    await rm(work, { recursive: true, force: true });
    await mkdir(work, { recursive: true });
    try {
      const src = join(work, 'source');
      await this.storage.download(asset.storageKey, src);
      if (asset.sha256 === PENDING_SHA256)
        await this.prisma.mediaAsset.update({
          where: { id: mediaId },
          data: { sha256: await sha256File(src) },
        });
      const info = await probe(this.config.get('FFPROBE_PATH'), src);
      const out = join(work, 'hls');
      await transcodeToHls(this.config.get('FFMPEG_PATH'), src, out, info);
      const prefix = asset.storageKey.replace(/\/original\.[a-z0-9]+$/, '/hls');
      await this.storage.deletePrefix(prefix);
      // Master playlist last: once it exists, every rendition it lists is already in place.
      const files = (await walk(out)).sort((a, b) =>
        a.endsWith('master.m3u8') ? 1 : b.endsWith('master.m3u8') ? -1 : a.localeCompare(b),
      );
      for (const f of files) {
        const rel = relative(out, f).split('\\').join('/');
        await this.storage.putFile(`${prefix}/${rel}`, f, hlsContentType(rel));
      }
      await this.prisma.mediaAsset.update({
        where: { id: mediaId },
        data: {
          status: 'READY',
          hlsPrefix: prefix,
          durationSec: info.durationSec,
          width: info.width,
          height: info.height,
        },
      });
      this.logger.log({ mediaId, durationSec: info.durationSec }, 'Video ready');
      for (const fn of this.readyListeners)
        await fn(mediaId).catch((err) =>
          this.logger.error({ err, mediaId }, 'Video-ready listener failed'),
        );
    } catch (err) {
      await this.prisma.mediaAsset.update({
        where: { id: mediaId },
        data: { status: 'FAILED', error: (err as Error).message.slice(0, 500) },
      });
      throw err;
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }

  async find(id: string): Promise<MediaAsset> {
    const m = await this.prisma.mediaAsset.findFirst({ where: { id, deletedAt: null } });
    if (!m) throw new NotFoundException('File not found');
    return m;
  }

  /** The asset, if the user uploaded it or manages the library; else 404. */
  async findOwned(user: AuthenticatedUser, id: string): Promise<MediaAsset> {
    const m = await this.find(id);
    if (m.uploadedById !== user.id && !this.canSeeAll(user))
      throw new NotFoundException('File not found');
    return m;
  }

  async list(user: AuthenticatedUser, kind?: MediaKind) {
    const rows = await this.prisma.mediaAsset.findMany({
      where: {
        deletedAt: null,
        kind,
        ...(this.canSeeAll(user) ? {} : { uploadedById: user.id }),
        // Student assignment uploads never appear in the course media library.
        storageKey: { startsWith: 'media/' },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map(mediaDto);
  }

  async retry(user: AuthenticatedUser, id: string) {
    const m = await this.findOwned(user, id);
    if (m.kind !== 'VIDEO' || m.status !== 'FAILED')
      throw new ConflictException('Only failed videos can be retried');
    await this.prisma.mediaAsset.update({ where: { id }, data: { status: 'UPLOADED' } });
    await this.enqueue(id);
    return mediaDto(await this.find(id));
  }

  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const m = await this.findOwned(user, id);
    const [lessons, attachments, recordings] = await Promise.all([
      this.prisma.lesson.count({ where: { mediaId: id } }),
      this.prisma.submissionAttachment.count({ where: { mediaId: id } }),
      this.prisma.classRecording.count({ where: { mediaAssetId: id, deletedAt: null } }),
    ]);
    if (lessons || attachments || recordings)
      throw new ConflictException('This file is used by a lesson, submission or class recording');
    await this.prisma.$transaction(async (tx) => {
      await tx.mediaAsset.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.log(
        { action: 'media.deleted', entityType: 'media', entityId: id, before: mediaDto(m) },
        tx,
      );
    });
    await this.storage.delete(m.storageKey);
    if (m.hlsPrefix) await this.storage.deletePrefix(m.hlsPrefix);
  }

  /** Signed download/view URL for a document or image (caller has already checked access). */
  async fileUrl(m: MediaAsset, disposition: 'inline' | 'attachment' = 'inline') {
    if (m.kind === 'VIDEO') throw new ConflictException('Videos are streamed, not downloaded');
    const expiresInSec = 10 * 60;
    return {
      url: await this.storage.signedUrl(m.storageKey, {
        expiresInSec,
        downloadName: m.originalName,
        contentType: m.mimeType,
        disposition,
      }),
      expiresAt: new Date(Date.now() + expiresInSec * 1000).toISOString(),
    };
  }

  /** HLS URL carrying a short-lived token in the path, so relative segment URIs inherit it. */
  playback(userId: string, m: MediaAsset) {
    if (m.kind !== 'VIDEO') throw new ConflictException('Not a video');
    if (m.status !== 'READY' || !m.hlsPrefix)
      throw new ConflictException('This video is still being processed');
    const ttl = Math.min(6 * 3600, (m.durationSec ?? 0) * 2 + 2 * 3600);
    const token = this.signer.sign('hls', { m: m.id, u: userId }, ttl);
    const base = this.config.get('API_PUBLIC_URL').replace(/\/$/, '');
    return {
      url: `${base}/api/v1/media/hls/${token}/master.m3u8`,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }

  /** Resolves a token + relative path to a storage object, or 404. */
  async hlsObject(token: string, path: string) {
    const payload = this.signer.verify<{ m: string; u: string }>('hls', token);
    if (!payload || !HLS_PATH.test(path)) throw new NotFoundException();
    const m = await this.prisma.mediaAsset.findFirst({
      where: { id: payload.m, deletedAt: null, status: 'READY' },
      select: { hlsPrefix: true },
    });
    if (!m?.hlsPrefix) throw new NotFoundException();
    return { key: `${m.hlsPrefix}/${path}`, contentType: hlsContentType(path) };
  }

  /** Deletes student submission uploads that were never attached to a submission (after 24 h). */
  async cleanupOrphans(now = new Date()): Promise<number> {
    const stale = await this.prisma.mediaAsset.findMany({
      where: {
        deletedAt: null,
        storageKey: { startsWith: 'submissions/' },
        attachments: { none: {} },
        createdAt: { lt: new Date(now.getTime() - 24 * 3600_000) },
      },
      take: 500,
    });
    for (const m of stale) {
      await this.prisma.mediaAsset.update({ where: { id: m.id }, data: { deletedAt: now } });
      await this.storage.delete(m.storageKey);
    }
    return stale.length;
  }

  assertUploader(user: AuthenticatedUser): void {
    if (!this.canUpload(user)) throw new ForbiddenException('You cannot upload course media');
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
    await this.connection.quit().catch(() => undefined);
  }
}
