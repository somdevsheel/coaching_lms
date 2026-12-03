import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import nodemailer, { Transporter } from 'nodemailer';
import { AppConfig } from '../config/app-config.service';
import { PrismaService } from '../common/prisma/prisma.service';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SmsMessage {
  to: string;
  body: string;
}

export interface PushMessage {
  /** Expo push tokens. */
  to: string[];
  title: string;
  body: string;
  data?: Record<string, string>;
}

export const QUEUE_CONNECTION = Symbol('QUEUE_CONNECTION');

/**
 * In-memory outbox used ONLY by the `memory` drivers (automated tests). Never enabled in
 * staging/production — env validation enforces MAIL_DRIVER=smtp there.
 */
@Injectable()
export class Outbox {
  readonly mail: MailMessage[] = [];
  readonly sms: SmsMessage[] = [];
  readonly push: PushMessage[] = [];
  clear(): void {
    this.mail.length = 0;
    this.sms.length = 0;
    this.push.length = 0;
  }
}

/** Direct delivery. Called by the queue worker (or inline when workers are disabled). */
@Injectable()
export class MailTransport {
  private readonly logger = new Logger('Mail');
  private transporter?: Transporter;

  constructor(
    private readonly config: AppConfig,
    private readonly outbox: Outbox,
  ) {
    if (config.get('MAIL_DRIVER') === 'smtp') {
      this.transporter = nodemailer.createTransport({
        host: config.get('SMTP_HOST'),
        port: config.get('SMTP_PORT') ?? 587,
        secure: config.get('SMTP_SECURE') ?? false,
        auth: config.get('SMTP_USER')
          ? { user: config.get('SMTP_USER'), pass: config.get('SMTP_PASSWORD') }
          : undefined,
      });
    }
  }

  async deliver(msg: MailMessage): Promise<void> {
    switch (this.config.get('MAIL_DRIVER')) {
      case 'smtp':
        await this.transporter!.sendMail({ from: this.config.get('MAIL_FROM'), ...msg });
        return;
      case 'memory':
        this.outbox.mail.push(msg);
        return;
      case 'log':
        // Development only (blocked in staging/production by env validation).
        this.logger.warn(`[DEV MAIL] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
        return;
    }
  }
}

/**
 * SMS delivery. No production SMS provider is integrated yet (needs a DLT-registered Indian
 * provider account such as MSG91). In staging/production, phone OTP endpoints therefore
 * respond 503 instead of pretending to send.
 */
@Injectable()
export class SmsTransport {
  private readonly logger = new Logger('Sms');
  constructor(
    private readonly config: AppConfig,
    private readonly outbox: Outbox,
  ) {}

  get available(): boolean {
    return !this.config.isProduction;
  }

  async deliver(msg: SmsMessage): Promise<void> {
    if (!this.available) throw new ServiceUnavailableException('SMS delivery is not configured');
    if (this.config.get('SMS_DRIVER') === 'memory') {
      this.outbox.sms.push(msg);
      return;
    }
    this.logger.warn(`[DEV SMS] to=${msg.to}: ${msg.body}`);
  }
}

interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

/**
 * Expo Push API (https://docs.expo.dev/push-notifications/sending-notifications/). Tokens Expo
 * reports as DeviceNotRegistered are deleted. With PUSH_ENABLED=false messages go to the outbox.
 */
@Injectable()
export class PushTransport {
  private readonly logger = new Logger('Push');
  constructor(
    private readonly config: AppConfig,
    private readonly outbox: Outbox,
    private readonly prisma: PrismaService,
  ) {}

  async deliver(msg: PushMessage): Promise<void> {
    if (!this.config.get('PUSH_ENABLED')) {
      this.outbox.push.push(msg);
      return;
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const accessToken = this.config.get('EXPO_ACCESS_TOKEN');
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    for (let i = 0; i < msg.to.length; i += 100) {
      const batch = msg.to.slice(i, i + 100);
      const res = await fetch(this.config.get('EXPO_PUSH_URL'), {
        method: 'POST',
        headers,
        body: JSON.stringify(
          batch.map((to) => ({
            to,
            title: msg.title,
            body: msg.body,
            data: msg.data,
            sound: 'default',
          })),
        ),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`Expo push failed: HTTP ${res.status}`);
      const { data } = (await res.json()) as { data?: ExpoTicket[] };
      const dead = batch.filter((_, j) => data?.[j]?.details?.error === 'DeviceNotRegistered');
      if (dead.length) {
        await this.prisma.pushToken.deleteMany({ where: { token: { in: dead } } });
        this.logger.log({ count: dead.length }, 'Removed unregistered push tokens');
      }
    }
  }
}

/** Public API: enqueue messages with retries/backoff; processed by the BullMQ worker. */
@Injectable()
export class Messenger implements OnModuleDestroy {
  private readonly logger = new Logger('Messenger');
  private readonly queue: Queue;
  private worker?: Worker;

  constructor(
    private readonly config: AppConfig,
    private readonly mail: MailTransport,
    private readonly sms: SmsTransport,
    private readonly push: PushTransport,
    @Inject(QUEUE_CONNECTION) private readonly connection: Redis,
  ) {
    const prefix = `${config.get('REDIS_KEY_PREFIX')}bull`;
    this.queue = new Queue('messages', {
      connection,
      prefix,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { age: 24 * 3600, count: 1000 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    });
    if (config.get('RUN_WORKERS')) {
      this.worker = new Worker(
        'messages',
        async (job: Job) => {
          if (job.name === 'mail') await this.mail.deliver(job.data as MailMessage);
          else if (job.name === 'sms') await this.sms.deliver(job.data as SmsMessage);
          else if (job.name === 'push') await this.push.deliver(job.data as PushMessage);
        },
        { connection: connection.duplicate(), prefix, concurrency: 5 },
      );
      this.worker.on('failed', (job, err) =>
        this.logger.error(
          { err, jobId: job?.id, name: job?.name, attempts: job?.attemptsMade },
          'Message job failed',
        ),
      );
    }
  }

  /** Inline delivery is used in tests so assertions can read the outbox synchronously. */
  private get inline(): boolean {
    return this.config.get('NODE_ENV') === 'test';
  }

  async sendMail(msg: MailMessage): Promise<void> {
    if (this.inline) return this.mail.deliver(msg);
    await this.queue.add('mail', msg);
  }

  async sendSms(msg: SmsMessage): Promise<void> {
    if (!this.sms.available)
      throw new ServiceUnavailableException('SMS delivery is not configured');
    if (this.inline) return this.sms.deliver(msg);
    await this.queue.add('sms', msg);
  }

  async sendPush(msg: PushMessage): Promise<void> {
    if (!msg.to.length) return;
    if (this.inline) return this.push.deliver(msg);
    await this.queue.add('push', msg);
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
    await this.connection.quit().catch(() => undefined);
  }
}

@Global()
@Module({
  providers: [
    Outbox,
    MailTransport,
    SmsTransport,
    PushTransport,
    Messenger,
    {
      provide: QUEUE_CONNECTION,
      inject: [AppConfig],
      // BullMQ requires maxRetriesPerRequest=null and manages its own key prefix.
      useFactory: (config: AppConfig) =>
        new Redis(config.get('REDIS_URL'), { maxRetriesPerRequest: null }),
    },
  ],
  exports: [Messenger, Outbox, SmsTransport, QUEUE_CONNECTION],
})
export class NotificationsModule {}
