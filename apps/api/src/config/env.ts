import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    APP_PUBLIC_URL: z.url().default('http://localhost:3000'),
    API_PUBLIC_URL: z.url().default('http://localhost:4000'),
    WEB_ORIGINS: z.string().default('http://localhost:3000'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    TRUST_PROXY: bool.default(false),

    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),
    REDIS_KEY_PREFIX: z.string().default('cip:'),
    RUN_WORKERS: bool.default(true),

    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    COOKIE_SECRET: z.string().min(32),
    COOKIE_SECURE: bool.optional(),

    /** Encrypts small secrets at rest (TOTP seeds). Rotating it invalidates enrolled authenticators. */
    DATA_ENCRYPTION_KEY: z.string().min(32),
    /** Require MFA for admin roles. Defaults to on in staging/production. */
    MFA_ENFORCEMENT: bool.optional(),
    MFA_ISSUER: z.string().min(1).max(40).default('Coaching Institute'),

    LOGIN_MAX_FAILURES: z.coerce.number().int().min(3).default(5),
    LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).default(15),

    MAIL_DRIVER: z.enum(['smtp', 'log', 'memory']).default('log'),
    MAIL_FROM: z.string().default('Institute <no-reply@example.com>'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_SECURE: bool.optional(),

    SMS_DRIVER: z.enum(['log', 'memory']).default('log'),

    /** Online payments are off unless all three Razorpay values are set. */
    RAZORPAY_KEY_ID: z
      .string()
      .regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, 'Expected rzp_test_… or rzp_live_…')
      .optional(),
    RAZORPAY_KEY_SECRET: z.string().min(10).optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().min(10).optional(),
    RAZORPAY_API_URL: z.url().default('https://api.razorpay.com'),

    /** `local` stores files on this server's disk (single-node deployments); `s3` uses any S3-compatible store. */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('./var/storage'),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default('ap-south-1'),
    /** Custom endpoint for S3-compatible stores (MinIO, Cloudflare R2, DigitalOcean Spaces…). */
    S3_ENDPOINT: z.url().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: bool.default(false),
    /** Scratch space for uploads in flight and transcoding. */
    UPLOAD_TMP_DIR: z.string().default('./var/tmp'),
    UPLOAD_MAX_DOCUMENT_MB: z.coerce.number().int().min(1).max(100).default(20),
    UPLOAD_MAX_VIDEO_MB: z.coerce.number().int().min(10).max(10240).default(2048),
    FFMPEG_PATH: z.string().default('ffmpeg'),
    FFPROBE_PATH: z.string().default('ffprobe'),

    /** Live classes are off unless all three are set (LiveKit Cloud or self-hosted). */
    LIVEKIT_URL: z
      .string()
      .regex(/^wss?:\/\//, 'Expected wss://…')
      .optional(),
    LIVEKIT_API_KEY: z.string().min(3).optional(),
    LIVEKIT_API_SECRET: z.string().min(10).optional(),
    /**
     * Record online classes with LiveKit Egress and publish them to the batch. Needs
     * STORAGE_DRIVER=s3 with access keys: LiveKit's recorder uploads straight to the bucket.
     */
    LIVE_RECORDING_ENABLED: bool.default(true),
    /** Recording resolution. 1080p keeps shared slides legible; 720p halves size and cost. */
    LIVE_RECORDING_QUALITY: z.enum(['720p', '1080p']).default('1080p'),

    /** Expo push notifications for the mobile app. */
    PUSH_ENABLED: bool.default(true),
    EXPO_PUSH_URL: z.url().default('https://exp.host/--/api/v2/push/send'),
    /** Only needed if "enhanced push security" is enabled for the Expo project. */
    EXPO_ACCESS_TOKEN: z.string().optional(),

    /** AI assistant (Claude). Off unless an API key is set. */
    ANTHROPIC_API_KEY: z.string().min(10).optional(),
    /** Only for proxies/gateways; leave unset to use the Anthropic API directly. */
    ANTHROPIC_BASE_URL: z.url().optional(),
    AI_MODEL: z.string().min(3).default('claude-opus-5-5'),
    AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(512).max(64000).default(16000),
    /** Per user per day (IST), across tutor and teacher-assistant requests. */
    AI_DAILY_REQUESTS_PER_USER: z.coerce.number().int().min(0).default(40),
    /** Institute-wide estimated spend cap per calendar month; requests stop once reached. */
    AI_MONTHLY_BUDGET_USD: z.coerce.number().min(0).default(25),
    PDFTOTEXT_PATH: z.string().default('pdftotext'),

    /** Enables GET /api/v1/metrics (Prometheus) for scrapers presenting this bearer token. */
    METRICS_TOKEN: z.string().min(16).optional(),

    SWAGGER_ENABLED: bool.optional(),
    /** Only honoured when NODE_ENV=test. */
    THROTTLE_DISABLED: bool.default(false),
  })
  .superRefine((env, ctx) => {
    const prodLike = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
    if (prodLike && env.MAIL_DRIVER !== 'smtp') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_DRIVER'],
        message: 'MAIL_DRIVER must be smtp in staging/production',
      });
    }
    if (env.MAIL_DRIVER === 'smtp' && !env.SMTP_HOST) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_HOST'],
        message: 'SMTP_HOST is required when MAIL_DRIVER=smtp',
      });
    }
    if (env.STORAGE_DRIVER === 's3' && !env.S3_BUCKET) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_BUCKET'],
        message: 'S3_BUCKET is required when STORAGE_DRIVER=s3',
      });
    }
    if (Boolean(env.S3_ACCESS_KEY_ID) !== Boolean(env.S3_SECRET_ACCESS_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_ACCESS_KEY_ID'],
        message: 'Set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY together',
      });
    }
    const lk = [env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET];
    if (lk.some(Boolean) && !lk.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['LIVEKIT_URL'],
        message: 'Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET together',
      });
    }
    if (prodLike && env.LIVEKIT_URL?.startsWith('ws://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['LIVEKIT_URL'],
        message: 'Use wss:// in staging/production',
      });
    }
    const rzp = [env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET];
    if (rzp.some(Boolean) && !rzp.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['RAZORPAY_KEY_ID'],
        message: 'Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET together',
      });
    }
    if (env.NODE_ENV === 'production' && env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')) {
      ctx.addIssue({
        code: 'custom',
        path: ['RAZORPAY_KEY_ID'],
        message: 'Razorpay test keys must not be used in production',
      });
    }
    if (
      prodLike &&
      (env.JWT_ACCESS_SECRET.startsWith('dev-') ||
        env.COOKIE_SECRET.startsWith('dev-') ||
        env.DATA_ENCRYPTION_KEY.startsWith('dev-'))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'Development secrets must not be used in staging/production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  // `KEY=` (blank) means "not set", so optional integrations stay off instead of failing format
  // checks.
  const cleaned = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ''));
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
