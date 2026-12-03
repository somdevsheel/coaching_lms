import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ALL_PERMISSIONS, type Permission } from '@cip/shared-types';
import type { CreateStaffInput, PaginationQuery } from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AccessResolver } from '../common/auth/access-resolver.service';
import type { AuthenticatedUser } from '../common/auth/decorators';
import { orderBy, pageArgs, paginated } from '../common/util/pagination';
import { AuthService } from '../auth/auth.service';
import { AccountsService } from './accounts.service';

const PROTECTED_ROLES = ['institute_owner', 'super_admin'];

export function employeeCode(seq: number): string {
  return `EMP${String(seq).padStart(5, '0')}`;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessResolver,
    private readonly accounts: AccountsService,
    private readonly auth: AuthService,
  ) {}

  async list(
    q: PaginationQuery & { type?: 'STUDENT' | 'TEACHER' | 'STAFF' | 'PARENT'; status?: string },
  ) {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      type: q.type,
      status: q.status as Prisma.EnumUserStatusFilter['equals'],
      ...(q.search
        ? {
            OR: [
              { email: { contains: q.search, mode: 'insensitive' } },
              { phone: { contains: q.search } },
              { profile: { firstName: { contains: q.search, mode: 'insensitive' } } },
              { profile: { lastName: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: orderBy(
          ['createdAt', 'email', 'lastLoginAt'] as const,
          q.sortBy,
          q.sortOrder,
          'createdAt',
        ),
        ...pageArgs(q),
        select: {
          id: true,
          email: true,
          phone: true,
          type: true,
          status: true,
          lastLoginAt: true,
          createdAt: true,
          lockedUntil: true,
          profile: { select: { firstName: true, lastName: true } },
          roles: { select: { role: { select: { id: true, key: true, name: true } } } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        email: true,
        phone: true,
        type: true,
        status: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        lastLoginAt: true,
        lockedUntil: true,
        createdAt: true,
        profile: true,
        roles: { select: { role: { select: { id: true, key: true, name: true } } } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async setStatus(
    actor: AuthenticatedUser,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED',
    reason?: string,
  ) {
    if (actor.id === id)
      throw new BadRequestException('You cannot change the status of your own account');
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: { roles: { include: { role: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    await this.assertCanManage(
      actor,
      user.roles.map((r) => r.role.key),
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status } });
      await this.audit.log(
        {
          action: 'user.status_changed',
          entityType: 'user',
          entityId: id,
          before: { status: user.status },
          after: { status, reason },
        },
        tx,
      );
    });
    if (status !== 'ACTIVE')
      await this.auth.revokeAllSessions(id, `account_${status.toLowerCase()}`);
    else await this.access.invalidateUser(id);
    return this.get(id);
  }

  async unlock(id: string) {
    await this.prisma.user.update({
      where: { id },
      data: { failedLoginCount: 0, lockedUntil: null },
    });
    await this.audit.log({ action: 'user.unlocked', entityType: 'user', entityId: id });
  }

  async sendPasswordLink(id: string) {
    const user = await this.prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!user) throw new NotFoundException('User not found');
    await this.auth.sendPasswordLink(user, user.passwordHash ? 'reset' : 'invite');
    await this.audit.log({ action: 'user.password_link_sent', entityType: 'user', entityId: id });
  }

  /**
   * Replace a user's roles. Prevents privilege escalation: an actor can only grant roles whose
   * permissions they themselves hold, cannot edit their own roles, and only owners/super admins
   * can grant or remove owner/super-admin roles.
   */
  async setRoles(actor: AuthenticatedUser, userId: string, roleIds: string[]) {
    if (actor.id === userId) throw new ForbiddenException('You cannot change your own roles');
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: { roles: { include: { role: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    const roles = await this.prisma.role.findMany({
      where: { id: { in: roleIds } },
      include: { permissions: { include: { permission: true } } },
    });
    if (roles.length !== new Set(roleIds).size)
      throw new NotFoundException('One or more roles do not exist');

    await this.assertCanManage(actor, [
      ...user.roles.map((r) => r.role.key),
      ...roles.map((r) => r.key),
    ]);
    const granted = roles.flatMap((r) => r.permissions.map((p) => p.permission.key as Permission));
    const exceeding = granted.filter((p) => !actor.permissions.has(p));
    if (exceeding.length)
      throw new ForbiddenException('You cannot grant permissions you do not hold');

    const before = user.roles.map((r) => r.role.key);
    await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId } });
      await tx.userRole.createMany({
        data: roles.map((r) => ({ userId, roleId: r.id, assignedById: actor.id })),
      });
      await this.audit.log(
        {
          action: 'user.roles_changed',
          entityType: 'user',
          entityId: userId,
          before: { roles: before },
          after: { roles: roles.map((r) => r.key) },
        },
        tx,
      );
    });
    await this.access.invalidateUser(userId);
    return this.get(userId);
  }

  async assertCanManage(actor: AuthenticatedUser, targetRoleKeys: string[]): Promise<void> {
    const touchesProtected = targetRoleKeys.some((k) => PROTECTED_ROLES.includes(k));
    if (touchesProtected && !actor.roles.some((k) => PROTECTED_ROLES.includes(k))) {
      throw new ForbiddenException(
        'Only the institute owner or a super administrator can manage this account',
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Staff
  // ---------------------------------------------------------------------------

  async createStaff(actor: AuthenticatedUser, input: CreateStaffInput) {
    const roles = await this.prisma.role.findMany({
      where: { id: { in: input.roleIds } },
      include: { permissions: { include: { permission: true } } },
    });
    if (roles.length !== new Set(input.roleIds).size)
      throw new NotFoundException('One or more roles do not exist');
    if (
      roles.some(
        (r) =>
          r.key === 'student' ||
          r.key === 'parent' ||
          r.key === 'teacher' ||
          r.key === 'assistant_teacher',
      )
    ) {
      throw new BadRequestException('Use the student/teacher endpoints for those account types');
    }
    await this.assertCanManage(
      actor,
      roles.map((r) => r.key),
    );
    const exceeding = roles
      .flatMap((r) => r.permissions.map((p) => p.permission.key as Permission))
      .filter((p) => !actor.permissions.has(p));
    if (exceeding.length)
      throw new ForbiddenException('You cannot grant permissions you do not hold');

    const staff = await this.prisma.$transaction(async (tx) => {
      const user = await this.accounts.createAccount(tx, {
        type: 'STAFF',
        email: input.email,
        phone: input.phone,
        firstName: input.firstName,
        lastName: input.lastName,
        roleIds: input.roleIds,
        assignedById: actor.id,
      });
      const seq = await this.prisma.nextSequence(tx, 'employee_code_seq');
      const created = await tx.staff.create({
        data: {
          userId: user.id,
          employeeCode: employeeCode(seq),
          departmentId: input.departmentId,
          jobTitle: input.jobTitle,
          joinedOn: new Date(),
        },
        include: { user: { select: { id: true, email: true, phone: true } } },
      });
      await this.audit.log(
        {
          action: 'staff.created',
          entityType: 'staff',
          entityId: created.id,
          after: { ...input, roles: roles.map((r) => r.key) },
        },
        tx,
      );
      return created;
    });
    await this.auth.sendPasswordLink(staff.user, 'invite');
    return staff;
  }

  async listStaff(q: PaginationQuery) {
    const where: Prisma.StaffWhereInput = q.search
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
      this.prisma.staff.findMany({
        where,
        ...pageArgs(q),
        orderBy: { createdAt: q.sortOrder },
        include: {
          department: true,
          user: {
            select: {
              id: true,
              email: true,
              phone: true,
              status: true,
              profile: { select: { firstName: true, lastName: true } },
              roles: { select: { role: { select: { key: true, name: true } } } },
            },
          },
        },
      }),
      this.prisma.staff.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  // ---------------------------------------------------------------------------
  // Roles
  // ---------------------------------------------------------------------------

  listRoles() {
    return this.prisma.role.findMany({
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: {
        permissions: { select: { permission: { select: { key: true } } } },
        _count: { select: { users: true } },
      },
    });
  }

  listPermissions() {
    return this.prisma.permission.findMany({ orderBy: { key: 'asc' } });
  }

  async createRole(
    actor: AuthenticatedUser,
    input: { key: string; name: string; description?: string; permissions: string[] },
  ) {
    const perms = this.validatePermissions(actor, input.permissions);
    const exists = await this.prisma.role.findUnique({ where: { key: input.key } });
    if (exists) throw new ConflictException('A role with this key already exists');
    const role = await this.prisma.$transaction(async (tx) => {
      const permissionRows = await tx.permission.findMany({ where: { key: { in: perms } } });
      const created = await tx.role.create({
        data: {
          key: input.key,
          name: input.name,
          description: input.description,
          isSystem: false,
          permissions: { create: permissionRows.map((p) => ({ permissionId: p.id })) },
        },
      });
      await this.audit.log(
        {
          action: 'role.created',
          entityType: 'role',
          entityId: created.id,
          after: { ...input, permissions: perms },
        },
        tx,
      );
      return created;
    });
    return role;
  }

  async updateRole(
    actor: AuthenticatedUser,
    id: string,
    input: { name?: string; description?: string; permissions?: string[] },
  ) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { permissions: { include: { permission: true } } },
    });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem && input.permissions) {
      throw new BadRequestException(
        'System role permissions cannot be edited; create a custom role instead',
      );
    }
    const perms = input.permissions
      ? this.validatePermissions(actor, input.permissions)
      : undefined;
    await this.prisma.$transaction(async (tx) => {
      await tx.role.update({
        where: { id },
        data: { name: input.name, description: input.description },
      });
      if (perms) {
        const rows = await tx.permission.findMany({ where: { key: { in: perms } } });
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        await tx.rolePermission.createMany({
          data: rows.map((p) => ({ roleId: id, permissionId: p.id })),
        });
      }
      await this.audit.log(
        {
          action: 'role.updated',
          entityType: 'role',
          entityId: id,
          before: { name: role.name, permissions: role.permissions.map((p) => p.permission.key) },
          after: input,
        },
        tx,
      );
    });
    await this.access.invalidateRole(id);
    return this.prisma.role.findUnique({
      where: { id },
      include: { permissions: { select: { permission: { select: { key: true } } } } },
    });
  }

  async deleteRole(id: string) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) throw new BadRequestException('System roles cannot be deleted');
    if (role._count.users > 0) throw new ConflictException('Role is still assigned to users');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.log({
      action: 'role.deleted',
      entityType: 'role',
      entityId: id,
      before: { key: role.key },
    });
  }

  private validatePermissions(actor: AuthenticatedUser, permissions: string[]): Permission[] {
    const unknown = permissions.filter((p) => !(ALL_PERMISSIONS as string[]).includes(p));
    if (unknown.length) throw new BadRequestException(`Unknown permissions: ${unknown.join(', ')}`);
    const exceeding = permissions.filter((p) => !actor.permissions.has(p as Permission));
    if (exceeding.length)
      throw new ForbiddenException('You cannot grant permissions you do not hold');
    return [...new Set(permissions)] as Permission[];
  }
}
