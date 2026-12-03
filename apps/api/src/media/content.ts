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
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { LessonType, MediaKind, Prisma } from '@prisma/client';
import { PERMISSIONS } from '@cip/shared-types';
import {
  courseModuleSchema,
  createLessonSchema,
  lessonProgressSchema,
  reorderSchema,
  updateLessonSchema,
  z,
  type CreateLessonInput,
} from '@cip/validation';
import { AuditService } from '../audit/audit.service';
import { AllowUserTypes, AuthenticatedUser, CurrentUser } from '../common/auth/decorators';
import { ScopeService } from '../common/auth/scope.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { ApiZodBody, ZBody } from '../common/zod/zod';
import { AiIndexer } from '../ai/indexer';
import { MediaService, mediaSummarySelect } from './media.service';

export type Access = 'manage' | 'staff' | 'student';

const MEDIA_FOR: Record<LessonType, MediaKind[]> = {
  VIDEO: ['VIDEO'],
  DOCUMENT: ['DOCUMENT', 'IMAGE'],
  TEXT: [],
};

const lessonSelect = {
  id: true,
  moduleId: true,
  title: true,
  type: true,
  position: true,
  published: true,
  mediaId: true,
  media: { select: mediaSummarySelect },
} satisfies Prisma.LessonSelect;

