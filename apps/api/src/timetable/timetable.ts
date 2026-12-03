import {
  BadRequestException,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '@cip/shared-types';
import {
  cancelClassSchema,
  createClassSessionSchema,
  createRecurringScheduleSchema,
  rescheduleClassSchema,
  substituteTeacherSchema,
  timetableQuerySchema,
  z,
  type CreateClassSessionInput,
  type CreateRecurringScheduleInput,
} from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from '../common/auth/scope.service';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { dateRange, isoWeekday, isValidTimeZone, zonedTimeToUtc } from './time';

const MAX_RECURRING_SESSIONS = 500;
const MAX_RECURRING_DAYS = 366;

export interface Slot {
  batchId: string;
  teacherId: string;
  classroomId?: string | null;
  startsAt: Date;
  endsAt: Date;
}

export interface Conflict {
  kind: 'teacher' | 'classroom' | 'batch';
  sessionId: string;
  startsAt: Date;
  endsAt: Date;
  requested: { startsAt: Date; endsAt: Date };
}

const sessionInclude = {
  batch: { select: { id: true, code: true, name: true } },
  subject: { select: { id: true, code: true, name: true } },
  classroom: { select: { id: true, name: true } },
  teacher: {
    select: {
      id: true,
      employeeCode: true,
      user: { select: { profile: { select: { firstName: true, lastName: true } } } },
    },
  },
} satisfies Prisma.ClassSessionInclude;

@Injectable()
export class TimetableService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Finds overlapping scheduled sessions for the teacher, classroom or batch of each slot. */
  async findConflicts(slots: Slot[], excludeSessionIds: string[] = []): Promise<Conflict[]> {
    if (!slots.length) return [];
    const from = new Date(Math.min(...slots.map((s) => s.startsAt.getTime())));
    const to = new Date(Math.max(...slots.map((s) => s.endsAt.getTime())));
    const teacherIds = [...new Set(slots.map((s) => s.teacherId))];
    const classroomIds = [
      ...new Set(slots.map((s) => s.classroomId).filter((c): c is string => Boolean(c))),
    ];
    const batchIds = [...new Set(slots.map((s) => s.batchId))];

    const existing = await this.prisma.classSession.findMany({
      where: {
        status: 'SCHEDULED',
        id: excludeSessionIds.length ? { notIn: excludeSessionIds } : undefined,
        startsAt: { lt: to },
        endsAt: { gt: from },
        OR: [
          { teacherId: { in: teacherIds } },
          { batchId: { in: batchIds } },
          ...(classroomIds.length ? [{ classroomId: { in: classroomIds } }] : []),
        ],
      },
      select: {
        id: true,
        teacherId: true,
        classroomId: true,
        batchId: true,
        startsAt: true,
        endsAt: true,
      },
    });

    const conflicts: Conflict[] = [];
    for (const slot of slots) {
      for (const e of existing) {
        if (!(e.startsAt < slot.endsAt && e.endsAt > slot.startsAt)) continue;
        const requested = { startsAt: slot.startsAt, endsAt: slot.endsAt };
        if (e.teacherId === slot.teacherId)
          conflicts.push({
            kind: 'teacher',
            sessionId: e.id,
            startsAt: e.startsAt,
            endsAt: e.endsAt,
            requested,
          });
        if (slot.classroomId && e.classroomId === slot.classroomId)
          conflicts.push({
            kind: 'classroom',
            sessionId: e.id,
            startsAt: e.startsAt,
            endsAt: e.endsAt,
            requested,
          });
        if (e.batchId === slot.batchId)
          conflicts.push({
            kind: 'batch',
            sessionId: e.id,
            startsAt: e.startsAt,
            endsAt: e.endsAt,
            requested,
          });
      }
    }
    // Overlaps within the requested set itself (e.g. a recurring rule colliding with itself).
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i];
        const b = slots[j];
        if (a.startsAt < b.endsAt && a.endsAt > b.startsAt) {
          conflicts.push({
            kind: 'batch',
            sessionId: 'requested',
            startsAt: b.startsAt,
            endsAt: b.endsAt,
            requested: { startsAt: a.startsAt, endsAt: a.endsAt },
          });
        }
      }
    }
    return conflicts;
  }

  private throwIfConflicts(conflicts: Conflict[]): void {
    if (!conflicts.length) return;
    const kinds = [...new Set(conflicts.map((c) => c.kind))];
    throw new ConflictException({
      message: `Schedule conflict: the ${kinds.join(', ')} ${kinds.length > 1 ? 'are' : 'is'} already booked at the requested time`,
      details: { conflicts: conflicts.slice(0, 50) },
    });
  }

  /** Validates that batch, teacher (assigned to the batch), subject and classroom are usable. */
  private async validateRefs(input: {
    batchId: string;
    teacherId: string;
    subjectId?: string;
    classroomId?: string | null;
  }) {
    const [batch, teacher, assignment] = await Promise.all([
      this.prisma.batch.findUnique({
        where: { id: input.batchId },
        include: { course: { include: { subjects: true } } },
      }),
      this.prisma.teacher.findUnique({
        where: { id: input.teacherId },
        include: { user: { select: { status: true } } },
      }),
      this.prisma.batchTeacher.findFirst({
        where: { batchId: input.batchId, teacherId: input.teacherId },
      }),
    ]);
    if (!batch) throw new NotFoundException('Batch not found');
    if (batch.status === 'COMPLETED' || batch.status === 'CANCELLED')
      throw new BadRequestException('Batch is not active');
    if (!teacher) throw new NotFoundException('Teacher not found');
    if (teacher.user.status !== 'ACTIVE' || teacher.employmentStatus !== 'ACTIVE')
      throw new BadRequestException('Teacher is not active');
    if (!assignment) throw new BadRequestException('Teacher is not assigned to this batch');
    if (input.subjectId && !batch.course.subjects.some((s) => s.subjectId === input.subjectId)) {
      throw new BadRequestException("Subject is not part of the batch's course");
    }
    if (input.classroomId) {
      const room = await this.prisma.classroom.findUnique({ where: { id: input.classroomId } });
      if (!room || !room.isActive) throw new BadRequestException('Classroom not found or inactive');
    }
    return batch;
  }

  async check(input: CreateClassSessionInput) {
    const conflicts = await this.findConflicts([
      { ...input, startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt) },
    ]);
    return { ok: conflicts.length === 0, conflicts };
  }

  async create(input: CreateClassSessionInput, actorId: string) {
    await this.validateRefs(input);
    const slot = { ...input, startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt) };
    this.throwIfConflicts(await this.findConflicts([slot]));
    // The exclusion constraints in Postgres remain the final guard against races.
    const session = await this.prisma.classSession.create({
      data: {
        batchId: input.batchId,
        subjectId: input.subjectId,
        teacherId: input.teacherId,
        classroomId: input.mode === 'ONLINE' ? null : input.classroomId,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        mode: input.mode,
        title: input.title,
        createdById: actorId,
      },
      include: sessionInclude,
    });
    await this.audit.log({
      action: 'class_session.created',
      entityType: 'class_session',
      entityId: session.id,
      after: input,
    });
    return session;
  }

  expandRecurring(input: CreateRecurringScheduleInput): Slot[] {
    if (!isValidTimeZone(input.timezone)) throw new BadRequestException('Unknown time zone');
    const days = dateRange(input.fromDate, input.toDate);
    if (days.length > MAX_RECURRING_DAYS)
      throw new BadRequestException(
        `A recurring schedule may span at most ${MAX_RECURRING_DAYS} days`,
      );
    const weekdays = new Set(input.weekdays);
    const slots = days
      .filter((d) => weekdays.has(isoWeekday(d)))
      .map((d) => ({
        batchId: input.batchId,
        teacherId: input.teacherId,
        classroomId: input.mode === 'ONLINE' ? null : input.classroomId,
        startsAt: zonedTimeToUtc(d, input.startTime, input.timezone),
        endsAt: zonedTimeToUtc(d, input.endTime, input.timezone),
      }));
    if (!slots.length)
      throw new BadRequestException('The schedule produces no classes in the given date range');
    if (slots.length > MAX_RECURRING_SESSIONS)
      throw new BadRequestException(
        `A recurring schedule may create at most ${MAX_RECURRING_SESSIONS} classes`,
      );
    return slots;
  }

  /** Creates a weekly recurring timetable entry. All-or-nothing: any conflict rejects the whole series. */
  async createRecurring(input: CreateRecurringScheduleInput, actorId: string) {
    await this.validateRefs(input);
    const slots = this.expandRecurring(input);
    this.throwIfConflicts(await this.findConflicts(slots));
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.recurringSchedule.create({
        data: {
          batchId: input.batchId,
          subjectId: input.subjectId,
          teacherId: input.teacherId,
          classroomId: input.mode === 'ONLINE' ? null : input.classroomId,
          weekdays: input.weekdays,
          startTime: input.startTime,
          endTime: input.endTime,
          fromDate: new Date(input.fromDate),
          toDate: new Date(input.toDate),
          timezone: input.timezone,
          mode: input.mode,
          title: input.title,
          createdById: actorId,
        },
      });
      await tx.classSession.createMany({
        data: slots.map((s) => ({
          batchId: s.batchId,
          teacherId: s.teacherId,
          classroomId: s.classroomId,
          subjectId: input.subjectId,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          mode: input.mode,
          title: input.title,
          recurringScheduleId: rule.id,
          createdById: actorId,
        })),
      });
      await this.audit.log(
        {
          action: 'timetable.recurring_created',
          entityType: 'timetable',
          entityId: rule.id,
          after: { ...input, sessions: slots.length },
        },
        tx,
      );
      return { scheduleId: rule.id, sessionsCreated: slots.length };
    });
  }

  /** Cancels all future scheduled sessions of a recurring rule. */
  async cancelRecurring(id: string, reason: string) {
    const rule = await this.prisma.recurringSchedule.findUnique({ where: { id } });
    if (!rule) throw new NotFoundException('Schedule not found');
    const res = await this.prisma.classSession.updateMany({
      where: { recurringScheduleId: id, status: 'SCHEDULED', startsAt: { gt: new Date() } },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledReason: reason },
    });
    await this.audit.log({
      action: 'timetable.recurring_cancelled',
      entityType: 'timetable',
      entityId: id,
      after: { reason, cancelled: res.count },
    });
    return { cancelled: res.count };
  }

  async get(id: string) {
    const s = await this.prisma.classSession.findUnique({ where: { id }, include: sessionInclude });
    if (!s) throw new NotFoundException('Class not found');
    return s;
  }

  async reschedule(id: string, input: z.infer<typeof rescheduleClassSchema>) {
    const s = await this.get(id);
    if (s.status !== 'SCHEDULED')
      throw new BadRequestException('Only scheduled classes can be rescheduled');
    const classroomId = input.classroomId === undefined ? s.classroomId : input.classroomId;
    if (s.mode !== 'ONLINE' && !classroomId)
      throw new BadRequestException('A classroom is required for offline/hybrid classes');
    const slot = {
      batchId: s.batchId,
      teacherId: s.teacherId,
      classroomId,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
    };
    this.throwIfConflicts(await this.findConflicts([slot], [id]));
    const updated = await this.prisma.classSession.update({
      where: { id },
      data: { startsAt: slot.startsAt, endsAt: slot.endsAt, classroomId },
      include: sessionInclude,
    });
    await this.audit.log({
      action: 'class_session.rescheduled',
      entityType: 'class_session',
      entityId: id,
      before: { startsAt: s.startsAt, endsAt: s.endsAt, classroomId: s.classroomId },
      after: input,
    });
    return updated;
  }

  async substitute(id: string, input: z.infer<typeof substituteTeacherSchema>) {
    const s = await this.get(id);
    if (s.status !== 'SCHEDULED')
      throw new BadRequestException('Only scheduled classes can be reassigned');
    if (s.teacherId === input.teacherId)
      throw new BadRequestException('This teacher is already teaching the class');
    const teacher = await this.prisma.teacher.findUnique({
      where: { id: input.teacherId },
      include: { user: { select: { status: true } } },
    });
    if (!teacher || teacher.user.status !== 'ACTIVE' || teacher.employmentStatus !== 'ACTIVE')
      throw new BadRequestException('Substitute teacher is not active');
    this.throwIfConflicts(
      (
        await this.findConflicts(
          [
            {
              batchId: s.batchId,
              teacherId: input.teacherId,
              classroomId: s.classroomId,
              startsAt: s.startsAt,
              endsAt: s.endsAt,
            },
          ],
          [id],
        )
      ).filter((c) => c.kind === 'teacher'),
    );
    const updated = await this.prisma.classSession.update({
      where: { id },
      data: {
        teacherId: input.teacherId,
        substituteForTeacherId: s.substituteForTeacherId ?? s.teacherId,
      },
      include: sessionInclude,
    });
    await this.audit.log({
      action: 'class_session.substituted',
      entityType: 'class_session',
      entityId: id,
      before: { teacherId: s.teacherId },
      after: input,
    });
    return updated;
  }

  async cancel(id: string, reason: string) {
    const s = await this.get(id);
    if (s.status !== 'SCHEDULED')
      throw new BadRequestException('Only scheduled classes can be cancelled');
    const updated = await this.prisma.classSession.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledReason: reason },
      include: sessionInclude,
    });
    await this.audit.log({
      action: 'class_session.cancelled',
      entityType: 'class_session',
      entityId: id,
      after: { reason },
    });
    return updated;
  }

  list(
    q: z.infer<typeof timetableQuerySchema>,
    scope?: { teacherId?: string; batchIds?: string[] },
  ) {
    return this.prisma.classSession.findMany({
      where: {
        startsAt: { lt: new Date(q.to) },
        endsAt: { gt: new Date(q.from) },
        batchId: scope?.batchIds
          ? { in: scope.batchIds.filter((b) => !q.batchId || b === q.batchId) }
          : q.batchId,
        teacherId: scope?.teacherId ?? q.teacherId,
        classroomId: q.classroomId,
        subjectId: q.subjectId,
      },
      orderBy: { startsAt: 'asc' },
      include: sessionInclude,
      take: 2000,
    });
  }
}

