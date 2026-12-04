import { auth, createTestApp, staffWithRoles, type TestApp } from './helpers';
import { classAt, teachingFixture } from './fixtures';

const HOUR = 3600_000;

describe('Analytics and reports (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await staffWithRoles(t, ['institute_admin']);
  });
  afterAll(() => t.close());

  const api = (
    method: 'get' | 'post' | 'put' | 'patch',
    path: string,
    token: string,
    body?: object,
  ) => t.http[method](`/api/v1${path}`).set(auth(token)).send(body);

  it('computes batch, teacher and student figures from real records only', async () => {
    const f = await teachingFixture(t, admin, 2);
    const [a, b] = f.students;

    // Before anything happens, figures are empty (null), not invented.
    const empty = await api('get', '/analytics/teacher', f.teacherToken);
    expect(empty.status).toBe(200);
    expect(empty.body.batches).toEqual([
      expect.objectContaining({
        id: f.batch.id,
        students: 2,
        attendanceRate: null,
        examAveragePct: null,
        submissionRate: null,
      }),
    ]);

    // Attendance: one present, one absent (both were in the batch before the class).
    await t.prisma.batchStudent.updateMany({
      where: { batchId: f.batch.id },
      data: { joinedAt: new Date(Date.now() - 24 * HOUR) },
    });
    const session = await classAt(t, admin, f, new Date(Date.now() - 2 * HOUR));
    const marked = await api('put', `/attendance/sessions/${session.id}`, f.teacherToken, {
      records: [
        { studentId: a!.id, status: 'PRESENT' },
        { studentId: b!.id, status: 'ABSENT' },
      ],
    });
    expect(marked.body).toMatchObject({ canMark: true });

    // Assignment: A submits and is graded 15/20; B does not submit.
    const asg = await api('post', '/assignments', f.teacherToken, {
      batchId: f.batch.id,
      title: 'Worksheet one',
      instructions: 'Solve all questions',
      dueAt: new Date(Date.now() + 24 * HOUR).toISOString(),
      maxMarks: 20,
    });
    await api('post', `/assignments/${asg.body.id}/publish`, f.teacherToken);
    const sub = await api('put', `/assignments/${asg.body.id}/submission`, a!.token, {
      text: 'Answers',
    });
    await api(
      'patch',
      `/assignments/${asg.body.id}/submissions/${sub.body.id}/grade`,
      f.teacherToken,
      {
        marks: 15,
      },
    );
    // Let it fall due now, after both students had joined.
    await t.prisma.assignment.update({
      where: { id: asg.body.id },
      data: { dueAt: new Date(Date.now() - 1000) },
    });

    // Offline exam: A 80/100, B 60/100, results published.
    const exam = await api('post', '/exams', admin.token, {
      batchId: f.batch.id,
      title: 'Monthly test',
      mode: 'OFFLINE',
      startsAt: new Date(Date.now() - 3 * HOUR).toISOString(),
      endsAt: new Date(Date.now() + HOUR).toISOString(),
      maxMarks: 100,
      passMarks: 70,
    });
    expect(exam.status).toBe(201);
    await api('post', `/exams/${exam.body.id}/publish`, admin.token);
    expect(
      (
        await api('put', `/exams/${exam.body.id}/results`, admin.token, {
          marks: [
            { studentId: a!.id, score: 80 },
            { studentId: b!.id, score: 60 },
          ],
        })
      ).status,
    ).toBe(200);
    // Unpublished results are not counted yet.
    const before = await api('get', `/analytics/students/${a!.id}`, admin.token);
    expect(before.body.exams).toEqual([]);
    // The window closes (results can only be released afterwards).
    await t.prisma.exam.update({
      where: { id: exam.body.id },
      data: { endsAt: new Date(Date.now() - 60_000) },
    });
    expect((await api('post', `/exams/${exam.body.id}/results/publish`, admin.token)).status).toBe(
      200,
    );

    const teacher = await api('get', '/analytics/teacher', f.teacherToken);
    expect(teacher.body.batches[0]).toMatchObject({
      attendanceRate: 50,
      attendanceMarked: 2,
      examAveragePct: 70,
      submissionRate: 50,
      ungradedSubmissions: 0,
    });

    const me = await api('get', '/analytics/me', a!.token);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      attendance: { present: 1, absent: 0, rate: 100 },
      assignments: { due: 1, submitted: 1, submissionRate: 100, averageGradePct: 75 },
      exams: [expect.objectContaining({ title: 'Monthly test', score: 80, pct: 80, passed: true })],
    });
    const meB = await api('get', '/analytics/me', b!.token);
    expect(meB.body).toMatchObject({
      attendance: { absent: 1, rate: 0 },
      assignments: { due: 1, submitted: 0 },
      exams: [expect.objectContaining({ score: 60, passed: false })],
    });

    // Scoping: students cannot read each other; an unrelated teacher cannot read them.
    expect((await api('get', `/analytics/students/${b!.id}`, a!.token)).status).toBe(404);
    const other = await teachingFixture(t, admin, 0);
    expect((await api('get', `/analytics/students/${a!.id}`, other.teacherToken)).status).toBe(404);
    expect((await api('get', `/analytics/students/${a!.id}`, f.teacherToken)).status).toBe(200);
    expect((await api('get', '/analytics/institute', a!.token)).status).toBe(403);
    expect((await api('get', '/analytics/institute', f.teacherToken)).status).toBe(403);
    expect((await api('get', '/analytics/teacher', a!.token)).status).toBe(403);

    const inst = await api('get', '/analytics/institute?days=30', admin.token);
    expect(inst.status).toBe(200);
    expect(inst.body.counts.activeStudents).toBeGreaterThanOrEqual(2);
    expect(inst.body.batches).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: f.batch.id, attendanceRate: 50 })]),
    );
    expect((await api('get', '/analytics/institute?days=2', admin.token)).status).toBe(400);
  });

  it('exports CSV reports with spreadsheet-safe cells', async () => {
    const f = await teachingFixture(t, admin, 0);
    await t.prisma.batch.update({ where: { id: f.batch.id }, data: { name: '=HYPERLINK("x")' } });
    const csv = await t.http.get('/api/v1/analytics/reports/batches.csv').set(auth(admin.token));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('batch-performance.csv');
    expect(csv.text.split('\r\n')[0]).toBe(
      'Batch code,Batch,Course,Students,Attendance %,Attendance marks,Exam average %,Submission %,Ungraded submissions',
    );
    expect(csv.text).toContain(`"'=HYPERLINK(""x"")"`);
    for (const path of ['payments.csv', 'exam-results.csv']) {
      const r = await t.http.get(`/api/v1/analytics/reports/${path}`).set(auth(admin.token));
      expect(r.status).toBe(200);
    }
    expect(
      (await t.http.get('/api/v1/analytics/reports/batches.csv').set(auth(f.teacherToken))).status,
    ).toBe(403);
  });
});
