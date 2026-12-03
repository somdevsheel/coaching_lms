-- Online exams derive max marks from their questions, so pass marks are checked at publish time
-- in the application. Keep only the non-negativity rules in the database.
ALTER TABLE "exams" DROP CONSTRAINT "exams_marks_check";
ALTER TABLE "exams" ADD CONSTRAINT "exams_marks_check" CHECK ("max_marks" >= 0 AND ("pass_marks" IS NULL OR "pass_marks" >= 0));
