# API guidelines

- Base path `/api/v1`; URI versioning. OpenAPI at `/api/docs` (JSON: `/api/docs-json`), disabled in
  production unless `SWAGGER_ENABLED=true`.
- Request bodies and queries are validated with the shared Zod schemas (`@cip/validation`).
  Validation errors: `400 {message:"Validation failed", details:[{path,message}]}`.
- Error shape: `{statusCode, error, message, details?, requestId}`. Quote `requestId` in support.
- Lists: `?page=1&pageSize=20&search=&sortBy=&sortOrder=desc` → `{items,total,page,pageSize}`;
  `pageSize ≤ 100`; `sortBy` is allow-listed per endpoint.
- Status codes: 401 unauthenticated · 403 lacks permission · 404 not found **or not yours** ·
  409 conflict (duplicates, schedule clashes, capacity) · 429 rate limited.
- Every mutation is audited. Timestamps are ISO-8601 UTC; clients render in the institute zone.

## Implemented endpoint groups

`/auth`, `/users`, `/roles`, `/staff`, `/institute`, `/courses` (incl. public `/courses/catalog`),
`/subjects`, `/classrooms`, `/academic-sessions`, `/batches`, `/students` (incl. CSV import),
`/teachers`, `/timetable`, `/audit-logs`, `/health`.
