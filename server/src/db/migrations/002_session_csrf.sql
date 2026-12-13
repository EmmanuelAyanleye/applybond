-- CSRF tokens live in their own cookie (see src/auth/csrf.ts), so sessions no longer keep one.
ALTER TABLE sessions DROP COLUMN csrf_token;
