# Database design

PostgreSQL 16 (pgvector image) via Prisma 6. Schema: [`apps/api/prisma/schema.prisma`](../../apps/api/prisma/schema.prisma).

## Conventions

- UUID primary keys; `snake_case` table/column names via `@@map`/`@map`.
- `created_at` / `updated_at` on mutable tables; soft delete (`deleted_at`) on users, students, courses.
- Money is **integer paise** (`price_in_paise`), never floats.
- Email stored as `citext` (case-insensitive unique). Phones in E.164.
- Human-readable IDs come from Postgres sequences: `STU2026xxxxx`, `EMP00001`, `ADM2026xxxxxx`.

## Integrity enforced by the database

| Constraint                                                                                      | Purpose                                           |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `class_sessions_no_teacher_overlap` / `_classroom_` / `_batch_` (GiST exclusion on `tstzrange`) | No double-booking, even under concurrent requests |
| `institute_profile_singleton` (`id = 1`)                                                        | Exactly one institute                             |
| `academic_sessions_single_current` (partial unique)                                             | One current academic session                      |
| `batch_teachers_unique_assignment`                                                              | A teacher once per batch+subject                  |
| `users_has_identifier`                                                                          | Every user has email or phone                     |
| price / capacity / date checks                                                                  | No negative fees, invalid ranges                  |

## Implemented tables (Phases 1–4)

Identity: `users`, `user_profiles`, `roles`, `permissions`, `role_permissions`, `user_roles`,
`user_sessions`, `refresh_tokens`, `devices`, `verification_tokens`, `login_history`, `audit_logs`.
Institute: `institute_profile`, `system_settings`, `departments`, `academic_sessions`, `staff`.
Students: `students`, `student_admissions`, `student_status_history`, `student_guardians`,
`student_documents`, `student_enrollments`, `student_notes`.
Teachers: `teachers`, `teacher_qualifications`, `teacher_subjects`.
Academics: `courses`, `subjects`, `course_subjects`, `course_teachers` (teacher assignments),
`classrooms`, `batches`, `batch_students`, `batch_teachers`.
Timetable: `timetable` (recurring rules), `class_sessions`.

## Planned tables (added by later migrations)

Content (`modules`, `lessons`, `lesson_resources`, `media_assets`, `media_processing_jobs`,
`lesson_progress`, `bookmarks`, `course_announcements`), live classes (`live_class_*`),
assessments (`question_banks`, `questions`, `question_options`, `exams`, `exam_*`, `assignments`,
`assignment_submissions`, `assignment_grades`, `grading_rubrics`), attendance
(`student_attendance`, `teacher_attendance`, `staff_attendance`, `attendance_corrections`),
finance (`fee_structures`, `student_fee_accounts`, `fee_installments`, `fee_payments`,
`payment_orders`, `payment_transactions`, `payment_webhooks`, `refunds`, `invoices`, `receipts`,
`discounts`, `scholarships`), certificates, notifications, communication, AI
(`ai_documents`, `document_chunks` with `vector`, `ai_chat_sessions`, `ai_messages`,
`ai_usage_records`) and analytics (`learning_events`, `*_metrics`, `support_tickets`).
These are deliberately **not** created ahead of the code that uses them.
