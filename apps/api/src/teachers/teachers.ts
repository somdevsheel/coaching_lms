import {
  Controller,
  Get,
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
  createTeacherSchema,
  paginationQuerySchema,
  updateTeacherSchema,
  z,
  type CreateTeacherInput,
} from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AccountsService } from '../users/accounts.service';
import { AuthService } from '../auth/auth.service';
import { employeeCode } from '../users/users.service';
import { ScopeService } from '../common/auth/scope.service';
import {
  AllowUserTypes,
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { pageArgs, paginated } from '../common/util/pagination';

const teacherInclude = {
  user: {
    select: {
      id: true,
      email: true,
      phone: true,
      status: true,
      profile: { select: { firstName: true, lastName: true } },
    },
  },
  qualifications: true,
  subjects: { include: { subject: { select: { id: true, code: true, name: true } } } },
  courses: { include: { course: { select: { id: true, code: true, title: true } } } },
  batches: {
    include: {
      batch: { select: { id: true, code: true, name: true, status: true } },
      subject: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.TeacherInclude;

@Injectable()
export class TeachersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
    private readonly auth: AuthService,
  ) {}

  async list(q: z.infer<typeof paginationQuerySchema>) {
    const where: Prisma.TeacherWhereInput = q.search
      ? {
          OR: [
            { employeeCode: { contains: q.search, mode: 'insensitive' } },
            { user: { email: { contains: q.search, mode: 'insensitive' } } },
            { user: { profile: { firstName: { contains: q.search, mode: 'insensitive' } } } },
            { user: { profile: { lastName: { contains: q.search, mode: 'insensitive' } } } },
          ],
        }
      : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.teacher.findMany({
        where,
        ...pageArgs(q),
        orderBy: { createdAt: q.sortOrder },
        include: {
          user: teacherInclude.user,
          subjects: teacherInclude.subjects,
          _count: { select: { batches: true } },
        },
      }),
      this.prisma.teacher.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(id: string) {
    const t = await this.prisma.teacher.findUnique({ where: { id }, include: teacherInclude });
    if (!t) throw new NotFoundException('Teacher not found');
    return t;
  }

  async create(input: CreateTeacherInput, actorId: string) {
    const teacher = await this.prisma.$transaction(async (tx) => {
      if (input.subjectIds.length) {
        const count = await tx.subject.count({ where: { id: { in: input.subjectIds } } });
        if (count !== new Set(input.subjectIds).size)
          throw new NotFoundException('One or more subjects do not exist');
      }
      const user = await this.accounts.createAccount(tx, {
        type: 'TEACHER',
        email: input.email,
        phone: input.phone,
        firstName: input.firstName,
        lastName: input.lastName,
        roleKeys: [input.assistant ? 'assistant_teacher' : 'teacher'],
        assignedById: actorId,
      });
      const created = await tx.teacher.create({
        data: {
          userId: user.id,
          employeeCode: employeeCode(await this.prisma.nextSequence(tx, 'employee_code_seq')),
          experienceYears: input.experienceYears,
          bio: input.bio,
          isAssistant: input.assistant,
          employmentStatus: input.employmentStatus,
          joinedOn: new Date(),
          qualifications: { create: input.qualifications },
          subjects: { create: [...new Set(input.subjectIds)].map((subjectId) => ({ subjectId })) },
        },
        include: { user: true },
      });
      await this.audit.log(
        { action: 'teacher.created', entityType: 'teacher', entityId: created.id, after: input },
        tx,
      );
      return created;
    });
    await this.auth.sendPasswordLink(teacher.user, 'invite');
    return this.get(teacher.id);
  }

  async update(id: string, input: z.infer<typeof updateTeacherSchema>) {
    const before = await this.get(id);
    await this.prisma.$transaction(async (tx) => {
      if (input.firstName || input.lastName) {
        await tx.userProfile.update({
          where: { userId: before.userId },
          data: { firstName: input.firstName, lastName: input.lastName },
        });
      }
      if (input.subjectIds) {
        await tx.teacherSubject.deleteMany({ where: { teacherId: id } });
        await tx.teacherSubject.createMany({
          data: [...new Set(input.subjectIds)].map((subjectId) => ({ teacherId: id, subjectId })),
        });
      }
      await tx.teacher.update({
        where: { id },
        data: {
          experienceYears: input.experienceYears,
          bio: input.bio,
          employmentStatus: input.employmentStatus,
        },
      });
      await this.audit.log(
        {
          action: 'teacher.updated',
          entityType: 'teacher',
          entityId: id,
          before: { employmentStatus: before.employmentStatus },
          after: input,
        },
        tx,
      );
    });
    return this.get(id);
  }
}

@ApiTags('teachers')
@ApiBearerAuth()
@Controller({ path: 'teachers', version: '1' })
export class TeachersController {
  constructor(
    private readonly teachers: TeachersService,
    private readonly scope: ScopeService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.TEACHERS_READ)
  @ApiZodQuery(paginationQuerySchema)
  list(@ZQuery(paginationQuerySchema) q: z.infer<typeof paginationQuerySchema>) {
    return this.teachers.list(q);
  }

  @Get('me')
  @AllowUserTypes('TEACHER')
  async me(@CurrentUser() user: AuthenticatedUser) {
    return this.teachers.get(await this.scope.requireTeacherId(user));
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.TEACHERS_READ)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.teachers.get(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.TEACHERS_CREATE)
  @ApiZodBody(createTeacherSchema)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(createTeacherSchema) body: CreateTeacherInput,
  ) {
    return this.teachers.create(body, user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.TEACHERS_UPDATE)
  @ApiZodBody(updateTeacherSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateTeacherSchema) body: z.infer<typeof updateTeacherSchema>,
  ) {
    return this.teachers.update(id, body);
  }
}
