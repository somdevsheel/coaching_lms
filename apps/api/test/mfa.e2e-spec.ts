import { AppConfig } from '../src/config/app-config.service';
import { base32Decode, totp } from '../src/common/util/totp';
import { auth, createTestApp, staffWithRoles, type TestApp } from './helpers';

const PASSWORD = 'Password1234';

describe('Two-factor authentication (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  async function enrol(token: string) {
    const setup = await t.http
      .post('/api/v1/auth/mfa/setup')
      .set(auth(token))
      .send({ password: PASSWORD });
    expect(setup.status).toBe(200);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const secret = base32Decode(setup.body.secret);
    const enable = await t.http
      .post('/api/v1/auth/mfa/enable')
      .set(auth(token))
      .send({ code: totp(secret) });
    expect(enable.status).toBe(200);
    expect(enable.body.recoveryCodes).toHaveLength(10);
    return { secret, recoveryCodes: enable.body.recoveryCodes as string[] };
  }

  const loginStep1 = (email: string) =>
    t.http
      .post('/api/v1/auth/login')
      .set('x-client-platform', 'mobile')
      .send({ identifier: email, password: PASSWORD });

  it('enrols, then requires a second factor and rejects replayed codes', async () => {
    const { email, token } = await staffWithRoles(t, ['academic_manager']);
    const { secret } = await enrol(token);

    const step1 = await loginStep1(email);
    expect(step1.status).toBe(200);
    expect(step1.body).toEqual({ mfaRequired: true, mfaToken: expect.any(String) });
    expect(step1.body.tokens).toBeUndefined();

    // The code used during enrolment is already consumed for this time-step.
    const replay = await t.http
      .post('/api/v1/auth/login/mfa')
      .send({ mfaToken: step1.body.mfaToken, code: totp(secret) });
    expect(replay.status).toBe(401);
    expect(replay.body.details.code).toBe('MFA_INVALID');

    const next = totp(secret, Date.now() + 30_000);
    const ok = await t.http
      .post('/api/v1/auth/login/mfa')
      .set('x-client-platform', 'mobile')
      .send({ mfaToken: step1.body.mfaToken, code: next });
    expect(ok.status).toBe(200);
    expect(ok.body.tokens.accessToken).toBeTruthy();
    expect(ok.body.user.mfaEnabled).toBe(true);

    // Challenge is single-use.
    const again = await t.http
      .post('/api/v1/auth/login/mfa')
      .send({ mfaToken: step1.body.mfaToken, code: next });
    expect(again.status).toBe(401);
  });

  it('accepts each recovery code once and locks the challenge after 5 bad codes', async () => {
    const { email, token } = await staffWithRoles(t, ['academic_manager']);
    const { recoveryCodes } = await enrol(token);

    const s1 = await loginStep1(email);
    const used = await t.http
      .post('/api/v1/auth/login/mfa')
      .set('x-client-platform', 'mobile')
      .send({ mfaToken: s1.body.mfaToken, recoveryCode: recoveryCodes[0]!.toUpperCase() });
    expect(used.status).toBe(200);

    const s2 = await loginStep1(email);
    const reused = await t.http
      .post('/api/v1/auth/login/mfa')
      .send({ mfaToken: s2.body.mfaToken, recoveryCode: recoveryCodes[0] });
    expect(reused.status).toBe(401);

    for (let i = 0; i < 4; i++) {
      await t.http
        .post('/api/v1/auth/login/mfa')
        .send({ mfaToken: s2.body.mfaToken, code: '000000' });
    }
    const afterLock = await t.http
      .post('/api/v1/auth/login/mfa')
      .send({ mfaToken: s2.body.mfaToken, recoveryCode: recoveryCodes[1] });
    expect(afterLock.status).toBe(401);
    expect(afterLock.body.details.code).toBe('MFA_CHALLENGE_EXPIRED');

    const status = await t.http.get('/api/v1/auth/mfa').set(auth(used.body.tokens.accessToken));
    expect(status.body).toMatchObject({ enabled: true, recoveryCodesRemaining: 9 });
  });

  it('stores the TOTP seed encrypted', async () => {
    const { user, token } = await staffWithRoles(t, ['academic_manager']);
    const { secret } = await enrol(token);
    const row = await t.prisma.userMfa.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.secretEnc).toMatch(/^v1\./);
    expect(row.secretEnc).not.toContain(secret.toString('hex'));
  });

  it('blocks admin roles without MFA when enforcement is on, except account endpoints', async () => {
    const config = t.app.get(AppConfig);
    const spy = jest.spyOn(config, 'mfaEnforced', 'get').mockReturnValue(true);
    try {
      const admin = await staffWithRoles(t, ['institute_admin']);
      const blocked = await t.http.get('/api/v1/students').set(auth(admin.token));
      expect(blocked.status).toBe(403);
      expect(blocked.body.details.code).toBe('MFA_SETUP_REQUIRED');
      expect((await t.http.get('/api/v1/auth/me').set(auth(admin.token))).body.mfaRequired).toBe(
        true,
      );

      // Non-admin roles are unaffected.
      const teacherish = await staffWithRoles(t, ['academic_manager']);
      expect((await t.http.get('/api/v1/students').set(auth(teacherish.token))).status).toBe(200);

      const { secret } = await enrol(admin.token);
      expect((await t.http.get('/api/v1/students').set(auth(admin.token))).status).toBe(200);

      // Mandatory roles cannot switch it off.
      const off = await t.http
        .post('/api/v1/auth/mfa/disable')
        .set(auth(admin.token))
        .send({ password: PASSWORD, code: totp(secret, Date.now() + 30_000) });
      expect(off.status).toBe(403);
    } finally {
      spy.mockRestore();
    }
  });

  it('lets optional users disable MFA with password and code', async () => {
    const { email, token } = await staffWithRoles(t, ['academic_manager']);
    const { secret } = await enrol(token);
    const wrongPw = await t.http
      .post('/api/v1/auth/mfa/disable')
      .set(auth(token))
      .send({ password: 'nope-nope-1', code: totp(secret, Date.now() + 30_000) });
    expect(wrongPw.status).toBe(403);
    const off = await t.http
      .post('/api/v1/auth/mfa/disable')
      .set(auth(token))
      .send({ password: PASSWORD, code: totp(secret, Date.now() + 30_000) });
    expect(off.status).toBe(204);
    const plain = await loginStep1(email);
    expect(plain.body.tokens.accessToken).toBeTruthy();
  });
});
