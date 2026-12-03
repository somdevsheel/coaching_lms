import { activateInvited, auth, createTestApp, staffWithRoles, TestApp, uniq } from './helpers';

describe('Authorization, privilege escalation and IDOR (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await staffWithRoles(t, ['institute_admin']);
  });
  afterAll(async () => {
    await t.close();
  });

  async function createStudentAccount(extra: Record<string, unknown> = {}) {
    const email = `${uniq('stu')}@test.local`;
    const res = await t.http
      .post('/api/v1/students')
      .set(auth(admin.token))
      .send({ firstName: 'S', lastName: 'One', email, status: 'ADMITTED', ...extra });
    expect(res.status).toBe(201);
    const token = await activateInvited(t, email);
    return { id: res.body.id as string, email, token };
  }

  it('students cannot reach administrative endpoints', async () => {
    const s = await createStudentAccount();
    for (const [method, path] of [
      ['get', '/api/v1/students'],
      ['get', '/api/v1/users'],
      ['get', '/api/v1/audit-logs'],
      ['post', '/api/v1/courses'],
      ['post', '/api/v1/batches'],
    ] as const) {
      const res = await t.http[method](path).set(auth(s.token)).send({});
      expect([403]).toContain(res.status);
    }
  });

  it('a student can read their own record but not another student (IDOR)', async () => {
    const a = await createStudentAccount();
    const b = await createStudentAccount();
    expect((await t.http.get('/api/v1/students/me').set(auth(a.token))).body.id).toBe(a.id);
    expect((await t.http.get(`/api/v1/students/${a.id}`).set(auth(a.token))).status).toBe(200);
    expect((await t.http.get(`/api/v1/students/${b.id}`).set(auth(a.token))).status).toBe(404);
  });

  it('teachers do not receive administrative permissions', async () => {
    const email = `${uniq('tch')}@test.local`;
    const created = await t.http
      .post('/api/v1/teachers')
      .set(auth(admin.token))
      .send({ firstName: 'T', lastName: 'One', email });
    expect(created.status).toBe(201);
    const token = await activateInvited(t, email);
    const me = await t.http.get('/api/v1/auth/me').set(auth(token));
    expect(me.body.roles).toEqual(['teacher']);
    expect(me.body.permissions).not.toContain('students.read');
    expect((await t.http.get('/api/v1/students').set(auth(token))).status).toBe(403);
    expect(
      (await t.http.post('/api/v1/courses').set(auth(token)).send({ code: 'X1', title: 'Nope' }))
        .status,
    ).toBe(403);
  });

  it('admission staff cannot grant roles or create staff with broader permissions', async () => {
    const staff = await staffWithRoles(t, ['admission_staff']);
    const roles = (await t.http.get('/api/v1/roles').set(auth(admin.token))).body as {
      id: string;
      key: string;
    }[];
    const ownerRole = roles.find((r) => r.key === 'institute_owner')!;
    const adminRole = roles.find((r) => r.key === 'institute_admin')!;

    expect(
      (
        await t.http
          .put(`/api/v1/users/${staff.user.id}/roles`)
          .set(auth(staff.token))
          .send({ roleIds: [ownerRole.id] })
      ).status,
    ).toBe(403);
    expect(
      (
        await t.http
          .post('/api/v1/staff')
          .set(auth(staff.token))
          .send({
            firstName: 'X',
            lastName: 'Y',
            email: `${uniq()}@test.local`,
            roleIds: [adminRole.id],
          })
      ).status,
    ).toBe(403);
  });

  it('an administrator cannot grant owner/super-admin roles or edit their own roles', async () => {
    const roles = (await t.http.get('/api/v1/roles').set(auth(admin.token))).body as {
      id: string;
      key: string;
    }[];
    const owner = roles.find((r) => r.key === 'institute_owner')!;
    const target = await staffWithRoles(t, ['support_staff']);
    const escalate = await t.http
      .put(`/api/v1/users/${target.user.id}/roles`)
      .set(auth(admin.token))
      .send({ roleIds: [owner.id] });
    expect(escalate.status).toBe(403);
    const self = await t.http
      .put(`/api/v1/users/${admin.user.id}/roles`)
      .set(auth(admin.token))
      .send({ roleIds: [owner.id] });
    expect(self.status).toBe(403);
  });

  it('owners can create custom roles; permissions take effect without re-login', async () => {
    const owner = await staffWithRoles(t, ['institute_owner']);
    const key = `${uniq('role_')}`.replace(/-/g, '_');
    const role = await t.http
      .post('/api/v1/roles')
      .set(auth(owner.token))
      .send({ key, name: 'Front Desk', permissions: ['students.read'] });
    expect(role.status).toBe(201);

    const user = await staffWithRoles(t, ['support_staff']);
    // support_staff already has students.read; give a role without it and verify revocation.
    const noRead = await t.http
      .post('/api/v1/roles')
      .set(auth(owner.token))
      .send({ key: `${key}_x`, name: 'Courses only', permissions: ['courses.read'] });
    await t.http
      .put(`/api/v1/users/${user.user.id}/roles`)
      .set(auth(owner.token))
      .send({ roleIds: [noRead.body.id] });
    expect((await t.http.get('/api/v1/students').set(auth(user.token))).status).toBe(403);
    await t.http
      .put(`/api/v1/users/${user.user.id}/roles`)
      .set(auth(owner.token))
      .send({ roleIds: [role.body.id] });
    expect((await t.http.get('/api/v1/students').set(auth(user.token))).status).toBe(200);
  });

  it('rejects unknown permissions and edits to system role permissions', async () => {
    const owner = await staffWithRoles(t, ['institute_owner']);
    const bad = await t.http
      .post('/api/v1/roles')
      .set(auth(owner.token))
      .send({ key: 'bad_role', name: 'Bad', permissions: ['everything.all'] });
    expect(bad.status).toBe(400);
    const roles = (await t.http.get('/api/v1/roles').set(auth(owner.token))).body as {
      id: string;
      key: string;
    }[];
    const teacher = roles.find((r) => r.key === 'teacher')!;
    expect(
      (
        await t.http
          .patch(`/api/v1/roles/${teacher.id}`)
          .set(auth(owner.token))
          .send({ permissions: ['students.read'] })
      ).status,
    ).toBe(400);
  });

  it('accounts staff cannot read the audit log; admins can', async () => {
    const accounts = await staffWithRoles(t, ['accounts_staff']);
    expect((await t.http.get('/api/v1/audit-logs').set(auth(accounts.token))).status).toBe(403);
    const logs = await t.http.get('/api/v1/audit-logs?pageSize=5').set(auth(admin.token));
    expect(logs.status).toBe(200);
    expect(logs.body.items.length).toBeGreaterThan(0);
    // Secrets are never written to the audit trail.
    expect(JSON.stringify(logs.body)).not.toMatch(/passwordHash"\s*:\s*"\$argon2/);
  });
});
