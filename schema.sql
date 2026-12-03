-- =====================================================================
--  Raid Planner del clan (WoW Forever) — Base de datos para Supabase
--  Cómo usarlo: Supabase › SQL Editor › New query › pegar todo › Run
--  Se puede volver a ejecutar sin problemas (borra y recrea todo).
--  OJO: volver a ejecutarlo BORRA los datos guardados.
-- =====================================================================

create extension if not exists pgcrypto;

-- Limpieza (para poder ejecutarlo de nuevo)
drop view if exists public.player_stats;
drop table if exists public.soft_reserves cascade;
drop table if exists public.score_adjustments cascade;
drop table if exists public.attendance cascade;
drop table if exists public.signups cascade;
drop table if exists public.raids cascade;
drop table if exists public.core_members cascade;
drop table if exists public.cores cascade;
drop table if exists public.characters cascade;
drop table if exists public.profiles cascade;
drop trigger if exists on_auth_user_created on auth.users;

-- ---------------------------------------------------------------------
-- PERFILES: uno por cuenta de Discord
-- ---------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Jugador',
  avatar_url   text,
  role         text not null default 'jugador' check (role in ('jugador','lider','admin')),
  created_at   timestamptz not null default now()
);

-- Funciones de ayuda para los permisos
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_leader() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('lider','admin'));
$$;

-- Al iniciar sesión por primera vez se crea el perfil.
-- El PRIMER usuario queda como admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  es_primero boolean;
begin
  select not exists (select 1 from public.profiles) into es_primero;
  insert into public.profiles (id, display_name, avatar_url, role)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data -> 'custom_claims' ->> 'global_name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      'Jugador'
    ),
    new.raw_user_meta_data ->> 'avatar_url',
    case when es_primero then 'admin' else 'jugador' end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Nadie puede cambiarse el rol a sí mismo; solo un admin cambia el de otros.
-- (Desde el SQL Editor de Supabase sí se puede, por si hiciera falta arreglar algo.)
create or replace function public.protect_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null then
    if new.id = auth.uid() or not public.is_admin() then
      raise exception 'No tienes permiso para cambiar este rol';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.protect_role();

-- ---------------------------------------------------------------------
-- PERSONAJES
-- ---------------------------------------------------------------------
create table public.characters (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name        text not null,
  surname     text,  -- apellido del personaje en WoW Forever
  class       text not null check (class in ('Guerrero','Paladín','Cazador','Pícaro','Sacerdote','Chamán','Mago','Brujo','Druida')),
  spec        text,
  role        text not null check (role in ('tanque','sanador','dps')),
  level       int  not null default 60 check (level between 1 and 100),
  item_level  int,
  professions text[] not null default '{}',
  is_main     boolean not null default false,
  race        text,         -- desde el Armory
  guild       text,         -- desde el Armory
  armory_synced_at timestamptz, -- si tiene fecha, los datos vienen del Armory
  requirements jsonb not null default '{}'::jsonb, -- sintonías, llaves y resistencias
  created_at  timestamptz not null default now()
);
-- Solo un personaje principal por jugador
create unique index characters_one_main on public.characters (user_id) where is_main;

-- ---------------------------------------------------------------------
-- CORES (grupos fijos de raid)
-- ---------------------------------------------------------------------
create table public.cores (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  size       int  not null default 40 check (size in (10,20,40)),
  instance   text,  -- raid de WoW Forever a la que pertenece el core
  leader_id  uuid references public.profiles(id) on delete set null,
  published  boolean not null default false,
  created_at timestamptz not null default now()
);

