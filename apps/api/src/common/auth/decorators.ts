import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission, UserType } from '@cip/shared-types';

export interface AuthenticatedUser {
  id: string;
  sessionId: string;
  type: UserType;
  roles: string[];
  permissions: Set<Permission>;
  mfaEnabled: boolean;
}

export const IS_PUBLIC = 'isPublic';
export const REQUIRED_PERMISSIONS = 'requiredPermissions';
export const ALLOWED_USER_TYPES = 'allowedUserTypes';
export const ALLOW_WITHOUT_MFA = 'allowWithoutMfa';

/** Skip authentication for this route. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Reachable by users whose role requires MFA but who have not enrolled yet (sign-out, profile,
 * MFA setup). Everything else answers 403 MFA_SETUP_REQUIRED while enforcement is on.
 */
export const AllowWithoutMfa = () => SetMetadata(ALLOW_WITHOUT_MFA, true);

/** Require ALL of the given permissions. */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

/** Restrict a route to particular account types (e.g. self-service endpoints for students). */
export const AllowUserTypes = (...types: UserType[]) => SetMetadata(ALLOWED_USER_TYPES, types);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    return ctx.switchToHttp().getRequest().user;
  },
);
