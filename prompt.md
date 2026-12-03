# MASTER PROJECT PROMPT
# BUILD A COMPLETE PRODUCTION-GRADE COACHING INSTITUTE MANAGEMENT AND LEARNING MANAGEMENT SYSTEM (LMS)

## 1. YOUR ROLE

Act as a principal software architect, senior full-stack developer, mobile application developer, database architect, DevOps engineer, UI/UX designer, security engineer, and QA automation engineer.

Your task is to build a complete, production-grade Coaching Institute Management System with an integrated Learning Management System.

This is a platform for ONE coaching institute only.

It is NOT a multi-tenant SaaS platform.

It is NOT a platform where other institutes can register and create their own accounts.

The application will be owned and operated by one coaching institute. It will manage the institute's students, teachers, academic activities, courses, batches, examinations, fees, live classes, assignments, attendance, and administration.

The system must support:

1. Individual students.
2. Individual teachers and instructors.
3. Institute administrators.
4. Institute management.
5. Authorized academic and administrative staff.
6. Parents or guardians, if enabled.

Build a complete, connected ecosystem with web and mobile applications.

Do not create a basic demo or static dashboard. Build real functionality with a proper backend, database, authentication, permissions, testing, and deployment infrastructure.

First inspect the existing repository before modifying anything. Preserve useful existing code and configuration.

Do not delete existing project files without understanding their purpose.

---

# 2. PRODUCT OBJECTIVE

Create a centralized digital platform for managing the complete operations of a coaching institute.

The institute should be able to manage its complete academic and administrative activities through one system.

The platform should provide:

- Student registration and management.
- Teacher and instructor management.
- Course management.
- Subject management.
- Batch management.
- Class scheduling.
- Live online classes.
- Recorded video lectures.
- Study materials.
- PDF and document resources.
- Online examinations.
- MCQ tests.
- Previous-year questions.
- Assignments.
- Attendance.
- Fee management.
- Payment tracking.
- Student performance analytics.
- Parent communication.
- Certificates.
- Notifications.
- AI-powered learning assistance.
- Institute reports.
- Administrative management.

The platform should work across web, Android, and iOS.

All applications must connect to the same centralized backend and database.

---

# 3. APPLICATIONS TO BUILD

Build the following application experiences.

## A. Student web application

Technology:
- Next.js.
- React.
- TypeScript.
- App Router.
- Tailwind CSS.

Student features:

- Registration and login.
- Student dashboard.
- Personal profile.
- Course enrollment.
- My courses.
- My batches.
- Subject-wise learning.
- Recorded lectures.
- Live classes.
- Video playback.
- PDF study materials.
- Notes and bookmarks.
- Assignments.
- Online examinations.
- MCQ practice.
- Previous-year questions.
- Test results.
- Performance analytics.
- Attendance history.
- Fee status.
- Payment history.
- Certificates.
- Notifications.
- AI learning assistant.
- Support and help.

## B. React Native mobile application

Technology:

- React Native.
- Expo.
- TypeScript.
- Expo Router.

Build one cross-platform mobile application for Android and iOS.

The application must support student and teacher experiences using role-based navigation.

Student mobile features:

- Login and authentication.
- Student dashboard.
- Course access.
- Recorded lectures.
- Live classes.
- PDF viewer.
- Study materials.
- Offline downloads where permitted.
- MCQ practice.
- Online examinations.
- Assignments.
- Assignment submissions.
- Attendance.
- Notifications.
- Payment information.
- Learning progress.
- Certificates.
- AI learning assistant.
- Profile and settings.

Teacher mobile features:

- Teacher dashboard.
- Assigned courses.
- Assigned batches.
- Class schedules.
- Live-class controls.
- Attendance.
- Student lists.
- Assignments.
- Submission review.
- Marks and grading.
- Notifications.

Build native mobile user experiences. Do not simply reproduce the desktop interface on mobile.

## C. Teacher and instructor web application

Teachers must have a dedicated dashboard.

Features:

- Teacher profile.
- Assigned subjects.
- Assigned courses.
- Assigned batches.
- Student lists.
- Class timetable.
- Live-class scheduling.
- Start and end live classes.
- Upload recorded lectures.
- Upload study materials.
- Create assignments.
- Create quizzes.
- Create examinations, if authorized.
- Question bank.
- Grade assignments.
- Evaluate descriptive answers.
- Mark attendance.
- View student performance.
- Publish announcements.
- Send notifications.
- View teaching analytics.

Teachers must only access the courses, batches, students, and records they are authorized to manage.

## D. Institute administration web dashboard

Create a centralized administration dashboard for the institute owner and authorized administrative staff.

The dashboard must manage the complete institute.

Features:

- Dashboard overview.
- Student management.
- Teacher management.
- Staff management.
- Course management.
- Subject management.
- Batch management.
- Academic sessions.
- Timetable management.
- Classroom management.
- Live-class management.
- Attendance management.
- Examination management.
- Question bank.
- Assignment management.
- Fee management.
- Payment tracking.
- Expense records, if enabled.
- Student admission management.
- Student documents.
- Certificates.
- Reports.
- Notifications.
- Institute settings.
- Staff permissions.
- Audit logs.

