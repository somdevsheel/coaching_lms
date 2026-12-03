import { activateInvited, auth, staffWithRoles, uniq, type TestApp } from './helpers';

export const code = (p: string) => `${p}${uniq('').toUpperCase()}`.slice(0, 20);

type Admin = Awaited<ReturnType<typeof staffWithRoles>>;

/**
 * A batch with a subject, an activated teacher assigned to it and `students` activated students.
 * Everything goes through the public API, like a real institute would set it up.
 */
export async function teachingFixture(t: TestApp, admin: Admin, students = 2) {
  const post = async (path: string, body: unknown) => {
    const res = await t.http
      .post(`/api/v1${path}`)
      .set(auth(admin.token))
      .send(body as object);
    if (res.status !== 201) throw new Error(`${path}: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };
  const subject = await post('/subjects', { code: code('SUB'), name: 'Chemistry' });
  const course = await post('/courses', {
    code: code('CRS'),
    title: `Course ${uniq()}`,
    priceInPaise: 1_000_000,
    subjectIds: [subject.id],
  });
  const batch = await post('/batches', {
    code: code('B'),
    name: 'Evening',
    courseId: course.id,
    startDate: '2024-01-01',
  });
  const teacherEmail = `${uniq('tch')}@test.local`;
  const teacher = await post('/teachers', {
    firstName: 'Ravi',
    lastName: 'Kumar',
    email: teacherEmail,
    subjectIds: [subject.id],
  });
  await post(`/batches/${batch.id}/teachers`, { teacherId: teacher.id, subjectId: subject.id });
  const teacherToken = await activateInvited(t, teacherEmail);

  const studentList: { id: string; email: string; token: string }[] = [];
  for (let i = 0; i < students; i++) {
    const email = `${uniq('stu')}@test.local`;
    const s = await post('/students', {
      firstName: `Learner${i}`,
      lastName: 'Test',
      email,
      status: 'ACTIVE',
      courseId: course.id,
      batchId: batch.id,
    });
    studentList.push({ id: s.id, email, token: await activateInvited(t, email) });
  }
  return { subject, course, batch, teacher, teacherToken, students: studentList, post };
}

/** Creates a class session for the fixture's batch at an explicit time. */
export async function classAt(
  t: TestApp,
  admin: Admin,
  f: Awaited<ReturnType<typeof teachingFixture>>,
  startsAt: Date,
  minutes = 60,
) {
  const res = await t.http
    .post('/api/v1/timetable/sessions')
    .set(auth(admin.token))
    .send({
      batchId: f.batch.id,
      teacherId: f.teacher.id,
      subjectId: f.subject.id,
      mode: 'ONLINE',
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + minutes * 60_000).toISOString(),
    });
  if (res.status !== 201) throw new Error(`session: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string };
}
