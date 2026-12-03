import {
  BadRequestException,
  Body,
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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { randomUUID, createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { PERMISSIONS } from '@cip/shared-types';
import { studentDocumentTypeSchema } from '@cip/validation';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../common/auth/decorators';
import { ScopeService } from '../common/auth/scope.service';
import { PrismaService } from '../common/prisma/prisma.service';
import type { UploadedTmpFile } from '../media/media.service';
import { sniffFile } from '../media/sniff';
import { StorageService } from '../media/storage';
import { cleanFileName, FileUpload } from '../media/upload';

const docSelect = {
  id: true,
  type: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  verifiedAt: true,
  createdAt: true,
} as const;

@Injectable()
export class StudentDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
  ) {}

  private async student(id: string) {
    const s = await this.prisma.student.findUnique({ where: { id }, select: { id: true } });
    if (!s) throw new NotFoundException('Student not found');
  }

  async upload(user: AuthenticatedUser, studentId: string, type: string, file: UploadedTmpFile) {
    await this.student(studentId);
    const parsedType = studentDocumentTypeSchema.safeParse(type);
    if (!parsedType.success) throw new BadRequestException('Choose a valid document type');
    const sniffed = await sniffFile(file.path);
    if (!sniffed || sniffed.kind === 'VIDEO')
      throw new BadRequestException('Upload a PDF, PNG, JPEG or WebP file');
    const hash = createHash('sha256');
    for await (const c of createReadStream(file.path)) hash.update(c as Buffer);
    const storageKey = `students/${studentId}/${randomUUID()}.${sniffed.ext}`;
    await this.storage.putFile(storageKey, file.path, sniffed.mime);
    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.studentDocument.create({
        data: {
          studentId,
          type: parsedType.data,
          fileName: cleanFileName(file.originalname, sniffed.ext),
          storageKey,
          mimeType: sniffed.mime,
          sizeBytes: file.size,
          sha256: hash.digest('hex'),
          uploadedById: user.id,
        },
        select: docSelect,
      });
      await this.audit.log(
        {
          action: 'student_document.uploaded',
          entityType: 'student',
          entityId: studentId,
          after: { documentId: doc.id, type: doc.type, fileName: doc.fileName },
        },
        tx,
      );
      return doc;
    });
  }

  async list(user: AuthenticatedUser, studentId: string) {
    await this.student(studentId);
    await this.assertRead(user, studentId);
    return this.prisma.studentDocument.findMany({
      where: { studentId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: docSelect,
    });
  }

  /** Documents are sensitive: staff with STUDENTS_READ, or the student themself. Not teachers. */
  private async assertRead(user: AuthenticatedUser, studentId: string) {
    if (user.permissions.has(PERMISSIONS.STUDENTS_READ)) return;
    if ((await this.scope.studentId(user)) === studentId) return;
    throw new NotFoundException('Student not found');
  }

  private async doc(studentId: string, docId: string) {
    const d = await this.prisma.studentDocument.findFirst({
      where: { id: docId, studentId, deletedAt: null },
    });
    if (!d) throw new NotFoundException('Document not found');
    return d;
  }

  async url(user: AuthenticatedUser, studentId: string, docId: string) {
    await this.assertRead(user, studentId);
    const d = await this.doc(studentId, docId);
    const expiresInSec = 5 * 60;
    await this.audit.log({
      action: 'student_document.viewed',
      entityType: 'student',
      entityId: studentId,
      after: { documentId: d.id },
      actorUserId: user.id,
    });
    return {
      url: await this.storage.signedUrl(d.storageKey, {
        expiresInSec,
        downloadName: d.fileName,
        contentType: d.mimeType,
        disposition: 'inline',
      }),
      expiresAt: new Date(Date.now() + expiresInSec * 1000).toISOString(),
    };
  }

  async verify(user: AuthenticatedUser, studentId: string, docId: string, verified: boolean) {
    const d = await this.doc(studentId, docId);
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.studentDocument.update({
        where: { id: d.id },
        data: { verifiedAt: verified ? new Date() : null },
        select: docSelect,
      });
      await this.audit.log(
        {
          action: verified ? 'student_document.verified' : 'student_document.unverified',
          entityType: 'student',
          entityId: studentId,
          after: { documentId: d.id },
        },
        tx,
      );
      return out;
    });
  }

  async remove(studentId: string, docId: string) {
    const d = await this.doc(studentId, docId);
    await this.prisma.$transaction(async (tx) => {
      await tx.studentDocument.update({ where: { id: d.id }, data: { deletedAt: new Date() } });
      await this.audit.log(
        {
          action: 'student_document.deleted',
          entityType: 'student',
          entityId: studentId,
          before: { documentId: d.id, fileName: d.fileName },
        },
        tx,
      );
    });
    await this.storage.delete(d.storageKey);
  }
}

@ApiTags('students')
@ApiBearerAuth()
@Controller({ path: 'students/:studentId/documents', version: '1' })
export class StudentDocumentsController {
  constructor(private readonly docs: StudentDocumentsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', ParseUUIDPipe) studentId: string,
  ) {
    return this.docs.list(user, studentId);
  }

  @Post()
  @ApiConsumes('multipart/form-data')
  @RequirePermissions(PERMISSIONS.STUDENTS_UPDATE)
  @UseInterceptors(FileUpload('document'))
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @UploadedFile() file: UploadedTmpFile,
    @Body('type') type: string,
  ) {
    return this.docs.upload(user, studentId, type, file);
  }

  @Post(':docId/url')
  @HttpCode(200)
  url(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Param('docId', ParseUUIDPipe) docId: string,
  ) {
    return this.docs.url(user, studentId, docId);
  }

  @Patch(':docId')
  @RequirePermissions(PERMISSIONS.STUDENTS_UPDATE)
  verify(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Param('docId', ParseUUIDPipe) docId: string,
    @Body('verified') verified: unknown,
  ) {
    if (typeof verified !== 'boolean')
      throw new BadRequestException('verified must be true or false');
    return this.docs.verify(user, studentId, docId, verified);
  }

  @Delete(':docId')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.STUDENTS_UPDATE)
  async remove(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Param('docId', ParseUUIDPipe) docId: string,
  ) {
    await this.docs.remove(studentId, docId);
  }
}