Do not build an organization registration system or multi-institute administration.

There is only one institute.

---

# 4. TECHNICAL STACK

Use the following architecture.

## Frontend web

- Next.js.
- React.
- TypeScript.
- Tailwind CSS.
- Reusable UI components.
- Responsive design.

## Mobile

- React Native.
- Expo.
- TypeScript.
- Expo Router.
- TanStack Query.
- Zustand.
- Zod.
- Expo SecureStore.
- Expo Notifications.
- Expo SQLite where offline storage is needed.

## Backend

- NestJS.
- TypeScript.
- REST API.
- WebSocket gateway.
- OpenAPI/Swagger.

## Database

- PostgreSQL.
- Prisma ORM.

## Infrastructure

- Redis.
- BullMQ.
- Docker.
- Object storage.
- CDN.
- GitHub Actions.

## Video and live communication

- LiveKit.
- WebRTC.
- FFmpeg.
- HLS.
- LiveKit Egress.

## Payment

- Razorpay as the primary payment gateway for India.

## Notifications

- Firebase Cloud Messaging.
- Expo Push Notifications.
- Email provider abstraction.
- SMS provider abstraction.

## AI

- LLM API abstraction.
- Retrieval-Augmented Generation.
- PostgreSQL pgvector.

## Monitoring

- OpenTelemetry.
- Prometheus.
- Grafana.
- Sentry or an equivalent error-monitoring service.

Choose stable and compatible versions of dependencies.

Do not introduce unnecessary microservices. Start with a modular monolith that can scale as institute usage increases.

---

# 5. PROJECT STRUCTURE

Use a monorepo with pnpm workspaces and Turborepo where appropriate.

Recommended structure:

```text
coaching-institute-platform/
│
├── apps/
│   ├── web/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── layouts/
│   │   ├── services/
│   │   ├── lib/
│   │   └── tests/
│   │
│   ├── mobile/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── store/
│   │   ├── navigation/
│   │   ├── theme/
│   │   └── tests/
│   │
│   └── api/
│       ├── src/
│       │   ├── auth/
│       │   ├── users/
│       │   ├── students/
│       │   ├── teachers/
│       │   ├── staff/
│       │   ├── courses/
│       │   ├── subjects/
│       │   ├── batches/
│       │   ├── timetable/
│       │   ├── lessons/
│       │   ├── media/
│       │   ├── live-classes/
│       │   ├── attendance/
│       │   ├── exams/
│       │   ├── questions/
│       │   ├── assignments/
│       │   ├── payments/
│       │   ├── fees/
│       │   ├── certificates/
│       │   ├── notifications/
│       │   ├── ai/
│       │   ├── analytics/
│       │   ├── reports/
│       │   ├── audit/
│       │   ├── integrations/
│       │   ├── jobs/
│       │   └── common/
│       └── test/
│
├── packages/
│   ├── shared-types/
│   ├── validation/
│   ├── api-client/
│   ├── shared-utils/
│   ├── configuration/
│   └── design-tokens/
│
├── infrastructure/
│   ├── docker/
│   ├── database/
│   ├── monitoring/
│   ├── deployment/
│   └── scripts/
│
├── docs/
│   ├── architecture/
│   ├── database/
│   ├── api/
│   ├── security/
│   ├── deployment/
│   └── development/
│
├── scripts/
├── .github/
│   └── workflows/
│
├── docker-compose.yml
├── README.md
├── CONTRIBUTING.md
├── .env.example
└── package.json
```

Improve the structure if required, but preserve separation between web, mobile, backend, and shared packages.

---

# 6. AUTHENTICATION AND USER MANAGEMENT

Implement secure authentication.

Features:

- Student registration.
- Teacher registration by authorized administrator.
- Staff account creation.
- Email and phone authentication.
- Email verification.
- OTP verification.
- Login.
- Logout.
- Forgot password.
- Password reset.
- Password hashing.
- Secure access tokens.
- Refresh-token rotation.
- Session management.
- Device management.
- Login history.
- Account suspension.
- Account activation.
- Account recovery.
- Optional MFA.
- Optional social login.

For web, use secure HttpOnly cookies where appropriate.

For mobile, store credentials using Expo SecureStore.

Never store passwords or tokens in plaintext.

Implement login rate limiting and account lockout protections.

The institute administrator must be able to create, activate, suspend, and manage student and teacher accounts.

---

# 7. USER ROLES AND PERMISSIONS

Implement a centralized role-based access control system.

Initial roles:

1. Institute Owner.
2. Super Administrator.
3. Institute Administrator.
4. Academic Manager.
5. Admission Staff.
6. Accounts Staff.
7. Examination Controller.
8. Teacher.
9. Assistant Teacher.
10. Student.
11. Parent or Guardian.
12. Support Staff.

Allow custom roles and permissions.

Examples of permissions:

- Create students.
- Edit students.
- Delete or deactivate students.
- Create teachers.
- Assign teachers.
- Create courses.
- Publish courses.
- Create batches.
- Assign students to batches.
- Schedule classes.
- Start live classes.
- Upload videos.
- Create examinations.
- Grade assignments.
- View fees.
- Record payments.
- Issue certificates.
- View reports.
- Manage staff.

