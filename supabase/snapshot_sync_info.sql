-- Records how trustworthy each sync was (failed / partial accounts, billing problems, amount due).
alter table public.spend_snapshots add column if not exists sync_info jsonb;
