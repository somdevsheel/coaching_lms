import { activateInvited, auth, createTestApp, staffWithRoles, TestApp, uniq } from './helpers';

const code = (p: string) => `${p}${uniq('').toUpperCase()}`.slice(0, 20);

/** A Monday far enough in the future that tests never collide with "now". */
function futureMonday(weeksAhead: number): string {
  const d = new Date(Date.UTC(2030, 0, 7)); // 2030-01-07 is a Monday
  d.setUTCDate(d.getUTCDate() + 7 * weeksAhead);
  return d.toISOString().slice(0, 10);
}
let week = Math.floor(Math.random() * 400);
const ist = (date: string, time: string) => `${date}T${time}:00+05:30`;

describe('Institute administration workflows (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await staffWithRoles(t, ['institute_admin']);
  });
  afterAll(async () => {
    await t.close();
  });

  const post = (path: string, body: unknown, token = admin.token) =>
    t.http
      .post(`/api/v1${path}`)
      .set(auth(token))
      .send(body as object);

  async function setup() {
    const subject = await post('/subjects', { code: code('PHY'), name: 'Physics' });
    expect(subject.status).toBe(201);
    const course = await post('/courses', {
      code: code('JEE'),
      title: `JEE Main ${uniq()}`,
      priceInPaise: 4_500_000,
      subjectIds: [subject.body.id],
    });
    expect(course.status).toBe(201);
    const room = await post('/classrooms', { name: uniq('Room-'), capacity: 40 });
    expect(room.status).toBe(201);
    const batch = await post('/batches', {
      code: code('B'),
      name: 'Morning',
      courseId: course.body.id,
      classroomId: room.body.id,
      startDate: '2030-01-01',
      capacity: 2,
    });
    expect(batch.status).toBe(201);
    const teacherEmail = `${uniq('tch')}@test.local`;
    const teacher = await post('/teachers', {
      firstName: 'Meera',
      lastName: 'Iyer',
      email: teacherEmail,
      subjectIds: [subject.body.id],
      experienceYears: 8,
    });
    expect(teacher.status).toBe(201);
    const assign = await post(`/batches/${batch.body.id}/teachers`, {
      teacherId: teacher.body.id,
      subjectId: subject.body.id,
      isPrimary: true,
    });
    expect(assign.status).toBe(201);
    return {
      subject: subject.body,
      course: course.body,
      room: room.body,
      batch: batch.body,
      teacher: teacher.body,
      teacherEmail,
    };
  }

  it('creates course, subject, batch; admits students into the batch with capacity enforcement', async () => {
    const { course, batch } = await setup();
    expect(course.slug).toMatch(/^jee-main/);
    expect(course.status).toBe('DRAFT');
    const published = await t.http
      .patch(`/api/v1/courses/${course.id}/status`)
      .set(auth(admin.token))
      .send({ status: 'PUBLISHED' });
    expect(published.body.status).toBe('PUBLISHED');
    const catalog = await t.http.get(`/api/v1/courses/catalog/${course.id}`);
    expect(catalog.status).toBe(200);

    const emails = [1, 2, 3].map(() => `${uniq('adm')}@test.local`);
    const mk = (n: number) =>
      post('/students', {
        firstName: `Student${n}`,
        lastName: 'Test',
        email: emails[n - 1],
        status: 'ADMITTED',
        courseId: course.id,
        batchId: batch.id,
        guardians: [
          { name: 'Parent', relation: 'Mother', phone: '9876543210', isEmergencyContact: true },
        ],
        address: {
          line1: '1 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
        },
      });
    const s1 = await mk(1);
    expect(s1.status).toBe(201);
    expect(s1.body.studentCode).toMatch(/^STU/);
    expect(s1.body.admissions[0].applicationNo).toMatch(/^ADM/);
    expect(s1.body.guardians[0].phone).toBe('+919876543210');
    expect(s1.body.batches).toHaveLength(1);
    expect(s1.body.enrollments[0].course.id).toBe(course.id);
    expect((await mk(2)).status).toBe(201);

    // Batch capacity is 2: the third admission into it fails atomically (no orphan student or user).
    const s3 = await mk(3);
    expect(s3.status).toBe(409);
    expect(await t.prisma.user.count({ where: { email: emails[2] } })).toBe(0);

    const roster = await t.http.get(`/api/v1/batches/${batch.id}/students`).set(auth(admin.token));
    expect(roster.body.total).toBe(2);
  });

  it('enforces the admission status workflow', async () => {
    const s = await post('/students', {
      firstName: 'Flow',
      lastName: 'Test',
      email: `${uniq('flow')}@test.local`,
      status: 'INQUIRY',
    });
    const id = s.body.id;
    const bad = await post(`/students/${id}/status`, { status: 'ACTIVE' });
    expect(bad.status).toBe(400);
    for (const status of ['APPLICATION_SUBMITTED', 'UNDER_REVIEW', 'ADMITTED', 'ACTIVE']) {
      const r = await post(`/students/${id}/status`, { status });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe(status);
    }
    const history = await t.http
      .get(`/api/v1/students/${id}/status-history`)
      .set(auth(admin.token));
    expect(history.body.map((h: { toStatus: string }) => h.toStatus)).toEqual([
      'INQUIRY',
      'APPLICATION_SUBMITTED',
      'UNDER_REVIEW',
      'ADMITTED',
      'ACTIVE',
    ]);
    const after = await t.prisma.student.findUniqueOrThrow({ where: { id } });
    expect(after.admissionDate).not.toBeNull();
  });

  it('teacher sees only assigned batches and their rosters', async () => {
    const a = await setup();
    const b = await setup();
    const token = await activateInvited(t, a.teacherEmail);
    const mine = await t.http.get('/api/v1/batches').set(auth(token));
    expect(mine.status).toBe(200);
    expect(mine.body.items.map((x: { id: string }) => x.id)).toEqual([a.batch.id]);
    expect(
      (await t.http.get(`/api/v1/batches/${a.batch.id}/students`).set(auth(token))).status,
    ).toBe(200);
    expect(
      (await t.http.get(`/api/v1/batches/${b.batch.id}/students`).set(auth(token))).status,
    ).toBe(404);
    expect((await t.http.get(`/api/v1/batches/${b.batch.id}`).set(auth(token))).status).toBe(404);
  });

  it('schedules classes and prevents double-booking of teachers, classrooms and batches', async () => {
    const a = await setup();
    const date = futureMonday(week++);
    const base = {
      batchId: a.batch.id,
      teacherId: a.teacher.id,
      subjectId: a.subject.id,
      classroomId: a.room.id,
    };
    const first = await post('/timetable/sessions', {
      ...base,
      startsAt: ist(date, '09:00'),
      endsAt: ist(date, '10:00'),
    });
    expect(first.status).toBe(201);
    expect(first.body.startsAt).toBe(`${date}T03:30:00.000Z`);

    // Back-to-back is fine.
    expect(
      (
        await post('/timetable/sessions', {
          ...base,
          startsAt: ist(date, '10:00'),
          endsAt: ist(date, '11:00'),
        })
      ).status,
    ).toBe(201);

    // Overlap: same teacher/batch/room.
    const clash = await post('/timetable/sessions', {
      ...base,
      startsAt: ist(date, '09:30'),
      endsAt: ist(date, '10:30'),
    });
    expect(clash.status).toBe(409);
    expect(clash.body.details.conflicts.map((c: { kind: string }) => c.kind)).toEqual(
      expect.arrayContaining(['teacher', 'classroom', 'batch']),
    );

    // A different batch+teacher cannot use the same room at the same time.
    const other = await setup();
    const roomClash = await post('/timetable/sessions', {
      batchId: other.batch.id,
      teacherId: other.teacher.id,
      classroomId: a.room.id,
      startsAt: ist(date, '09:15'),
      endsAt: ist(date, '09:45'),
    });
    expect(roomClash.status).toBe(409);
    expect(roomClash.body.message).toMatch(/classroom/);

    // Dry-run conflict check.
    const check = await post('/timetable/check', {
      ...base,
      startsAt: ist(date, '09:30'),
      endsAt: ist(date, '09:45'),
    });
    expect(check.status).toBe(200);
    expect(check.body.ok).toBe(false);
  });

  it('the database rejects concurrent double-bookings that race past the application check', async () => {
    const a = await setup();
    const date = futureMonday(week++);
    const body = {
      batchId: a.batch.id,
      teacherId: a.teacher.id,
      classroomId: a.room.id,
      startsAt: ist(date, '14:00'),
      endsAt: ist(date, '15:00'),
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => post('/timetable/sessions', body)),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(4);
  });

  it('creates recurring weekly classes, rejects conflicting series, reschedules, substitutes and cancels', async () => {
    const a = await setup();
    const from = futureMonday(week);
    week += 3;
    const to = new Date(Date.parse(from) + 13 * 86400_000).toISOString().slice(0, 10); // two weeks
    const series = await post('/timetable/recurring', {
      batchId: a.batch.id,
      teacherId: a.teacher.id,
      subjectId: a.subject.id,
      classroomId: a.room.id,
      weekdays: [1, 3, 5],
      startTime: '16:00',
      endTime: '17:30',
      fromDate: from,
      toDate: to,
    });
    expect(series.status).toBe(201);
    expect(series.body.sessionsCreated).toBe(6);

    const overlapping = await post('/timetable/recurring', {
      batchId: a.batch.id,
      teacherId: a.teacher.id,
      mode: 'ONLINE',
      weekdays: [3],
      startTime: '17:00',
      endTime: '18:00',
      fromDate: from,
      toDate: to,
    });
    expect(overlapping.status).toBe(409);

    const list = await t.http
      .get(
        `/api/v1/timetable?from=${encodeURIComponent(ist(from, '00:00'))}&to=${encodeURIComponent(ist(to, '23:59'))}&batchId=${a.batch.id}`,
      )
      .set(auth(admin.token));
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(6);
    const [s1, s2] = list.body;

    // Reschedule onto another session's slot -> conflict; onto a free slot -> ok.
    const clash = await t.http
      .patch(`/api/v1/timetable/sessions/${s1.id}/reschedule`)
      .set(auth(admin.token))
      .send({ startsAt: s2.startsAt, endsAt: s2.endsAt });
    expect(clash.status).toBe(409);
    const moved = await t.http
      .patch(`/api/v1/timetable/sessions/${s1.id}/reschedule`)
      .set(auth(admin.token))
      .send({
        startsAt: ist(from, '18:00'),
        endsAt: ist(from, '19:00'),
        reason: 'Teacher request',
      });
    expect(moved.status).toBe(200);

    // Substitute teacher (must be free at that time).
    const sub = await post('/teachers', {
      firstName: 'Sub',
      lastName: 'Teacher',
      email: `${uniq('sub')}@test.local`,
    });
    const subbed = await t.http
      .patch(`/api/v1/timetable/sessions/${s2.id}/substitute`)
      .set(auth(admin.token))
      .send({ teacherId: sub.body.id });
    expect(subbed.status).toBe(200);
    expect(subbed.body.teacher.id).toBe(sub.body.id);
    expect(subbed.body.substituteForTeacherId).toBe(a.teacher.id);

    // Cancel frees the slot for a new class.
    const cancelled = await post(`/timetable/sessions/${s1.id}/cancel`, { reason: 'Holiday' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect(
      (
        await post('/timetable/sessions', {
          batchId: a.batch.id,
          teacherId: a.teacher.id,
          classroomId: a.room.id,
          startsAt: ist(from, '18:00'),
          endsAt: ist(from, '19:00'),
        })
      ).status,
    ).toBe(201);

    // Teacher's own timetable.
    const teacherToken = await activateInvited(t, a.teacherEmail);
    const mine = await t.http
      .get(
        `/api/v1/timetable/me?from=${encodeURIComponent(ist(from, '00:00'))}&to=${encodeURIComponent(ist(to, '23:59'))}`,
      )
      .set(auth(teacherToken));
    expect(mine.status).toBe(200);
    expect(mine.body.every((s: { teacher: { id: string } }) => s.teacher.id === a.teacher.id)).toBe(
      true,
    );
  });

  it('rejects scheduling a teacher who is not assigned to the batch', async () => {
    const a = await setup();
    const outsider = await post('/teachers', {
      firstName: 'Out',
      lastName: 'Sider',
      email: `${uniq('out')}@test.local`,
    });
    const date = futureMonday(week++);
    const res = await post('/timetable/sessions', {
      batchId: a.batch.id,
      teacherId: outsider.body.id,
      mode: 'ONLINE',
      startsAt: ist(date, '08:00'),
      endsAt: ist(date, '09:00'),
    });
    expect(res.status).toBe(400);
  });

  it('imports students from CSV: dry run reports errors; valid file is committed atomically', async () => {
    const a = await setup();
    const header = 'firstName,lastName,email,phone,batchCode,status';
    const e1 = `${uniq('csv')}@test.local`;
    const e2 = `${uniq('csv')}@test.local`;
    const bad = `${header}\nAnu,"Sharma, Jr",${e1},,${a.batch.code},ADMITTED\n,Missing,not-an-email,,UNKNOWN,ADMITTED\n`;
    const dry = await post('/students/import', { csv: bad, dryRun: true });
    expect(dry.status).toBe(201);
    expect(dry.body.valid).toBe(false);
    expect(dry.body.errors.length).toBeGreaterThan(0);
    expect(await t.prisma.user.count({ where: { email: e1 } })).toBe(0);

    const good = `${header}\nAnu,"Sharma, Jr",${e1},,${a.batch.code},ADMITTED\nVik,Rao,${e2},,${a.batch.code},ADMITTED\n`;
    expect((await post('/students/import', { csv: good, dryRun: true })).body).toMatchObject({
      valid: true,
      rows: 2,
    });
    const commit = await post('/students/import', { csv: good, dryRun: false });
    expect(commit.body).toMatchObject({ valid: true, created: 2 });
    const anu = await t.prisma.user.findUniqueOrThrow({
      where: { email: e1 },
      include: { profile: true, student: { include: { batches: true } } },
    });
    expect(anu.profile?.lastName).toBe('Sharma, Jr');
    expect(anu.student?.batches).toHaveLength(1);

    // Re-importing the same file is rejected (already registered) and changes nothing.
    const again = await post('/students/import', { csv: good, dryRun: false });
    expect(again.body.valid).toBe(false);
  });

  it('students see their own batch timetable only', async () => {
    const a = await setup();
    const email = `${uniq('tt')}@test.local`;
    const s = await post('/students', {
      firstName: 'T',
      lastName: 'T',
      email,
      status: 'ADMITTED',
      batchId: a.batch.id,
      courseId: a.course.id,
    });
    expect(s.status).toBe(201);
    const date = futureMonday(week++);
    await post('/timetable/sessions', {
      batchId: a.batch.id,
      teacherId: a.teacher.id,
      mode: 'ONLINE',
      startsAt: ist(date, '07:00'),
      endsAt: ist(date, '08:00'),
    });
    const token = await activateInvited(t, email);
    const res = await t.http
      .get(
        `/api/v1/timetable?from=${encodeURIComponent(ist(date, '00:00'))}&to=${encodeURIComponent(ist(date, '23:59'))}`,
      )
      .set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body.every((x: { batch: { id: string } }) => x.batch.id === a.batch.id)).toBe(true);
  });
});
