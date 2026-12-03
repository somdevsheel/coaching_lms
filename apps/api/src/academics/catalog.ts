import {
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
  academicSessionSchema,
  createClassroomSchema,
  createSubjectSchema,
  paginationQuerySchema,
  updateSubjectSchema,
  z,
} from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequirePermissions } from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { pageArgs, paginated } from '../common/util/pagination';

const updateClassroomSchema = createClassroomSchema
  .partial()
  .extend({ isActive: z.boolean().optional() });

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // Subjects -----------------------------------------------------------------

  async listSubjects(q: z.infer<typeof paginationQuerySchema>) {
    const where: Prisma.SubjectWhereInput = q.search
      ? {
          OR: [
            { name: { contains: q.search, mode: 'insensitive' } },
            { code: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.subject.findMany({
        where,
        ...pageArgs(q),
        orderBy: { name: 'asc' },
        include: { _count: { select: { teachers: true, courses: true } } },
      }),
      this.prisma.subject.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async getSubject(id: string) {
    const s = await this.prisma.subject.findUnique({
      where: { id },
      include: {
        courses: {
          include: { course: { select: { id: true, code: true, title: true, status: true } } },
        },
        teachers: {
          include: {
            teacher: {
              select: {
                id: true,
                employeeCode: true,
                user: { select: { profile: { select: { firstName: true, lastName: true } } } },
              },
            },
          },
        },
      },
    });
    if (!s) throw new NotFoundException('Subject not found');
    return s;
  }

  async createSubject(input: z.infer<typeof createSubjectSchema>) {
    const s = await this.prisma.subject.create({ data: input });
    await this.audit.log({
      action: 'subject.created',
      entityType: 'subject',
      entityId: s.id,
      after: input,
    });
    return s;
  }

  async updateSubject(id: string, input: z.infer<typeof updateSubjectSchema>) {
    const before = await this.getSubject(id);
    const s = await this.prisma.subject.update({ where: { id }, data: input });
    await this.audit.log({
      action: 'subject.updated',
      entityType: 'subject',
      entityId: id,
      before: { name: before.name, description: before.description },
      after: input,
    });
    return s;
  }

  async deleteSubject(id: string) {
    const used = await this.prisma.courseSubject.count({ where: { subjectId: id } });
    if (used) throw new ConflictException('Subject is used by one or more courses');
    await this.prisma.subject.delete({ where: { id } });
    await this.audit.log({ action: 'subject.deleted', entityType: 'subject', entityId: id });
  }

  // Classrooms ---------------------------------------------------------------

  listClassrooms() {
    return this.prisma.classroom.findMany({ orderBy: { name: 'asc' } });
  }

  async createClassroom(input: z.infer<typeof createClassroomSchema>) {
    const c = await this.prisma.classroom.create({ data: input });
    await this.audit.log({
      action: 'classroom.created',
      entityType: 'classroom',
      entityId: c.id,
      after: input,
    });
    return c;
  }

  async updateClassroom(id: string, input: z.infer<typeof updateClassroomSchema>) {
    const c = await this.prisma.classroom.update({ where: { id }, data: input });
    await this.audit.log({
      action: 'classroom.updated',
      entityType: 'classroom',
      entityId: id,
      after: input,
    });
    return c;
  }

  // Academic sessions --------------------------------------------------------

  listSessions() {
    return this.prisma.academicSession.findMany({
      orderBy: { startDate: 'desc' },
      include: { _count: { select: { batches: true } } },
    });
  }

  async createSession(input: z.infer<typeof academicSessionSchema>) {
    return this.prisma.$transaction(async (tx) => {
      if (input.isCurrent)
        await tx.academicSession.updateMany({
          where: { isCurrent: true },
          data: { isCurrent: false },
        });
      const s = await tx.academicSession.create({
        data: {
          name: input.name,
          startDate: new Date(input.startDate),
          endDate: new Date(input.endDate),
          isCurrent: input.isCurrent,
        },
      });
      await this.audit.log(
        {
          action: 'academic_session.created',
          entityType: 'academic_session',
          entityId: s.id,
          after: input,
        },
        tx,
      );
      return s;
    });
  }

  async setCurrentSession(id: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.academicSession.updateMany({
        where: { isCurrent: true },
        data: { isCurrent: false },
      });
      const s = await tx.academicSession.update({ where: { id }, data: { isCurrent: true } });
      await this.audit.log(
        { action: 'academic_session.set_current', entityType: 'academic_session', entityId: id },
        tx,
      );
      return s;
    });
  }
}

@ApiTags('subjects')
@ApiBearerAuth()
@Controller({ path: 'subjects', version: '1' })
export class SubjectsController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SUBJECTS_READ)
  @ApiZodQuery(paginationQuerySchema)
  list(@ZQuery(paginationQuerySchema) q: z.infer<typeof paginationQuerySchema>) {
    return this.catalog.listSubjects(q);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.SUBJECTS_READ)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getSubject(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SUBJECTS_MANAGE)
  @ApiZodBody(createSubjectSchema)
  create(@ZBody(createSubjectSchema) body: z.infer<typeof createSubjectSchema>) {
    return this.catalog.createSubject(body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.SUBJECTS_MANAGE)
  @ApiZodBody(updateSubjectSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateSubjectSchema) body: z.infer<typeof updateSubjectSchema>,
  ) {
    return this.catalog.updateSubject(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.SUBJECTS_MANAGE)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.deleteSubject(id);
  }
}

@ApiTags('classrooms')
@ApiBearerAuth()
@Controller({ path: 'classrooms', version: '1' })
export class ClassroomsController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.TIMETABLE_READ)
  list() {
    return this.catalog.listClassrooms();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.CLASSROOMS_MANAGE)
  @ApiZodBody(createClassroomSchema)
  create(@ZBody(createClassroomSchema) body: z.infer<typeof createClassroomSchema>) {
    return this.catalog.createClassroom(body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.CLASSROOMS_MANAGE)
  @ApiZodBody(updateClassroomSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateClassroomSchema) body: z.infer<typeof updateClassroomSchema>,
  ) {
    return this.catalog.updateClassroom(id, body);
  }
}

@ApiTags('academic-sessions')
@ApiBearerAuth()
@Controller({ path: 'academic-sessions', version: '1' })
export class AcademicSessionsController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.BATCHES_READ)
  list() {
    return this.catalog.listSessions();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ACADEMIC_SESSIONS_MANAGE)
  @ApiZodBody(academicSessionSchema)
  create(@ZBody(academicSessionSchema) body: z.infer<typeof academicSessionSchema>) {
    return this.catalog.createSession(body);
  }

  @Post(':id/set-current')
  @RequirePermissions(PERMISSIONS.ACADEMIC_SESSIONS_MANAGE)
  setCurrent(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.setCurrentSession(id);
  }
}
