-- Records who logged each payment. Additive only: adds one nullable column, touches no existing rows.
alter table public.payments add column if not exists created_by text;
