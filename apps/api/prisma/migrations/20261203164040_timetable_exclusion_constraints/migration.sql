-- Database-level guarantees that cannot be expressed in Prisma schema.

-- 1. No double-booking: a teacher, a physical classroom, or a batch cannot have two
--    overlapping SCHEDULED class sessions. '[)' bounds allow back-to-back classes.
ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_time_valid" CHECK ("ends_at" > "starts_at");

ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_no_teacher_overlap"
  EXCLUDE USING gist ("teacher_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("status" = 'SCHEDULED');

ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_no_classroom_overlap"
  EXCLUDE USING gist ("classroom_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("status" = 'SCHEDULED' AND "classroom_id" IS NOT NULL);

ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_no_batch_overlap"
  EXCLUDE USING gist ("batch_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("status" = 'SCHEDULED');

-- 2. Single institute: the profile table can only ever hold the row with id = 1.
ALTER TABLE "institute_profile" ADD CONSTRAINT "institute_profile_singleton" CHECK ("id" = 1);

-- 3. Only one academic session may be marked current.
CREATE UNIQUE INDEX "academic_sessions_single_current" ON "academic_sessions" ("is_current") WHERE "is_current";

-- 4. A teacher appears at most once per (batch, subject), treating "no subject" as a value.
CREATE UNIQUE INDEX "batch_teachers_unique_assignment"
  ON "batch_teachers" ("batch_id", "teacher_id", COALESCE("subject_id", '00000000-0000-0000-0000-000000000000'::uuid));

-- 5. Money and capacities are never negative.
ALTER TABLE "courses" ADD CONSTRAINT "courses_price_non_negative" CHECK ("price_in_paise" >= 0);
ALTER TABLE "batches" ADD CONSTRAINT "batches_capacity_positive" CHECK ("capacity" IS NULL OR "capacity" > 0);
ALTER TABLE "batches" ADD CONSTRAINT "batches_dates_valid" CHECK ("end_date" IS NULL OR "end_date" >= "start_date");
ALTER TABLE "academic_sessions" ADD CONSTRAINT "academic_sessions_dates_valid" CHECK ("end_date" > "start_date");

-- 6. Users must have at least one login identifier.
ALTER TABLE "users" ADD CONSTRAINT "users_has_identifier" CHECK ("email" IS NOT NULL OR "phone" IS NOT NULL);