@ApiTags('timetable')
@ApiBearerAuth()
@Controller({ path: 'timetable', version: '1' })
export class TimetableController {
  constructor(
    private readonly timetable: TimetableService,
    private readonly scope: ScopeService,
    private readonly prisma: PrismaService,
  ) {}

  /** Staff with timetable.read may query anything; teachers/students get their own schedule. */
  @Get()
  @ApiZodQuery(timetableQuerySchema)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @ZQuery(timetableQuerySchema) q: z.infer<typeof timetableQuerySchema>,
  ) {
    if (user.permissions.has(PERMISSIONS.TIMETABLE_READ) && user.type === 'STAFF')
      return this.timetable.list(q);
    return this.mine(user, q);
  }

  @Get('me')
  @ApiZodQuery(timetableQuerySchema)
  mine(
    @CurrentUser() user: AuthenticatedUser,
    @ZQuery(timetableQuerySchema) q: z.infer<typeof timetableQuerySchema>,
  ) {
    return this.scopedList(user, q);
  }

  private async scopedList(user: AuthenticatedUser, q: z.infer<typeof timetableQuerySchema>) {
    const teacherId = await this.scope.teacherId(user);
    if (teacherId) return this.timetable.list(q, { teacherId });
    const studentId = await this.scope.studentId(user);
    if (studentId) {
      const memberships = await this.prisma.batchStudent.findMany({
        where: { studentId, leftAt: null },
        select: { batchId: true },
      });
      return this.timetable.list(q, { batchIds: memberships.map((m) => m.batchId) });
    }
    if (user.permissions.has(PERMISSIONS.TIMETABLE_READ)) return this.timetable.list(q);
    return [];
  }

  @Post('check')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiZodBody(createClassSessionSchema)
  check(@ZBody(createClassSessionSchema) body: CreateClassSessionInput) {
    return this.timetable.check(body);
  }

  @Post('sessions')
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiZodBody(createClassSessionSchema)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(createClassSessionSchema) body: CreateClassSessionInput,
  ) {
    return this.timetable.create(body, user.id);
  }

  @Post('recurring')
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiZodBody(createRecurringScheduleSchema)
  createRecurring(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(createRecurringScheduleSchema) body: CreateRecurringScheduleInput,
  ) {
    return this.timetable.createRecurring(body, user.id);
  }

  @Delete('recurring/:id')
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiZodBody(cancelClassSchema)
  cancelRecurring(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(cancelClassSchema) body: z.infer<typeof cancelClassSchema>,
  ) {
    return this.timetable.cancelRecurring(id, body.reason);
  }

  @Get('sessions/:id')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    const session = await this.timetable.get(id);
    if (!user.permissions.has(PERMISSIONS.TIMETABLE_READ) || user.type !== 'STAFF') {
      await this.scope.assertBatchAccess(user, session.batchId);
    }
    return session;
  }

  @Patch('sessions/:id/reschedule')
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiZodBody(rescheduleClassSchema)
  reschedule(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(rescheduleClassSchema) body: z.infer<typeof rescheduleClassSchema>,
  ) {
    return this.timetable.reschedule(id, body);
  }

  @Patch('sessions/:id/substitute')
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiZodBody(substituteTeacherSchema)
  substitute(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(substituteTeacherSchema) body: z.infer<typeof substituteTeacherSchema>,
  ) {
    return this.timetable.substitute(id, body);
  }

  @Post('sessions/:id/cancel')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiZodBody(cancelClassSchema)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(cancelClassSchema) body: z.infer<typeof cancelClassSchema>,
  ) {
    return this.timetable.cancel(id, body.reason);
  }
}
