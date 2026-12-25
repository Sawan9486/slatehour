/**
 * The rule that makes double booking impossible, as the home page prints it. A test checks it is
 * the same statement the database was given (db/migrations/0004_constraints.sql).
 */
export const NO_OVERLAP_SQL = `alter table bookings add constraint bookings_no_overlap
  exclude using gist (
    staff_id with =,
    tstzrange(block_start_at, block_end_at, '[)') with &&
  )
  where (status in ('pending_payment', 'confirmed'));`;
