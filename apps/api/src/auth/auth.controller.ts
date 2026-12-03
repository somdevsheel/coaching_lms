import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  mfaDisableSchema,
  mfaEnableSchema,
  mfaLoginSchema,
  mfaSetupSchema,
  refreshSchema,
  registerStudentSchema,
  requestOtpSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  verifyOtpSchema,
  z,
} from '@cip/validation';
import { AppConfig } from '../config/app-config.service';
import { AllowWithoutMfa, AuthenticatedUser, CurrentUser, Public } from '../common/auth/decorators';
import { ApiZodBody, ZBody } from '../common/zod/zod';
import { AccountsService } from '../users/accounts.service';
import { AuthService, ClientMeta, LoginSuccess } from './auth.service';
import { MfaService } from './mfa.service';

export const REFRESH_COOKIE = 'cip_rt';
const REFRESH_COOKIE_PATH = '/api/v1/auth';
const STRICT = { default: { limit: 10, ttl: 60_000, blockDuration: 5 * 60_000 } };

const resendSchema = z.object({ identifier: z.string().trim().min(3).max(254) });

@ApiTags('auth')
@AllowWithoutMfa()
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly accounts: AccountsService,
    private readonly config: AppConfig,
    private readonly mfa: MfaService,
  ) {}

  @Public()
  @Throttle(STRICT)
  @Post('register')
  @HttpCode(202)
  @ApiZodBody(registerStudentSchema)
  async register(@ZBody(registerStudentSchema) body: z.infer<typeof registerStudentSchema>) {
    const { verification } = await this.auth.registerStudent(body);
    return {
      message:
        verification === 'email'
          ? 'If the details are valid, a verification link has been sent to your email.'
          : 'If the details are valid, a verification code has been sent to your phone.',
      verification,
    };
  }

  @Public()
  @Throttle(STRICT)
  @Post('login')
  @HttpCode(200)
  @ApiZodBody(loginSchema)
  async login(
    @ZBody(loginSchema) body: z.infer<typeof loginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.auth.login(body, this.meta(req, body.platform));
    if ('mfaToken' in out) return out;
    return this.respondWithSession(out, req, res, body.platform);
  }

  /** Second sign-in step for accounts with two-factor authentication. */
  @Public()
  @Throttle(STRICT)
  @Post('login/mfa')
  @HttpCode(200)
  @ApiZodBody(mfaLoginSchema)
  async loginMfa(
    @ZBody(mfaLoginSchema) body: z.infer<typeof mfaLoginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.auth.completeMfaLogin(body, this.meta(req, body.platform));
    return this.respondWithSession(out, req, res, body.platform);
  }

  @ApiBearerAuth()
  @Get('mfa')
  mfaStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.mfa.status(user.id);
  }

  /** Returns a new secret to add to an authenticator app; confirm with /auth/mfa/enable. */
  @ApiBearerAuth()
  @Throttle(STRICT)
  @Post('mfa/setup')
  @HttpCode(200)
  @ApiZodBody(mfaSetupSchema)
  mfaSetup(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(mfaSetupSchema) body: z.infer<typeof mfaSetupSchema>,
  ) {
    return this.mfa.beginSetup(user.id, body.password);
  }

  @ApiBearerAuth()
  @Throttle(STRICT)
  @Post('mfa/enable')
  @HttpCode(200)
  @ApiZodBody(mfaEnableSchema)
  mfaEnable(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(mfaEnableSchema) body: z.infer<typeof mfaEnableSchema>,
  ) {
    return this.mfa.enable(user.id, body.code);
  }

  @ApiBearerAuth()
  @Throttle(STRICT)
  @Post('mfa/disable')
  @HttpCode(204)
  @ApiZodBody(mfaDisableSchema)
  async mfaDisable(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(mfaDisableSchema) body: z.infer<typeof mfaDisableSchema>,
  ) {
    await this.mfa.disable(user.id, body.password, body, user.roles);
  }

  @ApiBearerAuth()
  @Throttle(STRICT)
  @Post('mfa/recovery-codes')
  @HttpCode(200)
  @ApiZodBody(mfaEnableSchema)
  mfaRecoveryCodes(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(mfaEnableSchema) body: z.infer<typeof mfaEnableSchema>,
  ) {
    return this.mfa.regenerateRecoveryCodes(user.id, body.code);
  }

  /**
   * Web: refresh token comes from the HttpOnly cookie (Origin must be an allowed web origin).
   * Mobile: refresh token is sent in the body and returned in the body.
   */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  @ApiZodBody(refreshSchema)
  async refresh(
    @ZBody(refreshSchema) body: z.infer<typeof refreshSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const fromBody = body.refreshToken;
    const fromCookie = req.signedCookies?.[REFRESH_COOKIE] as string | undefined;
    const raw = fromBody ?? fromCookie;
    if (!raw) throw new UnauthorizedException('Missing refresh token');
    if (!fromBody) this.assertAllowedOrigin(req);

    try {
      const out = await this.auth.refresh(raw, this.meta(req));
      if (fromBody)
        return {
          accessToken: out.accessToken,
          accessTokenExpiresIn: out.expiresIn,
          refreshToken: out.refreshToken,
        };
      this.setRefreshCookie(res, out.refreshToken);
      return { accessToken: out.accessToken, accessTokenExpiresIn: out.expiresIn };
    } catch (err) {
      if (!fromBody) this.clearRefreshCookie(res);
      throw err;
    }
  }

  @ApiBearerAuth()
  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.revokeSession(user.id, user.sessionId, 'logout');
    this.clearRefreshCookie(res);
  }

  @ApiBearerAuth()
  @Post('logout-all')
  @HttpCode(204)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.revokeAllSessions(user.id, 'logout_all');
    this.clearRefreshCookie(res);
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.accounts.getAuthUser(user.id);
  }

  @ApiBearerAuth()
  @Get('sessions')
  sessions(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.listSessions(user.id, user.sessionId);
  }

  @ApiBearerAuth()
  @Delete('sessions/:id')
  @HttpCode(204)
  async revoke(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    const ok = await this.auth.revokeSession(user.id, id, 'user_revoked');
    if (!ok) throw new NotFoundException('Session not found');
  }

  @ApiBearerAuth()
  @Get('login-history')
  history(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.loginHistory(user.id);
  }

  @ApiBearerAuth()
  @Post('change-password')
  @HttpCode(204)
  @ApiZodBody(changePasswordSchema)
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(changePasswordSchema) body: z.infer<typeof changePasswordSchema>,
  ) {
    await this.auth.changePassword(user.id, user.sessionId, body.currentPassword, body.newPassword);
  }

  @Public()
  @Throttle(STRICT)
  @Post('verify-email')
  @HttpCode(204)
  @ApiZodBody(verifyEmailSchema)
  async verifyEmail(@ZBody(verifyEmailSchema) body: z.infer<typeof verifyEmailSchema>) {
    await this.auth.verifyEmail(body.token);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000, blockDuration: 10 * 60_000 } })
  @Post('resend-verification')
  @HttpCode(202)
  @ApiZodBody(resendSchema)
  async resend(@ZBody(resendSchema) body: z.infer<typeof resendSchema>) {
    await this.auth.resendVerification(body.identifier);
    return {
      message: 'If the account exists and is unverified, a new verification message has been sent.',
    };
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000, blockDuration: 10 * 60_000 } })
  @Post('otp/request')
  @HttpCode(202)
  @ApiZodBody(requestOtpSchema)
  async requestOtp(@ZBody(requestOtpSchema) body: z.infer<typeof requestOtpSchema>) {
    await this.auth.requestPhoneOtp(body.phone);
    return { message: 'If the number is registered and unverified, a code has been sent.' };
  }

  @Public()
  @Throttle(STRICT)
  @Post('otp/verify')
  @HttpCode(204)
  @ApiZodBody(verifyOtpSchema)
  async verifyOtp(@ZBody(verifyOtpSchema) body: z.infer<typeof verifyOtpSchema>) {
    await this.auth.verifyPhoneOtp(body.phone, body.code);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000, blockDuration: 10 * 60_000 } })
  @Post('forgot-password')
  @HttpCode(202)
  @ApiZodBody(forgotPasswordSchema)
  async forgot(@ZBody(forgotPasswordSchema) body: z.infer<typeof forgotPasswordSchema>) {
    await this.auth.forgotPassword(body.identifier);
    return {
      message:
        'If an account exists for these details, password reset instructions have been sent.',
    };
  }

  @Public()
  @Throttle(STRICT)
  @Post('reset-password')
  @HttpCode(204)
  @ApiZodBody(resetPasswordSchema)
  async reset(@ZBody(resetPasswordSchema) body: z.infer<typeof resetPasswordSchema>) {
    await this.auth.resetPassword(body.token, body.password);
  }

  // -------------------------------------------------------------------------

  private respondWithSession(
    out: LoginSuccess,
    req: Request,
    res: Response,
    platform?: ClientMeta['platform'],
  ) {
    const { refreshToken, ...result } = out;
    if (this.isNative(req, platform))
      return { ...result, tokens: { ...result.tokens, refreshToken } };
    this.setRefreshCookie(res, refreshToken);
    return result;
  }

  private meta(req: Request, platform?: ClientMeta['platform']): ClientMeta {
    return { ipAddress: req.ip, userAgent: req.header('user-agent'), platform };
  }

  private isNative(req: Request, platform?: string): boolean {
    return (
      platform === 'ios' || platform === 'android' || req.header('x-client-platform') === 'mobile'
    );
  }

  private assertAllowedOrigin(req: Request): void {
    const origin = req.header('origin');
    if (!origin || !this.config.webOrigins.includes(origin)) {
      throw new ForbiddenException('Origin not allowed');
    }
  }

  private setRefreshCookie(res: Response, token: string): void {
    res.cookie(REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'strict',
      signed: true,
      path: REFRESH_COOKIE_PATH,
      maxAge: this.config.get('REFRESH_TTL_DAYS') * 86400_000,
    });
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, {
      path: REFRESH_COOKIE_PATH,
      httpOnly: true,
      sameSite: 'strict',
      secure: this.config.cookieSecure,
    });
  }
}
