import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Loaded before every e2e test file (jest `setupFiles`). Uses a disposable database. */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://cip@127.0.0.1:55432/cip_test?schema=public';
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:56379/1';
process.env.REDIS_KEY_PREFIX = `ciptest:${process.pid}:${Date.now()}:`;
process.env.THROTTLE_DISABLED = 'true';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789abcdef0123456789';
process.env.COOKIE_SECRET = 'test-cookie-secret-0123456789abcdef0123456789';
process.env.DATA_ENCRYPTION_KEY = 'test-data-key-0123456789abcdef0123456789abcd';
process.env.WEB_ORIGINS = 'http://localhost:3000';
process.env.MAIL_DRIVER = 'memory';
process.env.SMS_DRIVER = 'memory';
process.env.RUN_WORKERS = 'false';
process.env.LOGIN_MAX_FAILURES = '5';
// Per-run scratch storage (the local driver writes real files, which the tests read back).
const scratch = join(tmpdir(), `cip-test-${process.pid}`);
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_LOCAL_DIR = `${scratch}/storage`;
process.env.UPLOAD_TMP_DIR = `${scratch}/tmp`;
process.env.UPLOAD_MAX_DOCUMENT_MB = '1';
process.env.PUSH_ENABLED = 'false';
process.env.AI_DAILY_REQUESTS_PER_USER = '4';
process.env.METRICS_TOKEN = 'test-metrics-token-0123456789';
// Prisma loads apps/api/.env into the environment; blank out every external integration so a
// developer's real credentials never reach the tests (each suite opts in with fakes).
for (const key of [
  'LIVEKIT_URL',
  'LIVEKIT_API_KEY',
  'LIVEKIT_API_SECRET',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'S3_BUCKET',
  'S3_ENDPOINT',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'EXPO_ACCESS_TOKEN',
  'SMTP_HOST',
])
  process.env[key] = '';
