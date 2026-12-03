import { execSync } from 'node:child_process';
import path from 'node:path';

/**
 * Brings the test database up to the latest migrations (non-destructive `migrate deploy`) and
 * loads reference data (roles/permissions). Tests never assume an empty database: every record
 * they create uses unique identifiers, so the suite is safe to re-run against the same database.
 * CI uses a fresh Postgres service container per run.
 */
export default async function globalSetup(): Promise<void> {
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgresql://cip@127.0.0.1:55432/cip_test?schema=public';
  if (!/test/i.test(url))
    throw new Error(`Refusing to use a database whose URL does not contain "test": ${url}`);
  const cwd = path.resolve(__dirname, '../..');
  execSync('npx prisma migrate deploy', {
    cwd,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
  const { PrismaClient } = await import('@prisma/client');
  const { seedReferenceData } = await import('../../prisma/seed');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  await seedReferenceData(prisma);
  await prisma.$disconnect();
}
