-- For the scheduled jobs (expire-holds now; reminders and reset-demo later): the IDs of every
-- tenant, so a job can visit each one in its own withTenant transaction. The app role can't list
-- tenants itself (row security shows it the current tenant only). Same pattern as the other
-- lookups: security definer, owned by slatehour_lookup, empty search_path, app role only.
-- IDs only: nothing else about a tenant leaves this function.

create function lookup.tenant_ids()
returns table (id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id from public.tenants t order by t.id
$$;
--> statement-breakpoint

revoke all on function lookup.tenant_ids() from public;
grant execute on function lookup.tenant_ids() to slatehour_app;
alter function lookup.tenant_ids() owner to slatehour_lookup;
