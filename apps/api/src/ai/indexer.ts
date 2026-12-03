import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PrismaService } from '../common/prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { StorageService } from '../media/storage';
import { run } from '../media/transcoder';
import { QUEUE_CONNECTION } from '../notifications/notifications.module';
import { chunkText } from './text';

const MAX_PDF_TEXT = 2_000_000;

/**
 * Keeps `ai_chunks` in step with lesson content: lesson text plus the text layer of attached PDFs.
 * Video lessons contribute their written notes only (no speech transcription).
 */
@Injectable()
export class AiIndexer implements OnModuleDestroy {
  private readonly logger = new Logger('AiIndexer');
  private readonly queue: Queue;
  private readonly connection: Redis;
  private worker?: Worker;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly config: AppConfig,
    @Inject(QUEUE_CONNECTION) connection: Redis,
  ) {
    this.connection = connection.duplicate();
    const prefix = `${config.get('REDIS_KEY_PREFIX')}bull`;
    this.queue = new Queue('ai-index', {
      connection: this.connection,
      prefix,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: { age: 24 * 3600 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    });
    if (config.get('RUN_WORKERS') && !this.inline) {
      this.worker = new Worker(
        'ai-index',
        async (job: Job<{ lessonId: string }>) => this.indexLesson(job.data.lessonId),
        { connection: this.connection.duplicate(), prefix, concurrency: 2 },
      );
      this.worker.on('failed', (job, err) =>
        this.logger.error({ err, lessonId: job?.data.lessonId }, 'Indexing failed'),
      );
    }
  }

  private get inline(): boolean {
    return this.config.get('NODE_ENV') === 'test';
  }

  /** Queues a (re)index; tests index synchronously. Indexing never blocks saving a lesson. */
  async schedule(lessonId: string): Promise<void> {
    if (this.inline) {
      await this.indexLesson(lessonId).catch((err) =>
        this.logger.warn({ err, lessonId }, 'Indexing failed'),
      );
      return;
    }
    // Same jobId while waiting: rapid successive edits collapse into one run.
    await this.queue
      .add('index', { lessonId }, { jobId: `lesson-${lessonId}`, delay: 2_000 })
      .catch((err) => this.logger.warn({ err, lessonId }, 'Could not queue indexing'));
  }

  async scheduleCourse(courseId: string): Promise<number> {
    const lessons = await this.prisma.lesson.findMany({
      where: { module: { courseId } },
      select: { id: true },
    });
    for (const l of lessons) await this.schedule(l.id);
    return lessons.length;
  }

  /** Replaces the chunks of one lesson. Returns the number of chunks written. */
  async indexLesson(lessonId: string): Promise<number> {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { select: { courseId: true } }, media: true },
    });
    if (!lesson) return 0;

    const sources: { title: string; text: string }[] = [];
    if (lesson.body?.trim()) sources.push({ title: lesson.title, text: lesson.body });
    const m = lesson.media;
    if (m && !m.deletedAt && m.mimeType === 'application/pdf') {
      const text = await this.pdfText(m.storageKey);
      if (text.trim()) sources.push({ title: `${lesson.title} — ${m.originalName}`, text });
    }

    const rows = sources.flatMap((s) =>
      chunkText(s.text).map((text) => ({ title: s.title.slice(0, 200), text })),
    );
    await this.prisma.$transaction([
      this.prisma.aiChunk.deleteMany({ where: { lessonId } }),
      this.prisma.aiChunk.createMany({
        data: rows.map((r, ord) => ({
          lessonId,
          courseId: lesson.module.courseId,
          ord,
          sourceTitle: r.title,
          text: r.text,
        })),
      }),
    ]);
    return rows.length;
  }

  private async pdfText(storageKey: string): Promise<string> {
    const dir = join(resolve(this.config.get('UPLOAD_TMP_DIR')), 'pdftext', randomUUID());
    const file = join(dir, 'in.pdf');
    try {
      await this.storage.download(storageKey, file);
      // Text layer only; scanned PDFs without one yield nothing (no OCR).
      const out = await run(
        this.config.get('PDFTOTEXT_PATH'),
        ['-q', '-enc', 'UTF-8', '-nopgbrk', file, '-'],
        60_000,
      );
      return out.slice(0, MAX_PDF_TEXT);
    } catch (err) {
      this.logger.warn({ err, storageKey }, 'PDF text extraction failed');
      return '';
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
    await this.connection.quit().catch(() => undefined);
  }
}