All permissions must be validated by the backend.

Teachers must not automatically receive administrative access.

Students must only access their own academic records and authorized learning content.

---

# 8. STUDENT ADMISSION AND MANAGEMENT

Create a complete student admission system.

Features:

- Student registration.
- Admission form.
- Student profile.
- Student ID generation.
- Photograph.
- Contact information.
- Address.
- Parent/guardian details.
- Emergency contact.
- Academic qualifications.
- Previous educational information.
- Course selection.
- Subject selection.
- Batch allocation.
- Admission date.
- Admission status.
- Fee structure.
- Uploaded documents.
- Student ID card.
- Admission confirmation.

Student statuses:

- Inquiry.
- Application submitted.
- Under review.
- Admitted.
- Active.
- Inactive.
- Completed.
- Suspended.
- Withdrawn.

Allow authorized staff to import students through CSV.

Support document uploads with file validation.

---

# 9. TEACHER AND STAFF MANAGEMENT

Teacher management:

- Teacher profile.
- Photograph.
- Qualifications.
- Experience.
- Subjects.
- Assigned courses.
- Assigned batches.
- Teaching timetable.
- Attendance.
- Assigned students.
- Uploaded lectures.
- Assignments.
- Examination responsibilities.
- Performance reports.

Staff management:

- Staff profile.
- Department.
- Job role.
- Permissions.
- Employment status.
- Contact information.
- Attendance, if enabled.

---

# 10. COURSE, SUBJECT AND BATCH MANAGEMENT

Build a comprehensive academic management system.

## Courses

- Create courses.
- Edit courses.
- Publish courses.
- Course categories.
- Course descriptions.
- Course duration.
- Course pricing.
- Course thumbnails.
- Course prerequisites.
- Course syllabus.
- Assign teachers.
- Course materials.
- Course completion rules.

## Subjects

- Create subjects.
- Subject descriptions.
- Subject codes.
- Subject teachers.
- Subject-specific resources.
- Subject-wise performance.

## Batches

- Create batches.
- Batch name.
- Batch code.
- Academic session.
- Course.
- Subjects.
- Assigned teachers.
- Students.
- Classroom.
- Timetable.
- Start date.
- End date.
- Batch status.

Support multiple batches within the same institute.

Allow a student to belong to the appropriate courses and batches based on their enrollment.

Do not confuse batches with organizations. Batches are academic groups inside the single coaching institute.

---

# 11. CLASS TIMETABLE AND SCHEDULING

Create a centralized timetable management system.

Features:

- Daily timetable.
- Weekly timetable.
- Monthly calendar.
- Subject-wise schedule.
- Teacher-wise schedule.
- Batch-wise schedule.
- Classroom allocation.
- Online class allocation.
- Recurring classes.
- Class cancellation.
- Class rescheduling.
- Substitute teacher.
- Schedule conflict detection.
- Upcoming class notifications.

Prevent double-booking of teachers and physical classrooms.

Display the correct timezone and class schedule to students and teachers.

---

# 12. COURSE CONTENT AND LEARNING MANAGEMENT

Course structure:

```text
Course
  |
  ├── Subjects
  |
  ├── Modules
  |     |
  |     ├── Lessons
  |     |     ├── Recorded Video
  |     |     ├── PDF
  |     |     ├── Text
  |     |     ├── Audio
  |     |     ├── Presentation
  |     |     ├── Quiz
  |     |     └── Assignment
  |     |
  |     └── Learning Resources
  |
  └── Final Assessment
```

Features:

- Recorded video lessons.
- PDF notes.
- Text lessons.
- Audio lessons.
- Presentations.
- External learning resources.
- Downloadable study materials.
- Lesson completion.
- Progress tracking.
- Bookmarks.
- Personal notes.
- Lesson announcements.
- Lesson discussions.

Allow teachers to organize course materials by subject, chapter, topic, and lesson.

---

# 13. VIDEO MANAGEMENT AND STREAMING

Build a complete video processing and delivery pipeline.

Features:

- Secure video upload.
- Large-file uploads.
- Resumable uploads.
- Upload progress.
- File validation.
- Video transcoding.
- HLS streaming.
- Multiple resolutions.
- Thumbnail generation.
- Subtitle support.
- Playback speed.
- Resume playback.
- Video history.
- Video progress.
- Access-controlled playback.
- Video storage management.

Pipeline:

```text
Teacher Upload
      |
      v
Object Storage
      |
      v
Background Queue
      |
      v
FFmpeg Processing
      |
      v
HLS Generation
      |
      v
Object Storage
      |
      v
CDN
      |
      v
Student Application
```

Use signed URLs and appropriate playback authorization.

Do not stream large media files through the main backend server.

---

# 14. LIVE CLASSROOM SYSTEM

Use LiveKit as the primary live-class infrastructure.

Technologies:

- LiveKit.
- WebRTC.
- LiveKit server SDK.
- LiveKit React SDK.
- LiveKit React Native SDK.
- LiveKit Egress.
- WebSocket or LiveKit data channels.

