# Authentication

| Item               | Implementation                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password hashing   | argon2id (19 MiB, t=2); transparent rehash on login                                                                                                       |
| Access token       | JWT HS256, 15 min, claims `sub`, `sid` (session), `typ`; never stored by the server                                                                       |
| Refresh token      | 48 random bytes, stored only as SHA-256; **rotated on every use**                                                                                         |
| Reuse detection    | Presenting a rotated token (outside a 10 s concurrency grace) revokes the whole session                                                                   |
| Web                | Refresh token in `cip_rt` cookie: HttpOnly, Secure (prod), SameSite=Strict, signed, path `/api/v1/auth`; cookie refresh also requires an allowed `Origin` |
| Mobile             | `platform: ios/android` or `X-Client-Platform: mobile` → refresh token in JSON body; app stores it in Expo SecureStore                                    |
| Session revocation | `user_sessions.revoked_at`; principal cache invalidated → effective immediately                                                                           |
| Lockout            | 5 failures → 15 min lock (configurable); per-IP rate limits on auth routes                                                                                |
| Enumeration        | register / forgot-password / resend / OTP request return identical responses                                                                              |
| Verification       | Email link (24 h) or 6-digit SMS OTP (10 min, 5 attempts); tokens single-use                                                                              |
| Invites            | Admin-created accounts get a 7-day set-password link; using it verifies the email                                                                         |

Endpoints: `POST /auth/register|login|refresh|logout|logout-all|verify-email|resend-verification|otp/request|otp/verify|forgot-password|reset-password|change-password`,
`GET /auth/me|sessions|login-history`, `DELETE /auth/sessions/:id`.

**Not yet implemented:** TOTP MFA (required for owner/admin roles before production), social login.
