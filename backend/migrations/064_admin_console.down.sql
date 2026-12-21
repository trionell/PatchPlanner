DROP TABLE audit_log;
DROP TABLE signup_emails;
DROP TABLE app_settings;
ALTER TABLE users DROP COLUMN status;
ALTER TABLE users DROP COLUMN is_admin;
