import {
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, type RecordingStatus } from '@prisma/client';
import { Job, Queue, UnrecoverableError, Worker } from 'bullmq';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { PERMISSIONS } from '@cip/shared-types';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser, CurrentUser } from '../common/auth/decorators';
import { ScopeService } from '../common/auth/scope.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { MediaService } from '../media/media.service';
import { StorageService } from '../media/storage';
import { Inbox } from '../notifications/inbox';
import { QUEUE_CONNECTION } from '../notifications/notifications.module';
import { liveRole, LiveKitService, roomName } from './livekit';

/** How long the finaliser keeps checking LiveKit for a recording to finish uploading. */
const FINALIZE_ATTEMPTS = 40;
const FINALIZE_DELAY_MS = 60_000;

const sessionSelect = {
  id: true,
  title: true,
  startsAt: true,
  endsAt: true,
  teacherId: true,
  batchId: true,
  liveStartedAt: true,
  liveEndedAt: true,
  batch: { select: { id: true, code: true, name: true } },
  subject: { select: { name: true } },
  teacher: {
    select: {
      userId: true,
      user: { select: { profile: { select: { firstName: true, lastName: true } } } },
    },
  },
} satisfies Prisma.ClassSessionSelect;

const recordingInclude = {
  classSession: { select: sessionSelect },
  mediaAsset: { select: { status: true, durationSec: true } },
} satisfies Prisma.ClassRecordingInclude;

type RecordingRow = Prisma.ClassRecordingGetPayload<{ include: typeof recordingInclude }>;

/** A recording whose video failed to transcode is reported as failed. */
function effectiveStatus(r: RecordingRow): RecordingStatus {
  if (r.status === 'PROCESSING' && r.mediaAsset?.status === 'FAILED') return 'FAILED';
  return r.status;
}

function dto(r: RecordingRow) {
  const s = r.classSession;
  const p = s.teacher.user.profile;
  return {
    id: r.id,
    status: effectiveStatus(r),
    title: s.title ?? s.subject?.name ?? 'Class',
    subject: s.subject?.name ?? null,
    batch: s.batch,
    teacher: p ? `${p.firstName} ${p.lastName}`.trim() : null,
    classSessionId: s.id,
    classStartsAt: s.startsAt,
    startedAt: r.startedAt,
    endedAt: r.endedAt,
    durationSec: r.mediaAsset?.durationSec ?? r.durationSec,
    error: r.error,
  };
}

/**
 * Live-class recordings: LiveKit Egress records the room into storage, then the finished MP4 goes
 * through the normal video pipeline (HLS) and is published to the batch's students.
 */
