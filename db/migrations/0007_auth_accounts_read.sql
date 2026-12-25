-- Better Auth's sign-out reads the user's accounts (to build a provider logout URL). We have no
-- providers, so the table stays empty, but without SELECT every sign-out logs a failed query.
-- Read only: nothing in the app writes accounts.
grant select on accounts to slatehour_app;
