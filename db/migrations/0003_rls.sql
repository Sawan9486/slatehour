-- Hand-written. Row security (docs/ARCHITECTURE.md section 4, "RLS").
--
-- Every tenant table: enabled and forced (so the owner, which runs the seed, is filtered too), one
-- policy for all commands and all roles. nullif matters: after set_config(..., true) a pooled
-- connection reads the setting back as '' and ''::uuid would raise instead of matching nothing.
-- A new tenant table must be added to this list in its own migration; catalog.test.ts fails
-- until it is.

do $$
declare
  t text;
begin
  foreach t in array array[
    'memberships', 'staff', 'services', 'staff_services', 'working_hours', 'breaks', 'time_off',
    'clients', 'bookings', 'booking_events', 'email_log'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I '
      'using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) '
      'with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t
    );
  end loop;
end
$$;
--> statement-breakpoint

-- tenants: a tenant sees its own row.
alter table tenants enable row level security;
alter table tenants force row level security;
create policy tenant_isolation on tenants
  using (id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint

-- The only other policies: read-only, for the lookup role, on the two tables it reads.
create policy lookup_read on tenants for select to slatehour_lookup using (true);
create policy lookup_read on memberships for select to slatehour_lookup using (true);
--> statement-breakpoint

-- Lookups before the tenant is known. security definer, owned by slatehour_lookup (no login,
-- column-level select only), empty search_path and schema-qualified names. Only the app role may
-- call them.

create function lookup.tenant_public_by_slug(p_slug text)
returns table (
  id uuid, slug text, name text, timezone text, phone text, email text, address jsonb,
  intro text, accent_hex text, logo_url text, cover_url text
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.slug, t.name, t.timezone, t.phone, t.email, t.address, t.intro, t.accent_hex,
         t.logo_url, t.cover_url
  from public.tenants t
  where t.slug = p_slug
$$;
--> statement-breakpoint

-- For sign-in: the tenants a user belongs to, with the role in each.
create function lookup.memberships_for_user(p_user_id uuid)
returns table (tenant_id uuid, tenant_slug text, tenant_name text, role text, staff_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.tenant_id, t.slug, t.name, m.role, m.staff_id
  from public.memberships m
  join public.tenants t on t.id = m.tenant_id
  where m.user_id = p_user_id
  order by t.name, t.slug
$$;
--> statement-breakpoint

-- Grants first: once slatehour_lookup owns them, the owner (which doesn't inherit from it) can't
-- change them. ALTER ... OWNER carries the grants over to the new owner.
revoke all on function lookup.tenant_public_by_slug(text) from public;
revoke all on function lookup.memberships_for_user(uuid) from public;
grant execute on function lookup.tenant_public_by_slug(text) to slatehour_app;
grant execute on function lookup.memberships_for_user(uuid) to slatehour_app;
alter function lookup.tenant_public_by_slug(text) owner to slatehour_lookup;
alter function lookup.memberships_for_user(uuid) owner to slatehour_lookup;