@Injectable()
export class RecordingsService implements OnModuleDestroy {
  private readonly logger = new Logger('Recordings');
  private readonly queue: Queue;
  private readonly connection: Redis;
  private worker?: Worker;

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ScopeService,
    private readonly livekit: LiveKitService,
    private readonly media: MediaService,
    private readonly storage: StorageService,
    private readonly inbox: Inbox,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    @Inject(QUEUE_CONNECTION) connection: Redis,
  ) {
    this.connection = connection.duplicate();
    const prefix = `${config.get('REDIS_KEY_PREFIX')}bull`;
    this.queue = new Queue('recordings', {
      connection: this.connection,
      prefix,
      defaultJobOptions: {
        attempts: FINALIZE_ATTEMPTS,
        backoff: { type: 'fixed', delay: FINALIZE_DELAY_MS },
        removeOnComplete: { age: 7 * 24 * 3600 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    });
    if (config.get('RUN_WORKERS') && !this.inline) {
      this.worker = new Worker(
        'recordings',
        async (job: Job<{ recordingId: string }>) => {
          const done = await this.finalize(job.data.recordingId);
          // Still uploading: throw so BullMQ retries after the backoff.
          if (!done) throw new Error('Recording is still being uploaded');
        },
        { connection: this.connection.duplicate(), prefix, concurrency: 2 },
      );
      this.worker.on('failed', async (job, err) => {
        if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
        this.logger.error({ err, recordingId: job.data.recordingId }, 'Recording finalise gave up');
        await this.prisma.classRecording
          .updateMany({
            where: { id: job.data.recordingId, status: 'RECORDING' },
            data: { status: 'FAILED', error: 'LiveKit did not finish the recording in time' },
          })
          .catch(() => undefined);
      });
    }
    media.onVideoReady((mediaId) => this.markReady(mediaId));
  }

  private get inline(): boolean {
    return this.config.get('NODE_ENV') === 'test';
  }

  get enabled(): boolean {
    return this.livekit.recordingEnabled;
  }

  /** Is a recording of this session running right now? */
  async active(sessionId: string): Promise<boolean> {
    return Boolean(
      await this.prisma.classRecording.findFirst({
        where: { classSessionId: sessionId, status: 'RECORDING', deletedAt: null },
        select: { id: true },
      }),
    );
  }

  /**
   * Starts recording a live session unless one is already running. Safe to call repeatedly
   * (host reconnects, webhook + client both asking): an advisory lock serialises callers.
   * Returns the recording id, or null when recording is off or the class isn't live.
   */
  async ensureRecording(sessionId: string): Promise<string | null> {
    if (!this.enabled) return null;
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recording:${sessionId}`}))`;
        const s = await tx.classSession.findUnique({
          where: { id: sessionId },
          select: { liveStartedAt: true, liveEndedAt: true, mode: true },
        });
        if (!s || s.mode === 'OFFLINE' || !s.liveStartedAt || s.liveEndedAt) return null;
        const running = await tx.classRecording.findFirst({
          where: { classSessionId: sessionId, status: 'RECORDING', deletedAt: null },
          select: { id: true },
        });
        if (running) return running.id;
        const id = randomUUID();
        const now = new Date();
        // Same layout as uploads (".../<id>/original.mp4"), so HLS lands in ".../<id>/hls".
        const storageKey = `recordings/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}/original.mp4`;
        const egressId = await this.livekit.startRecording(roomName(sessionId), storageKey);
        await tx.classRecording.create({
          data: { id, classSessionId: sessionId, egressId, storageKey, startedAt: now },
        });
        this.logger.log({ sessionId, egressId }, 'Recording started');
        return id;
      },
      { timeout: 20_000 },
    );
  }

  /** Stops running recordings of a session (class ended) and queues finalisation. */
  async stopForSession(sessionId: string): Promise<void> {
    const running = await this.prisma.classRecording.findMany({
      where: { classSessionId: sessionId, status: 'RECORDING', deletedAt: null },
    });
    for (const r of running) {
      await this.livekit
        .stopRecording(r.egressId)
        // Already stopped (e.g. the room closed first) is fine.
        .catch((err) => this.logger.warn({ err, egressId: r.egressId }, 'Stop recording failed'));
      await this.prisma.classRecording.update({
        where: { id: r.id },
        data: { endedAt: r.endedAt ?? new Date() },
      });
      await this.scheduleFinalize(r.id, 15_000);
    }
  }

  /** LiveKit webhook: an egress finished (complete, failed or aborted). */
  async onEgressEnded(egressId: string): Promise<void> {
    const r = await this.prisma.classRecording.findUnique({ where: { egressId } });
    if (r && r.status === 'RECORDING') await this.scheduleFinalize(r.id, 0);
  }

  private async scheduleFinalize(recordingId: string, delay: number): Promise<void> {
    if (this.inline) {
      await this.finalize(recordingId);
      return;
    }
    await this.queue.add(
      'finalize',
      { recordingId },
      // One pending finaliser per recording; a later trigger doesn't stack another.
      { jobId: `finalize-${recordingId}`, delay },
    );
  }

  /**
   * Moves a finished recording into the video pipeline. Returns false while LiveKit is still
   * recording or uploading (the caller retries later).
   */
  async finalize(recordingId: string): Promise<boolean> {
    const r = await this.prisma.classRecording.findUnique({
      where: { id: recordingId },
      include: { classSession: { select: sessionSelect } },
    });
    if (!r || r.status !== 'RECORDING' || r.deletedAt) return true;
    const info = await this.livekit.recordingInfo(r.egressId);
    if (info.state === 'active') return false;
    if (info.state === 'failed') {
      await this.prisma.classRecording.update({
        where: { id: r.id },
        data: {
          status: 'FAILED',
          error: info.error.slice(0, 500),
          endedAt: r.endedAt ?? new Date(),
        },
      });
      this.logger.warn({ recordingId, error: info.error }, 'Recording failed');
      return true;
    }
    const s = r.classSession;
    const day = s.startsAt.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    try {
      const asset = await this.media.registerStoredVideo({
        storageKey: r.storageKey,
        name: `${s.title ?? s.subject?.name ?? 'Class'} - ${s.batch.name} - ${day}.mp4`,
        sizeBytes: info.sizeBytes ?? 0,
        uploadedById: s.teacher.userId,
      });
      await this.prisma.classRecording.update({
        where: { id: r.id },
        data: {
          status: 'PROCESSING',
          mediaAssetId: asset.id,
          durationSec: info.durationSec ?? null,
          endedAt: r.endedAt ?? new Date(),
        },
      });
      // Tests transcode inline, so the asset may already be ready.
      const fresh = await this.prisma.mediaAsset.findUnique({
        where: { id: asset.id },
        select: { status: true },
      });
      if (fresh?.status === 'READY') await this.markReady(asset.id);
    } catch (err) {
      await this.prisma.classRecording.update({
        where: { id: r.id },
        data: { status: 'FAILED', error: (err as Error).message.slice(0, 500) },
      });
      if (!this.inline) throw new UnrecoverableError((err as Error).message);
    }
    return true;
  }

  /** Video pipeline finished: publish to the batch and tell its students. */
  private async markReady(mediaId: string): Promise<void> {
    const r = await this.prisma.classRecording.findUnique({
      where: { mediaAssetId: mediaId },
      include: { classSession: { select: sessionSelect } },
    });
    if (!r || r.status === 'READY' || r.deletedAt) return;
    const updated = await this.prisma.classRecording.updateMany({
      where: { id: r.id, status: { not: 'READY' } },
      data: { status: 'READY', error: null },
    });
    if (!updated.count) return;
    const s = r.classSession;
    await this.inbox.notify(await this.inbox.batchStudentUserIds(s.batchId), {
      title: 'Class recording available',
      body: `${s.title ?? s.subject?.name ?? 'Your class'} (${s.batch.name}) is ready to watch.`,
      link: `/recordings/${r.id}`,
    });
    this.logger.log({ recordingId: r.id }, 'Recording published');
  }

  /** Safety net for missed events: recordings of classes that ended a while ago. */
  async sweep(now = new Date()): Promise<number> {
    const stale = await this.prisma.classRecording.findMany({
      where: {
        status: 'RECORDING',
        deletedAt: null,
        OR: [
          { classSession: { liveEndedAt: { lt: new Date(now.getTime() - 5 * 60_000) } } },
          // Room never formally ended: give up recording 3 hours past the scheduled end.
          { classSession: { endsAt: { lt: new Date(now.getTime() - 3 * 3600_000) } } },
        ],
      },
      select: { id: true, classSessionId: true },
      take: 100,
    });
    for (const r of stale) await this.stopForSession(r.classSessionId);
    return stale.length;
  }

  // ---- Access ----

  /** Batches whose recordings the user may watch; null = all (staff who run live classes). */
  private async visibleBatchIds(user: AuthenticatedUser): Promise<string[] | null> {
    if (user.permissions.has(PERMISSIONS.LIVE_CLASSES_START)) return null;
    const ids = new Set<string>();
    const teacherId = await this.scope.teacherId(user);
    if (teacherId) {
      const [assigned, taught] = await Promise.all([
        this.prisma.batchTeacher.findMany({ where: { teacherId }, select: { batchId: true } }),
        this.prisma.classSession.findMany({
          where: { teacherId, recordings: { some: {} } },
          select: { batchId: true },
          distinct: ['batchId'],
        }),
      ]);
      for (const b of [...assigned, ...taught]) ids.add(b.batchId);
    }
    const studentId = await this.scope.studentId(user);
    if (studentId) {
      const member = await this.prisma.batchStudent.findMany({
        where: { studentId, leftAt: null },
        select: { batchId: true },
      });
      for (const b of member) ids.add(b.batchId);
    }
    return [...ids];
  }

  async list(user: AuthenticatedUser, batchId?: string) {
    const batches = await this.visibleBatchIds(user);
    const isStudent = user.type === 'STUDENT';
    const rows = await this.prisma.classRecording.findMany({
      where: {
        deletedAt: null,
        // Students only see finished recordings; hosts also see ones in progress or failed.
        ...(isStudent ? { status: 'READY' } : {}),
        classSession: {
          ...(batches ? { batchId: { in: batches } } : {}),
          ...(batchId ? { batchId } : {}),
        },
      },
      include: recordingInclude,
      orderBy: { startedAt: 'desc' },
      take: 200,
    });
    return rows.map(dto);
  }

  private async load(user: AuthenticatedUser, id: string) {
    const r = await this.prisma.classRecording.findFirst({
      where: { id, deletedAt: null },
      include: recordingInclude,
    });
    if (!r) throw new NotFoundException('Recording not found');
    const role = await liveRole(this.prisma, this.scope, user, r.classSession).catch(() => null);
    if (!role || (role === 'student' && r.status !== 'READY'))
      throw new NotFoundException('Recording not found');
    return { r, role };
  }

  async get(user: AuthenticatedUser, id: string) {
    const { r, role } = await this.load(user, id);
    return { ...dto(r), canManage: role === 'host' };
  }

  async playback(user: AuthenticatedUser, id: string) {
    const { r } = await this.load(user, id);
    if (effectiveStatus(r) !== 'READY' || !r.mediaAssetId)
      throw new ConflictException('This recording is not ready yet');
    return this.media.playback(user.id, await this.media.find(r.mediaAssetId));
  }

  /** Hosts can take a recording down (e.g. a false start). The video is deleted too. */
  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const { r, role } = await this.load(user, id);
    if (role !== 'host') throw new NotFoundException('Recording not found');
    if (r.status === 'RECORDING') throw new ConflictException('Stop the class before deleting');
    const now = new Date();
    const media = r.mediaAssetId ? await this.media.find(r.mediaAssetId).catch(() => null) : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.classRecording.update({ where: { id }, data: { deletedAt: now } });
      if (media) await tx.mediaAsset.update({ where: { id: media.id }, data: { deletedAt: now } });
      await this.audit.log(
        {
          action: 'recording.deleted',
          entityType: 'class_recording',
          entityId: id,
          before: { classSessionId: r.classSessionId, egressId: r.egressId },
        },
        tx,
      );
    });
    await this.storage.delete(r.storageKey);
    if (media?.hlsPrefix) await this.storage.deletePrefix(media.hlsPrefix);
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
    await this.connection.quit().catch(() => undefined);
  }
}

@ApiTags('live classes')
@ApiBearerAuth()
@Controller({ path: 'recordings', version: '1' })
export class RecordingsController {
  constructor(private readonly recordings: RecordingsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('batchId', new ParseUUIDPipe({ optional: true })) batchId?: string,
  ) {
    return this.recordings.list(user, batchId);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.recordings.get(user, id);
  }

  @Get(':id/playback')
  playback(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.recordings.playback(user, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.recordings.remove(user, id);
  }
}
