import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AttendanceStatus, Prisma } from '@prisma/client';
import { PERMISSIONS } from '@cip/shared-types';
import {
  dateRangeQuerySchema,
  markAttendanceSchema,
  z,
  type MarkAttendanceInput,
} from '@cip/validation';
import { liveSecondsByUser } from '../live/live';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from '../common/auth/scope.service';
import { AllowUserTypes, AuthenticatedUser, CurrentUser } from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';

/** Teachers can mark from shortly before class until this long after it ends. */
export const MARKING_OPENS_BEFORE_MS = 15 * 60_000;
export const MARKING_WINDOW_AFTER_MS = 48 * 3600_000;

type DateRange = z.infer<typeof dateRangeQuerySchema>;

export interface AttendanceSummary {
  total: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** (present + late) / (total − excused), 0–100, or null when nothing counts yet. */
  percentage: number | null;
}

export function summarise(statuses: AttendanceStatus[]): AttendanceSummary {
  const count = (s: AttendanceStatus) => statuses.filter((x) => x === s).length;
  const present = count('PRESENT');
  const late = count('LATE');
  const absent = count('ABSENT');
  const excused = count('EXCUSED');
  const counted = statuses.length - excused;
  return {
    total: statuses.length,
    present,
    late,
    absent,
    excused,
    percentage: counted > 0 ? Math.round(((present + late) / counted) * 1000) / 10 : null,
  };
}