Build a branded virtual classroom.

## Teacher features

- Schedule live class.
- Start class.
- End class.
- Join class.
- Mute participants.
- Remove participants.
- Lock classroom.
- Screen sharing.
- Whiteboard.
- Chat.
- Raise-hand management.
- Polls.
- Questions and answers.
- Participant list.
- Attendance.
- Recording.
- Share learning materials.

## Student features

- Join live class.
- Leave live class.
- View teacher.
- View shared screen.
- Chat.
- Raise hand.
- Ask questions.
- Participate in polls.
- View whiteboard.
- Access class materials.

## Backend requirements

- Create LiveKit rooms.
- Generate secure access tokens.
- Validate student permissions.
- Validate teacher permissions.
- Validate course and batch access.
- Process LiveKit webhooks.
- Record attendance.
- Track participation.
- Handle disconnections.
- Handle reconnections.
- Process recordings.
- Store recordings.

Never expose LiveKit secrets to frontend applications.

Implement attendance using validated participation events and configurable attendance rules.

---

# 15. EXAMINATION AND TEST MANAGEMENT

Build a comprehensive examination system suitable for coaching institutes.

Support:

- MCQ tests.
- Single-choice questions.
- Multiple-choice questions.
- True/False.
- Numerical questions.
- Fill-in-the-blanks.
- Matching questions.
- Short answers.
- Long descriptive answers.
- File-based answers.

Features:

- Question bank.
- Subject-wise questions.
- Topic-wise questions.
- Chapter-wise questions.
- Difficulty levels.
- Marks.
- Negative marking.
- Randomized questions.
- Randomized options.
- Time limits.
- Examination scheduling.
- Attempt limits.
- Autosave.
- Automatic grading.
- Manual grading.
- Answer review.
- Explanations.
- Results.
- Rank lists.
- Leaderboards, where enabled.
- Performance reports.

Support:

- Daily tests.
- Weekly tests.
- Monthly tests.
- Chapter tests.
- Subject tests.
- Full-length mock tests.
- Previous-year question papers.

Exam timing and submission must be server-authoritative.

Handle interrupted internet connections safely.

Implement an examination integrity framework without claiming that browser-based proctoring can guarantee prevention of cheating.

---

# 16. ASSIGNMENT MANAGEMENT

Features:

- Create assignments.
- Assignment instructions.
- Due dates.
- Subject and batch assignment.
- File attachments.
- Individual submissions.
- Group submissions, where enabled.
- Resubmission rules.
- Late submissions.
- Teacher feedback.
- Grading.
- Rubrics.
- Marks.
- Submission history.
- Notifications.

Support approved file formats such as PDF, DOCX and images.

---

# 17. PREVIOUS-YEAR QUESTIONS AND PRACTICE SYSTEM

Create a dedicated practice module.

Features:

- Previous-year papers.
- Year-wise organization.
- Exam-wise organization.
- Subject-wise questions.
- Chapter-wise questions.
- Topic-wise questions.
- MCQ practice.
- Timed practice.
- Untimed practice.
- Bookmark questions.
- Save difficult questions.
- Explanation and solutions.
- Practice history.
- Accuracy analytics.
- Time-per-question analytics.

Allow teachers and administrators to upload and organize previous-year papers.

Respect copyright and licensing requirements for uploaded educational material.

---

# 18. ATTENDANCE MANAGEMENT

Implement:

- Student attendance.
- Teacher attendance.
- Live-class attendance.
- Physical classroom attendance.
- Batch attendance.
- Subject attendance.
- Daily attendance.
- Monthly reports.
- Attendance percentages.
- Attendance correction.
- Correction audit logs.
- CSV/PDF exports.

Support QR-code attendance if enabled.

Do not automatically mark a student present just because a page was opened.

Use authorized and verifiable attendance events.

---

# 19. FEE AND PAYMENT MANAGEMENT

This is a coaching institute system, so fee management is important.

Build a complete fee management module.

Features:

- Course fees.
- Admission fees.
- Registration fees.
- Installment plans.
- Monthly fees.
- Due dates.
- Late fees.
- Discounts.
- Scholarships.
- Fee concessions.
- Payment records.
- Partial payments.
- Outstanding balance.
- Refunds.
- Receipts.
- Invoices.
- Payment reminders.
- Fee reports.

Integrate Razorpay for online payments.

Also support authorized manual payment recording for cash, bank transfer, and other institute-approved payment methods.

Maintain an auditable payment ledger.

Verify online payment signatures and webhooks on the backend.

Never treat a frontend success message as proof of payment.

Generate professional fee receipts and invoices.

Support configurable GST information where applicable.

---

# 20. STUDENT PERFORMANCE AND ACADEMIC ANALYTICS

Build a complete student performance tracking system.

Track:

- Subject-wise marks.
- Chapter-wise performance.
- Topic-wise accuracy.
- Mock test scores.
- Examination results.
- Rank.
- Attendance.
- Assignment completion.
- Course progress.
- Video learning progress.
- Time spent learning.
- Strengths and weaknesses.
- Improvement trends.

Teacher dashboard:

