import { auth, createTestApp, lastTokenFor, login, staffWithRoles, TestApp, uniq } from './helpers';

describe('Authentication (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  const register = (email: string, password = 'Password1234') =>
    t.http
      .post('/api/v1/auth/register')
      .send({ firstName: 'Asha', lastName: 'Rao', email, password, acceptPrivacyPolicy: true });

  it('registers a student, blocks login until email is verified, then allows it', async () => {
    const email = `${uniq('reg')}@test.local`;
    const reg = await register(email);
    expect(reg.status).toBe(202);

    const user = await t.prisma.user.findUniqueOrThrow({
      where: { email },
      include: { student: true },
    });
    expect(user.status).toBe('PENDING_VERIFICATION');
    expect(user.passwordHash).not.toContain('Password1234');
    expect(user.student?.status).toBe('INQUIRY');
    expect(user.student?.studentCode).toMatch(/^STU\d{9}$/);

    const blocked = await t.http
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: 'Password1234' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.details).toEqual({ code: 'NOT_VERIFIED' });

    const verify = await t.http
      .post('/api/v1/auth/verify-email')
      .send({ token: lastTokenFor(t, email, 'verify-email') });
    expect(verify.status).toBe(204);

    const token = await login(t, email, 'Password1234');
    const me = await t.http.get('/api/v1/auth/me').set(auth(token));
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      email,
      type: 'STUDENT',
      roles: ['student'],
      permissions: [],
      emailVerified: true,
    });
  });

  it('does not reveal whether an email is already registered', async () => {
    const email = `${uniq('dup')}@test.local`;
    const first = await register(email);
    const second = await register(email);
    expect(second.status).toBe(first.status);
    expect(second.body).toEqual(first.body);
    expect(await t.prisma.user.count({ where: { email } })).toBe(1);
  });

  it('verification tokens are single-use', async () => {
    const email = `${uniq('once')}@test.local`;
    await register(email);
    const token = lastTokenFor(t, email, 'verify-email');
    expect((await t.http.post('/api/v1/auth/verify-email').send({ token })).status).toBe(204);
    expect((await t.http.post('/api/v1/auth/verify-email').send({ token })).status).toBe(400);
  });

  it('registers with phone and verifies by OTP', async () => {
    const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
    const reg = await t.http.post('/api/v1/auth/register').send({
      firstName: 'Ravi',
      lastName: 'K',
      phone,
      password: 'Password1234',
      acceptPrivacyPolicy: true,
    });
    expect(reg.status).toBe(202);
    expect(reg.body.verification).toBe('phone');
    const sms = [...t.outbox.sms].reverse().find((s) => s.to === phone)!;
    const code = sms.body.match(/(\d{6})/)![1];

    const wrong = code === '000000' ? '111111' : '000000';
    expect((await t.http.post('/api/v1/auth/otp/verify').send({ phone, code: wrong })).status).toBe(
      400,
    );
    expect((await t.http.post('/api/v1/auth/otp/verify').send({ phone, code })).status).toBe(204);
    await expect(login(t, phone, 'Password1234')).resolves.toEqual(expect.any(String));
  });

  it('rejects invalid credentials with a generic message and records login history', async () => {
    const { email, user } = await staffWithRoles(t, ['support_staff']);
    const bad = await t.http
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: 'WrongPass999' });
    const unknown = await t.http
      .post('/api/v1/auth/login')
      .send({ identifier: 'nobody@test.local', password: 'WrongPass999' });
    expect(bad.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(bad.body.message).toBe(unknown.body.message);
    const history = await t.prisma.loginHistory.findMany({ where: { userId: user.id } });
    expect(history.some((h) => !h.success && h.reason === 'bad_password')).toBe(true);
  });

  it('locks the account after repeated failures', async () => {
    const { email, password } = await staffWithRoles(t, ['support_staff']);
    for (let i = 0; i < 5; i++) {
      await t.http.post('/api/v1/auth/login').send({ identifier: email, password: 'WrongPass999' });
    }
    const locked = await t.http.post('/api/v1/auth/login').send({ identifier: email, password });
    expect(locked.status).toBe(403);
    expect(locked.body.details).toEqual({ code: 'ACCOUNT_LOCKED' });
  });

  it('rotates refresh tokens and revokes the session when a rotated token is replayed', async () => {
    const { email, password } = await staffWithRoles(t, ['support_staff']);
    const res = await t.http
      .post('/api/v1/auth/login')
      .send({ identifier: email, password, platform: 'android' });
    const r1 = res.body.tokens.refreshToken as string;
    expect(r1).toBeTruthy();

    const rot = await t.http.post('/api/v1/auth/refresh').send({ refreshToken: r1 });
    expect(rot.status).toBe(200);
    const r2 = rot.body.refreshToken as string;
    expect(r2).not.toBe(r1);

    // Simulate a replay after the grace window.
    await t.prisma.refreshToken.updateMany({
      where: { rotatedAt: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    expect((await t.http.post('/api/v1/auth/refresh').send({ refreshToken: r1 })).status).toBe(401);
    // Theft detection revoked the whole session, so the newest token is dead too.
    expect((await t.http.post('/api/v1/auth/refresh').send({ refreshToken: r2 })).status).toBe(401);
    // ...and so is the access token of that session.
    expect((await t.http.get('/api/v1/auth/me').set(auth(rot.body.accessToken))).status).toBe(401);
  });

  it('web clients get an HttpOnly cookie and cookie refresh requires an allowed Origin', async () => {
    const { email, password } = await staffWithRoles(t, ['support_staff']);
    const res = await t.http.post('/api/v1/auth/login').send({ identifier: email, password });
    expect(res.status).toBe(200);
    expect(res.body.tokens.refreshToken).toBeUndefined();
    const cookie = res.headers['set-cookie'] as unknown as string[];
    expect(cookie[0]).toMatch(/cip_rt=.+HttpOnly/);
    expect(cookie[0]).toMatch(/SameSite=Strict/);

    const noOrigin = await t.http.post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(noOrigin.status).toBe(403);
    const evil = await t.http
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example');
    expect(evil.status).toBe(403);
    const ok = await t.http
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie)
      .set('Origin', 'http://localhost:3000');
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();
  });

  it('logout revokes the access token immediately', async () => {
    const { token } = await staffWithRoles(t, ['support_staff']);
    expect((await t.http.get('/api/v1/auth/me').set(auth(token))).status).toBe(200);
    expect((await t.http.post('/api/v1/auth/logout').set(auth(token))).status).toBe(204);
    expect((await t.http.get('/api/v1/auth/me').set(auth(token))).status).toBe(401);
  });

  it('lists and revokes sessions (device management)', async () => {
    const { email, password, token: first } = await staffWithRoles(t, ['support_staff']);
    const a = await login(t, email, password);
    const b = await login(t, email, password);
    const sessions = await t.http.get('/api/v1/auth/sessions').set(auth(a));
    expect(sessions.body).toHaveLength(3);
    expect(sessions.body.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    const sidOf = (jwt: string) =>
      JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sid as string;
    expect((await t.http.delete(`/api/v1/auth/sessions/${sidOf(b)}`).set(auth(a))).status).toBe(
      204,
    );
    expect((await t.http.get('/api/v1/auth/me').set(auth(first))).status).toBe(200);
    expect((await t.http.get('/api/v1/auth/me').set(auth(b))).status).toBe(401);
    expect((await t.http.get('/api/v1/auth/me').set(auth(a))).status).toBe(200);
  });

  it('password reset changes the password and revokes existing sessions', async () => {
    const { email, token } = await staffWithRoles(t, ['support_staff']);
    const forgot = await t.http.post('/api/v1/auth/forgot-password').send({ identifier: email });
    expect(forgot.status).toBe(202);
    const unknown = await t.http
      .post('/api/v1/auth/forgot-password')
      .send({ identifier: 'ghost@test.local' });
    expect(unknown.body).toEqual(forgot.body);

    const reset = await t.http
      .post('/api/v1/auth/reset-password')
      .send({ token: lastTokenFor(t, email, 'reset-password'), password: 'NewPassword987' });
    expect(reset.status).toBe(204);
    expect((await t.http.get('/api/v1/auth/me').set(auth(token))).status).toBe(401);
    await expect(login(t, email, 'NewPassword987')).resolves.toEqual(expect.any(String));
  });

  it('rejects tampered and missing access tokens', async () => {
    const { token } = await staffWithRoles(t, ['support_staff']);
    const tampered = token.slice(0, -2) + (token.endsWith('a') ? 'bb' : 'aa');
    expect((await t.http.get('/api/v1/auth/me').set(auth(tampered))).status).toBe(401);
    expect((await t.http.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('validates request bodies with shared schemas', async () => {
    const res = await t.http
      .post('/api/v1/auth/register')
      .send({ firstName: '', email: 'not-an-email', password: 'short', acceptPrivacyPolicy: true });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'password' })]),
    );
  });

  it('suspending a user ends their active sessions', async () => {
    const admin = await staffWithRoles(t, ['institute_admin']);
    const victim = await staffWithRoles(t, ['support_staff']);
    const res = await t.http
      .patch(`/api/v1/users/${victim.user.id}/status`)
      .set(auth(admin.token))
      .send({ status: 'SUSPENDED', reason: 'test' });
    expect(res.status).toBe(200);
    expect((await t.http.get('/api/v1/auth/me').set(auth(victim.token))).status).toBe(401);
    const relogin = await t.http
      .post('/api/v1/auth/login')
      .send({ identifier: victim.email, password: victim.password });
    expect(relogin.status).toBe(403);
    const audit = await t.prisma.auditLog.findFirst({
      where: { action: 'user.status_changed', entityId: victim.user.id },
    });
    expect(audit?.actorUserId).toBe(admin.user.id);
  });
});
