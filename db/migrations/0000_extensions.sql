-- Hand-written. Both extensions are "trusted", so the database owner can create them without
-- being a superuser (as on Neon). citext: case-insensitive emails. btree_gist: lets the bookings
-- exclusion constraint compare staff_id with = inside a GiST index (0004).
create extension if not exists citext;
create extension if not exists btree_gist;
