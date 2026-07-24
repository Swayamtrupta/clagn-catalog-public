-- Run this after importing the two CSV files as:
--   public.catalog
--   public.multiwavelength
--
-- This provides anonymous read-only access needed by the public website.
-- It does not provide anonymous insert, update, or delete access.

alter table public.catalog enable row level security;
alter table public.multiwavelength enable row level security;

revoke insert, update, delete, truncate, references, trigger
on table public.catalog from anon, authenticated;

revoke insert, update, delete, truncate, references, trigger
on table public.multiwavelength from anon, authenticated;

grant select on table public.catalog to anon, authenticated;
grant select on table public.multiwavelength to anon, authenticated;

drop policy if exists "Public read-only catalog" on public.catalog;
create policy "Public read-only catalog"
on public.catalog
for select
to anon, authenticated
using (true);

drop policy if exists "Public read-only multiwavelength" on public.multiwavelength;
create policy "Public read-only multiwavelength"
on public.multiwavelength
for select
to anon, authenticated
using (true);