- Student performance.
- Batch performance.
- Subject performance.
- Test results.
- Attendance.
- Assignment completion.
- Students needing additional attention.

Institute dashboard:

- Total students.
- Active students.
- New admissions.
- Batch statistics.
- Course statistics.
- Teacher statistics.
- Attendance reports.
- Examination results.
- Academic progress.
- Fee collection.
- Outstanding fees.

Create visual charts and downloadable reports.

Do not display fabricated statistics in production.

---

# 21. AI LEARNING ASSISTANT

Build an AI-powered learning assistant.

Use an LLM provider abstraction and Retrieval-Augmented Generation.

Features:

## Student AI tutor

- Explain difficult topics.
- Answer course-related questions.
- Summarize lessons.
- Generate study notes.
- Generate practice questions.
- Explain MCQ solutions.
- Provide learning hints.
- Recommend relevant lessons.
- Help with revision.
- Support multiple languages.

## Teacher AI assistant

- Generate MCQ questions.
- Generate question variations.
- Create assignment drafts.
- Prepare lesson summaries.
- Create teaching outlines.
- Analyze student performance.
- Identify common student difficulties.

## RAG architecture

- Process PDFs.
- Process course documents.
- Process approved transcripts.
- Extract content.
- Chunk documents.
- Generate embeddings.
- Store vectors in pgvector.
- Retrieve relevant material.
- Cite relevant lesson or document sources.

The AI assistant must only access educational content the logged-in user is authorized to view.

Track AI usage and control costs.

Do not allow AI to independently change marks, fees, student records, or administrative permissions.

---

# 22. NOTIFICATION SYSTEM

Build centralized notifications.

Channels:

- In-app.
- Push notifications.
- Email.
- SMS.

Events:

- Admission confirmation.
- Registration.
- Fee due.
- Payment success.
- Payment failure.
- Upcoming live class.
- Live class started.
- Class rescheduled.
- Assignment created.
- Assignment deadline.
- Examination scheduled.
- Examination results.
- Attendance alerts.
- Teacher announcements.
- Certificate issued.

Implement:

- Notification preferences.
- Read/unread status.
- Notification history.
- Retry handling.
- Templates.
- Scheduled notifications.
- Delivery tracking.

Use Firebase Cloud Messaging and Expo Push Notifications as appropriate.

---

# 23. PARENT/GUARDIAN PORTAL

If enabled by the institute, provide a parent or guardian account.

Features:

- Linked student profiles.
- Attendance.
- Academic performance.
- Examination results.
- Fee status.
- Payment history.
- Teacher announcements.
- Upcoming examinations.
- Upcoming classes.
- Learning progress.
- Notifications.

Parents must only see student records for which they have verified authorization.

---

# 24. CERTIFICATE MANAGEMENT

Features:

- Certificate templates.
- Institute branding.
- Student name.
- Course name.
- Completion date.
- Instructor details.
- Certificate number.
- QR code.
- PDF generation.
- Verification page.
- Certificate revocation.

Configure course completion rules.

---

# 25. DISCUSSION AND COMMUNICATION

Build:

- Course discussions.
- Lesson discussions.
- Teacher announcements.
- Student questions.
- Private messages, where enabled.
- Batch announcements.
- Group communication.
- Moderation.
- Content reporting.

Provide appropriate communication permissions and moderation controls.

---

# 26. OFFLINE MOBILE LEARNING

The React Native application must support offline learning where technically and legally appropriate.

Features:

- Offline course metadata.
- PDF downloads.
- Study material downloads.
- Personal notes.
- Bookmarks.
- Download management.
- Offline lesson progress.
- Synchronization when internet returns.
- Conflict handling.
- Storage usage.

Support protected video downloads only where permitted.

Use secure storage for sensitive information.

Ensure offline synchronization does not overwrite newer server-side records incorrectly.

---

# 27. SEARCH SYSTEM

Implement search across:

- Courses.
- Subjects.
- Lessons.
- Study materials.
- Teachers.
- Batches.
- Questions.
- Announcements.

Include:

- Search suggestions.
- Filters.
- Sorting.
- Pagination.
- Recently viewed content.

Apply user permissions to search results.

---

# 28. UI/UX DESIGN

Create a premium, modern, professional coaching institute interface.

Design principles:

- Clean layout.
- Modern typography.
- Consistent spacing.
- Responsive design.
- Accessible controls.
- Light mode.
- Dark mode.
- Clear navigation.
- Professional dashboards.
- Fast interactions.

Create separate dashboards for:

- Students.
- Teachers.
- Administrators.
- Accounts staff.
- Academic managers.
- Parents, if enabled.

The student dashboard should prioritize learning.

The teacher dashboard should prioritize teaching and academic management.

The administrator dashboard should prioritize institute operations.

Every interactive control must perform its actual function.

Do not create fake charts, fake payment states, non-functional buttons, or placeholder data presented as real records.

Provide:

- Loading states.
- Empty states.
- Error states.
- Success feedback.
- Form validation.
- Responsive tables.
- Accessible navigation.

---

# 29. DATABASE DESIGN

Use PostgreSQL and Prisma.

Create a well-normalized schema.

Required entities should include:

