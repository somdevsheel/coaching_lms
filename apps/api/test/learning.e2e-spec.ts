import { auth, createTestApp, staffWithRoles, type TestApp } from './helpers';
import { classAt, teachingFixture } from './fixtures';

const HOUR = 3600_000;

describe('Attendance, assignments and exams (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;
  let manager: Awaited<ReturnType<typeof staffWithRoles>>;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await staffWithRoles(t, ['institute_admin']);
    manager = await staffWithRoles(t, ['academic_manager']);
  });
  afterAll(() => t.close());

  const api = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    token: string,
    body?: object,
  ) => t.http[method](`/api/v1${path}`).set(auth(token)).send(body);

  describe('attendance', () => {
    it('lets the class teacher mark within the window and computes percentages', async () => {
      const f = await teachingFixture(t, admin, 2);
      const [a, b] = f.students;
      const session = await classAt(t, admin, f, new Date(Date.now() - HOUR));

      const sheet = await api('get', `/attendance/sessions/${session.id}`, f.teacherToken);
      expect(sheet.status).toBe(200);
      expect(sheet.body.canMark).toBe(true);
      expect(sheet.body.students).toHaveLength(2);

      const marked = await api('put', `/attendance/sessions/${session.id}`, f.teacherToken, {
        records: [
          { studentId: a!.id, status: 'PRESENT' },
          { studentId: b!.id, status: 'ABSENT', note: 'unwell' },
        ],
      });
      expect(marked.status).toBe(200);
      expect(
        marked.body.students.find((s: { studentId: string }) => s.studentId === b!.id).status,
      ).toBe('ABSENT');

      const mine = await api('get', '/attendance/me', b!.token);
      expect(mine.status).toBe(200);
      expect(mine.body.summary).toMatchObject({ total: 1, absent: 1, percentage: 0 });

      const report = await api('get', `/attendance/batches/${f.batch.id}`, f.teacherToken);
      expect(report.status).toBe(200);
      expect(
        report.body.students.find((s: { studentId: string }) => s.studentId === a!.id).percentage,
      ).toBe(100);

      // Students can't see each other or mark.
      expect((await api('get', `/attendance/students/${a!.id}`, b!.token)).status).toBe(404);
      expect(
        (
          await api('put', `/attendance/sessions/${session.id}`, b!.token, {
            records: [{ studentId: b!.id, status: 'PRESENT' }],
          })
        ).status,
      ).toBe(404);
    });

    it('rejects strangers, outsiders and closed windows; corrections need permission and a reason', async () => {
      const f = await teachingFixture(t, admin, 1);
      const other = await teachingFixture(t, admin, 1);
      const old = await classAt(t, admin, f, new Date(Date.now() - 72 * HOUR));
      const stu = f.students[0]!;
      // Only students who were in the batch at the time of the class can be marked.
      const markAsJoined = () =>
        t.prisma.batchStudent.updateMany({
          where: { batchId: f.batch.id },
          data: { joinedAt: new Date(Date.now() - 30 * 24 * HOUR) },
        });

      // Another batch's teacher cannot even see the sheet.
      expect((await api('get', `/attendance/sessions/${old.id}`, other.teacherToken)).status).toBe(
        404,
      );

      const late = await api('put', `/attendance/sessions/${old.id}`, f.teacherToken, {
        records: [{ studentId: stu.id, status: 'PRESENT' }],
      });
      expect(late.status).toBe(403);

      const noReason = await api('put', `/attendance/sessions/${old.id}`, manager.token, {
        records: [{ studentId: stu.id, status: 'PRESENT' }],
      });
      expect(noReason.status).toBe(400);

      const outsider = await api('put', `/attendance/sessions/${old.id}`, manager.token, {
        records: [{ studentId: other.students[0]!.id, status: 'PRESENT' }],
        correctionReason: 'Register was lost',
      });
      expect(outsider.status).toBe(400);

      const notYetMember = await api('put', `/attendance/sessions/${old.id}`, manager.token, {
        records: [{ studentId: stu.id, status: 'EXCUSED' }],
        correctionReason: 'Medical certificate submitted',
      });
      expect(notYetMember.status).toBe(400);
      await markAsJoined();

      const fixed = await api('put', `/attendance/sessions/${old.id}`, manager.token, {
        records: [{ studentId: stu.id, status: 'EXCUSED' }],
        correctionReason: 'Medical certificate submitted',
      });
      expect(fixed.status).toBe(200);
      const row = await t.prisma.attendanceRecord.findFirstOrThrow({
        where: { classSessionId: old.id },
      });
      expect(row.correctionReason).toBe('Medical certificate submitted');
      const audit = await t.prisma.auditLog.findFirst({
        where: { entityId: old.id, action: 'attendance.corrected' },
      });
      expect(audit).not.toBeNull();
    });
  });

  describe('assignments', () => {
    it('runs draft → publish → submit → grade with scoping and late rules', async () => {
      const f = await teachingFixture(t, admin, 2);
      const [a, b] = f.students;
      const created = await api('post', '/assignments', f.teacherToken, {
        batchId: f.batch.id,
        subjectId: f.subject.id,
        title: 'Mole concept worksheet',
        instructions: 'Solve questions 1-10.',
        dueAt: new Date(Date.now() + 24 * HOUR).toISOString(),
        maxMarks: 20,
      });
      expect(created.status).toBe(201);
      const id = created.body.id;

      // Drafts are invisible to students.
      expect((await api('get', `/assignments/${id}`, a!.token)).status).toBe(404);
      expect(
        (await api('put', `/assignments/${id}/submission`, a!.token, { text: 'x' })).status,
      ).toBe(404);

      expect((await api('post', `/assignments/${id}/publish`, f.teacherToken)).status).toBe(200);
      const mine = await api('get', '/assignments/me', a!.token);
      expect(mine.body.map((x: { id: string }) => x.id)).toContain(id);

      const sub = await api('put', `/assignments/${id}/submission`, a!.token, {
        text: 'My answers',
      });
      expect(sub.status).toBe(200);
      expect(sub.body.late).toBe(false);

      const list = await api('get', `/assignments/${id}/submissions`, f.teacherToken);
      expect(list.body.rows).toHaveLength(2);
      expect(
        list.body.rows.find((r: { studentId: string }) => r.studentId === b!.id).submission,
      ).toBeNull();

      expect(
        (
          await api(
            'patch',
            `/assignments/${id}/submissions/${sub.body.id}/grade`,
            f.teacherToken,
            { marks: 25 },
          )
        ).status,
      ).toBe(400);
      const graded = await api(
        'patch',
        `/assignments/${id}/submissions/${sub.body.id}/grade`,
        f.teacherToken,
        { marks: 18, feedback: 'Good' },
      );
      expect(graded.status).toBe(200);
      expect(
        (await api('put', `/assignments/${id}/submission`, a!.token, { text: 'changed' })).status,
      ).toBe(409);

      // A student cannot grade, and another teacher cannot see submissions.
      expect((await api('get', `/assignments/${id}/submissions`, b!.token)).status).toBe(404);
      const other = await teachingFixture(t, admin, 0);
      expect((await api('get', `/assignments/${id}/submissions`, other.teacherToken)).status).toBe(
        404,
      );

      // Past due without allowLate is rejected.
      await t.prisma.assignment.update({
        where: { id },
        data: { dueAt: new Date(Date.now() - HOUR) },
      });
      expect(
        (await api('put', `/assignments/${id}/submission`, b!.token, { text: 'late' })).status,
      ).toBe(409);
      await t.prisma.assignment.update({ where: { id }, data: { allowLate: true } });
      const lateSub = await api('put', `/assignments/${id}/submission`, b!.token, { text: 'late' });
      expect(lateSub.status).toBe(200);
      expect(lateSub.body.late).toBe(true);
    });
  });

  describe('exams', () => {
    async function onlineExam(
      f: Awaited<ReturnType<typeof teachingFixture>>,
      opts: { start?: number; end?: number } = {},
    ) {
      const exam = await api('post', '/exams', f.teacherToken, {
        batchId: f.batch.id,
        subjectId: f.subject.id,
        title: 'Unit test 1',
        mode: 'ONLINE',
        startsAt: new Date(Date.now() + (opts.start ?? -60_000)).toISOString(),
        endsAt: new Date(Date.now() + (opts.end ?? HOUR)).toISOString(),
        durationMinutes: 30,
        passMarks: 4,
      });
      expect(exam.status).toBe(201);
      const id = exam.body.id as string;
      const q = (body: object) => api('post', `/exams/${id}/questions`, f.teacherToken, body);
      const q1 = await q({
        type: 'SINGLE_CHOICE',
        text: 'Avogadro number order?',
        options: [
          { id: 'a', text: '10^23' },
          { id: 'b', text: '10^20' },
        ],
        correctOptionIds: ['a'],
        marks: 4,
        negativeMarks: 1,
      });
      expect(q1.status).toBe(201);
      const q2 = await q({
        type: 'NUMERIC',
        text: 'Molar mass of water (g/mol)?',
        numericAnswer: 18,
        numericTolerance: 0.1,
        marks: 4,
      });
      const q3 = await q({ type: 'SHORT_TEXT', text: 'Define a mole.', marks: 2 });
      const bad = await q({
        type: 'SINGLE_CHOICE',
        text: 'x',
        options: [
          { id: 'a', text: '1' },
          { id: 'b', text: '2' },
        ],
        correctOptionIds: ['z'],
        marks: 1,
      });
      expect(bad.status).toBe(400);
      return { id, q1: q1.body.id as string, q2: q2.body.id as string, q3: q3.body.id as string };
    }

    it('times, auto-grades, hand-grades and publishes an online exam without leaking answers', async () => {
      const f = await teachingFixture(t, admin, 2);
      const [a, b] = f.students;
      const exam = await onlineExam(f);

      expect((await api('post', `/exams/${exam.id}/start`, a!.token)).status).toBe(404); // draft
      const published = await api('post', `/exams/${exam.id}/publish`, f.teacherToken);
      expect(published.status).toBe(200);
      expect(published.body.maxMarks).toBe('10');
      expect(
        (
          await api('post', `/exams/${exam.id}/questions`, f.teacherToken, {
            type: 'SHORT_TEXT',
            text: 'late',
            marks: 1,
          })
        ).status,
      ).toBe(409);

      const paper = await api('post', `/exams/${exam.id}/start`, a!.token);
      expect(paper.status).toBe(200);
      expect(paper.body.questions).toHaveLength(3);
      expect(JSON.stringify(paper.body)).not.toContain('answerKey');
      expect(JSON.stringify(paper.body)).not.toContain('correct');

      const save = await api('put', `/exams/${exam.id}/answers`, a!.token, {
        answers: [
          { questionId: exam.q1, optionIds: ['a'] },
          { questionId: exam.q2, value: 18.05 },
          { questionId: exam.q3, text: 'Amount containing 6.022e23 entities' },
        ],
      });
      expect(save.status).toBe(200);
      expect(
        (
          await api('put', `/exams/${exam.id}/answers`, a!.token, {
            answers: [{ questionId: exam.q1, optionIds: ['zz'] }],
          })
        ).status,
      ).toBe(400);
      expect((await api('post', `/exams/${exam.id}/submit`, a!.token)).body.status).toBe(
        'SUBMITTED',
      );
      expect((await api('post', `/exams/${exam.id}/start`, a!.token)).status).toBe(409);

      // b answers wrongly and runs out of time; the attempt is auto-submitted.
      await api('post', `/exams/${exam.id}/start`, b!.token);
      await api('put', `/exams/${exam.id}/answers`, b!.token, {
        answers: [{ questionId: exam.q1, optionIds: ['b'] }],
      });
      await t.prisma.examAttempt.updateMany({
        where: { examId: exam.id, studentId: b!.id },
        data: { deadlineAt: new Date(Date.now() - 60_000) },
      });
      const expired = await api('put', `/exams/${exam.id}/answers`, b!.token, {
        answers: [{ questionId: exam.q1, optionIds: ['a'] }],
      });
      expect(expired.status).toBe(409);

      const results = await api('get', `/exams/${exam.id}/results`, f.teacherToken);
      const rowA = results.body.rows.find((r: { studentId: string }) => r.studentId === a!.id);
      const rowB = results.body.rows.find((r: { studentId: string }) => r.studentId === b!.id);
      expect(rowA.status).toBe('SUBMITTED'); // short answer pending
      expect(rowB).toMatchObject({ status: 'GRADED', score: -1 });

      await t.prisma.exam.update({
        where: { id: exam.id },
        data: { endsAt: new Date(Date.now() - 1000), startsAt: new Date(Date.now() - 2 * HOUR) },
      });
      const early = await api('post', `/exams/${exam.id}/results/publish`, f.teacherToken);
      expect(early.status).toBe(409); // a's short answer still ungraded

      const overGrade = await api(
        'patch',
        `/exams/${exam.id}/attempts/${rowA.attemptId}/grade`,
        f.teacherToken,
        { awards: [{ questionId: exam.q3, marks: 3 }] },
      );
      expect(overGrade.status).toBe(400);
      const graded = await api(
        'patch',
        `/exams/${exam.id}/attempts/${rowA.attemptId}/grade`,
        f.teacherToken,
        { awards: [{ questionId: exam.q3, marks: 1.5 }] },
      );
      expect(graded.status).toBe(200);
      expect(graded.body).toMatchObject({ status: 'GRADED', score: 9.5 });

      expect((await api('get', `/exams/${exam.id}/my-result`, a!.token)).status).toBe(409);
      expect((await api('post', `/exams/${exam.id}/results/publish`, f.teacherToken)).status).toBe(
        200,
      );
      const result = await api('get', `/exams/${exam.id}/my-result`, a!.token);
      expect(result.body).toMatchObject({ score: 9.5, rank: 1, outOf: 2, passed: true });
      expect(result.body.questions[0].answerKey).toEqual(['a']);
      const resultB = await api('get', `/exams/${exam.id}/my-result`, b!.token);
      expect(resultB.body).toMatchObject({ score: -1, rank: 2, passed: false });
    });

    it('enforces the exam window and single attempts under concurrency', async () => {
      const f = await teachingFixture(t, admin, 1);
      const stu = f.students[0]!;
      const future = await onlineExam(f, { start: HOUR, end: 2 * HOUR });
      await api('post', `/exams/${future.id}/publish`, f.teacherToken);
      expect((await api('post', `/exams/${future.id}/start`, stu.token)).status).toBe(409);

      const now = await onlineExam(f);
      await api('post', `/exams/${now.id}/publish`, f.teacherToken);
      const starts = await Promise.all(
        Array.from({ length: 4 }, () => api('post', `/exams/${now.id}/start`, stu.token)),
      );
      expect(starts.every((r) => r.status === 200)).toBe(true);
      expect(await t.prisma.examAttempt.count({ where: { examId: now.id } })).toBe(1);
      const deadline = new Date(starts[0]!.body.deadlineAt).getTime();
      expect(deadline - Date.now()).toBeLessThanOrEqual(30 * 60_000);
    });

    it('records offline marks with validation and ranks', async () => {
      const f = await teachingFixture(t, admin, 2);
      const [a, b] = f.students;
      const exam = await api('post', '/exams', manager.token, {
        batchId: f.batch.id,
        title: 'Half-yearly (paper)',
        mode: 'OFFLINE',
        startsAt: new Date(Date.now() - 3 * HOUR).toISOString(),
        endsAt: new Date(Date.now() + HOUR).toISOString(),
        maxMarks: 100,
      });
      expect(exam.status).toBe(201);
      const id = exam.body.id;
      expect(
        (
          await api('put', `/exams/${id}/results`, manager.token, {
            marks: [{ studentId: a!.id, score: 70 }],
          })
        ).status,
      ).toBe(409);
      await api('post', `/exams/${id}/publish`, manager.token);
      expect(
        (
          await api('put', `/exams/${id}/results`, manager.token, {
            marks: [{ studentId: a!.id, score: 101 }],
          })
        ).status,
      ).toBe(400);
      const rec = await api('put', `/exams/${id}/results`, f.teacherToken, {
        marks: [
          { studentId: a!.id, score: 70, remarks: 'Good' },
          { studentId: b!.id, score: 85 },
        ],
      });
      expect(rec.status).toBe(200);
      expect(rec.body.stats).toMatchObject({ attempted: 2, average: 77.5, highest: 85 });
      expect((await api('post', `/exams/${id}/results/publish`, manager.token)).status).toBe(200);
      const res = await api('get', `/exams/${id}/my-result`, a!.token);
      expect(res.body).toMatchObject({ score: 70, rank: 2, remarks: 'Good' });
    });
  });
});
