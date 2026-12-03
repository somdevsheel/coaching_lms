import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, USER_STATUSES, USER_TYPES } from '@cip/shared-types';
import {
  assignRolesSchema,
  createRoleSchema,
  createStaffSchema,
  paginationQuerySchema,
  updateRoleSchema,
  updateUserStatusSchema,
  z,
} from '@cip/validation';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { UsersService } from './users.service';

const userListQuery = paginationQuerySchema.extend({
  type: z.enum(USER_TYPES).optional(),
  status: z.enum(USER_STATUSES).optional(),
});

@ApiTags('users')
@ApiBearerAuth()
@Controller({ path: 'users', version: '1' })
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.USERS_READ)
  @ApiZodQuery(userListQuery)
  list(@ZQuery(userListQuery) q: z.infer<typeof userListQuery>) {
    return this.users.list(q);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.USERS_READ)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Patch(':id/status')
  @RequirePermissions(PERMISSIONS.USERS_SUSPEND)
  @ApiZodBody(updateUserStatusSchema)
  setStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateUserStatusSchema) body: z.infer<typeof updateUserStatusSchema>,
  ) {
    return this.users.setStatus(actor, id, body.status, body.reason);
  }

  @Put(':id/roles')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  @ApiZodBody(assignRolesSchema)
  setRoles(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(assignRolesSchema) body: z.infer<typeof assignRolesSchema>,
  ) {
    return this.users.setRoles(actor, id, body.roleIds);
  }

  @Post(':id/unlock')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  unlock(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.unlock(id);
  }

  @Post(':id/password-link')
  @HttpCode(202)
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  async passwordLink(@Param('id', ParseUUIDPipe) id: string) {
    await this.users.sendPasswordLink(id);
    return { message: 'Password link sent' };
  }
}

@ApiTags('roles')
@ApiBearerAuth()
@Controller({ path: 'roles', version: '1' })
export class RolesController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ROLES_READ)
  list() {
    return this.users.listRoles();
  }

  @Get('permissions')
  @RequirePermissions(PERMISSIONS.ROLES_READ)
  permissions() {
    return this.users.listPermissions();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  @ApiZodBody(createRoleSchema)
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @ZBody(createRoleSchema) body: z.infer<typeof createRoleSchema>,
  ) {
    return this.users.createRole(actor, body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  @ApiZodBody(updateRoleSchema)
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateRoleSchema) body: z.infer<typeof updateRoleSchema>,
  ) {
    return this.users.updateRole(actor, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.deleteRole(id);
  }
}

@ApiTags('staff')
@ApiBearerAuth()
@Controller({ path: 'staff', version: '1' })
export class StaffController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STAFF_READ)
  @ApiZodQuery(paginationQuerySchema)
  list(@ZQuery(paginationQuerySchema) q: z.infer<typeof paginationQuerySchema>) {
    return this.users.listStaff(q);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  @ApiZodBody(createStaffSchema)
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @ZBody(createStaffSchema) body: z.infer<typeof createStaffSchema>,
  ) {
    return this.users.createStaff(actor, body);
  }
}
