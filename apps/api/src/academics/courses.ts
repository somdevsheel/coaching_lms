import {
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
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { COURSE_STATUSES, PERMISSIONS } from '@cip/shared-types';
import {
  courseStatusSchema,
  createCourseSchema,
  paginationQuerySchema,
  updateCourseSchema,
  uuidSchema,
  z,
  type CreateCourseInput,
} from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { orderBy, pageArgs, paginated, slugify } from '../common/util/pagination';

const courseListQuery = paginationQuerySchema.extend({
  status: z.enum(COURSE_STATUSES).optional(),
  category: z.string().max(60).optional(),
});
const catalogQuery = paginationQuerySchema.extend({ category: z.string().max(60).optional() });
const courseTeachersSchema = z.object({ teacherIds: z.array(uuidSchema).max(50) });

const courseInclude = {
  subjects: { orderBy: { sortOrder: 'asc' }, include: { subject: true } },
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
  _count: { select: { batches: true, enrollments: true } },
} satisfies Prisma.CourseInclude;

@Injectable()
export class CoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: z.infer<typeof courseListQuery>, publishedOnly = false) {
    const where: Prisma.CourseWhereInput = {
      deletedAt: null,
      status: publishedOnly ? 'PUBLISHED' : q.status,
      category: q.category,
      ...(q.search
        ? {
            OR: [
              { title: { contains: q.search, mode: 'insensitive' } },
              { code: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.course.findMany({
        where,
        ...pageArgs(q),
        orderBy: orderBy(
          ['createdAt', 'title', 'code', 'priceInPaise'] as const,
          q.sortBy,
          q.sortOrder,
          'createdAt',
        ),
        include: publishedOnly
          ? { subjects: { include: { subject: true } } }
          : { _count: { select: { batches: true, enrollments: true } } },
      }),
      this.prisma.course.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(id: string, publishedOnly = false) {
    const course = await this.prisma.course.findFirst({
      where: { id, deletedAt: null, ...(publishedOnly ? { status: 'PUBLISHED' } : {}) },
      include: courseInclude,
    });
    if (!course) throw new NotFoundException('Course not found');
    return course;
  }

  async create(input: CreateCourseInput, actorId: string) {
    const { subjectIds, ...data } = input;
    return this.prisma.$transaction(async (tx) => {
      const course = await tx.course.create({
        data: {
          ...data,
          slug: await this.uniqueSlug(tx, data.title),
          createdById: actorId,
          subjects: { create: subjectIds.map((subjectId, i) => ({ subjectId, sortOrder: i })) },
        },
        include: courseInclude,
      });
      await this.audit.log(
        { action: 'course.created', entityType: 'course', entityId: course.id, after: input },
        tx,
      );
      return course;
    });
  }

  async update(id: string, input: z.infer<typeof updateCourseSchema>) {
    const before = await this.get(id);
    const { subjectIds, ...data } = input;
    return this.prisma.$transaction(async (tx) => {
      if (subjectIds) {
        await tx.courseSubject.deleteMany({ where: { courseId: id } });
        await tx.courseSubject.createMany({
          data: subjectIds.map((subjectId, i) => ({ courseId: id, subjectId, sortOrder: i })),
        });
      }
      const course = await tx.course.update({ where: { id }, data, include: courseInclude });
      await this.audit.log(
        { action: 'course.updated', entityType: 'course', entityId: id, before, after: input },
        tx,
      );
      return course;
    });
  }

  async setStatus(id: string, status: (typeof COURSE_STATUSES)[number], actor: AuthenticatedUser) {
    const before = await this.get(id);
    if (status === 'PUBLISHED' && !actor.permissions.has(PERMISSIONS.COURSES_PUBLISH)) {
      throw new ForbiddenException('You do not have permission to publish courses');
    }
    const course = await this.prisma.course.update({
      where: { id },
      data: {
        status,
        publishedAt:
          status === 'PUBLISHED' ? (before.publishedAt ?? new Date()) : before.publishedAt,
      },
      include: courseInclude,
    });
    await this.audit.log({
      action: 'course.status_changed',
      entityType: 'course',
      entityId: id,
      before: { status: before.status },
      after: { status },
    });
    return course;
  }

  async setTeachers(id: string, teacherIds: string[]) {
    await this.get(id);
    const unique = [...new Set(teacherIds)];
    const count = await this.prisma.teacher.count({ where: { id: { in: unique } } });
    if (count !== unique.length) throw new NotFoundException('One or more teachers do not exist');
    await this.prisma.$transaction(async (tx) => {
      await tx.courseTeacher.deleteMany({ where: { courseId: id } });
      await tx.courseTeacher.createMany({
        data: unique.map((teacherId) => ({ courseId: id, teacherId })),
      });
      await this.audit.log(
        {
          action: 'course.teachers_assigned',
          entityType: 'course',
          entityId: id,
          after: { teacherIds: unique },
        },
        tx,
      );
    });
    return this.get(id);
  }

  /** Soft-delete. Courses with batches or enrollments are archived instead. */
  async remove(id: string) {
    const course = await this.get(id);
    if (course._count.batches || course._count.enrollments) {
      await this.prisma.course.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.log({ action: 'course.archived', entityType: 'course', entityId: id });
      return;
    }
    await this.prisma.course.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        code: `${course.code}~${Date.now()}`.slice(0, 32),
        slug: `${course.slug}~${Date.now()}`,
      },
    });
    await this.audit.log({
      action: 'course.deleted',
      entityType: 'course',
      entityId: id,
      before: course,
    });
  }

  private async uniqueSlug(tx: Prisma.TransactionClient, title: string): Promise<string> {
    const base = slugify(title) || 'course';
    let slug = base;
    for (let i = 2; await tx.course.findUnique({ where: { slug }, select: { id: true } }); i++)
      slug = `${base}-${i}`;
    return slug;
  }
}

@ApiTags('courses')
@ApiBearerAuth()
@Controller({ path: 'courses', version: '1' })
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  /** Public catalogue of published courses (for prospective students and the enrolment flow). */
  @Public()
  @Get('catalog')
  @ApiZodQuery(catalogQuery)
  catalog(@ZQuery(catalogQuery) q: z.infer<typeof catalogQuery>) {
    return this.courses.list({ ...q, status: undefined }, true);
  }

  @Public()
  @Get('catalog/:id')
  catalogItem(@Param('id', ParseUUIDPipe) id: string) {
    return this.courses.get(id, true);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.COURSES_READ)
  @ApiZodQuery(courseListQuery)
  list(@ZQuery(courseListQuery) q: z.infer<typeof courseListQuery>) {
    return this.courses.list(q);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.COURSES_READ)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.courses.get(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.COURSES_CREATE)
  @ApiZodBody(createCourseSchema)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(createCourseSchema) body: CreateCourseInput,
  ) {
    return this.courses.create(body, user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.COURSES_UPDATE)
  @ApiZodBody(updateCourseSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateCourseSchema) body: z.infer<typeof updateCourseSchema>,
  ) {
    return this.courses.update(id, body);
  }

  @Patch(':id/status')
  @RequirePermissions(PERMISSIONS.COURSES_UPDATE)
  @ApiZodBody(courseStatusSchema)
  setStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(courseStatusSchema) body: z.infer<typeof courseStatusSchema>,
  ) {
    return this.courses.setStatus(id, body.status, user);
  }

  @Put(':id/teachers')
  @RequirePermissions(PERMISSIONS.TEACHERS_ASSIGN)
  @ApiZodBody(courseTeachersSchema)
  setTeachers(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(courseTeachersSchema) body: z.infer<typeof courseTeachersSchema>,
  ) {
    return this.courses.setTeachers(id, body.teacherIds);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.COURSES_UPDATE)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.courses.remove(id);
  }
}