@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly media: MediaService,
    private readonly indexer: AiIndexer,
  ) {}

  private async course(courseId: string) {
    const c = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { id: true, code: true, title: true, status: true },
    });
    if (!c) throw new NotFoundException('Course not found');
    return c;
  }

  /** Teachers manage content of courses they are assigned to (directly or via a batch). */
  private async canManage(user: AuthenticatedUser, courseId: string): Promise<boolean> {
    if (user.permissions.has(PERMISSIONS.COURSES_UPDATE)) return true;
    const teacherId = await this.scope.teacherId(user);
    if (!teacherId) return false;
    const [direct, viaBatch] = await Promise.all([
      this.prisma.courseTeacher.findFirst({ where: { courseId, teacherId } }),
      this.prisma.batchTeacher.findFirst({ where: { teacherId, batch: { courseId } } }),
    ]);
    return Boolean(direct || viaBatch);
  }

  private async access(user: AuthenticatedUser, courseId: string): Promise<Access> {
    if (await this.canManage(user, courseId)) return 'manage';
    if (user.permissions.has(PERMISSIONS.COURSES_READ) && user.type !== 'TEACHER') return 'staff';
    const studentId = await this.scope.studentId(user);
    if (studentId) {
      const [enrolled, inBatch] = await Promise.all([
        this.prisma.studentEnrollment.findFirst({
          where: { studentId, courseId, status: 'ACTIVE' },
        }),
        this.prisma.batchStudent.findFirst({
          where: { studentId, leftAt: null, batch: { courseId } },
        }),
      ]);
      if (enrolled || inBatch) return 'student';
    }
    throw new NotFoundException('Course not found');
  }

  /** Course access level for another module (the AI assistant); 404 when none. */
  async courseAccess(user: AuthenticatedUser, courseId: string): Promise<Access> {
    await this.course(courseId);
    return this.access(user, courseId);
  }

  private async assertManage(user: AuthenticatedUser, courseId: string): Promise<void> {
    await this.course(courseId);
    if (!(await this.canManage(user, courseId))) throw new NotFoundException('Course not found');
  }

  private async loadModule(id: string) {
    const m = await this.prisma.courseModule.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Module not found');
    return m;
  }

  private async loadLesson(id: string) {
    const l = await this.prisma.lesson.findUnique({
      where: { id },
      include: {
        module: { select: { courseId: true, title: true } },
        media: { select: mediaSummarySelect },
      },
    });
    if (!l) throw new NotFoundException('Lesson not found');
    return l;
  }

  /** Lesson + caller access; students never see unpublished lessons. */
  private async lessonFor(user: AuthenticatedUser, id: string) {
    const lesson = await this.loadLesson(id);
    const access = await this.access(user, lesson.module.courseId).catch(() => {
      throw new NotFoundException('Lesson not found');
    });
    if (access === 'student' && !lesson.published) throw new NotFoundException('Lesson not found');
    return { lesson, access };
  }

  async content(user: AuthenticatedUser, courseId: string) {
    const course = await this.course(courseId);
    const access = await this.access(user, courseId);
    const studentOnly = access === 'student';
    const modules = await this.prisma.courseModule.findMany({
      where: { courseId },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        title: true,
        position: true,
        lessons: {
          where: studentOnly ? { published: true } : undefined,
          orderBy: { position: 'asc' },
          select: lessonSelect,
        },
      },
    });
    let progress = new Map<string, { positionSec: number; completedAt: Date | null }>();
    if (studentOnly) {
      const studentId = (await this.scope.studentId(user))!;
      const rows = await this.prisma.lessonProgress.findMany({
        where: { studentId, lesson: { module: { courseId } } },
      });
      progress = new Map(rows.map((r) => [r.lessonId, r]));
    }
    return {
      course,
      canManage: access === 'manage',
      modules: modules
        .filter((m) => !studentOnly || m.lessons.length > 0)
        .map((m) => ({
          ...m,
          lessons: m.lessons.map((l) => ({
            ...l,
            progress: studentOnly ? (progress.get(l.id) ?? null) : undefined,
          })),
        })),
    };
  }

  /** Courses the caller can study (students) or teach (teachers), for "My courses". */
  async myCourses(user: AuthenticatedUser) {
    const studentId = await this.scope.studentId(user);
    const teacherId = await this.scope.teacherId(user);
    const where: Prisma.CourseWhereInput = studentId
      ? {
          OR: [
            { enrollments: { some: { studentId, status: 'ACTIVE' } } },
            { batches: { some: { students: { some: { studentId, leftAt: null } } } } },
          ],
        }
      : teacherId
        ? {
            OR: [
              { teachers: { some: { teacherId } } },
              { batches: { some: { teachers: { some: { teacherId } } } } },
            ],
          }
        : { id: { in: [] } };
    const courses = await this.prisma.course.findMany({
      where: { deletedAt: null, ...where },
      orderBy: { title: 'asc' },
      select: { id: true, code: true, title: true, status: true },
    });
    const counts = await this.prisma.lesson.groupBy({
      by: ['moduleId'],
      where: {
        module: { courseId: { in: courses.map((c) => c.id) } },
        ...(studentId ? { published: true } : {}),
      },
      _count: { _all: true },
    });
    const modules = await this.prisma.courseModule.findMany({
      where: { id: { in: counts.map((c) => c.moduleId) } },
      select: { id: true, courseId: true },
    });
    const courseOf = new Map(modules.map((m) => [m.id, m.courseId]));
    const total = new Map<string, number>();
    for (const c of counts) {
      const cid = courseOf.get(c.moduleId)!;
      total.set(cid, (total.get(cid) ?? 0) + c._count._all);
    }
    const done = new Map<string, number>();
    if (studentId) {
      const rows = await this.prisma.lessonProgress.findMany({
        where: { studentId, completedAt: { not: null }, lesson: { published: true } },
        select: { lesson: { select: { module: { select: { courseId: true } } } } },
      });
      for (const r of rows) {
        const cid = r.lesson.module.courseId;
        done.set(cid, (done.get(cid) ?? 0) + 1);
      }
    }
    return courses.map((c) => ({
      ...c,
      lessons: total.get(c.id) ?? 0,
      completed: studentId ? (done.get(c.id) ?? 0) : undefined,
    }));
  }

  async lesson(user: AuthenticatedUser, id: string) {
    const { lesson, access } = await this.lessonFor(user, id);
    let progress = null;
    if (access === 'student') {
      const studentId = (await this.scope.studentId(user))!;
      progress = await this.prisma.lessonProgress.findUnique({
        where: { lessonId_studentId: { lessonId: id, studentId } },
      });
    }
    return { ...lesson, canManage: access === 'manage', progress };
  }

  async playback(user: AuthenticatedUser, id: string) {
    const { lesson } = await this.lessonFor(user, id);
    if (lesson.type !== 'VIDEO' || !lesson.mediaId)
      throw new ConflictException('This lesson has no video');
    return this.media.playback(user.id, await this.media.find(lesson.mediaId));
  }

  async fileUrl(user: AuthenticatedUser, id: string) {
    const { lesson } = await this.lessonFor(user, id);
    if (lesson.type !== 'DOCUMENT' || !lesson.mediaId)
      throw new ConflictException('This lesson has no file');
    return this.media.fileUrl(await this.media.find(lesson.mediaId), 'inline');
  }

  async saveProgress(
    user: AuthenticatedUser,
    id: string,
    input: z.infer<typeof lessonProgressSchema>,
  ) {
    const { lesson, access } = await this.lessonFor(user, id);
    if (access !== 'student') throw new NotFoundException('Lesson not found');
    const studentId = (await this.scope.studentId(user))!;
    const existing = await this.prisma.lessonProgress.findUnique({
      where: { lessonId_studentId: { lessonId: lesson.id, studentId } },
    });
    const completedAt = existing?.completedAt ?? (input.completed ? new Date() : null);
    return this.prisma.lessonProgress.upsert({
      where: { lessonId_studentId: { lessonId: lesson.id, studentId } },
      create: { lessonId: lesson.id, studentId, positionSec: input.positionSec, completedAt },
      update: { positionSec: input.positionSec, completedAt },
    });
  }

  // ─── Authoring ───

  async createModule(user: AuthenticatedUser, courseId: string, title: string) {
    await this.assertManage(user, courseId);
    const last = await this.prisma.courseModule.aggregate({
      where: { courseId },
      _max: { position: true },
    });
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.courseModule.create({
        data: { courseId, title, position: (last._max.position ?? -1) + 1 },
      });
      await this.audit.log(
        { action: 'course_module.created', entityType: 'course_module', entityId: m.id, after: m },
        tx,
      );
      return m;
    });
  }

  async renameModule(user: AuthenticatedUser, id: string, title: string) {
    const m = await this.loadModule(id);
    await this.assertManage(user, m.courseId);
    return this.prisma.courseModule.update({ where: { id }, data: { title } });
  }

  async deleteModule(user: AuthenticatedUser, id: string) {
    const m = await this.loadModule(id);
    await this.assertManage(user, m.courseId);
    const lessons = await this.prisma.lesson.count({ where: { moduleId: id } });
    if (lessons) throw new ConflictException('Move or delete the lessons in this module first');
    await this.prisma.$transaction(async (tx) => {
      await tx.courseModule.delete({ where: { id } });
      await this.audit.log(
        { action: 'course_module.deleted', entityType: 'course_module', entityId: id, before: m },
        tx,
      );
    });
  }

  private async reorder(
    current: { id: string }[],
    ids: string[],
    update: (id: string, position: number) => Prisma.PrismaPromise<unknown>,
  ) {
    const have = new Set(current.map((c) => c.id));
    if (
      ids.length !== have.size ||
      new Set(ids).size !== ids.length ||
      ids.some((i) => !have.has(i))
    )
      throw new BadRequestException('List every item exactly once');
    await this.prisma.$transaction(ids.map((id, i) => update(id, i)));
  }

  async reorderModules(user: AuthenticatedUser, courseId: string, ids: string[]) {
    await this.assertManage(user, courseId);
    const current = await this.prisma.courseModule.findMany({
      where: { courseId },
      select: { id: true },
    });
    await this.reorder(current, ids, (id, position) =>
      this.prisma.courseModule.update({ where: { id }, data: { position } }),
    );
    return this.content(user, courseId);
  }

  async reorderLessons(user: AuthenticatedUser, moduleId: string, ids: string[]) {
    const m = await this.loadModule(moduleId);
    await this.assertManage(user, m.courseId);
    const current = await this.prisma.lesson.findMany({
      where: { moduleId },
      select: { id: true },
    });
    await this.reorder(current, ids, (id, position) =>
      this.prisma.lesson.update({ where: { id }, data: { position } }),
    );
    return this.content(user, m.courseId);
  }

  /** The media must be the caller's own upload (or the caller manages the library) and fit the type. */
  private async checkMedia(
    user: AuthenticatedUser,
    type: LessonType,
    mediaId: string | null | undefined,
    published: boolean,
  ) {
    if (type === 'TEXT') {
      if (mediaId) throw new BadRequestException('Text lessons cannot have a file');
      return;
    }
    if (!mediaId) throw new BadRequestException('Choose a file for this lesson');
    const m = await this.media.findOwned(user, mediaId).catch(() => {
      throw new BadRequestException('File not found');
    });
    if (!m.storageKey.startsWith('media/') || !MEDIA_FOR[type].includes(m.kind))
      throw new BadRequestException(
        type === 'VIDEO' ? 'Choose a video file' : 'Choose a PDF or image',
      );
    if (published && m.status !== 'READY')
      throw new ConflictException('The video is still processing; publish once it is ready');
  }

  async createLesson(user: AuthenticatedUser, moduleId: string, input: CreateLessonInput) {
    const m = await this.loadModule(moduleId);
    await this.assertManage(user, m.courseId);
    await this.checkMedia(user, input.type, input.mediaId, input.published ?? false);
    const last = await this.prisma.lesson.aggregate({
      where: { moduleId },
      _max: { position: true },
    });
    const created = await this.prisma.$transaction(async (tx) => {
      const l = await tx.lesson.create({
        data: {
          moduleId,
          title: input.title,
          type: input.type,
          body: input.body ?? null,
          mediaId: input.mediaId ?? null,
          published: input.published ?? false,
          position: (last._max.position ?? -1) + 1,
          createdById: user.id,
        },
        select: lessonSelect,
      });
      await this.audit.log(
        {
          action: 'lesson.created',
          entityType: 'lesson',
          entityId: l.id,
          after: { title: l.title, type: l.type, courseId: m.courseId },
        },
        tx,
      );
      return l;
    });
    await this.indexer.schedule(created.id);
    return created;
  }

  async updateLesson(
    user: AuthenticatedUser,
    id: string,
    input: z.infer<typeof updateLessonSchema>,
  ) {
    const lesson = await this.loadLesson(id);
    await this.assertManage(user, lesson.module.courseId);
    const mediaId = input.mediaId === undefined ? lesson.mediaId : input.mediaId;
    const published = input.published ?? lesson.published;
    const body = input.body === undefined ? lesson.body : input.body;
    if (lesson.type === 'TEXT' && !body) throw new BadRequestException('Text lessons need content');
    if (input.mediaId !== undefined || (published && !lesson.published))
      await this.checkMedia(user, lesson.type, mediaId, published);
    const updated = await this.prisma.$transaction(async (tx) => {
      const l = await tx.lesson.update({
        where: { id },
        data: { title: input.title, body, mediaId, published },
        select: lessonSelect,
      });
      await this.audit.log(
        {
          action: 'lesson.updated',
          entityType: 'lesson',
          entityId: id,
          before: { title: lesson.title, published: lesson.published, mediaId: lesson.mediaId },
          after: { title: l.title, published: l.published, mediaId: l.mediaId },
        },
        tx,
      );
      return l;
    });
    await this.indexer.schedule(id);
    return updated;
  }

  async deleteLesson(user: AuthenticatedUser, id: string) {
    const lesson = await this.loadLesson(id);
    await this.assertManage(user, lesson.module.courseId);
    await this.prisma.$transaction(async (tx) => {
      await tx.lesson.delete({ where: { id } });
      await this.audit.log(
        {
          action: 'lesson.deleted',
          entityType: 'lesson',
          entityId: id,
          before: { title: lesson.title, courseId: lesson.module.courseId },
        },
        tx,
      );
    });
  }
}