const rangeWhere = (q: DateRange): Prisma.ClassSessionWhereInput => ({
  startsAt: {
    ...(q.from ? { gte: new Date(`${q.from}T00:00:00+05:30`) } : {}),
    ...(q.to ? { lte: new Date(`${q.to}T23:59:59+05:30`) } : {}),
  },
});

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
  ) {}

  private async loadSession(sessionId: string) {
    const session = await this.prisma.classSession.findUnique({
      where: { id: sessionId },
      include: {
        batch: { select: { id: true, code: true, name: true } },
        subject: { select: { id: true, name: true } },
        teacher: { select: { id: true, userId: true } },
      },
    });
    if (!session) throw new NotFoundException('Class not found');
    return session;
  }

  /** Who may mark this class and whether the regular marking window is open. */
  private async access(
    user: AuthenticatedUser,
    session: Awaited<ReturnType<AttendanceService['loadSession']>>,
  ) {
    const isSessionTeacher = session.teacher.userId === user.id;
    const canCorrect = user.permissions.has(PERMISSIONS.ATTENDANCE_CORRECT);
    const canMark = isSessionTeacher || user.permissions.has(PERMISSIONS.ATTENDANCE_MARK);
    if (!canMark && !canCorrect) {
      // Assigned batch teachers may view, others get 404.
      await this.scope.assertTeachesBatch(user, session.batchId, PERMISSIONS.ATTENDANCE_CORRECT);
    }
    const now = Date.now();
    const windowOpen =
      now >= session.startsAt.getTime() - MARKING_OPENS_BEFORE_MS &&
      now <= session.endsAt.getTime() + MARKING_WINDOW_AFTER_MS;
    return { canMark, canCorrect, windowOpen };
  }

  private eligibleStudents(session: { batchId: string; startsAt: Date; endsAt: Date }) {
    return this.prisma.batchStudent.findMany({
      where: {
        batchId: session.batchId,
        joinedAt: { lte: session.endsAt },
        OR: [{ leftAt: null }, { leftAt: { gt: session.startsAt } }],
      },
      select: {
        student: {
          select: {
            id: true,
            userId: true,
            studentCode: true,
            user: { select: { profile: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
      orderBy: { student: { studentCode: 'asc' } },
    });
  }

  async sheet(user: AuthenticatedUser, sessionId: string) {
    const session = await this.loadSession(sessionId);
    const access = await this.access(user, session);
    const [members, records, live] = await Promise.all([
      this.eligibleStudents(session),
      this.prisma.attendanceRecord.findMany({ where: { classSessionId: sessionId } }),
      liveSecondsByUser(this.prisma, sessionId),
    ]);
    const byStudent = new Map(records.map((r) => [r.studentId, r]));
    return {
      session: {
        id: session.id,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        status: session.status,
        mode: session.mode,
        batch: session.batch,
        subject: session.subject,
      },
      canMark: access.canMark && access.windowOpen && session.status !== 'CANCELLED',
      canCorrect: access.canCorrect && session.status !== 'CANCELLED',
      windowOpen: access.windowOpen,
      students: members.map(({ student }) => {
        const r = byStudent.get(student.id);
        return {
          studentId: student.id,
          studentCode: student.studentCode,
          firstName: student.user.profile?.firstName ?? '',
          lastName: student.user.profile?.lastName ?? '',
          status: r?.status ?? null,
          note: r?.note ?? null,
          markedAt: r?.markedAt ?? null,
          correctedAt: r?.correctedAt ?? null,
          /** Time in the live room — a hint for the teacher, never marked automatically. */
          liveSeconds: live[student.userId] ?? 0,
        };
      }),
    };
  }

  async mark(user: AuthenticatedUser, sessionId: string, input: MarkAttendanceInput) {
    const session = await this.loadSession(sessionId);
    if (session.status === 'CANCELLED')
      throw new BadRequestException('Attendance cannot be taken for a cancelled class');
    const access = await this.access(user, session);
    const asCorrection = !(access.canMark && access.windowOpen);
    if (asCorrection) {
      if (!access.canCorrect) {
        throw new ForbiddenException(
          Date.now() < session.startsAt.getTime() - MARKING_OPENS_BEFORE_MS
            ? 'Attendance opens 15 minutes before the class starts'
            : 'The attendance window for this class has closed. Ask an academic manager to correct it.',
        );
      }
      if (!input.correctionReason)
        throw new BadRequestException({
          message: 'A reason is required to correct attendance after the class window',
          details: [{ path: 'correctionReason', message: 'Required for corrections' }],
        });
    }

    const eligible = new Set((await this.eligibleStudents(session)).map((m) => m.student.id));
    const outsiders = input.records.filter((r) => !eligible.has(r.studentId));
    if (outsiders.length)
      throw new BadRequestException(`${outsiders.length} student(s) are not in this batch`);

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.attendanceRecord.findMany({
        where: {
          classSessionId: sessionId,
          studentId: { in: input.records.map((r) => r.studentId) },
        },
      });
      const prev = new Map(existing.map((e) => [e.studentId, e]));
      for (const r of input.records) {
        const old = prev.get(r.studentId);
        if (!old) {
          await tx.attendanceRecord.create({
            data: {
              classSessionId: sessionId,
              studentId: r.studentId,
              status: r.status,
              note: r.note,
              markedById: user.id,
              ...(asCorrection
                ? {
                    correctedById: user.id,
                    correctedAt: new Date(),
                    correctionReason: input.correctionReason,
                  }
                : {}),
            },
          });
        } else if (old.status !== r.status || (r.note ?? null) !== old.note) {
          await tx.attendanceRecord.update({
            where: { id: old.id },
            data: asCorrection
              ? {
                  status: r.status,
                  note: r.note ?? null,
                  correctedById: user.id,
                  correctedAt: new Date(),
                  correctionReason: input.correctionReason,
                }
              : {
                  status: r.status,
                  note: r.note ?? null,
                  markedById: user.id,
                  markedAt: new Date(),
                },
          });
        }
      }
      await this.audit.log(
        {
          action: asCorrection ? 'attendance.corrected' : 'attendance.marked',
          entityType: 'class_session',
          entityId: sessionId,
          before: existing.map((e) => ({ studentId: e.studentId, status: e.status })),
          after: {
            records: input.records.map((r) => ({ studentId: r.studentId, status: r.status })),
            reason: input.correctionReason,
          },
        },
        tx,
      );
    });
    return this.sheet(user, sessionId);
  }

  async studentSummary(user: AuthenticatedUser, studentId: string, q: DateRange) {
    await this.scope.assertStudentAccess(user, studentId);
    const records = await this.prisma.attendanceRecord.findMany({
      where: { studentId, classSession: rangeWhere(q) },
      include: {
        classSession: {
          select: {
            id: true,
            startsAt: true,
            batch: { select: { id: true, code: true, name: true } },
            subject: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { classSession: { startsAt: 'desc' } },
      take: 500,
    });
    return {
      summary: summarise(records.map((r) => r.status)),
      records: records.map((r) => ({
        sessionId: r.classSessionId,
        startsAt: r.classSession.startsAt,
        batch: r.classSession.batch,
        subject: r.classSession.subject,
        status: r.status,
        note: r.note,
      })),
    };
  }

  async mine(user: AuthenticatedUser, q: DateRange) {
    const studentId = await this.scope.requireStudentId(user);
    return this.studentSummary(user, studentId, q);
  }

  /** Per-student attendance for a batch (teachers of the batch, or staff with student access). */
  async batchReport(user: AuthenticatedUser, batchId: string, q: DateRange) {
    if (!user.permissions.has(PERMISSIONS.STUDENTS_READ)) {
      await this.scope.assertTeachesBatch(user, batchId, PERMISSIONS.ATTENDANCE_CORRECT);
    } else {
      await this.scope.assertBatchAccess(user, batchId, { roster: true });
    }
    const [members, records, sessions] = await Promise.all([
      this.prisma.batchStudent.findMany({
        where: { batchId, leftAt: null },
        select: {
          student: {
            select: {
              id: true,
              studentCode: true,
              user: { select: { profile: { select: { firstName: true, lastName: true } } } },
            },
          },
        },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { classSession: { batchId, ...rangeWhere(q) } },
        select: { studentId: true, status: true },
      }),
      this.prisma.classSession.count({
        where: {
          batchId,
          status: { not: 'CANCELLED' },
          endsAt: { lt: new Date() },
          ...rangeWhere(q),
        },
      }),
    ]);
    const grouped = new Map<string, AttendanceStatus[]>();
    for (const r of records)
      grouped.set(r.studentId, [...(grouped.get(r.studentId) ?? []), r.status]);
    return {
      classesHeld: sessions,
      students: members
        .map(({ student }) => ({
          studentId: student.id,
          studentCode: student.studentCode,
          firstName: student.user.profile?.firstName ?? '',
          lastName: student.user.profile?.lastName ?? '',
          ...summarise(grouped.get(student.id) ?? []),
        }))
        .sort((a, b) => a.studentCode.localeCompare(b.studentCode)),
    };
  }
}

@ApiTags('attendance')
@ApiBearerAuth()
@Controller({ path: 'attendance', version: '1' })
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('me')
  @AllowUserTypes('STUDENT')
  @ApiZodQuery(dateRangeQuerySchema)
  mine(@CurrentUser() user: AuthenticatedUser, @ZQuery(dateRangeQuerySchema) q: DateRange) {
    return this.attendance.mine(user, q);
  }

  @Get('sessions/:sessionId')
  sheet(@CurrentUser() user: AuthenticatedUser, @Param('sessionId', ParseUUIDPipe) id: string) {
    return this.attendance.sheet(user, id);
  }

  @Put('sessions/:sessionId')
  @ApiZodBody(markAttendanceSchema)
  mark(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', ParseUUIDPipe) id: string,
    @ZBody(markAttendanceSchema) body: MarkAttendanceInput,
  ) {
    return this.attendance.mark(user, id, body);
  }

  @Get('students/:studentId')
  @ApiZodQuery(dateRangeQuerySchema)
  student(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', ParseUUIDPipe) id: string,
    @ZQuery(dateRangeQuerySchema) q: DateRange,
  ) {
    return this.attendance.studentSummary(user, id, q);
  }

  @Get('batches/:batchId')
  @ApiZodQuery(dateRangeQuerySchema)
  batch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('batchId', ParseUUIDPipe) id: string,
    @ZQuery(dateRangeQuerySchema) q: DateRange,
  ) {
    return this.attendance.batchReport(user, id, q);
  }
}
