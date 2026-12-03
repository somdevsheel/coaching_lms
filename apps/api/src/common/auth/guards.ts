import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { Permission, UserType } from '@cip/shared-types';
import { RequestContext } from '../context/request-context';
import { MFA_REQUIRED_ROLES, type SystemRole } from '@cip/shared-types';
import { AppConfig } from '../../config/app-config.service';
import {
  ALLOW_WITHOUT_MFA,
  ALLOWED_USER_TYPES,
  AuthenticatedUser,
  IS_PUBLIC,
  REQUIRED_PERMISSIONS,
} from './decorators';
import { AccessResolver } from './access-resolver.service';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  typ: 'access';
}

/**
 * Global guard: verifies the bearer access token, confirms the session is still active
 * (revocation takes effect within the cache TTL, immediately on the same node), loads
 * roles/permissions, then enforces @RequirePermissions and @AllowUserTypes.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly access: AccessResolver,
    private readonly config: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const token = this.extractBearer(req);
    if (!token) throw new UnauthorizedException('Authentication required');

    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(token, { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    if (claims.typ !== 'access' || !claims.sub || !claims.sid)
      throw new UnauthorizedException('Invalid access token');

    const principal = await this.access.resolve(claims.sub, claims.sid);
    if (!principal) throw new UnauthorizedException('Session is no longer valid');
    req.user = principal;
    RequestContext.setUser(principal.id);

    if (
      this.config.mfaEnforced &&
      !principal.mfaEnabled &&
      principal.roles.some((r) => MFA_REQUIRED_ROLES.includes(r as SystemRole)) &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_MFA, targets)
    ) {
      throw new ForbiddenException({
        message: 'Set up two-factor authentication to continue',
        code: 'MFA_SETUP_REQUIRED',
      });
    }

    const types = this.reflector.getAllAndOverride<UserType[]>(ALLOWED_USER_TYPES, targets);
    if (types?.length && !types.includes(principal.type)) {
      throw new ForbiddenException('This action is not available for your account type');
    }

    const required =
      this.reflector.getAllAndMerge<Permission[]>(REQUIRED_PERMISSIONS, targets) ?? [];
    const missing = required.filter((p) => !principal.permissions.has(p));
    if (missing.length)
      throw new ForbiddenException('You do not have permission to perform this action');
    return true;
  }

  private extractBearer(req: Request): string | undefined {
    const header = req.header('authorization');
    if (!header) return undefined;
    const [scheme, value] = header.split(' ');
    return scheme?.toLowerCase() === 'bearer' && value ? value : undefined;
  }
}
