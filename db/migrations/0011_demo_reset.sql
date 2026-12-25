-- For the nightly demo reset (PRD F18.2, src/lib/jobs/reset-demo.ts). The app role still can't
-- delete bookings, clients, services or staff, and can't touch memberships or is_demo. It gets one
-- function instead, which empties the business of the current withTenant transaction and only if
-- that business is a demo one. There is no argument to get wrong: the tenant is app.tenant_id.
--
-- Security definer, owned by the owner role. Row security is forced for the owner too, so even
-- inside the function no other tenant's rows can be seen or deleted.
--
-- Kept: the tenants row, memberships and the staff they name (so the demo sign-ins carry on), and
-- subscriptions Razorpay may still charge (deleted once they have ended).

create schema demo;
revoke all on schema demo from public;
grant usage on schema demo to slatehour_app;
--> statement-breakpoint

create function demo.clear_tenant()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
begin
  -- Locked, so two resets at once take turns.
  perform 1 from public.tenants where id = t and is_demo for update;
  if not found then
    return false;
  end if;
  delete from public.email_log where tenant_id = t;
  delete from public.booking_events where tenant_id = t;
  delete from public.bookings where tenant_id = t;
  delete from public.clients where tenant_id = t;
  delete from public.staff_services where tenant_id = t;
  delete from public.working_hours where tenant_id = t;
  delete from public.breaks where tenant_id = t;
  delete from public.time_off where tenant_id = t;
  delete from public.services where tenant_id = t;
  delete from public.staff s where s.tenant_id = t and not exists (
    select 1 from public.memberships m where m.tenant_id = t and m.staff_id = s.id
  );
  delete from public.billing_subscriptions
    where tenant_id = t and status in ('cancelled', 'completed', 'expired');
  return true;
end
$$;
--> statement-breakpoint

revoke all on function demo.clear_tenant() from public;
grant execute on function demo.clear_tenant() to slatehour_app;
