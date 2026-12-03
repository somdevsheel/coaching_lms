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
import { BATCH_STATUSES, PERMISSIONS } from '@cip/shared-types';
import {
  batchStudentsSchema,
  batchTeacherSchema,
  createBatchSchema,
  paginationQuerySchema,
  updateBatchSchema,
  uuidSchema,
  z,
  type CreateBatchInput,
} from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from '../common/auth/scope.service';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { orderBy, pageArgs, paginated } from '../common/util/pagination';

const batchListQuery = paginationQuerySchema.extend({
  status: z.enum(BATCH_STATUSES).optional(),
  courseId: uuidSchema.optional(),
  academicSessionId: uuidSchema.optional(),
});

/** Students must be admitted before they can be placed in a batch. */
const PLACEABLE_STATUSES = ['ADMITTED', 'ACTIVE'] as const;

const batchInclude = {
  course: { select: { id: true, code: true, title: true } },
  academicSession: { select: { id: true, name: true } },
  classroom: { select: { id: true, name: true } },
  teachers: {
    include: {
      subject: { select: { id: true, code: true, name: true } },
      teacher: {
        select: {
          id: true,
          employeeCode: true,
          user: { select: { profile: { select: { firstName: true, lastName: true } } } },
        },
      },
    },
  },
  _count: { select: { students: { where: { leftAt: null } } } },
} satisfies Prisma.BatchInclude;

