/**
 * DEVELOPMENT-ONLY demo data, so dashboards have something to show on a local machine.
 *
 * Everything it creates is labelled as demo: codes start with DEMO-, every person's last name is
 * "Demo", emails end in @demo.test, and invoice titles say "(demo)". It refuses to run when
 * NODE_ENV is production or staging, or when the database is not on localhost.
 *
 *   pnpm --filter @cip/api demo:data          # create (skips if already present)
 *   pnpm --filter @cip/api demo:data --reset  # remove demo records, then create again
 */
import { Prisma, PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();
const DEMO_PASSWORD = 'DemoPass12345';
const DAY = 86400_000;
const IST = 330 * 60_000;

// Deterministic PRNG so repeated runs produce the same data.
let seed = 20261204;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
};
const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]!;

/** A UTC instant for an IST wall-clock time `daysAgo` days back. */
function istAt(daysAgo: number, hour: number, minute = 0): Date {
  const nowIst = new Date(Date.now() + IST);
  const d = Date.UTC(
    nowIst.getUTCFullYear(),
    nowIst.getUTCMonth(),
    nowIst.getUTCDate() - daysAgo,
    hour,
    minute,
  );
  return new Date(d - IST);
}

const FIRST = [
  'Aarav',
  'Diya',
  'Vihaan',
  'Ananya',
  'Arjun',
  'Isha',
  'Kabir',
  'Meera',
  'Reyansh',
  'Saanvi',
  'Aditya',
  'Kavya',
  'Rohan',
  'Nisha',
  'Krish',
  'Tara',
  'Dev',
  'Riya',
  'Aryan',
  'Pooja',
  'Ishaan',
  'Sneha',
  'Yash',
  'Aisha',
];

function guard(): void {
  const env = process.env.NODE_ENV ?? 'development';
  if (env === 'production' || env === 'staging')
    throw new Error(`Refusing to load demo data with NODE_ENV=${env}`);
  const url = process.env.DATABASE_URL ?? '';
  const host = url.match(/@([^:/?]+)/)?.[1];
  if (!host || !['127.0.0.1', 'localhost', '::1'].includes(host))
    throw new Error('Refusing to load demo data into a database that is not on localhost');
}

async function reset(): Promise<void> {
  const students = await prisma.student.findMany({
    where: { studentCode: { startsWith: 'DEMO-' } },
    select: { id: true },
  });
  const ids = students.map((s) => s.id);
  const courses = (
    await prisma.course.findMany({ where: { code: { startsWith: 'DEMO-' } }, select: { id: true } })
  ).map((c) => c.id);
  const batches = (
    await prisma.batch.findMany({ where: { code: { startsWith: 'DEMO-' } }, select: { id: true } })
  ).map((b) => b.id);
  await prisma.$transaction([
    prisma.payment.deleteMany({ where: { studentId: { in: ids } } }),
    prisma.invoiceLine.deleteMany({ where: { invoice: { studentId: { in: ids } } } }),
    prisma.invoice.deleteMany({ where: { studentId: { in: ids } } }),
    prisma.classSession.deleteMany({ where: { batchId: { in: batches } } }),
    prisma.assignment.deleteMany({ where: { batchId: { in: batches } } }),
    prisma.exam.deleteMany({ where: { batchId: { in: batches } } }),
    prisma.batch.deleteMany({ where: { id: { in: batches } } }),
    prisma.courseModule.deleteMany({ where: { courseId: { in: courses } } }),
    prisma.courseSubject.deleteMany({ where: { courseId: { in: courses } } }),
    prisma.courseTeacher.deleteMany({ where: { courseId: { in: courses } } }),
    prisma.studentEnrollment.deleteMany({ where: { courseId: { in: courses } } }),
    prisma.course.deleteMany({ where: { id: { in: courses } } }),
    prisma.subject.deleteMany({ where: { code: { startsWith: 'DEMO-' } } }),
    prisma.student.deleteMany({ where: { id: { in: ids } } }),
    prisma.teacher.deleteMany({ where: { employeeCode: { startsWith: 'DEMO-' } } }),
    prisma.user.deleteMany({ where: { email: { endsWith: '@demo.test' } } }),
  ]);
  console.log('Removed existing demo records.');
}

