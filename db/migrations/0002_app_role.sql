-- Hand-written. Roles and grants. Runs as the owner role (DATABASE_ADMIN_URL), which owns the
-- database and the tables, may create roles, and is neither a superuser nor BYPASSRLS.
--
--   slatehour_app     the app (DATABASE_URL): only the verbs it needs, table by table.
--   slatehour_lookup  no login. Owns the security definer lookup functions (0003) and can read
--                     only the columns they return.
--
-- Roles are per cluster. Locally scripts/db-setup.mjs creates slatehour_app with a password
-- before this runs; on a fresh server (Neon) this creates it and the password is set there.

do $$
begin
  if not exists (select from pg_roles where rolname = 'slatehour_app') then
    create role slatehour_app login noinherit;
  end if;
  if not exists (select from pg_roles where rolname = 'slatehour_lookup') then
    create role slatehour_lookup nologin noinherit;
  end if;
end
$$;
--> statement-breakpoint

-- The owner must be able to SET ROLE slatehour_lookup to hand it the lookup functions, but must
-- not inherit from it: the lookup role's read policies would then apply to the owner too.
grant slatehour_lookup to current_user with inherit false, set true;
--> statement-breakpoint

-- Database: nothing for PUBLIC (no connect, no temporary tables, so no pg_temp functions either).
do $$
begin
  execute format('revoke all on database %I from public', current_database());
  execute format('grant connect on database %I to slatehour_app', current_database());
end
$$;
--> statement-breakpoint

-- Schemas: no CREATE for anyone but the owner.
revoke all on schema public from public;
grant usage on schema public to slatehour_app, slatehour_lookup;

create schema lookup;
revoke all on schema lookup from public;
grant usage on schema lookup to slatehour_app;
-- CREATE only so ALTER FUNCTION ... OWNER TO slatehour_lookup is allowed. It can't log in.
grant usage, create on schema lookup to slatehour_lookup;
--> statement-breakpoint

-- Future objects: Postgres grants EXECUTE on new functions to PUBLIC by default; switch that off
-- for everything this role creates. Tables get no default grants: each new table must be granted
-- here explicitly, and tests/integration/catalog.test.ts fails until it is.
alter default privileges revoke execute on functions from public;
--> statement-breakpoint

-- Tables. No TRUNCATE, REFERENCES or TRIGGER anywhere: TRUNCATE skips row security.

-- tenants: read; update the settings and billing columns. No insert or delete (the seed runs as
-- the owner), and never id, slug, timezone, currency, is_demo or created_at.
grant select on tenants to slatehour_app;
grant update (
  name, phone, email, address, intro, accent_hex, logo_url, cover_url,
  cancellation_window_hours, min_notice_minutes, horizon_days, slot_step_minutes,
  plan, billing_subscription_id, billing_event_at, subscription_status, past_due_since,
  updated_at
) on tenants to slatehour_app;

-- Configuration: staff and services are archived (active = false), never deleted.
grant select, insert, update on staff, services to slatehour_app;
grant select, insert, delete on staff_services to slatehour_app;
grant select, insert, update, delete on working_hours, breaks, time_off to slatehour_app;

-- Clients and bookings change status; they are not deleted by the app.
grant select, insert, update on clients, bookings to slatehour_app;
-- History is append-only.
grant select, insert on booking_events to slatehour_app;
-- The outbox records delivery results and is trimmed by the nightly reset.
grant select, insert, update, delete on email_log to slatehour_app;

-- memberships: read only: the app never changes who belongs to a business.
grant select on memberships to slatehour_app;
-- users: nothing here; 0006 adds what signing in needs.

-- Global tables.
grant select, insert, update on payment_events to slatehour_app;
grant select, insert, update, delete on rate_limits, job_runs to slatehour_app;
--> statement-breakpoint

-- The lookup role reads only what its two functions return.
grant select (id, slug, name, timezone, phone, email, address, intro, accent_hex, logo_url, cover_url)
  on tenants to slatehour_lookup;
grant select (tenant_id, user_id, role, staff_id) on memberships to slatehour_lookup;