@Injectable()
export class BatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(
    q: z.infer<typeof batchListQuery>,
    restrictTo?: { teacherId?: string; studentId?: string },
  ) {
    const where: Prisma.BatchWhereInput = {
      status: q.status,
      courseId: q.courseId,
      academicSessionId: q.academicSessionId,
      ...(restrictTo?.teacherId ? { teachers: { some: { teacherId: restrictTo.teacherId } } } : {}),
      ...(restrictTo?.studentId
        ? { students: { some: { studentId: restrictTo.studentId, leftAt: null } } }
        : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { code: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.batch.findMany({
        where,
        ...pageArgs(q),
        orderBy: orderBy(
          ['startDate', 'name', 'code', 'createdAt'] as const,
          q.sortBy,
          q.sortOrder,
          'startDate',
        ),
        include: batchInclude,
      }),
      this.prisma.batch.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(id: string) {
    const batch = await this.prisma.batch.findUnique({ where: { id }, include: batchInclude });
    if (!batch) throw new NotFoundException('Batch not found');
    return batch;
  }

  async create(input: CreateBatchInput) {
    const course = await this.prisma.course.findFirst({
      where: { id: input.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (course.status === 'ARCHIVED')
      throw new BadRequestException('Cannot create a batch for an archived course');
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.batch.create({
        data: {
          ...input,
          startDate: new Date(input.startDate),
          endDate: input.endDate ? new Date(input.endDate) : null,
        },
        include: batchInclude,
      });
      await this.audit.log(
        { action: 'batch.created', entityType: 'batch', entityId: batch.id, after: input },
        tx,
      );
      return batch;
    });
  }

  async update(id: string, input: z.infer<typeof updateBatchSchema>) {
    const before = await this.get(id);
    if (input.capacity && input.capacity < before._count.students) {
      throw new BadRequestException(
        `Capacity cannot be lower than the current ${before._count.students} students`,
      );
    }
    if (input.endDate && new Date(input.endDate) < before.startDate) {
      throw new BadRequestException('End date must not be before start date');
    }
    const batch = await this.prisma.batch.update({
      where: { id },
      data: { ...input, endDate: input.endDate ? new Date(input.endDate) : undefined },
      include: batchInclude,
    });
    await this.audit.log({
      action: 'batch.updated',
      entityType: 'batch',
      entityId: id,
      before: { status: before.status, capacity: before.capacity, name: before.name },
      after: input,
    });
    return batch;
  }

  /**
   * Adds students to a batch. Row-locks the batch so concurrent allocations cannot exceed
   * capacity, and enrols each student in the batch's course.
   */
  async addStudents(batchId: string, studentIds: string[], outerTx?: Prisma.TransactionClient) {
    const ids = [...new Set(studentIds)];
    const run = async (tx: Prisma.TransactionClient) => {
      const locked = await tx.$queryRaw<
        { id: string; capacity: number | null; status: string; course_id: string }[]
      >`
        SELECT id, capacity, status, course_id FROM batches WHERE id = ${batchId}::uuid FOR UPDATE`;
      const batch = locked[0];
      if (!batch) throw new NotFoundException('Batch not found');
      if (batch.status === 'COMPLETED' || batch.status === 'CANCELLED') {
        throw new BadRequestException('Cannot add students to a completed or cancelled batch');
      }
      const students = await tx.student.findMany({
        where: { id: { in: ids }, deletedAt: null },
        select: { id: true, status: true },
      });
      if (students.length !== ids.length)
        throw new NotFoundException('One or more students do not exist');
      const notPlaceable = students.filter(
        (s) => !(PLACEABLE_STATUSES as readonly string[]).includes(s.status),
      );
      if (notPlaceable.length) {
        throw new BadRequestException('Only admitted or active students can be placed in a batch');
      }

      const existing = await tx.batchStudent.findMany({
        where: { batchId, studentId: { in: ids } },
      });
      const activeIds = new Set(existing.filter((e) => !e.leftAt).map((e) => e.studentId));
      const toAdd = ids.filter((id) => !activeIds.has(id));
      const current = await tx.batchStudent.count({ where: { batchId, leftAt: null } });
      if (batch.capacity !== null && current + toAdd.length > batch.capacity) {
        throw new ConflictException(
          `Batch capacity exceeded (${current}/${batch.capacity}, adding ${toAdd.length})`,
        );
      }

      for (const studentId of toAdd) {
        await tx.batchStudent.upsert({
          where: { batchId_studentId: { batchId, studentId } },
          create: { batchId, studentId },
          update: { leftAt: null, joinedAt: new Date() },
        });
        await tx.studentEnrollment.upsert({
          where: { studentId_courseId: { studentId, courseId: batch.course_id } },
          create: { studentId, courseId: batch.course_id },
          update: { status: 'ACTIVE', endedAt: null },
        });
      }
      await this.audit.log(
        {
          action: 'batch.students_added',
          entityType: 'batch',
          entityId: batchId,
          after: { studentIds: toAdd },
        },
        tx,
      );
      return {
        added: toAdd.length,
        alreadyMembers: ids.length - toAdd.length,
        total: current + toAdd.length,
      };
    };
    return outerTx ? run(outerTx) : this.prisma.$transaction(run);
  }

  async removeStudent(batchId: string, studentId: string) {
    const res = await this.prisma.batchStudent.updateMany({
      where: { batchId, studentId, leftAt: null },
      data: { leftAt: new Date() },
    });
    if (!res.count) throw new NotFoundException('Student is not in this batch');
    await this.audit.log({
      action: 'batch.student_removed',
      entityType: 'batch',
      entityId: batchId,
      after: { studentId },
    });
  }

  async roster(batchId: string, q: z.infer<typeof paginationQuerySchema>) {
    const where: Prisma.BatchStudentWhereInput = {
      batchId,
      leftAt: null,
      ...(q.search
        ? {
            student: {
              OR: [
                { studentCode: { contains: q.search, mode: 'insensitive' } },
                { user: { profile: { firstName: { contains: q.search, mode: 'insensitive' } } } },
                { user: { profile: { lastName: { contains: q.search, mode: 'insensitive' } } } },
              ],
            },
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.batchStudent.findMany({
        where,
        ...pageArgs(q),
        orderBy: { joinedAt: 'asc' },
        select: {
          joinedAt: true,
          student: {
            select: {
              id: true,
              studentCode: true,
              status: true,
              user: {
                select: {
                  email: true,
                  phone: true,
                  profile: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.batchStudent.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async addTeacher(batchId: string, input: z.infer<typeof batchTeacherSchema>) {
    await this.get(batchId);
    const teacher = await this.prisma.teacher.findUnique({
      where: { id: input.teacherId },
      include: { user: true },
    });
    if (!teacher) throw new NotFoundException('Teacher not found');
    if (teacher.user.status !== 'ACTIVE' || teacher.employmentStatus !== 'ACTIVE') {
      throw new BadRequestException('Teacher is not active');
    }
    const assignment = await this.prisma.batchTeacher.create({ data: { batchId, ...input } });
    await this.audit.log({
      action: 'batch.teacher_assigned',
      entityType: 'batch',
      entityId: batchId,
      after: input,
    });
    return assignment;
  }

  async removeTeacher(batchId: string, assignmentId: string) {
    const res = await this.prisma.batchTeacher.deleteMany({ where: { id: assignmentId, batchId } });
    if (!res.count) throw new NotFoundException('Assignment not found');
    await this.audit.log({
      action: 'batch.teacher_removed',
      entityType: 'batch',
      entityId: batchId,
      after: { assignmentId },
    });
  }
}

@ApiTags('batches')
@ApiBearerAuth()
@Controller({ path: 'batches', version: '1' })
export class BatchesController {
  constructor(
    private readonly batches: BatchesService,
    private readonly scope: ScopeService,
  ) {}

  /** Staff see all batches; teachers see assigned batches; students see their own. */
  @Get()
  @ApiZodQuery(batchListQuery)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @ZQuery(batchListQuery) q: z.infer<typeof batchListQuery>,
  ) {
    if (user.permissions.has(PERMISSIONS.BATCHES_READ)) return this.batches.list(q);
    const teacherId = await this.scope.teacherId(user);
    if (teacherId) return this.batches.list(q, { teacherId });
    const studentId = await this.scope.requireStudentId(user);
    return this.batches.list(q, { studentId });
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.scope.assertBatchAccess(user, id);
    return this.batches.get(id);
  }

  @Get(':id/students')
  @ApiZodQuery(paginationQuerySchema)
  async roster(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZQuery(paginationQuerySchema) q: z.infer<typeof paginationQuerySchema>,
  ) {
    await this.scope.assertBatchAccess(user, id, { roster: true });
    return this.batches.roster(id, q);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.BATCHES_CREATE)
  @ApiZodBody(createBatchSchema)
  create(@ZBody(createBatchSchema) body: CreateBatchInput) {
    return this.batches.create(body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.BATCHES_UPDATE)
  @ApiZodBody(updateBatchSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateBatchSchema) body: z.infer<typeof updateBatchSchema>,
  ) {
    return this.batches.update(id, body);
  }

  @Post(':id/students')
  @RequirePermissions(PERMISSIONS.BATCHES_ASSIGN_STUDENTS)
  @ApiZodBody(batchStudentsSchema)
  addStudents(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(batchStudentsSchema) body: z.infer<typeof batchStudentsSchema>,
  ) {
    return this.batches.addStudents(id, body.studentIds);
  }

  @Delete(':id/students/:studentId')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.BATCHES_ASSIGN_STUDENTS)
  removeStudent(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('studentId', ParseUUIDPipe) studentId: string,
  ) {
    return this.batches.removeStudent(id, studentId);
  }

  @Post(':id/teachers')
  @RequirePermissions(PERMISSIONS.TEACHERS_ASSIGN)
  @ApiZodBody(batchTeacherSchema)
  addTeacher(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(batchTeacherSchema) body: z.infer<typeof batchTeacherSchema>,
  ) {
    return this.batches.addTeacher(id, body);
  }

  @Delete(':id/teachers/:assignmentId')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.TEACHERS_ASSIGN)
  removeTeacher(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
  ) {
    return this.batches.removeTeacher(id, assignmentId);
  }
}
