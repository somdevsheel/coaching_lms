# Entity relationship diagram (implemented schema)

```mermaid
erDiagram
  users ||--o| user_profiles : has
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : has
  permissions ||--o{ role_permissions : in
  users ||--o{ user_sessions : has
  user_sessions ||--o{ refresh_tokens : rotates
  users ||--o{ verification_tokens : has
  users ||--o{ login_history : has
  users ||--o{ devices : has
  users ||--o| students : "is"
  users ||--o| teachers : "is"
  users ||--o| staff : "is"
  departments ||--o{ staff : employs
  students ||--o{ student_admissions : applies
  students ||--o{ student_status_history : tracks
  students ||--o{ student_guardians : has
  students ||--o{ student_documents : has
  students ||--o{ student_enrollments : enrols
  students ||--o{ student_notes : has
  students ||--o{ batch_students : member
  courses ||--o{ student_enrollments : "enrolled in"
  courses ||--o{ course_subjects : includes
  subjects ||--o{ course_subjects : "part of"
  courses ||--o{ course_teachers : "taught by"
  teachers ||--o{ course_teachers : teaches
  teachers ||--o{ teacher_subjects : qualified
  subjects ||--o{ teacher_subjects : ""
  teachers ||--o{ teacher_qualifications : has
  courses ||--o{ batches : "runs as"
  academic_sessions ||--o{ batches : contains
  classrooms ||--o{ batches : "home room"
  batches ||--o{ batch_students : has
  batches ||--o{ batch_teachers : has
  teachers ||--o{ batch_teachers : assigned
  batches ||--o{ timetable : "recurring rules"
  batches ||--o{ class_sessions : schedules
  timetable ||--o{ class_sessions : expands
  teachers ||--o{ class_sessions : teaches
  classrooms ||--o{ class_sessions : hosts
  subjects ||--o{ class_sessions : covers
```
