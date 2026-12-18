-- Datos traídos de BAAN / SQL Server por la versión de escritorio (solo lectura en la empresa): WO ("wo__<orden>") e
-- inventario ("inventario": existencias por NP y almacén de los NP de los BOM). Así la web y los demás equipos los ven sin
-- acceso al servidor. Mismo esquema y permisos que sl_plan.
create table public.sl_baan (id text primary key, data jsonb not null, actualizado timestamptz not null default now());
alter table public.sl_baan enable row level security;
create policy sl_baan_rw on public.sl_baan for all to authenticated
  using ((select public.sl_autorizado())) with check ((select public.sl_autorizado()));
revoke all on public.sl_baan from anon;
grant select, insert, update, delete on public.sl_baan to authenticated;
alter publication supabase_realtime add table public.sl_baan;