async function main(): Promise<void> {
  guard();
  if (process.argv.includes('--reset')) await reset();
  if (await prisma.subject.findUnique({ where: { code: 'DEMO-PHY' } })) {
    console.log('Demo data already present. Use --reset to recreate it.');
    return;
  }

  const passwordHash = await argon2.hash(DEMO_PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  const role = async (key: string) => (await prisma.role.findUniqueOrThrow({ where: { key } })).id;
  const [teacherRole, studentRole] = [await role('teacher'), await role('student')];

  // ---------------------------------------------------------------- catalogue
  const subjects = await Promise.all(
    [
      ['DEMO-PHY', 'Physics'],
      ['DEMO-CHE', 'Chemistry'],
      ['DEMO-MAT', 'Mathematics'],
    ].map(([code, name]) =>
      prisma.subject.create({ data: { code: code!, name: `${name} (demo)` } }),
    ),
  );
  const courseDefs = [
    { code: 'DEMO-JEE', title: 'JEE Foundation (demo)', subjects: [0, 1, 2], price: 4_800_000 },
    {
      code: 'DEMO-NEET',
      title: 'NEET Biology & Chemistry (demo)',
      subjects: [1],
      price: 4_200_000,
    },
  ];
  const courses = [];
  for (const c of courseDefs) {
    courses.push(
      await prisma.course.create({
        data: {
          code: c.code,
          slug: c.code.toLowerCase(),
          title: c.title,
          description: 'Demo course created by the development demo-data script.',
          priceInPaise: c.price,
          status: 'PUBLISHED',
          publishedAt: new Date(Date.now() - 120 * DAY),
          subjects: { create: c.subjects.map((i) => ({ subjectId: subjects[i]!.id })) },
        },
      }),
    );
  }

  // ---------------------------------------------------------------- people
  const teachers = [];
  for (const [i, first] of ['Neha', 'Rahul', 'Sunita'].entries()) {
    const user = await prisma.user.create({
      data: {
        email: `${first.toLowerCase()}.teacher@demo.test`,
        type: 'TEACHER',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        profile: { create: { firstName: first, lastName: 'Demo' } },
        roles: { create: [{ roleId: teacherRole }] },
        teacher: {
          create: {
            employeeCode: `DEMO-T0${i + 1}`,
            subjects: { create: [{ subjectId: subjects[i]!.id }] },
          },
        },
      },
      include: { teacher: true },
    });
    teachers.push({ userId: user.id, id: user.teacher!.id, email: user.email! });
  }

  const batchDefs = [
    { code: 'DEMO-JEE-M', name: 'JEE Morning (demo)', course: 0, teacher: 0, hour: 8 },
    { code: 'DEMO-JEE-E', name: 'JEE Evening (demo)', course: 0, teacher: 2, hour: 17 },
    { code: 'DEMO-NEET-A', name: 'NEET Batch A (demo)', course: 1, teacher: 1, hour: 11 },
  ];
  const batches: ((typeof batchDefs)[number] & {
    teacherId: string;
    teacherUserId: string;
    row: { id: string; courseId: string };
  })[] = [];
  for (const b of batchDefs) {
    const course = courses[b.course]!;
    const teacher = teachers[b.teacher]!;
    batches.push({
      ...b,
      teacherId: teacher.id,
      teacherUserId: teacher.userId,
      row: await prisma.batch.create({
        data: {
          code: b.code,
          name: b.name,
          courseId: course.id,
          startDate: new Date(Date.now() - 90 * DAY),
          capacity: 30,
          status: 'ACTIVE',
          teachers: { create: [{ teacherId: teacher.id }] },
        },
      }),
    });
    await prisma.courseTeacher.upsert({
      where: { courseId_teacherId: { courseId: course.id, teacherId: teacher.id } },
      create: { courseId: course.id, teacherId: teacher.id },
      update: {},
    });
  }

  const students: {
    id: string;
    userId: string;
    batch: number;
    diligence: number;
    email: string;
  }[] = [];
  for (const [i, first] of FIRST.entries()) {
    const batch = i % 3;
    const email = `${first.toLowerCase()}${i + 1}@demo.test`;
    const user = await prisma.user.create({
      data: {
        email,
        type: 'STUDENT',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        profile: { create: { firstName: first, lastName: 'Demo' } },
        roles: { create: [{ roleId: studentRole }] },
        student: {
          create: {
            studentCode: `DEMO-S${String(i + 1).padStart(3, '0')}`,
            status: 'ACTIVE',
            admissionDate: new Date(Date.now() - 90 * DAY),
            enrollments: { create: [{ courseId: courses[batchDefs[batch]!.course]!.id }] },
            batches: {
              create: [
                { batchId: batches[batch]!.row.id, joinedAt: new Date(Date.now() - 90 * DAY) },
              ],
            },
          },
        },
      },
      include: { student: true },
    });
    students.push({
      id: user.student!.id,
      userId: user.id,
      batch,
      diligence: 0.6 + rand() * 0.38,
      email,
    });
  }

  // ---------------------------------------------------------------- classes & attendance
  let sessions = 0;
  let marks = 0;
  for (const [bi, b] of batches.entries()) {
    const roster = students.filter((s) => s.batch === bi);
    for (let daysAgo = 45; daysAgo >= -7; daysAgo--) {
      const startsAt = istAt(daysAgo, b.hour);
      const dow = new Date(startsAt.getTime() + IST).getUTCDay();
      if (dow === 0) continue; // no Sunday classes
      const past = daysAgo > 0;
      const session = await prisma.classSession.create({
        data: {
          batchId: b.row.id,
          teacherId: b.teacherId,
          subjectId: subjects[b.teacher]!.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 90 * 60_000),
          mode: dow === 6 ? 'ONLINE' : 'OFFLINE',
          status: past ? 'COMPLETED' : 'SCHEDULED',
          title: `${subjects[b.teacher]!.name.replace(' (demo)', '')} class`,
          createdById: b.teacherUserId,
        },
      });
      sessions++;
      if (!past) continue;
      await prisma.attendanceRecord.createMany({
        data: roster.map((s) => {
          const r = rand();
          const status =
            r < s.diligence
              ? rand() < 0.07
                ? 'LATE'
                : 'PRESENT'
              : rand() < 0.15
                ? 'EXCUSED'
                : 'ABSENT';
          return {
            classSessionId: session.id,
            studentId: s.id,
            status,
            markedById: b.teacherUserId,
            markedAt: new Date(startsAt.getTime() + 15 * 60_000),
          } as const;
        }),
      });
      marks += roster.length;
    }
  }

  // ---------------------------------------------------------------- assignments & exams
  for (const [bi, b] of batches.entries()) {
    const roster = students.filter((s) => s.batch === bi);
    for (let k = 0; k < 5; k++) {
      const dueAt = istAt(40 - k * 9, 21);
      const a = await prisma.assignment.create({
        data: {
          batchId: b.row.id,
          subjectId: subjects[b.teacher]!.id,
          title: `Worksheet ${k + 1} (demo)`,
          instructions: 'Demo assignment: solve all questions and show your working.',
          dueAt,
          maxMarks: 20,
          status: 'PUBLISHED',
          createdById: b.teacherUserId,
        },
      });
      for (const s of roster) {
        if (rand() > s.diligence + 0.05) continue;
        const late = rand() < 0.1;
        const graded = k > 0 || rand() < 0.5; // most recent worksheet partly ungraded
        await prisma.assignmentSubmission.create({
          data: {
            assignmentId: a.id,
            studentId: s.id,
            text: 'Demo submission.',
            submittedAt: new Date(dueAt.getTime() + (late ? 6 : -20) * 3600_000),
            late,
            marks: graded
              ? Math.min(20, Math.round((s.diligence * 18 + rand() * 6) * 2) / 2)
              : null,
            gradedById: graded ? b.teacherUserId : null,
            gradedAt: graded ? new Date(dueAt.getTime() + 2 * DAY) : null,
          },
        });
      }
    }
    for (let k = 0; k < 3; k++) {
      const startsAt = istAt(35 - k * 12, 10);
      const exam = await prisma.exam.create({
        data: {
          batchId: b.row.id,
          subjectId: subjects[b.teacher]!.id,
          title: `Unit test ${k + 1} (demo)`,
          mode: 'OFFLINE',
          startsAt,
          endsAt: new Date(startsAt.getTime() + 2 * 3600_000),
          maxMarks: 100,
          passMarks: 40,
          status: 'RESULTS_PUBLISHED',
          createdById: b.teacherUserId,
          publishedAt: new Date(startsAt.getTime() - 7 * DAY),
          resultsPublishedAt: new Date(startsAt.getTime() + 3 * DAY),
        },
      });
      await prisma.examAttempt.createMany({
        data: roster.map((s) => ({
          examId: exam.id,
          studentId: s.id,
          status: 'GRADED' as const,
          submittedAt: new Date(startsAt.getTime() + 2 * 3600_000),
          score: new Prisma.Decimal(
            Math.min(100, Math.round(s.diligence * 75 + rand() * 25 + k * 2)),
          ),
          gradedById: b.teacherUserId,
          gradedAt: new Date(startsAt.getTime() + 2 * DAY),
        })),
      });
    }
  }

  // ---------------------------------------------------------------- course content
  const topics = [
    [
      'Motion in a straight line',
      'Velocity is the rate of change of displacement. For uniform acceleration, v = u + at and s = ut + ½at². Graphs of position against time have slope equal to velocity.',
    ],
    [
      'Laws of motion',
      "Newton's second law states F = ma. Friction opposes relative motion; static friction can take any value up to μN.",
    ],
    [
      'Atomic structure',
      'Electrons occupy orbitals described by quantum numbers n, l, m and s. The Aufbau principle fills lower energy orbitals first.',
    ],
    [
      'Chemical bonding',
      'Ionic bonds form by electron transfer, covalent bonds by sharing. VSEPR theory predicts molecular shape from electron pairs.',
    ],
  ];
  for (const course of courses) {
    const mod = await prisma.courseModule.create({
      data: { courseId: course.id, title: 'Unit 1 (demo)', position: 0 },
    });
    const author = batches.find((b) => b.row.courseId === course.id)!.teacherUserId;
    const lessons = [];
    for (const [i, [title, body]] of topics.entries()) {
      lessons.push(
        await prisma.lesson.create({
          data: {
            moduleId: mod.id,
            title: title!,
            type: 'TEXT',
            body: body!,
            position: i,
            published: true,
            createdById: author,
          },
        }),
      );
      await prisma.aiChunk.create({
        data: {
          lessonId: lessons[i]!.id,
          courseId: course.id,
          ord: 0,
          sourceTitle: title!,
          text: body!,
        },
      });
    }
    for (const s of students.filter((st) => batches[st.batch]!.row.courseId === course.id)) {
      const done = Math.floor(s.diligence * lessons.length + rand());
      for (const l of lessons.slice(0, done))
        await prisma.lessonProgress.create({
          data: {
            lessonId: l.id,
            studentId: s.id,
            completedAt: new Date(Date.now() - rand() * 30 * DAY),
          },
        });
    }
  }

  // ---------------------------------------------------------------- fees
  let receipt = 0;
  let invoiceCount = 0;
  for (const [si, s] of students.entries()) {
    const monthly = s.batch === 2 ? 350_000 : 400_000;
    for (let m = 5; m >= 0; m--) {
      const nowIst = new Date(Date.now() + IST);
      const issue = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth() - m, 1));
      const due = new Date(Date.UTC(issue.getUTCFullYear(), issue.getUTCMonth(), 10));
      // Older months mostly paid; recent months leave some dues outstanding.
      const r = rand();
      const paidShare =
        m >= 2
          ? r < 0.95
            ? 1
            : 0.5
          : m === 1
            ? r < 0.75
              ? 1
              : r < 0.85
                ? 0.5
                : 0
            : r < 0.45
              ? 1
              : 0;
      const paid = Math.round(monthly * paidShare);
      const invoice = await prisma.invoice.create({
        data: {
          invoiceNo: `DEMO-INV-${String(++invoiceCount).padStart(4, '0')}`,
          studentId: s.id,
          courseId: courses[batchDefs[s.batch]!.course]!.id,
          title: `Monthly tuition ${issue.toISOString().slice(0, 7)} (demo)`,
          issueDate: issue,
          dueDate: due,
          subtotalPaise: monthly,
          totalPaise: monthly,
          paidPaise: paid,
          status: paid >= monthly ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'ISSUED',
          lines: { create: [{ description: 'Tuition fee (demo)', amountPaise: monthly }] },
        },
      });
      if (paid > 0) {
        const paidAt = new Date(issue.getTime() + (2 + rand() * 12) * DAY - IST + 11 * 3600_000);
        await prisma.payment.create({
          data: {
            receiptNo: `DEMO-RCP-${String(++receipt).padStart(4, '0')}`,
            invoiceId: invoice.id,
            studentId: s.id,
            amountPaise: paid,
            method: pick(['UPI', 'UPI', 'CASH', 'CARD', 'BANK_TRANSFER'] as const),
            paidAt: paidAt > new Date() ? new Date() : paidAt,
            reference: `demo-${si}-${m}`,
          },
        });
      }
    }
  }

  console.log(
    `Demo data created: 3 teachers, ${students.length} students, 3 batches, ${sessions} class sessions, ${marks} attendance marks, ${invoiceCount} invoices, ${receipt} payments.`,
  );
  console.log(`Demo logins (password ${DEMO_PASSWORD}):`);
  console.log(`  teacher: ${teachers[0]!.email}`);
  console.log(`  student: ${students[0]!.email}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
