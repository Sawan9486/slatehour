-- Hand-written. Constraints Drizzle can't express.

-- No two active bookings for the same staff member may overlap, buffers included. '[)' lets one
-- block end at 10:00 and the next start at 10:00. Completed, no-show, canceled and expired
-- bookings don't hold time. A violation is SQLSTATE 23P01, which lib/booking turns into
-- "That time was just booked".
alter table bookings add constraint bookings_no_overlap
  exclude using gist (staff_id with =, tstzrange(block_start_at, block_end_at, '[)') with &&)
  where (status in ('pending_payment', 'confirmed'));
--> statement-breakpoint

-- Composite keys whose delete action clears only the reference. A plain ON DELETE SET NULL would
-- also null tenant_id (not null) and fail.
alter table memberships add constraint memberships_staff_fkey
  foreign key (tenant_id, staff_id) references staff (tenant_id, id)
  on delete set null (staff_id);
alter table email_log add constraint email_log_booking_fkey
  foreign key (tenant_id, booking_id) references bookings (tenant_id, id)
  on delete set null (booking_id);
