import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { Outbox } from '../src/notifications/notifications.module';

export interface TestApp {
  app: NestExpressApplication;
  http: ReturnType<typeof request>;
  prisma: PrismaService;
  outbox: Outbox;
  close: () => Promise<void>;
}

export async function createTestApp(
  overrides: { provide: unknown; useValue: unknown }[] = [],
): Promise<TestApp> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  for (const o of overrides) builder = builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
    rawBody: true,
  });
  configureApp(app);
  await app.init();
  return {
    app,
    http: request(app.getHttpServer()),
    prisma: app.get(PrismaService),
    outbox: app.get(Outbox),
    close: () => app.close(),
  };
}

export const uniq = (prefix = 'u') => `${prefix}${randomUUID().slice(0, 8)}`;

/** Creates an ACTIVE staff user with the given system roles directly in the DB, then logs in. */
export async function staffWithRoles(t: TestApp, roleKeys: string[], password = 'Password1234') {
  const email = `${uniq('staff')}@test.local`;
  const roles = await t.prisma.role.findMany({ where: { key: { in: roleKeys } } });
  const user = await t.prisma.user.create({
    data: {
      email,
      type: 'STAFF',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      passwordHash: await argon2.hash(password),
      profile: { create: { firstName: 'Test', lastName: roleKeys.join('-') } },
      roles: { create: roles.map((r) => ({ roleId: r.id })) },
    },
  });
  const token = await login(t, email, password);
  return { user, email, password, token };
}

export async function login(t: TestApp, identifier: string, password: string): Promise<string> {
  const res = await t.http
    .post('/api/v1/auth/login')
    .set('x-client-platform', 'mobile')
    .send({ identifier, password });
  if (res.status !== 200)
    throw new Error(`Login failed for ${identifier}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.tokens.accessToken as string;
}

/** Extracts the last link token sent to an email address from the in-memory outbox. */
export function lastTokenFor(
  t: TestApp,
  email: string,
  path: 'verify-email' | 'reset-password',
): string {
  const mail = [...t.outbox.mail]
    .reverse()
    .find((m) => m.to === email && m.text.includes(`/${path}?token=`));
  if (!mail) throw new Error(`No ${path} mail for ${email}`);
  return decodeURIComponent(mail.text.match(/token=([^\s]+)/)![1]);
}

/** Completes the invite flow for an admin-created account and returns an access token. */
export async function activateInvited(
  t: TestApp,
  email: string,
  password = 'Password1234',
): Promise<string> {
  const token = lastTokenFor(t, email, 'reset-password');
  const res = await t.http.post('/api/v1/auth/reset-password').send({ token, password });
  if (res.status !== 204)
    throw new Error(`Invite activation failed: ${res.status} ${JSON.stringify(res.body)}`);
  return login(t, email, password);
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
