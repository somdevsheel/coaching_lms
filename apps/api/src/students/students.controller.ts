import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@cip/shared-types';
import {
  changeStudentStatusSchema,
  createStudentSchema,
  guardianSchema,
  studentListQuerySchema,
  updateStudentSchema,
  z,
  type CreateStudentInput,
} from '@cip/validation';
import {
  AllowUserTypes,
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../common/auth/decorators';
import { ScopeService } from '../common/auth/scope.service';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { CSV_COLUMNS, StudentsService } from './students.service';

const importSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
  dryRun: z.boolean().default(true),
});
const noteSchema = z.object({ body: z.string().trim().min(1).max(2000) });

@ApiTags('students')
@ApiBearerAuth()
@Controller({ path: 'students', version: '1' })
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly scope: ScopeService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STUDENTS_READ)
  @ApiZodQuery(studentListQuerySchema)
  list(@ZQuery(studentListQuerySchema) q: z.infer<typeof studentListQuerySchema>) {
    return this.students.list(q);
  }

  @Get('me')
  @AllowUserTypes('STUDENT')
  async me(@CurrentUser() user: AuthenticatedUser) {
    return this.students.get(await this.scope.requireStudentId(user));
  }

  @Get('import/template')
  @RequirePermissions(PERMISSIONS.STUDENTS_IMPORT)
  template() {
    return { columns: CSV_COLUMNS, csv: `${CSV_COLUMNS.join(',')}\n` };
  }

  @Post('import')
  @RequirePermissions(PERMISSIONS.STUDENTS_IMPORT, PERMISSIONS.STUDENTS_CREATE)
  @ApiZodBody(importSchema)
  import(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(importSchema) body: z.infer<typeof importSchema>,
  ) {
    return this.students.importCsv(body.csv, user.id, body.dryRun);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.scope.assertStudentAccess(user, id);
    return this.students.get(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STUDENTS_CREATE)
  @ApiZodBody(createStudentSchema)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(createStudentSchema) body: CreateStudentInput,
  ) {
    return this.students.create(body, user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.STUDENTS_UPDATE)
  @ApiZodBody(updateStudentSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateStudentSchema) body: z.infer<typeof updateStudentSchema>,
  ) {
    return this.students.update(id, body);
  }

  @Post(':id/status')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiZodBody(changeStudentStatusSchema)
  changeStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(changeStudentStatusSchema) body: z.infer<typeof changeStudentStatusSchema>,
  ) {
    return this.students.changeStatus(id, body.status, user.id, body.reason);
  }

  @Get(':id/status-history')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_READ)
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.students.statusHistory(id);
  }

  @Get(':id/id-card')
  async idCard(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.scope.assertStudentAccess(user, id);
    return this.students.idCard(id);
  }

  @Post(':id/guardians')
  @RequirePermissions(PERMISSIONS.STUDENTS_UPDATE)
  @ApiZodBody(guardianSchema)
  addGuardian(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(guardianSchema) body: z.infer<typeof guardianSchema>,
  ) {
    return this.students.addGuardian(id, body);
  }

  @Delete(':id/guardians/:guardianId')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.STUDENTS_UPDATE)
  removeGuardian(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('guardianId', ParseUUIDPipe) guardianId: string,
  ) {
    return this.students.removeGuardian(id, guardianId);
  }

  @Get(':id/notes')
  @RequirePermissions(PERMISSIONS.STUDENTS_READ)
  notes(@Param('id', ParseUUIDPipe) id: string) {
    return this.students.notes(id);
  }

  @Post(':id/notes')
  @RequirePermissions(PERMISSIONS.STUDENTS_UPDATE)
  @ApiZodBody(noteSchema)
  addNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(noteSchema) body: z.infer<typeof noteSchema>,
  ) {
    return this.students.addNote(id, body.body, user.id);
  }
}
