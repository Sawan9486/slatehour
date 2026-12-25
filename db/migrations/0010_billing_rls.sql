-- Hand-written. billing_subscriptions follows the tenant-table rules of 0003 (row security
-- enabled and forced, one tenant_isolation policy for all commands and roles). The app role
-- reads, adds and updates its own business's subscriptions; it never deletes them (they are the
-- record of what was charged). The demo reset runs as the owner.

alter table billing_subscriptions enable row level security;
--> statement-breakpoint
alter table billing_subscriptions force row level security;
--> statement-breakpoint
create policy tenant_isolation on billing_subscriptions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
grant select, insert, update on billing_subscriptions to slatehour_app;