-- group_no: 1 a 8; vacío (null) = suplente
create table public.core_members (
  core_id      uuid not null references public.cores(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  group_no     smallint check (group_no between 1 and 8),
  primary key (core_id, character_id)
);

-- ---------------------------------------------------------------------
-- RAIDS (calendario)
-- ---------------------------------------------------------------------
create table public.raids (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  instance     text,
  core_id      uuid references public.cores(id) on delete set null,
  starts_at    timestamptz not null,
  duration_min int  not null default 180,
  status       text not null default 'programada' check (status in ('programada','completada','cancelada')),
  notes        text,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);

-- Inscripciones: voy / tal vez / no puedo
create table public.signups (
  raid_id      uuid not null references public.raids(id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  status       text not null check (status in ('voy','tal_vez','no_puedo')),
  comment      text,
  updated_at   timestamptz not null default now(),
  primary key (raid_id, user_id)
);

-- Asistencia real (la marca el líder)
create table public.attendance (
  raid_id   uuid not null references public.raids(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  status    text not null check (status in ('presente','tarde','falta','justificado')),
  marked_by uuid default auth.uid() references public.profiles(id) on delete set null,
  primary key (raid_id, user_id)
);

-- Ajustes manuales de puntaje
create table public.score_adjustments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  points     int  not null,
  reason     text not null,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- VISTA: puntaje y % de asistencia
--   Presente +10 · Tarde +5 · Justificado 0 · Falta −10 · + ajustes
--   % = (presente + tarde) / (presente + tarde + falta)
-- ---------------------------------------------------------------------
create view public.player_stats with (security_invoker = true) as
select
  p.id           as user_id,
  p.display_name,
  p.role,
  coalesce(a.presente, 0)    as presente,
  coalesce(a.tarde, 0)       as tarde,
  coalesce(a.falta, 0)       as falta,
  coalesce(a.justificado, 0) as justificado,
  case
    when coalesce(a.presente,0) + coalesce(a.tarde,0) + coalesce(a.falta,0) = 0 then null
    else round(100.0 * (a.presente + a.tarde) / (a.presente + a.tarde + a.falta))::int
  end as asistencia_pct,
  coalesce(a.presente,0) * 10
    + coalesce(a.tarde,0) * 5
    + coalesce(a.justificado,0) * 0
    - coalesce(a.falta,0) * 10
    + coalesce(s.ajustes,0) as score
from public.profiles p
left join (
  select user_id,
    count(*) filter (where status = 'presente')    as presente,
    count(*) filter (where status = 'tarde')       as tarde,
    count(*) filter (where status = 'falta')       as falta,
    count(*) filter (where status = 'justificado') as justificado
  from public.attendance group by user_id
) a on a.user_id = p.id
left join (
  select user_id, sum(points)::int as ajustes from public.score_adjustments group by user_id
) s on s.user_id = p.id;

grant select on public.player_stats to authenticated;

-- ---------------------------------------------------------------------
-- SEGURIDAD (RLS)
-- ---------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.characters        enable row level security;
alter table public.cores             enable row level security;
alter table public.core_members      enable row level security;
alter table public.raids             enable row level security;
alter table public.signups           enable row level security;
alter table public.attendance        enable row level security;
alter table public.score_adjustments enable row level security;

-- Todos los usuarios con sesión pueden leer todo
create policy leer on public.profiles          for select to authenticated using (true);
create policy leer on public.characters        for select to authenticated using (true);
create policy leer on public.cores             for select to authenticated using (true);
create policy leer on public.core_members      for select to authenticated using (true);
create policy leer on public.raids             for select to authenticated using (true);
create policy leer on public.signups           for select to authenticated using (true);
create policy leer on public.attendance        for select to authenticated using (true);
create policy leer on public.score_adjustments for select to authenticated using (true);

-- Perfil: cada uno el suyo; el admin el de cualquiera (el rol lo protege el trigger)
create policy editar on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Personajes: cada uno los suyos
create policy crear  on public.characters for insert to authenticated with check (user_id = auth.uid());
create policy editar on public.characters for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy borrar on public.characters for delete to authenticated using (user_id = auth.uid());

-- Cores, raids, asistencia y puntaje: líderes y admin
create policy lideres on public.cores             for all to authenticated using (public.is_leader()) with check (public.is_leader());
create policy lideres on public.core_members      for all to authenticated using (public.is_leader()) with check (public.is_leader());
create policy lideres on public.raids             for all to authenticated using (public.is_leader()) with check (public.is_leader());
create policy lideres on public.attendance        for all to authenticated using (public.is_leader()) with check (public.is_leader());
create policy lideres on public.score_adjustments for all to authenticated using (public.is_leader()) with check (public.is_leader());

-- Inscripciones: cada uno la suya; los líderes pueden gestionar todas
create policy propias on public.signups for all to authenticated
  using (user_id = auth.uid() or public.is_leader())
  with check (user_id = auth.uid() or public.is_leader());

-- ---------------------------------------------------------------------
-- PERMISOS BÁSICOS (los proyectos nuevos de Supabase no los dan solos;
-- quién puede hacer qué lo siguen decidiendo las reglas RLS de arriba)
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_leader() to authenticated;

-- ---------------------------------------------------------------------
-- TIEMPO REAL en todas las tablas
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','characters','cores','core_members','raids','signups','attendance','score_adjustments'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- FASE 9: requisitos y reservas suaves
-- ---------------------------------------------------------------------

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

-- Listo ✅


-- =====================================================================
--  Mejoras (2026-12-03): ajustes del clan (aviso a Discord, DKP)
--  y historial de botín. Se puede ejecutar más de una vez sin problema.
-- =====================================================================

-- ---------- Ajustes del clan ----------
-- is_public = false: solo los líderes lo leen (por ejemplo, el webhook de Discord)
create table if not exists public.clan_settings (
  key        text primary key,
  value      text,
  is_public  boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.clan_settings enable row level security;
drop policy if exists leer on public.clan_settings;
drop policy if exists admin on public.clan_settings;
create policy leer  on public.clan_settings for select to authenticated using (is_public or public.is_leader());
create policy admin on public.clan_settings for all    to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.clan_settings to authenticated;

insert into public.clan_settings (key, value, is_public) values
  ('discord_webhook', null, false),
  ('dkp_enabled', 'false', true)
on conflict (key) do nothing;

-- ---------- Botín entregado ----------
create table if not exists public.loot (
  id           uuid primary key default gen_random_uuid(),
  raid_id      uuid references public.raids(id) on delete set null,
  user_id      uuid references public.profiles(id) on delete set null,
  character_id uuid references public.characters(id) on delete set null,
  winner       text not null,               -- nombre como salió en el juego
  item_id      int  not null,
  item_name    text not null,
  item_quality text,
  cost         int  not null default 0 check (cost >= 0),   -- DKP gastados
  offspec      boolean not null default false,
  awarded_at   timestamptz not null default now(),
  source       text not null default 'manual',              -- 'manual' o 'gargul'
  gargul_id    text unique,                                  -- evita importar dos veces lo mismo
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists loot_raid_idx on public.loot (raid_id);
create index if not exists loot_user_idx on public.loot (user_id);

alter table public.loot enable row level security;
drop policy if exists leer on public.loot;
drop policy if exists lideres on public.loot;
create policy leer    on public.loot for select to authenticated using (true);
create policy lideres on public.loot for all    to authenticated using (public.is_leader()) with check (public.is_leader());
grant select, insert, update, delete on public.loot to authenticated;

-- ---------- Puntaje + DKP ----------
-- DKP = puntaje (asistencia + ajustes) − lo gastado en botín
create or replace view public.player_stats with (security_invoker = true) as
select
  p.id           as user_id,
  p.display_name,
  p.role,
  coalesce(a.presente, 0)    as presente,
  coalesce(a.tarde, 0)       as tarde,
  coalesce(a.falta, 0)       as falta,
  coalesce(a.justificado, 0) as justificado,
  case
    when coalesce(a.presente,0) + coalesce(a.tarde,0) + coalesce(a.falta,0) = 0 then null
    else round(100.0 * (a.presente + a.tarde) / (a.presente + a.tarde + a.falta))::int
  end as asistencia_pct,
  coalesce(a.presente,0) * 10
    + coalesce(a.tarde,0) * 5
    + coalesce(a.justificado,0) * 0
    - coalesce(a.falta,0) * 10
    + coalesce(s.ajustes,0) as score,
  coalesce(l.gastado, 0) as gastado,
  coalesce(a.presente,0) * 10
    + coalesce(a.tarde,0) * 5
    - coalesce(a.falta,0) * 10
    + coalesce(s.ajustes,0)
    - coalesce(l.gastado,0) as dkp,
  coalesce(l.items, 0) as items
from public.profiles p
left join (
  select user_id,
    count(*) filter (where status = 'presente')    as presente,
    count(*) filter (where status = 'tarde')       as tarde,
    count(*) filter (where status = 'falta')       as falta,
    count(*) filter (where status = 'justificado') as justificado
  from public.attendance group by user_id
) a on a.user_id = p.id
left join (
  select user_id, sum(points)::int as ajustes from public.score_adjustments group by user_id
) s on s.user_id = p.id
left join (
  select user_id, sum(cost)::int as gastado, count(*)::int as items from public.loot where user_id is not null group by user_id
) l on l.user_id = p.id;

grant select on public.player_stats to authenticated;

-- ---------- Tiempo real ----------
do $$
begin
  begin alter publication supabase_realtime add table public.loot; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.clan_settings; exception when duplicate_object then null; end;
end $$;


-- =====================================================================
--  Números de WhatsApp de los jugadores (2026-12-03)
--  Privados: cada jugador ve y edita el suyo; los líderes los leen
--  para pedir confirmación de asistencia uno por uno.
-- =====================================================================
create table if not exists public.contacts (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  whatsapp   text not null check (whatsapp ~ '^[0-9]{8,15}$'),  -- solo dígitos, con código de país
  updated_at timestamptz not null default now()
);
alter table public.contacts enable row level security;
drop policy if exists leer on public.contacts;
drop policy if exists propio on public.contacts;
create policy leer   on public.contacts for select to authenticated using (user_id = auth.uid() or public.is_leader());
create policy propio on public.contacts for all    to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.contacts to authenticated;


-- =====================================================================
--  Actualización automática desde el Armory (2026-12-03). Ya aplicado.
--  La función "armory" ({"sync": true}) actualiza nivel, nivel de objeto,
--  raza y hermandad de los personajes vinculados. Se ejecuta cada 6 horas.
-- =====================================================================

-- La función usa la cuenta interna del servidor (service_role)
grant usage on schema public to service_role;
grant select, update on public.characters to service_role;

-- Tareas programadas
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'armory-sync';
select cron.schedule('armory-sync', '0 */6 * * *', $job$
  select net.http_post(
    url := 'https://ewseozbdzurcqyeqnodx.supabase.co/functions/v1/armory',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer <ANON_KEY de config.js>'),
    body := '{"sync": true}'::jsonb,
    timeout_milliseconds := 120000
  );
$job$);