@ApiTags('course content')
@ApiBearerAuth()
@Controller({ version: '1' })
export class ContentController {
  constructor(private readonly content: ContentService) {}

  @Get('my/courses')
  myCourses(@CurrentUser() user: AuthenticatedUser) {
    return this.content.myCourses(user);
  }

  @Get('courses/:courseId/content')
  get(@CurrentUser() user: AuthenticatedUser, @Param('courseId', ParseUUIDPipe) id: string) {
    return this.content.content(user, id);
  }

  @Post('courses/:courseId/modules')
  @ApiZodBody(courseModuleSchema)
  createModule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @ZBody(courseModuleSchema) body: z.infer<typeof courseModuleSchema>,
  ) {
    return this.content.createModule(user, courseId, body.title);
  }

  @Put('courses/:courseId/modules/order')
  @ApiZodBody(reorderSchema)
  reorderModules(
    @CurrentUser() user: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @ZBody(reorderSchema) body: z.infer<typeof reorderSchema>,
  ) {
    return this.content.reorderModules(user, courseId, body.ids);
  }

  @Patch('modules/:id')
  @ApiZodBody(courseModuleSchema)
  renameModule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(courseModuleSchema) body: z.infer<typeof courseModuleSchema>,
  ) {
    return this.content.renameModule(user, id, body.title);
  }

  @Delete('modules/:id')
  @HttpCode(204)
  async deleteModule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.content.deleteModule(user, id);
  }

  @Post('modules/:id/lessons')
  @ApiZodBody(createLessonSchema)
  createLesson(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(createLessonSchema) body: CreateLessonInput,
  ) {
    return this.content.createLesson(user, id, body);
  }

  @Put('modules/:id/lessons/order')
  @ApiZodBody(reorderSchema)
  reorderLessons(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(reorderSchema) body: z.infer<typeof reorderSchema>,
  ) {
    return this.content.reorderLessons(user, id, body.ids);
  }

  @Get('lessons/:id')
  lesson(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.lesson(user, id);
  }

  @Patch('lessons/:id')
  @ApiZodBody(updateLessonSchema)
  updateLesson(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateLessonSchema) body: z.infer<typeof updateLessonSchema>,
  ) {
    return this.content.updateLesson(user, id, body);
  }

  @Delete('lessons/:id')
  @HttpCode(204)
  async deleteLesson(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.content.deleteLesson(user, id);
  }

  @Post('lessons/:id/playback')
  @HttpCode(200)
  playback(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.playback(user, id);
  }

  @Post('lessons/:id/file-url')
  @HttpCode(200)
  fileUrl(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.fileUrl(user, id);
  }

  @Put('lessons/:id/progress')
  @AllowUserTypes('STUDENT')
  @ApiZodBody(lessonProgressSchema)
  progress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(lessonProgressSchema) body: z.infer<typeof lessonProgressSchema>,
  ) {
    return this.content.saveProgress(user, id, body);
  }
}
