# Privacy and data protection

Designed with India's **Digital Personal Data Protection Act, 2023** in mind. **This is not a claim
of legal compliance**; the institute must obtain legal and operational review.

Implemented:

- Consent capture at self-registration (`users.privacy_consent_at`), including guardian consent
  wording for minors; a draft privacy notice at `/privacy` marked "pending legal review".
- Data minimisation in logs and audit trails; role-scoped access to personal data.
- Guardian records are separate from parent _accounts_; a parent account is linked only after
  verification (`student_guardians.verified_at`, parent portal phase).

Planned (tracked in FEATURE_STATUS): data access/export requests, correction workflow, account
erasure with retention exceptions (fee records), retention jobs, parental consent verification
for minors at admin-created admissions, consent withdrawal.
