-- Ensambles fijos: corren siempre en su línea, en los turnos y días elegidos, a su UPH durante el tiempo libre del turno.
-- Cada fila es la definición; la app genera el plan de cada fecha y turno (y lo guarda en sl_plan solo si alguien lo
-- inicia, lo edita o lo omite). Mismo esquema y permisos que sl_plan.
create table public.sl_fijos (id text primary key, data jsonb not null, actualizado timestamptz not null default now());
alter table public.sl_fijos enable row level security;
create policy sl_fijos_rw on public.sl_fijos for all to authenticated
  using ((select public.sl_autorizado())) with check ((select public.sl_autorizado()));
revoke all on public.sl_fijos from anon;
grant select, insert, update, delete on public.sl_fijos to authenticated;
alter publication supabase_realtime add table public.sl_fijos;
