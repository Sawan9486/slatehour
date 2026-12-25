-- Rules for the sign-in tables made in 0005 (Better Auth's models). Global tables like users: no
-- tenant_id and no row security. A user's business and role come only from memberships, read
-- through lookup.memberships_for_user.

-- Sessions never hold a visitor's IP address or browser string. Better Auth fills both from the
-- request; src/lib/auth/auth.ts clears them before the insert, and this check refuses a row that
-- still has them.
alter table sessions add constraint sessions_no_tracking_check
  check (ip_address is null and user_agent is null);--> statement-breakpoint

-- Grants for slatehour_app: only the verbs Better Auth uses with our configuration (sessions in
-- Postgres, no session refresh, magic links, rate limits in Postgres). New tables get nothing by
-- default (0002), so anything not listed here is closed.
--   users: read on sign-in and on every session check. Users are made by the seed, never by
--     sign-up (magic links have sign-up turned off), and their rows are never updated by the app.
grant select on users to slatehour_app;--> statement-breakpoint
--   sessions: created on sign-in, read on every request, deleted on sign-out and on expiry.
grant select, insert, delete on sessions to slatehour_app;--> statement-breakpoint
--   verifications: a magic-link token is written, read once and deleted when used or expired.
grant select, insert, delete on verifications to slatehour_app;--> statement-breakpoint
--   auth_rate_limits: counters are created, incremented and pruned.
grant select, insert, update, delete on auth_rate_limits to slatehour_app;--> statement-breakpoint
--   accounts: no grant. No password or social sign-in exists, so nothing should touch it.
revoke all on accounts from slatehour_app;
