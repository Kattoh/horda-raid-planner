-- =====================================================================
--  Fase 9: requisitos por personaje + reservas suaves (Soft-Res)
--  Ya está aplicado en Supabase; se guarda como registro.
--  (schema.sql ya incluye todo esto para instalaciones nuevas)
-- =====================================================================

-- Requisitos: sintonías, llaves y resistencias de cada personaje
alter table public.characters add column if not exists requirements jsonb not null default '{}'::jsonb;

-- Reservas suaves por raid: cuántas por jugador (0 = desactivadas) y si están cerradas
alter table public.raids add column if not exists sr_limit int not null default 1 check (sr_limit between 0 and 3);
alter table public.raids add column if not exists sr_locked boolean not null default false;

create table if not exists public.soft_reserves (
  id           uuid primary key default gen_random_uuid(),
  raid_id      uuid not null references public.raids(id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  item_id      int  not null check (item_id > 0),
  item_name    text not null,
  item_quality text,
  created_at   timestamptz not null default now(),
  unique (raid_id, user_id, item_id)
);

-- ¿Se puede reservar en esta raid? (programada, no cerrada y con reservas activas)
create or replace function public.sr_open(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.raids where id = rid and not sr_locked and status = 'programada' and sr_limit > 0);
$$;
-- ¿Al jugador le quedan reservas disponibles en esta raid?
create or replace function public.sr_has_room(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.soft_reserves where raid_id = rid and user_id = auth.uid())
       < (select sr_limit from public.raids where id = rid);
$$;

alter table public.soft_reserves enable row level security;
drop policy if exists leer on public.soft_reserves;
drop policy if exists crear on public.soft_reserves;
drop policy if exists borrar on public.soft_reserves;
drop policy if exists lideres on public.soft_reserves;
create policy leer on public.soft_reserves for select to authenticated using (true);
create policy crear on public.soft_reserves for insert to authenticated
  with check (user_id = auth.uid() and public.sr_open(raid_id) and public.sr_has_room(raid_id));
create policy borrar on public.soft_reserves for delete to authenticated
  using (user_id = auth.uid() and public.sr_open(raid_id));
create policy lideres on public.soft_reserves for all to authenticated
  using (public.is_leader()) with check (public.is_leader());

grant select, insert, update, delete on public.soft_reserves to authenticated;
grant execute on function public.sr_open(uuid) to authenticated;
grant execute on function public.sr_has_room(uuid) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.soft_reserves;
exception when duplicate_object then null; end $$;