## Identity

- users
- user_profiles
- user_sessions
- refresh_tokens
- devices
- roles
- permissions
- role_permissions
- user_roles

## Institute

- institute_settings
- institute_profile
- departments
- academic_sessions
- staff
- staff_attendance

There is only one institute. Do not implement multi-tenant organization management.

## Students

- students
- student_admissions
- student_documents
- student_guardians
- student_enrollments
- student_batches
- student_notes

## Teachers

- teachers
- teacher_qualifications
- teacher_subjects
- teacher_assignments

## Academics

- courses
- subjects
- course_subjects
- batches
- batch_students
- batch_teachers
- classrooms
- timetable
- class_sessions

## Learning content

- modules
- lessons
- lesson_resources
- media_assets
- media_processing_jobs
- lesson_progress
- bookmarks
- course_announcements
- course_reviews, if enabled

## Live classes

- live_classes
- live_class_rooms
- live_class_participants
- live_class_attendance
- live_class_recordings
- live_class_events
- live_class_chat
- live_class_polls

## Assessments

- question_banks
- questions
- question_options
- exams
- exam_sections
- exam_questions
- exam_attempts
- exam_answers
- exam_results
- assignments
- assignment_submissions
- assignment_grades
- grading_rubrics

## Attendance

- student_attendance
- teacher_attendance
- attendance_corrections

## Fees and payments

- fee_structures
- student_fee_accounts
- fee_installments
- fee_payments
- payment_orders
- payment_transactions
- payment_webhooks
- refunds
- invoices
- receipts
- discounts
- scholarships

## Certificates

- certificate_templates
- certificates
- certificate_verifications

## Notifications

- notifications
- notification_preferences
- notification_deliveries

## Communication

- conversations
- messages
- discussion_threads
- discussion_posts
- content_reports

## AI

- ai_documents
- document_chunks
- embeddings
- ai_chat_sessions
- ai_messages
- ai_usage_records

## Audit and analytics

- audit_logs
- learning_events
- student_metrics
- batch_metrics
- course_metrics
- support_tickets
- system_settings

Add appropriate:

- Primary keys.
- Foreign keys.
- Unique constraints.
- Indexes.
- Composite indexes.
- Timestamps.
- Soft deletion where needed.
- Database transactions.

Use migrations and seed scripts.

Document the database relationships and provide an ER diagram.

---

# 30. API ARCHITECTURE

Build versioned REST APIs using NestJS.

Example:

```text
/api/v1/auth
/api/v1/users
/api/v1/students
/api/v1/teachers
/api/v1/staff
/api/v1/admissions
/api/v1/courses
/api/v1/subjects
/api/v1/batches
/api/v1/timetable
/api/v1/lessons
/api/v1/media
/api/v1/live-classes
/api/v1/attendance
/api/v1/exams
/api/v1/questions
/api/v1/assignments
/api/v1/submissions
/api/v1/fees
/api/v1/payments
/api/v1/invoices
/api/v1/certificates
/api/v1/notifications
/api/v1/discussions
/api/v1/analytics
/api/v1/ai
/api/v1/reports
/api/v1/admin
```

Implement:

- DTO validation.
- Request validation.
- Response serialization.
- Pagination.
- Filtering.
- Sorting.
- API versioning.
- Swagger documentation.
- Authentication guards.
- Authorization guards.
- Error handling.
- Rate limiting.
- Audit logging.

Use shared API contracts for Next.js and React Native.

---

# 31. SECURITY REQUIREMENTS

Implement:

- Secure authentication.
- Role-based authorization.
- Input validation.
- Output encoding.
- SQL injection protection.
- XSS protection.
- CSRF protection where applicable.
- CORS restrictions.
- Rate limiting.
- Secure headers.
- Secure file uploads.
- Signed media URLs.
- Payment webhook verification.
- Audit logs.
- Secret management.
- Encryption in transit.
- Backup encryption.
- Session revocation.
- Admin MFA.

Protect against:

- Broken access control.
- IDOR.
- Privilege escalation.
- Brute-force attacks.
- Malicious uploads.
- Unauthorized media access.
- Payment replay.
- Webhook replay.
- API abuse.

Never commit secrets or production credentials.

Create `.env.example` with placeholder values only.

---

# 32. PRIVACY AND DATA PROTECTION

Design with applicable Indian data protection requirements in mind, including the Digital Personal Data Protection Act and applicable rules.

Implement:

- Privacy notices.
- Consent management where required.
- Data access requests.
- Data correction.
- Data export.
- Account deletion.
- Data retention.
- Parent/guardian authorization where applicable.
- Auditability.
- Secure document storage.

If students are minors, implement appropriate consent and privacy safeguards.

Do not claim legal compliance without a proper legal and operational review.

---

# 33. PERFORMANCE AND SCALABILITY

Initial planning target:

- One coaching institute.
- 1,000 to 10,000 registered students and users.
- Multiple teachers.
- Multiple batches.
- Multiple courses.
- Concurrent live classes.
- Large video libraries.
- High-volume examinations.

Implement:

