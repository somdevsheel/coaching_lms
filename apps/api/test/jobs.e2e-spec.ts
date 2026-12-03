import { MaintenanceScheduler } from '../src/jobs/scheduler';
import { auth, createTestApp, staffWithRoles, type TestApp } from './helpers';
import { teachingFixture } from './fixtures';

const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');
const istDate = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() + offsetDays * 86400_000),
  );

describe('Maintenance jobs (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;
  let jobs: MaintenanceScheduler;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await staffWithRoles(t, ['institute_admin']);
    jobs = t.app.get(MaintenanceScheduler);
  });
  afterAll(() => t.close());

  it('sends one reminder before the due date, then weekly while overdue', async () => {
    const f = await teachingFixture(t, admin, 1);
    const stu = f.students[0]!;
    const inv = await t.http
      .post('/api/v1/invoices')
      .set(auth(admin.token))
      .send({
        studentId: stu.id,
        title: 'Term fee',
        dueDate: istDate(2),
        lines: [{ description: 'Tuition', amountPaise: 500_000 }],
      });
    expect(inv.status).toBe(201);
    const mailsFor = () =>
      t.outbox.mail.filter((m) => m.to === stu.email && m.subject.includes(inv.body.invoiceNo));
    const before = mailsFor().length; // the "new invoice" email

    await jobs.run('fees.reminders');
    expect(mailsFor()).toHaveLength(before + 1);
    expect(mailsFor().at(-1)!.subject).toContain('Reminder');
    await jobs.run('fees.reminders');
    expect(mailsFor()).toHaveLength(before + 1);

    // Now overdue, last reminded 8 days ago → one overdue notice.
    await t.prisma.invoice.update({
      where: { id: inv.body.id },
      data: {
        dueDate: new Date(`${istDate(-3)}T00:00:00Z`),
        lastReminderAt: new Date(Date.now() - 8 * 86400_000),
      },
    });
    await jobs.run('fees.reminders');
    expect(mailsFor()).toHaveLength(before + 2);
    expect(mailsFor().at(-1)!.subject).toContain('Overdue');
    await jobs.run('fees.reminders');
    expect(mailsFor()).toHaveLength(before + 2);
  });

  it('removes stale unattached submission uploads but keeps submitted ones', async () => {
    const f = await teachingFixture(t, admin, 1);
    const stu = f.students[0]!;
    const a = await t.http
      .post('/api/v1/assignments')
      .set(auth(f.teacherToken))
      .send({
        batchId: f.batch.id,
        title: 'Homework 1',
        instructions: 'Solve the worksheet and upload it',
        dueAt: new Date(Date.now() + 86400_000).toISOString(),
        maxMarks: 5,
      });
    await t.http.post(`/api/v1/assignments/${a.body.id}/publish`).set(auth(f.teacherToken));
    const upload = () =>
      t.http
        .post(`/api/v1/assignments/${a.body.id}/attachments`)
        .set(auth(stu.token))
        .attach('file', PDF, { filename: 'a.pdf' });
    const kept = await upload();
    expect([a.status, kept.status]).toEqual([201, 201]);
    const orphan = await upload();
    await t.http
      .put(`/api/v1/assignments/${a.body.id}/submission`)
      .set(auth(stu.token))
      .send({ attachmentIds: [kept.body.id] });
    await t.prisma.mediaAsset.updateMany({
      where: { id: { in: [kept.body.id, orphan.body.id] } },
      data: { createdAt: new Date(Date.now() - 25 * 3600_000) },
    });

    expect(await jobs.run('media.cleanup-orphans')).toBeGreaterThanOrEqual(1);
    const rows = await t.prisma.mediaAsset.findMany({
      where: { id: { in: [kept.body.id, orphan.body.id] } },
    });
    expect(rows.find((r) => r.id === orphan.body.id)!.deletedAt).not.toBeNull();
    expect(rows.find((r) => r.id === kept.body.id)!.deletedAt).toBeNull();
  });

  it('rejects unknown job names', async () => {
    await expect(jobs.run('nope')).rejects.toThrow('Unknown maintenance job');
    expect(await jobs.run('exams.finalize-expired')).toBeGreaterThanOrEqual(0);
  });
});
