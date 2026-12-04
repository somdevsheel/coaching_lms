import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { AppConfig } from '../config/app-config.service';
import { ExamsService } from '../learning/exams';
import { FeesService } from '../fees/fees.service';
import { MediaService } from '../media/media.service';
import { RecordingsService } from '../live/recordings';
import { QUEUE_CONNECTION } from '../notifications/notifications.module';

/** Recurring maintenance jobs. BullMQ job schedulers are idempotent across restarts and replicas. */
const SCHEDULES = [
  // Online exam attempts whose deadline passed while the student was away.
  { name: 'exams.finalize-expired', repeat: { every: 60_000 } },
  // Student uploads that were never attached to a submission.
  { name: 'media.cleanup-orphans', repeat: { pattern: '0 15 * * * *' } },
  // Live-class recordings whose end event was missed.
  { name: 'recordings.sweep', repeat: { every: 5 * 60_000 } },
  // Fee reminders at 09:00 institute time.
  { name: 'fees.reminders', repeat: { pattern: '0 0 9 * * *', tz: 'Asia/Kolkata' } },
] as const;

@Injectable()
export class MaintenanceScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Maintenance');
  private queue?: Queue;
  private worker?: Worker;
  private connection?: Redis;

  constructor(
    private readonly config: AppConfig,
    private readonly exams: ExamsService,
    private readonly fees: FeesService,
    private readonly media: MediaService,
    private readonly recordings: RecordingsService,
    @Inject(QUEUE_CONNECTION) private readonly baseConnection: Redis,
  ) {}

  /** Runs one job body; exposed so tests and operators can trigger a sweep directly. */
  async run(name: string): Promise<number> {
    switch (name) {
      case 'exams.finalize-expired':
        return this.exams.finalizeExpired();
      case 'media.cleanup-orphans':
        return this.media.cleanupOrphans();
      case 'recordings.sweep':
        return this.recordings.sweep();
      case 'fees.reminders':
        return this.fees.sendReminders();
      default:
        throw new Error(`Unknown maintenance job ${name}`);
    }
  }

  async onModuleInit(): Promise<void> {
    if (!this.config.get('RUN_WORKERS') || this.config.get('NODE_ENV') === 'test') return;
    this.connection = this.baseConnection.duplicate();
    const prefix = `${this.config.get('REDIS_KEY_PREFIX')}bull`;
    this.queue = new Queue('maintenance', {
      connection: this.connection,
      prefix,
      defaultJobOptions: { removeOnComplete: { count: 100 }, removeOnFail: { count: 500 } },
    });
    for (const s of SCHEDULES)
      await this.queue.upsertJobScheduler(s.name, s.repeat, { name: s.name });
    this.worker = new Worker(
      'maintenance',
      async (job: Job) => {
        const n = await this.run(job.name);
        if (n) this.logger.log({ job: job.name, processed: n }, 'Maintenance job done');
        return n;
      },
      { connection: this.connection.duplicate(), prefix, concurrency: 1 },
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error({ err, job: job?.name }, 'Maintenance job failed'),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await this.connection?.quit().catch(() => undefined);
  }
}