- Database indexes.
- Connection pooling.
- Redis caching.
- Pagination.
- Background queues.
- CDN delivery.
- Lazy loading.
- Image optimization.
- Code splitting.
- Efficient queries.
- Query monitoring.
- Rate limiting.
- Horizontal backend scaling.

Keep live video traffic and media delivery separate from normal application API traffic.

Use load testing to establish actual capacity.

---

# 34. BACKGROUND JOBS

Use Redis and BullMQ.

Create background queues for:

- Email.
- SMS.
- Push notifications.
- Video transcoding.
- Thumbnail generation.
- Live-class recording processing.
- AI document processing.
- Embedding generation.
- Certificate generation.
- Report generation.
- Payment reconciliation.
- Fee reminders.
- Data exports.
- Cleanup jobs.

Implement retries, backoff, idempotency, job status, and error monitoring.

---

# 35. DEVOPS AND DEPLOYMENT

Use Docker.

Create:

- Dockerfiles.
- Docker Compose.
- Development environment.
- Staging environment.
- Production deployment.
- Database migration commands.
- Seed commands.
- Background worker deployment.
- Health checks.
- Backup scripts.

Set up GitHub Actions for:

- Dependency installation.
- Formatting.
- Linting.
- Type checking.
- Unit tests.
- Integration tests.
- Security scanning.
- Build verification.

Use separate development, staging, and production configurations.

Document deployment for the selected cloud provider.

---

# 36. MONITORING

Implement:

- Structured logs.
- Request IDs.
- Error tracking.
- API latency.
- Database metrics.
- Queue metrics.
- Video processing metrics.
- Live-class metrics.
- Payment monitoring.
- Notification delivery monitoring.

Use OpenTelemetry and suitable monitoring tools.

Never log passwords, tokens, payment secrets, or unnecessary personal data.

---

# 37. TESTING REQUIREMENTS

Backend:

- Unit tests.
- Integration tests.
- API tests.
- Authentication tests.
- Authorization tests.
- Payment webhook tests.
- Database transaction tests.

Web:

- Component tests.
- Form validation.
- Navigation tests.
- Role permission tests.
- End-to-end tests.

Mobile:

- Component tests.
- Navigation tests.
- Authentication tests.
- Offline synchronization tests.
- Android tests.
- iOS tests.
- Push notification tests.
- Live-class tests.

Recommended tools:

- Jest or Vitest.
- Supertest.
- Playwright.
- Maestro.

Important end-to-end workflows:

1. Student admission.
2. Student login.
3. Teacher account creation.
4. Teacher login.
5. Course creation.
6. Subject creation.
7. Batch creation.
8. Student batch allocation.
9. Teacher batch allocation.
10. Timetable creation.
11. Video upload.
12. Video playback.
13. Course progress.
14. Live-class scheduling.
15. Teacher joining live class.
16. Student joining live class.
17. Attendance recording.
18. Examination creation.
19. Student examination submission.
20. Result generation.
21. Assignment submission.
22. Teacher grading.
23. Fee payment.
24. Receipt generation.
25. Certificate issuance.
26. AI learning assistance.

Do not mark a workflow complete until it passes its relevant tests.

---

# 38. REQUIRED DOCUMENTATION

Create:

```text
docs/
├── architecture/
│   ├── system-architecture.md
│   ├── application-architecture.md
│   ├── live-class-architecture.md
│   ├── video-pipeline.md
│   ├── ai-architecture.md
│   └── scalability.md
│
├── database/
│   ├── database-design.md
│   ├── erd.md
│   └── migrations.md
│
├── api/
│   ├── api-guidelines.md
│   └── authentication.md
│
├── security/
│   ├── security-architecture.md
│   ├── threat-model.md
│   └── privacy.md
│
├── deployment/
│   ├── local-development.md
│   ├── staging.md
│   ├── production.md
│   └── backup-and-recovery.md
│
└── development/
    ├── coding-standards.md
    ├── testing-strategy.md
    └── troubleshooting.md
```

Also maintain:

- README.md.
- Setup instructions.
- Environment configuration.
- API documentation.
- Database ER diagram.
- System architecture diagram.
- User role matrix.
- Feature implementation tracker.
- Production readiness checklist.

---

# 39. DEVELOPMENT PHASES

Build the system in the following order.

## Phase 1: Repository inspection and architecture

- Inspect existing files.
- Identify existing technologies.
- Establish the monorepo.
- Create architecture documentation.
- Create implementation plan.

## Phase 2: Backend and infrastructure

- NestJS.
- PostgreSQL.
- Prisma.
- Redis.
- Docker.
- API documentation.
- Logging.
- Health checks.

## Phase 3: Authentication and roles

- Student authentication.
- Teacher authentication.
- Staff authentication.
- Role-based permissions.
- Session management.
- Audit logs.

## Phase 4: Institute administration

- Student admission.
- Teacher management.
- Staff management.
- Course management.
- Subject management.
- Batch management.
- Timetable.

## Phase 5: Student and teacher web applications

- Student dashboard.
- Teacher dashboard.
- Course access.
- Learning resources.
- Assignment management.
- Attendance.

## Phase 6: Learning and video infrastructure

