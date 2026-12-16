-- Database user for the Claude connector (src/connector): it can only read, and
-- only report data. Safe to run again, e.g. after restoring a backup:
--   CONNECTOR_DB_PASSWORD=... psql -v ON_ERROR_STOP=1 -f connector-role.sql
\getenv pw CONNECTOR_DB_PASSWORD
SELECT 'CREATE ROLE qc_connector' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qc_connector') \gexec
ALTER ROLE qc_connector WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 8 PASSWORD :'pw';
ALTER ROLE qc_connector SET default_transaction_read_only = on;
ALTER ROLE qc_connector SET statement_timeout = '15s';

GRANT SELECT ON suppliers, defects, inspections, inspection_issues, inspection_issue_photos,
  inspection_photos, inspection_products, pp_samples, pp_sample_photos TO qc_connector;
GRANT SELECT (id, name) ON users TO qc_connector;

-- Who may use the connector. login_stamp changes with the password, so a new
-- password also ends the connector's access, without exposing the password hash.
CREATE OR REPLACE VIEW connector_users AS
  SELECT id, name, role, active, md5(id::text || password_hash) AS login_stamp FROM users;
REVOKE ALL ON connector_users FROM PUBLIC;
GRANT SELECT ON connector_users TO qc_connector;
