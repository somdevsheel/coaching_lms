# Threat model (STRIDE summary)

| Threat                 | Example                               | Mitigation                                                                                |
| ---------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| Spoofing               | Credential stuffing                   | argon2id, lockout, IP rate limits, login history; MFA for admins (pending)                |
| Spoofing               | Stolen refresh token                  | Rotation + reuse detection revokes session; HttpOnly cookie on web; SecureStore on mobile |
| Tampering              | Edit another student's record         | Permission checks + scope service; mutations limited to staff permissions                 |
| Tampering              | Grant yourself admin                  | Cannot edit own roles; cannot grant permissions you lack; owner roles protected           |
| Repudiation            | "I didn't change that fee"            | Audit log with actor, IP, request id, before/after                                        |
| Information disclosure | Enumerate accounts                    | Uniform responses on register/forgot/resend/OTP                                           |
| Information disclosure | Probe IDs (IDOR)                      | 404 for records outside scope                                                             |
| Information disclosure | Secrets in logs                       | pino redaction; audit redaction                                                           |
| Denial of service      | Login floods                          | Redis rate limits with block windows                                                      |
| Elevation of privilege | Teacher reads all students            | Teachers hold no admin permissions; roster access requires batch assignment               |
| Integrity              | Double-booked teacher/room under race | Postgres exclusion constraints (tested with concurrent requests)                          |

Open items: MFA, upload scanning, payment webhook replay protection, abuse monitoring.