- Video uploads.
- FFmpeg.
- HLS.
- CDN.
- Study materials.
- Learning progress.

## Phase 7: Live classes

- LiveKit.
- Room management.
- Token generation.
- Web classroom.
- Mobile classroom.
- Attendance.
- Recording.

## Phase 8: Examinations and practice

- Question bank.
- MCQ.
- Previous-year questions.
- Mock tests.
- Assignments.
- Grading.
- Results.

## Phase 9: React Native mobile application

- Android.
- iOS.
- Student dashboard.
- Teacher dashboard.
- Video learning.
- Live classes.
- Offline learning.
- Push notifications.
- Exams.
- Assignments.

## Phase 10: Fees and payments

- Fee structures.
- Installments.
- Razorpay.
- Manual payment records.
- Receipts.
- Invoices.
- Refunds.
- Fee reports.

## Phase 11: AI and analytics

- AI tutor.
- RAG.
- Course document processing.
- Performance analytics.
- Student progress reports.
- Teacher analytics.

## Phase 12: Production readiness

- Security testing.
- Performance testing.
- Backup and recovery.
- Monitoring.
- CI/CD.
- Deployment.
- Documentation.

---

# 40. CLAUDE CODE EXECUTION RULES

You must perform actual development work.

Start by inspecting the repository.

Do not just return a plan or architecture explanation.

Maintain these documents:

- `docs/IMPLEMENTATION_PLAN.md`
- `docs/FEATURE_STATUS.md`
- `docs/ARCHITECTURE_DECISIONS.md`
- `docs/PRODUCTION_READINESS.md`

For every phase:

1. Identify the implementation scope.
2. Identify the files to create or modify.
3. Implement the functionality.
4. Run formatting checks.
5. Run lint checks.
6. Run TypeScript checks.
7. Run tests.
8. Fix errors.
9. Update documentation.
10. Update feature status.
11. Continue to the next phase.

Use engineering judgment for ordinary technical decisions.

Do not repeatedly ask for approval for routine development tasks.

If an API key is missing, create secure configuration and documentation and continue with unrelated development.

Do not create fake integrations.

Do not use mock data as real production data.

Do not leave critical features as TODO comments.

Do not claim a feature is implemented until it works and has been tested.

Do not weaken tests to hide errors.

Do not expose credentials in frontend code.

Do not implement multi-tenant SaaS functionality.

Do not implement registration or onboarding for other institutes.

Do not introduce unnecessary organization management, organization subscriptions, platform commissions, or multi-institute billing.

The system must remain focused on one coaching institute.

If work cannot be completed in one session, preserve progress and clearly document the next steps.

---

# 41. FINAL ACCEPTANCE CRITERIA

The platform will be considered ready for release only when:

## Applications
- Student web application works.
- Teacher web application works.
- Institute administration works.
- Android application builds and runs.
- iOS application builds and runs.
- Role-based navigation works.

## Institute management
- Students can be admitted and managed.
- Teachers can be created and assigned.
- Courses can be created.
- Subjects can be managed.
- Batches can be created.
- Timetables can be managed.

## Learning
- Students can access courses.
- Videos play.
- PDFs open.
- Progress is tracked.
- Offline features synchronize correctly.

## Live classes
- Teachers can schedule classes.
- Teachers can start classes.
- Students can join.
- Audio and video work.
- Screen sharing works.
- Attendance is recorded.
- Recordings can be played.

## Academic management
- Examinations can be created.
- Students can take exams.
- Answers are saved.
- Results are calculated.
- Assignments can be submitted.
- Teachers can grade assignments.
- Previous-year questions are available.

## Finance
- Fees can be configured.
- Installments can be tracked.
- Online payments are verified.
- Manual payments can be recorded.
- Receipts can be generated.
- Outstanding fees can be reported.

## AI
- Authorized educational content can be processed.
- AI answers can reference course material.
- Usage is tracked.
- Unauthorized content is inaccessible.

## Operations
- Authentication is secure.
- Permissions work.
- Backups are configured.
- Monitoring works.
- CI/CD works.
- Deployment instructions are complete.
- Security and load tests have been performed.

---

# 42. START DEVELOPMENT NOW

First inspect the existing repository.

Report:

1. Existing files and project structure.
2. Existing technologies.
3. Dependencies already installed.
4. Missing dependencies.
5. Required infrastructure.
6. Architectural changes required.
7. Implementation plan.

Then begin Phase 1 and continue implementation.

Do not stop after producing the plan.

## FINAL PRODUCT OBJECTIVE

Build a complete, secure, modern, production-grade coaching institute management and learning platform with:

- Next.js web applications.
- React Native Android and iOS applications.
- NestJS backend.
- PostgreSQL database.
- Student management.
- Teacher management.
- Course and batch management.
- Video lectures.
- LiveKit-powered live classes.
- Examinations.
- MCQ and previous-year questions.
- Assignments.
- Attendance.
- Fee management.
- Online payments.
- Certificates.
- AI learning assistant.
- Analytics.
- Notifications.
- Cloud deployment.

**This is one coaching institute's private digital platform. Keep the architecture, database, user roles, business logic, and entire product focused exclusively on that institute.**