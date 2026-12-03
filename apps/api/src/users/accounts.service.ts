import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UserStatus, UserType } from '@prisma/client';
import * as argon2 from 'argon2';
import {
  MFA_REQUIRED_ROLES,
  type AuthUser,
  type Permission,
  type SystemRole,
} from '@cip/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';

export const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export interface CreateAccountParams {
  type: UserType;
  email?: string;
  phone?: string;
  password?: string;
  firstName: string;
  lastName: string;
  roleKeys?: string[];
  roleIds?: string[];
  status?: UserStatus;
  dateOfBirth?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | 'UNDISCLOSED';
  privacyConsent?: boolean;
  assignedById?: string;
}

const userWithAccess = {
  profile: true,
  roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
} satisfies Prisma.UserInclude;

type UserWithAccess = Prisma.UserGetPayload<{ include: typeof userWithAccess }>;

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  hashPassword(password: string): Promise<string> {
    return argon2.hash(password, ARGON2_OPTIONS);
  }

  /** Creates user + profile + role assignments inside the caller's transaction. */
  async createAccount(tx: Prisma.TransactionClient, p: CreateAccountParams) {
    await this.assertIdentifiersFree(tx, p.email, p.phone);
    const roleIds = [...(p.roleIds ?? [])];
    if (p.roleKeys?.length) {
      const roles = await tx.role.findMany({
        where: { key: { in: p.roleKeys } },
        select: { id: true, key: true },
      });
      if (roles.length !== p.roleKeys.length)
        throw new NotFoundException('One or more roles do not exist');
      roleIds.push(...roles.map((r) => r.id));
    }
    if (p.roleIds?.length) {
      const count = await tx.role.count({ where: { id: { in: p.roleIds } } });
      if (count !== p.roleIds.length) throw new NotFoundException('One or more roles do not exist');
    }
    return tx.user.create({
      data: {
        type: p.type,
        email: p.email ?? null,
        phone: p.phone ?? null,
        passwordHash: p.password ? await this.hashPassword(p.password) : null,
        status: p.status ?? 'ACTIVE',
        privacyConsentAt: p.privacyConsent ? new Date() : null,
        profile: {
          create: {
            firstName: p.firstName,
            lastName: p.lastName,
            dateOfBirth: p.dateOfBirth ? new Date(p.dateOfBirth) : null,
            gender: p.gender ?? null,
          },
        },
        roles: {
          create: [...new Set(roleIds)].map((roleId) => ({
            roleId,
            assignedById: p.assignedById ?? null,
          })),
        },
      },
    });
  }

  async assertIdentifiersFree(
    tx: Prisma.TransactionClient,
    email?: string,
    phone?: string,
  ): Promise<void> {
    if (!email && !phone) return;
    const existing = await tx.user.findFirst({
      where: { OR: [...(email ? [{ email }] : []), ...(phone ? [{ phone }] : [])] },
      select: { email: true, phone: true },
    });
    if (existing) {
      const field =
        email && existing.email?.toLowerCase() === email.toLowerCase() ? 'email' : 'phone';
      throw new ConflictException(`An account with this ${field} already exists`);
    }
  }

  async getAuthUser(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: userWithAccess,
    });
    if (!user) throw new NotFoundException('User not found');
    return toAuthUser(user);
  }
}

export function toAuthUser(user: UserWithAccess): AuthUser {
  const permissions = [
    ...new Set(
      user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.key as Permission)),
    ),
  ];
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    type: user.type,
    status: user.status,
    firstName: user.profile?.firstName ?? '',
    lastName: user.profile?.lastName ?? '',
    roles: user.roles.map((r) => r.role.key),
    permissions,
    emailVerified: Boolean(user.emailVerifiedAt),
    mfaEnabled: user.mfaEnabled,
    mfaRequired: user.roles.some((r) => MFA_REQUIRED_ROLES.includes(r.role.key as SystemRole)),
  };
}
