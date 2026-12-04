import { Controller, Get, Header, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '@cip/shared-types';
import { analyticsRangeSchema } from '@cip/validation';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../common/auth/decorators';
import { ScopeService } from '../common/auth/scope.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { ApiZodQuery, ZQuery } from '../common/zod/zod';

/**
 * Read-only aggregates over real records. Every figure is computed from the database at request
 * time; a metric with no underlying records is returned as null, never estimated.
 */

type Range = { days: number };

interface BatchRow {
  id: string;
  code: string;
  name: string;
  course: string;
  students: bigint;
  present: bigint;
  marked: bigint;
  exam_avg_pct: number | null;
  submitted: bigint;
  expected: bigint;
  ungraded: bigint;
}

const pct = (num: number | bigint, den: number | bigint): number | null =>
  Number(den) > 0 ? Math.round((Number(num) / Number(den)) * 1000) / 10 : null;
const round1 = (n: number | null) => (n === null ? null : Math.round(Number(n) * 10) / 10);

/** RFC 4180 CSV; cells starting with = + - @ are prefixed so spreadsheets do not run them. */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ScopeService,
  ) {}

  private since(days: number): Date {
    return new Date(Date.now() - days * 86400_000);
  }

  /** Per-batch attendance, exam and assignment figures for active/planned batches. */
  private async batchRows(since: Date, batchIds: string[] | null): Promise<BatchRow[]> {
    const filter = batchIds ? Prisma.sql`AND b.id = ANY(${batchIds}::uuid[])` : Prisma.empty;
    return this.prisma.$queryRaw<BatchRow[]>(Prisma.sql`
      SELECT b.id, b.code, b.name, c.title AS course,
        (SELECT count(*) FROM batch_students bs WHERE bs.batch_id = b.id AND bs.left_at IS NULL) AS students,
        att.present, att.marked, ex.avg_pct AS exam_avg_pct,
        sub.submitted, sub.expected,
        (SELECT count(*) FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id
          WHERE a.batch_id = b.id AND s.marks IS NULL) AS ungraded
      FROM batches b
      JOIN courses c ON c.id = b.course_id
      LEFT JOIN LATERAL (
        SELECT count(*) FILTER (WHERE ar.status IN ('PRESENT', 'LATE')) AS present,
               count(*) FILTER (WHERE ar.status <> 'EXCUSED') AS marked
        FROM attendance_records ar JOIN class_sessions cs ON cs.id = ar.class_session_id
        WHERE cs.batch_id = b.id AND cs.starts_at >= ${since}
      ) att ON true
      LEFT JOIN LATERAL (
        SELECT avg(ea.score / NULLIF(e.max_marks, 0)) * 100 AS avg_pct
        FROM exam_attempts ea JOIN exams e ON e.id = ea.exam_id
        WHERE e.batch_id = b.id AND e.status = 'RESULTS_PUBLISHED' AND ea.score IS NOT NULL
          AND e.ends_at >= ${since}
      ) ex ON true
      LEFT JOIN LATERAL (
        -- Expected: students who were in the batch when each assignment fell due.
        SELECT count(s.id) AS submitted, count(*) AS expected
        FROM assignments a
        JOIN batch_students bs ON bs.batch_id = a.batch_id AND bs.joined_at <= a.due_at
          AND (bs.left_at IS NULL OR bs.left_at > a.due_at)
        LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = bs.student_id
        WHERE a.batch_id = b.id AND a.status <> 'DRAFT' AND a.due_at >= ${since} AND a.due_at <= now()
      ) sub ON true
      WHERE b.status IN ('ACTIVE', 'PLANNED') ${filter}
      ORDER BY b.name`);
  }

  private mapBatch(r: BatchRow) {
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      course: r.course,
      students: Number(r.students),
      attendanceRate: pct(r.present, r.marked),
      attendanceMarked: Number(r.marked),
      examAveragePct: round1(r.exam_avg_pct),
      submissionRate: pct(r.submitted, r.expected),
      ungradedSubmissions: Number(r.ungraded),
    };
  }

  private async attendanceDaily(since: Date, batchIds: string[] | null) {
    const filter = batchIds ? Prisma.sql`AND cs.batch_id = ANY(${batchIds}::uuid[])` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{ day: string; present: bigint; marked: bigint }[]>(
      Prisma.sql`
        SELECT to_char(cs.starts_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
               count(*) FILTER (WHERE ar.status IN ('PRESENT', 'LATE')) AS present,
               count(*) FILTER (WHERE ar.status <> 'EXCUSED') AS marked
        FROM attendance_records ar JOIN class_sessions cs ON cs.id = ar.class_session_id
        WHERE cs.starts_at >= ${since} ${filter}
        GROUP BY 1 ORDER BY 1`,
    );
    return rows.map((r) => ({
      day: r.day,
      present: Number(r.present),
      marked: Number(r.marked),
      rate: pct(r.present, r.marked),
    }));
  }

  async institute({ days }: Range) {
    const since = this.since(days);
    const sixMonths = new Date();
    sixMonths.setMonth(sixMonths.getMonth() - 5, 1);
    sixMonths.setHours(0, 0, 0, 0);
    const [students, teachers, batches, courses, attendance, feeMonths, dues, batchRows] =
      await Promise.all([
        this.prisma.student.count({ where: { status: 'ACTIVE', deletedAt: null } }),
        this.prisma.teacher.count({ where: { employmentStatus: 'ACTIVE' } }),
        this.prisma.batch.count({ where: { status: 'ACTIVE' } }),
        this.prisma.course.count({ where: { status: 'PUBLISHED', deletedAt: null } }),
        this.attendanceDaily(since, null),
        this.prisma.$queryRaw<{ month: string; collected: bigint; payments: bigint }[]>(Prisma.sql`
          SELECT to_char(p.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month,
                 sum(p.amount_paise - p.refunded_paise) AS collected, count(*) AS payments
          FROM payments p WHERE p.paid_at >= ${sixMonths}
          GROUP BY 1 ORDER BY 1`),
        this.prisma.$queryRaw<
          { outstanding: bigint | null; overdue: bigint | null; overdue_count: bigint }[]
        >(Prisma.sql`
          SELECT sum(total_paise - paid_paise) AS outstanding,
                 sum(total_paise - paid_paise) FILTER (WHERE due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date) AS overdue,
                 count(*) FILTER (WHERE due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date) AS overdue_count
          FROM invoices WHERE status IN ('ISSUED', 'PARTIALLY_PAID')`),
        this.batchRows(since, null),
      ]);
    const present = attendance.reduce((s, d) => s + d.present, 0);
    const marked = attendance.reduce((s, d) => s + d.marked, 0);
    return {
      days,
      counts: {
        activeStudents: students,
        activeTeachers: teachers,
        activeBatches: batches,
        publishedCourses: courses,
      },
      attendance: { rate: pct(present, marked), marked, daily: attendance },
      fees: {
        monthly: feeMonths.map((m) => ({
          month: m.month,
          collectedPaise: Number(m.collected),
          payments: Number(m.payments),
        })),
        outstandingPaise: Number(dues[0]?.outstanding ?? 0),
        overduePaise: Number(dues[0]?.overdue ?? 0),
        overdueInvoices: Number(dues[0]?.overdue_count ?? 0),
      },
      batches: batchRows.map((r) => this.mapBatch(r)),
    };
  }

  async teacher(user: AuthenticatedUser, { days }: Range) {
    const teacherId = await this.scope.requireTeacherId(user);
    const since = this.since(days);
    const ids = (
      await this.prisma.batchTeacher.findMany({ where: { teacherId }, select: { batchId: true } })
    ).map((b) => b.batchId);
    const [rows, attendance, upcoming] = await Promise.all([
      this.batchRows(since, ids),
      this.attendanceDaily(since, ids),
      this.prisma.classSession.count({
        where: {
          teacherId,
          status: 'SCHEDULED',
          startsAt: { gte: new Date(), lt: new Date(Date.now() + 7 * 86400_000) },
        },
      }),
    ]);
    const batches = rows.map((r) => this.mapBatch(r));
    return {
      days,
      upcomingClasses7d: upcoming,
      ungradedSubmissions: batches.reduce((s, b) => s + b.ungradedSubmissions, 0),
      attendance: { daily: attendance },
      batches,
    };
  }

  async student(user: AuthenticatedUser, studentId: string, { days }: Range) {
    await this.scope.assertStudentAccess(user, studentId);
    const since = this.since(days);
    const [att, exams, assignments, courses] = await Promise.all([
      this.prisma.$queryRaw<{ status: string; n: bigint }[]>(Prisma.sql`
        SELECT ar.status::text AS status, count(*) AS n
        FROM attendance_records ar JOIN class_sessions cs ON cs.id = ar.class_session_id
        WHERE ar.student_id = ${studentId}::uuid AND cs.starts_at >= ${since}
        GROUP BY 1`),
      // Only results the institute has published to the student.
      this.prisma.$queryRaw<
        {
          id: string;
          title: string;
          batch: string;
          ends_at: Date;
          score: string;
          max_marks: string;
          pass_marks: string | null;
        }[]
      >(Prisma.sql`
        SELECT e.id, e.title, b.name AS batch, e.ends_at, ea.score::text AS score,
               e.max_marks::text AS max_marks, e.pass_marks::text AS pass_marks
        FROM exam_attempts ea JOIN exams e ON e.id = ea.exam_id JOIN batches b ON b.id = e.batch_id
        WHERE ea.student_id = ${studentId}::uuid AND e.status = 'RESULTS_PUBLISHED'
          AND ea.score IS NOT NULL AND e.ends_at >= ${since}
        ORDER BY e.ends_at`),
      this.prisma.$queryRaw<
        { due: bigint; submitted: bigint; late: bigint; graded_pct: number | null }[]
      >(Prisma.sql`
        SELECT count(*) AS due, count(s.id) AS submitted, count(*) FILTER (WHERE s.late) AS late,
               avg(s.marks / NULLIF(a.max_marks, 0)) * 100 AS graded_pct
        FROM assignments a
        JOIN batch_students bs ON bs.batch_id = a.batch_id AND bs.student_id = ${studentId}::uuid
          AND bs.joined_at <= a.due_at AND (bs.left_at IS NULL OR bs.left_at > a.due_at)
        LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = bs.student_id
        WHERE a.status <> 'DRAFT' AND a.due_at >= ${since} AND a.due_at <= now()`),
      this.prisma.$queryRaw<
        { id: string; title: string; lessons: bigint; completed: bigint }[]
      >(Prisma.sql`
        WITH mine AS (
          SELECT course_id FROM student_enrollments WHERE student_id = ${studentId}::uuid AND status = 'ACTIVE'
          UNION
          SELECT b.course_id FROM batch_students bs JOIN batches b ON b.id = bs.batch_id
          WHERE bs.student_id = ${studentId}::uuid AND bs.left_at IS NULL
        )
        SELECT c.id, c.title, count(l.id) AS lessons, count(lp.completed_at) AS completed
        FROM mine JOIN courses c ON c.id = mine.course_id
        LEFT JOIN course_modules m ON m.course_id = c.id
        LEFT JOIN lessons l ON l.module_id = m.id AND l.published
        LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.student_id = ${studentId}::uuid
        WHERE c.deleted_at IS NULL
        GROUP BY c.id, c.title ORDER BY c.title`),
    ]);
    const count = (s: string) => Number(att.find((a) => a.status === s)?.n ?? 0);
    const marked = count('PRESENT') + count('LATE') + count('ABSENT');
    const a = assignments[0];
    return {
      days,
      attendance: {
        present: count('PRESENT'),
        late: count('LATE'),
        absent: count('ABSENT'),
        excused: count('EXCUSED'),
        rate: pct(count('PRESENT') + count('LATE'), marked),
      },
      exams: exams.map((e) => {
        const score = Number(e.score);
        const max = Number(e.max_marks);
        return {
          id: e.id,
          title: e.title,
          batch: e.batch,
          date: e.ends_at,
          score,
          maxMarks: max,
          pct: pct(score, max),
          passed: e.pass_marks === null ? null : score >= Number(e.pass_marks),
        };
      }),
      assignments: {
        due: Number(a?.due ?? 0),
        submitted: Number(a?.submitted ?? 0),
        late: Number(a?.late ?? 0),
        submissionRate: pct(a?.submitted ?? 0, a?.due ?? 0),
        averageGradePct: round1(a?.graded_pct ?? null),
      },
      courses: courses.map((c) => ({
        id: c.id,
        title: c.title,
        lessons: Number(c.lessons),
        completed: Number(c.completed),
        progressPct: pct(c.completed, c.lessons),
      })),
    };
  }

  async myStudentId(user: AuthenticatedUser): Promise<string> {
    return this.scope.requireStudentId(user);
  }

  // ---------------------------------------------------------------- CSV reports

  async batchesCsv({ days }: Range): Promise<string> {
    const rows = (await this.batchRows(this.since(days), null)).map((r) => this.mapBatch(r));
    return toCsv(
      [
        'Batch code',
        'Batch',
        'Course',
        'Students',
        'Attendance %',
        'Attendance marks',
        'Exam average %',
        'Submission %',
        'Ungraded submissions',
      ],
      rows.map((r) => [
        r.code,
        r.name,
        r.course,
        r.students,
        r.attendanceRate,
        r.attendanceMarked,
        r.examAveragePct,
        r.submissionRate,
        r.ungradedSubmissions,
      ]),
    );
  }

  async paymentsCsv({ days }: Range): Promise<string> {
    const rows = await this.prisma.payment.findMany({
      where: { paidAt: { gte: this.since(days) } },
      orderBy: { paidAt: 'asc' },
      select: {
        receiptNo: true,
        paidAt: true,
        method: true,
        status: true,
        amountPaise: true,
        refundedPaise: true,
        reference: true,
        invoice: { select: { invoiceNo: true, title: true } },
        student: {
          select: {
            studentCode: true,
            user: { select: { profile: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
    });
    const rupees = (p: number) => (p / 100).toFixed(2);
    return toCsv(
      [
        'Receipt',
        'Paid at',
        'Student code',
        'Student',
        'Invoice',
        'Invoice title',
        'Method',
        'Status',
        'Amount (INR)',
        'Refunded (INR)',
        'Reference',
      ],
      rows.map((p) => [
        p.receiptNo,
        p.paidAt.toISOString(),
        p.student.studentCode,
        [p.student.user.profile?.firstName, p.student.user.profile?.lastName]
          .filter(Boolean)
          .join(' '),
        p.invoice.invoiceNo,
        p.invoice.title,
        p.method,
        p.status,
        rupees(p.amountPaise),
        rupees(p.refundedPaise),
        p.reference,
      ]),
    );
  }

  async examResultsCsv({ days }: Range): Promise<string> {
    const rows = await this.prisma.examAttempt.findMany({
      where: {
        score: { not: null },
        exam: { status: 'RESULTS_PUBLISHED', endsAt: { gte: this.since(days) } },
      },
      orderBy: [{ exam: { endsAt: 'asc' } }, { student: { studentCode: 'asc' } }],
      select: {
        score: true,
        exam: {
          select: { title: true, endsAt: true, maxMarks: true, batch: { select: { name: true } } },
        },
        student: {
          select: {
            studentCode: true,
            user: { select: { profile: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
    });
    return toCsv(
      ['Exam', 'Batch', 'Date', 'Student code', 'Student', 'Score', 'Max marks', '%'],
      rows.map((r) => [
        r.exam.title,
        r.exam.batch.name,
        r.exam.endsAt.toISOString().slice(0, 10),
        r.student.studentCode,
        [r.student.user.profile?.firstName, r.student.user.profile?.lastName]
          .filter(Boolean)
          .join(' '),
        Number(r.score),
        Number(r.exam.maxMarks),
        pct(Number(r.score), Number(r.exam.maxMarks)),
      ]),
    );
  }
}

@ApiTags('analytics')
@ApiBearerAuth()
@Controller({ path: 'analytics', version: '1' })
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('institute')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  @ApiZodQuery(analyticsRangeSchema)
  institute(@ZQuery(analyticsRangeSchema) q: Range) {
    return this.analytics.institute(q);
  }

  @Get('teacher')
  @ApiZodQuery(analyticsRangeSchema)
  teacher(@CurrentUser() user: AuthenticatedUser, @ZQuery(analyticsRangeSchema) q: Range) {
    return this.analytics.teacher(user, q);
  }

  @Get('me')
  @ApiZodQuery(analyticsRangeSchema)
  async me(@CurrentUser() user: AuthenticatedUser, @ZQuery(analyticsRangeSchema) q: Range) {
    return this.analytics.student(user, await this.analytics.myStudentId(user), q);
  }

  @Get('students/:id')
  @ApiZodQuery(analyticsRangeSchema)
  student(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZQuery(analyticsRangeSchema) q: Range,
  ) {
    return this.analytics.student(user, id, q);
  }

  @Get('reports/batches.csv')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="batch-performance.csv"')
  batchesCsv(@ZQuery(analyticsRangeSchema) q: Range) {
    return this.analytics.batchesCsv(q);
  }

  @Get('reports/payments.csv')
  @RequirePermissions(PERMISSIONS.REPORTS_READ, PERMISSIONS.FEES_READ)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="payments.csv"')
  paymentsCsv(@ZQuery(analyticsRangeSchema) q: Range) {
    return this.analytics.paymentsCsv(q);
  }

  @Get('reports/exam-results.csv')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="exam-results.csv"')
  examResultsCsv(@ZQuery(analyticsRangeSchema) q: Range) {
    return this.analytics.examResultsCsv(q);
  }
}
