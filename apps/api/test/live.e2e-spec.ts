import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AccessToken, TokenVerifier } from 'livekit-server-sdk';
import { io as connect } from 'socket.io-client';
import type { AppConfig } from '../src/config/app-config.service';
import { LiveKitService } from '../src/live/live';
import { Outbox, PushTransport } from '../src/notifications/notifications.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { auth, createTestApp, staffWithRoles, type TestApp } from './helpers';
import { classAt, teachingFixture } from './fixtures';

const LK = { key: 'APItestkey', secret: 'test-livekit-secret-0123456789abcdef' };

/** Real token minting and webhook verification; only the room-deletion API call is recorded. */
class RecordingLiveKit extends LiveKitService {
  closed: string[] = [];
  override async closeRoom(room: string) {
    this.closed.push(room);
  }
}

describe('Live classes and notifications (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;
  const livekit = new RecordingLiveKit({
    get: (k: string) =>
      ({
        LIVEKIT_URL: 'wss://live.example.test',
        LIVEKIT_API_KEY: LK.key,
        LIVEKIT_API_SECRET: LK.secret,
      })[k],
  } as unknown as AppConfig);

  beforeAll(async () => {
    t = await createTestApp([{ provide: LiveKitService, useValue: livekit }]);
    admin = await staffWithRoles(t, ['institute_admin']);
  });
  afterAll(() => t.close());

  const api = (method: 'get' | 'post' | 'put', path: string, token: string, body?: object) =>
    t.http[method](`/api/v1${path}`).set(auth(token)).send(body);

  const userIdOf = async (studentId: string) =>
    (await t.prisma.student.findUniqueOrThrow({ where: { id: studentId } })).userId;

  async function signedWebhook(event: object) {
    const body = JSON.stringify(event);
    const at = new AccessToken(LK.key, LK.secret);
    at.sha256 = createHash('sha256').update(body).digest('base64');
    return t.http
      .post('/api/v1/live/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', await at.toJwt())
      .send(body);
  }

  it('lets the teacher start a class, then students join as listeners', async () => {
    const f = await teachingFixture(t, admin, 1);
    const stu = f.students[0]!;
    const session = await classAt(t, admin, f, new Date(Date.now() - 5 * 60_000));

    // Students wait for the host.
    const early = await api('post', `/live/sessions/${session.id}/join`, stu.token);
    expect(early.status).toBe(409);
    expect(early.body.message).toContain('not started');
    expect((await api('get', `/live/sessions/${session.id}`, stu.token)).body).toMatchObject({
      role: 'student',
      live: false,
      canJoin: false,
    });

    const host = await api('post', `/live/sessions/${session.id}/join`, f.teacherToken);
    expect(host.status).toBe(200);
    expect(host.body).toMatchObject({
      url: 'wss://live.example.test',
      role: 'host',
      room: `class-${session.id}`,
    });
    const hostClaims = await new TokenVerifier(LK.key, LK.secret).verify(host.body.token);
    expect(hostClaims.video).toMatchObject({
      room: `class-${session.id}`,
      roomJoin: true,
      canPublish: true,
      roomAdmin: true,
    });

    const join = await api('post', `/live/sessions/${session.id}/join`, stu.token);
    expect(join.status).toBe(200);
    const claims = await new TokenVerifier(LK.key, LK.secret).verify(join.body.token);
    expect(claims.sub).toBe(await userIdOf(stu.id));
    expect(claims.video).toMatchObject({
      canPublish: false,
      canSubscribe: true,
      canPublishData: true,
    });
    expect(claims.video?.roomAdmin).toBeFalsy();
    // A forged token is rejected by LiveKit's verifier.
    await expect(
      new TokenVerifier(LK.key, 'wrong-secret-0123456789abcdef').verify(join.body.token),
    ).rejects.toThrow();

    // The class going live notified the student once.
    const inbox = await api('get', '/notifications', stu.token);
    expect(
      inbox.body.items.filter((n: { title: string }) => n.title === 'Class is live'),
    ).toHaveLength(1);
    expect(inbox.body.unread).toBeGreaterThanOrEqual(1);
    await api('post', `/live/sessions/${session.id}/join`, f.teacherToken);
    const again = await api('get', '/notifications', stu.token);
    expect(
      again.body.items.filter((n: { title: string }) => n.title === 'Class is live'),
    ).toHaveLength(1);

    // Outsiders and in-person classes.
    const other = await teachingFixture(t, admin, 1);
    expect(
      (await api('post', `/live/sessions/${session.id}/join`, other.students[0]!.token)).status,
    ).toBe(404);
    expect(
      (await api('post', `/live/sessions/${session.id}/join`, other.teacherToken)).status,
    ).toBe(404);

    // Ending closes the room and blocks new joins.
    const end = await api('post', `/live/sessions/${session.id}/end`, f.teacherToken);
    expect(end.status).toBe(200);
    expect(end.body.live).toBe(false);
    expect(livekit.closed).toContain(`class-${session.id}`);
    expect((await api('post', `/live/sessions/${session.id}/join`, stu.token)).status).toBe(409);
    expect((await api('post', `/live/sessions/${session.id}/end`, stu.token)).status).toBe(404);
  });

  it('records time in the room from signed LiveKit webhooks', async () => {
    const f = await teachingFixture(t, admin, 1);
    const stu = f.students[0]!;
    const userId = await userIdOf(stu.id);
    const session = await classAt(t, admin, f, new Date(Date.now() - 30 * 60_000));
    const t0 = Math.floor(Date.now() / 1000) - 1200;
    const room = { name: `class-${session.id}` };
    const participant = { sid: `PA_${session.id.slice(0, 8)}`, identity: userId };

    const joined = await signedWebhook({
      id: `EV_j_${session.id}`,
      event: 'participant_joined',
      room,
      participant,
      createdAt: String(t0),
    });
    expect(joined.status).toBe(200);
    // Replays are ignored.
    expect(
      (
        await signedWebhook({
          id: `EV_j_${session.id}`,
          event: 'participant_joined',
          room,
          participant,
          createdAt: String(t0),
        })
      ).body,
    ).toEqual({ duplicate: true });
    await signedWebhook({
      id: `EV_l_${session.id}`,
      event: 'participant_left',
      room,
      participant,
      createdAt: String(t0 + 600),
    });

    const sheet = await api('get', `/attendance/sessions/${session.id}`, f.teacherToken);
    expect(sheet.body.students[0]).toMatchObject({
      studentId: stu.id,
      liveSeconds: 600,
      status: null,
    });
    expect(
      (await api('get', `/live/sessions/${session.id}/participation`, f.teacherToken)).body,
    ).toEqual({ [userId]: 600 });

    // Unsigned or tampered requests are rejected.
    const forged = await t.http
      .post('/api/v1/live/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', 'nope')
      .send(JSON.stringify({ event: 'room_finished', room }));
    expect(forged.status).toBe(401);
  });

  it('pushes notifications to connected sockets and registered devices', async () => {
    const f = await teachingFixture(t, admin, 1);
    const stu = f.students[0]!;
    const token = `ExponentPushToken[sock${Date.now().toString(36)}]`;
    expect(
      (await api('post', '/notifications/push-tokens', stu.token, { token, platform: 'android' }))
        .status,
    ).toBe(204);
    expect(
      (
        await api('post', '/notifications/push-tokens', stu.token, {
          token: 'bogus',
          platform: 'android',
        })
      ).status,
    ).toBe(400);

    await t.app.listen(0);
    const port = (t.app.getHttpServer().address() as AddressInfo).port;
    const socket = connect(`http://127.0.0.1:${port}`, {
      path: '/ws',
      transports: ['websocket'],
      auth: { token: stu.token },
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('ready', () => resolve());
      socket.once('connect_error', reject);
    });
    const received = new Promise<{ title: string; link: string }>((resolve) =>
      socket.once('notification', resolve),
    );

    const a = await api('post', '/assignments', f.teacherToken, {
      batchId: f.batch.id,
      title: 'Live worksheet',
      instructions: 'Complete all questions',
      dueAt: new Date(Date.now() + 86400_000).toISOString(),
      maxMarks: 10,
    });
    t.outbox.clear();
    await api('post', `/assignments/${a.body.id}/publish`, f.teacherToken);
    expect(await received).toMatchObject({
      title: 'New assignment: Live worksheet',
      link: '/my/assignments',
    });
    expect(t.outbox.push).toEqual([
      expect.objectContaining({ to: [token], title: 'New assignment: Live worksheet' }),
    ]);
    socket.close();

    // Bad tokens are refused.
    const bad = connect(`http://127.0.0.1:${port}`, {
      path: '/ws',
      transports: ['websocket'],
      auth: { token: 'x' },
    });
    await new Promise<void>((resolve) => bad.once('unauthorized', () => resolve()));
    bad.close();

    const read = await api('post', '/notifications/read', stu.token, {});
    expect(read.body.updated).toBeGreaterThanOrEqual(1);
    expect((await api('get', '/notifications', stu.token)).body.unread).toBe(0);
  });

  it('removes push tokens that Expo reports as unregistered', async () => {
    const f = await teachingFixture(t, admin, 1);
    const userId = await userIdOf(f.students[0]!.id);
    const tag = Date.now().toString(36);
    const good = `ExponentPushToken[good${tag}]`;
    const dead = `ExponentPushToken[dead${tag}]`;
    await t.prisma.pushToken.createMany({
      data: [good, dead].map((token) => ({ token, userId, platform: 'ios' })),
    });
    let received: { to: string }[] = [];
    const server: Server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received = JSON.parse(body);
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            data: received.map((m) =>
              m.to === dead
                ? {
                    status: 'error',
                    message: 'not registered',
                    details: { error: 'DeviceNotRegistered' },
                  }
                : { status: 'ok', id: 'ticket' },
            ),
          }),
        );
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/push`;
    const push = new PushTransport(
      {
        get: (k: string) => ({ PUSH_ENABLED: true, EXPO_PUSH_URL: url })[k],
      } as unknown as AppConfig,
      t.app.get(Outbox),
      t.app.get(PrismaService),
    );
    await push.deliver({ to: [good, dead], title: 'Hi', body: 'Test' });
    server.close();
    expect(received.map((m) => m.to)).toEqual([good, dead]);
    const left = await t.prisma.pushToken.findMany({ where: { userId } });
    expect(left.map((x) => x.token)).toEqual([good]);
  });

  it('answers 503 when LiveKit is not configured', async () => {
    const plain = await createTestApp();
    try {
      const staff = await staffWithRoles(plain, ['institute_admin']);
      const f = await teachingFixture(plain, staff, 0);
      const session = await classAt(plain, staff, f, new Date());
      const res = await plain.http
        .post(`/api/v1/live/sessions/${session.id}/join`)
        .set(auth(f.teacherToken));
      expect(res.status).toBe(503);
      const st = await plain.http
        .get(`/api/v1/live/sessions/${session.id}`)
        .set(auth(f.teacherToken));
      expect(st.body.configured).toBe(false);
    } finally {
      await plain.close();
    }
  });
});
