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


-- =====================================================================
--  Lista de espera, disponibilidad semanal y recordatorios automáticos
--  (2026-12-03). Se puede ejecutar más de una vez.
-- =====================================================================

-- ---------- Ajustes nuevos ----------
insert into public.clan_settings (key, value, is_public) values
  ('auto_discord', 'true', true),
  ('site_url', 'https://horda-de-aventura.netlify.app', true)
on conflict (key) do nothing;

-- ---------- Tamaño de una raid: el de su core o el de la raid de Forever ----------
create or replace function public.raid_size(r public.raids) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select size from public.cores where id = r.core_id),
    case when r.instance ilike '%túmulo%' or r.instance ilike '%tumulo%' or r.instance ilike '%barrow%' then 10
         when r.instance ilike '%hyjal%' then 20
         else 40 end);
$$;

-- ---------- Lista de espera: orden de llegada al marcar "Voy" ----------
alter table public.signups add column if not exists voy_at timestamptz;
update public.signups set voy_at = updated_at where status = 'voy' and voy_at is null;

create or replace function public.signup_voy_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'voy' then
    if tg_op = 'UPDATE' and old.status = 'voy' then new.voy_at := old.voy_at;  -- conserva su lugar
    else new.voy_at := now(); end if;
  else
    new.voy_at := null;
  end if;
  return new;
end $$;
drop trigger if exists signups_voy_at on public.signups;
create trigger signups_voy_at before insert or update on public.signups
  for each row execute function public.signup_voy_at();

-- ---------- Envío a Discord desde la base de datos (solo uso interno) ----------
create extension if not exists pg_net;

create or replace function public.discord_post(msg text) returns void
language plpgsql security definer set search_path = public as $$
declare wh text;
begin
  select value into wh from public.clan_settings where key = 'discord_webhook';
  if wh is null or wh = '' then return; end if;
  if coalesce((select value from public.clan_settings where key = 'auto_discord'), 'true') <> 'true' then return; end if;
  perform net.http_post(
    url := wh,
    body := jsonb_build_object('content', left(msg, 2000), 'username', 'Horda de aventura · Raids',
                               'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)),
    headers := '{"Content-Type": "application/json"}'::jsonb);
end $$;
revoke execute on function public.discord_post(text) from public, anon, authenticated;

-- Nombre para los avisos: personaje inscrito, si no el principal, si no el de Discord
create or replace function public.signup_name(s public.signups) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c.name || coalesce(' ' || c.surname, '') from public.characters c where c.id = s.character_id),
    (select c.name || coalesce(' ' || c.surname, '') from public.characters c where c.user_id = s.user_id and c.is_main limit 1),
    (select display_name from public.profiles where id = s.user_id),
    'Alguien');
$$;

-- Cuando un confirmado se baja, avisa en Discord quién entra desde la lista de espera
create or replace function public.signup_promote() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.raids; sz int; old_rank int; nxt public.signups; site text;
begin
  if old.status <> 'voy' or (tg_op = 'UPDATE' and new.status = 'voy') then return null; end if;
  select * into r from public.raids where id = old.raid_id;
  if r.id is null or r.status <> 'programada' or r.starts_at < now() then return null; end if;
  sz := public.raid_size(r);
  select count(*) + 1 into old_rank from public.signups
    where raid_id = old.raid_id and status = 'voy' and (voy_at, user_id) < (old.voy_at, old.user_id);
  if old_rank > sz then return null; end if;           -- el que se bajó estaba en espera
  select * into nxt from public.signups where raid_id = old.raid_id and status = 'voy'
    order by voy_at, user_id offset sz - 1 limit 1;
  if nxt.user_id is null then return null; end if;     -- no había nadie esperando
  site := coalesce((select value from public.clan_settings where key = 'site_url'), '');
  perform public.discord_post(format('✅ **%s** pasó de la lista de espera a confirmado para **%s** (<t:%s:F>).%s',
    public.signup_name(nxt), r.title, extract(epoch from r.starts_at)::bigint,
    case when site <> '' then E'\n' || site || '/#/raid/' || r.id else '' end));
  return null;
end $$;
drop trigger if exists signups_promote on public.signups;
create trigger signups_promote after update or delete on public.signups
  for each row execute function public.signup_promote();

-- ---------- Recordatorios automáticos (24 h y 1 h antes) ----------
alter table public.raids add column if not exists reminded_24h boolean not null default false;
alter table public.raids add column if not exists reminded_1h  boolean not null default false;

create or replace function public.raid_reset_reminders() returns trigger
language plpgsql as $$
begin
  if new.starts_at is distinct from old.starts_at then new.reminded_24h := false; new.reminded_1h := false; end if;
  return new;
end $$;
drop trigger if exists raids_reset_reminders on public.raids;
create trigger raids_reset_reminders before update on public.raids
  for each row execute function public.raid_reset_reminders();

create or replace function public.send_raid_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  r public.raids; n int := 0; soon boolean; sz int; site text; ep bigint;
  going int; t int; h int; d int; tt int; hh int; dd int; waiting int; pend text; miss text; msg text;
begin
  if coalesce((select value from public.clan_settings where key = 'discord_webhook'), '') = '' then return 0; end if;
  if coalesce((select value from public.clan_settings where key = 'auto_discord'), 'true') <> 'true' then return 0; end if;
  site := coalesce((select value from public.clan_settings where key = 'site_url'), '');

  for r in select * from public.raids
    where status = 'programada' and starts_at > now() and starts_at <= now() + interval '24 hours'
      and ((not reminded_24h and starts_at > now() + interval '75 minutes')
        or (not reminded_1h and starts_at <= now() + interval '75 minutes'))
  loop
    soon := r.starts_at <= now() + interval '75 minutes';
    sz := public.raid_size(r);
    ep := extract(epoch from r.starts_at)::bigint;

    with g as (
      select s.*, row_number() over (order by s.voy_at, s.user_id) as rn
      from public.signups s where s.raid_id = r.id and s.status = 'voy'
    ), c as (
      select g.rn, coalesce(ch.role, (select m.role from public.characters m where m.user_id = g.user_id and m.is_main limit 1), 'dps') as role
      from g left join public.characters ch on ch.id = g.character_id
    )
    select count(*) filter (where rn <= sz), count(*) filter (where rn <= sz and role = 'tanque'),
           count(*) filter (where rn <= sz and role = 'sanador'), count(*) filter (where rn <= sz and role = 'dps'),
           count(*) filter (where rn > sz)
      into going, t, h, d, waiting from c;

    tt := case when sz >= 40 then 4 when sz >= 20 then 3 else 2 end;
    hh := round(sz * 0.25);
    dd := sz - tt - hh;
    miss := concat_ws(', ',
      case when tt > t then (tt - t) || case when tt - t = 1 then ' tanque' else ' tanques' end end,
      case when hh > h then (hh - h) || case when hh - h = 1 then ' sanador' else ' sanadores' end end,
      case when dd > d then (dd - d) || ' DPS' end);

    select string_agg(distinct ch.name || coalesce(' ' || ch.surname, ''), ', ') into pend
      from public.core_members m join public.characters ch on ch.id = m.character_id
      where r.core_id is not null and m.core_id = r.core_id
        and not exists (select 1 from public.signups s where s.raid_id = r.id and s.user_id = ch.user_id);

    msg := concat_ws(E'\n',
      case when soon then '🔔 **¡Falta poco!** **' || r.title || '** empieza <t:' || ep || ':R> (<t:' || ep || ':t>)'
           else '⏰ **Recordatorio:** **' || r.title || '** es <t:' || ep || ':R> (<t:' || ep || ':F>)' end,
      '👥 Confirmados: ' || going || '/' || sz || ' · 🛡️' || t || ' 💚' || h || ' ⚔️' || d
        || case when waiting > 0 then ' · ⏳ ' || waiting || ' en espera' else '' end,
      case when pend is not null then '❔ Sin responder: ' || pend end,
      case when miss <> '' then '🔎 Faltan: ' || miss else '✅ ¡Composición completa!' end,
      case when site <> '' then 'Inscríbete: ' || site || '/#/raid/' || r.id end);

    perform public.discord_post(msg);
    update public.raids set reminded_24h = true, reminded_1h = (reminded_1h or soon) where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.send_raid_reminders() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'raid-reminders';
select cron.schedule('raid-reminders', '*/10 * * * *', $job$ select public.send_raid_reminders(); $job$);

-- ---------- Disponibilidad semanal ----------
-- slots: 'día-franja', día 1 (lunes) a 7 (domingo); franja manana | tarde | noche | trasnoche
create table if not exists public.availability (
  user_id    uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  slots      text[] not null default '{}',
  note       text,
  updated_at timestamptz not null default now()
);
alter table public.availability enable row level security;
drop policy if exists leer on public.availability;
drop policy if exists propia on public.availability;
create policy leer   on public.availability for select to authenticated using (true);
create policy propia on public.availability for all    to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.availability to authenticated;
do $$ begin
  begin alter publication supabase_realtime add table public.availability; exception when duplicate_object then null; end;
end $$;


-- =====================================================================
--  Listas BiS por personaje (2026-12-03). Reemplazan a las reservas suaves.
--  Una pieza por ranura del equipo; al confirmar queda bloqueada y solo
--  un admin puede editarla o desbloquearla.
-- =====================================================================

alter table public.characters add column if not exists bis_locked    boolean not null default false;
alter table public.characters add column if not exists bis_locked_at timestamptz;
alter table public.characters add column if not exists bis_spec      text;   -- especialización elegida en wowtbc.gg

-- El admin puede editar cualquier personaje (para desbloquear o corregir la lista BiS)
drop policy if exists admin_editar on public.characters;
create policy admin_editar on public.characters for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Solo el dueño puede confirmar (bloquear); solo un admin puede desbloquear
create or replace function public.protect_bis_lock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.bis_locked is distinct from old.bis_locked then
    if not public.is_admin() and not (new.bis_locked and old.user_id = auth.uid()) then
      raise exception 'Solo un admin puede desbloquear una lista BiS confirmada';
    end if;
    new.bis_locked_at := case when new.bis_locked then now() else null end;
  end if;
  return new;
end $$;
drop trigger if exists characters_protect_bis on public.characters;
create trigger characters_protect_bis before update on public.characters
  for each row execute function public.protect_bis_lock();

create table if not exists public.bis_items (
  character_id uuid not null references public.characters(id) on delete cascade,
  slot         text not null check (slot in ('head','neck','shoulder','back','chest','wrist','hands','waist','legs','feet',
                                             'finger1','finger2','trinket1','trinket2','main','off','ranged')),
  item_id      int  not null,
  item_name    text not null,
  item_quality text,
  source       text not null default 'wowhead' check (source in ('wowhead','wowtbc','icyveins')),
  item_source  text,                                   -- dónde se consigue (según wowtbc.gg)
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  primary key (character_id, slot)
);

-- Se puede editar si es tu personaje y la lista no está confirmada, o si eres admin
create or replace function public.bis_editable(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.characters c where c.id = cid and c.user_id = auth.uid() and not c.bis_locked);
$$;
grant execute on function public.bis_editable(uuid) to authenticated;

alter table public.bis_items enable row level security;
drop policy if exists leer on public.bis_items;
drop policy if exists editar on public.bis_items;
create policy leer   on public.bis_items for select to authenticated using (true);
create policy editar on public.bis_items for all    to authenticated
  using (public.bis_editable(character_id)) with check (public.bis_editable(character_id));
grant select, insert, update, delete on public.bis_items to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.bis_items; exception when duplicate_object then null; end;
end $$;


-- Íconos de los ítems (2026-12-03). Ya aplicado.
alter table public.bis_items add column if not exists item_icon text;
alter table public.loot      add column if not exists item_icon text;
-- =====================================================================
--  Lista BiS: cada jugador elige de qué página saca su lista (2026-12-03)
--  'wowtbc' = wowtbc.gg   ·   'wowhead' = guías de WoW: Forever en Wowhead
-- =====================================================================
alter table public.characters add column if not exists bis_source text not null default 'wowtbc';
-- 'icyveins' = guías de WoW Forever en Icy Veins (solo enlace; 2026-12-08)
alter table public.characters drop constraint if exists characters_bis_source_check;
alter table public.characters add constraint characters_bis_source_check check (bis_source in ('wowtbc','wowhead','icyveins'));
-- =====================================================================
--  Jefes derrotados en cada raid (2026-12-03)
--  instance = id de la raid de Forever ('tumulo', 'hyjal', 'ony').
--  Los nombres de los jefes los define el admin en Ajustes (clan_settings.bosses).
-- =====================================================================
create table if not exists public.boss_kills (
  raid_id    uuid not null references public.raids(id) on delete cascade,
  instance   text not null,
  boss       text not null,
  killed_at  timestamptz not null default now(),
  marked_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  primary key (raid_id, boss)
);
alter table public.boss_kills enable row level security;
drop policy if exists leer on public.boss_kills;
drop policy if exists lideres on public.boss_kills;
create policy leer    on public.boss_kills for select to authenticated using (true);
create policy lideres on public.boss_kills for all    to authenticated using (public.is_leader()) with check (public.is_leader());
grant select, insert, update, delete on public.boss_kills to authenticated;
do $$ begin
  begin alter publication supabase_realtime add table public.boss_kills; exception when duplicate_object then null; end;
end $$;
-- =====================================================================
--  Avisos al celular (Web Push) — 2026-12-03. Se puede ejecutar más de una vez.
--  Antes de ejecutar, reemplaza TU_ANON_KEY por la clave "anon" del proyecto
--  (Project Settings › API). Es la misma clave pública que va en config.js.
-- =====================================================================
create extension if not exists pg_net;

-- ---------- Dispositivos suscritos (uno por navegador/celular) ----------
create table if not exists public.push_subs (
  endpoint    text primary key,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  want_new    boolean not null default true,   -- raid nueva en el calendario
  want_remind boolean not null default true,   -- recordatorios 24 h y 1 h antes
  want_wait   boolean not null default true,   -- entraste desde la lista de espera
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
alter table public.push_subs enable row level security;
drop policy if exists propios on public.push_subs;
create policy propios on public.push_subs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subs to authenticated;
grant select, insert, update, delete on public.push_subs to service_role;

-- ---------- Claves VAPID (privadas: solo la función del servidor) ----------
create table if not exists public.push_config (
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  public_jwk  jsonb not null,
  private_jwk jsonb not null,
  created_at  timestamptz not null default now()
);
alter table public.push_config enable row level security;   -- sin políticas: nadie desde la web
revoke all on public.push_config from anon, authenticated;
grant select, insert on public.push_config to service_role;

-- ---------- Cola de avisos por enviar ----------
create table if not exists public.push_outbox (
  id           bigserial primary key,
  kind         text not null check (kind in ('new','remind','wait','test')),
  user_id      uuid references public.profiles(id) on delete cascade,   -- vacío = todo el clan
  exclude_user uuid,                                                    -- p. ej. quien creó la raid
  raid_id      uuid references public.raids(id) on delete cascade,
  title        text not null,
  body         text not null,
  url          text,
  tag          text,
  at           timestamptz,   -- fecha de la raid: el celular la muestra en su hora local
  extra        int not null default 0,   -- raids nuevas agrupadas en el mismo aviso
  created_at   timestamptz not null default now(),
  sent_at      timestamptz,
  sent_count   int
);
alter table public.push_outbox enable row level security;
drop policy if exists prueba on public.push_outbox;
-- Desde la web solo se puede pedir un aviso de prueba para uno mismo
create policy prueba on public.push_outbox for insert to authenticated
  with check (kind = 'test' and user_id = auth.uid() and raid_id is null);
grant insert on public.push_outbox to authenticated;
grant usage on sequence public.push_outbox_id_seq to authenticated;
grant select, insert, update, delete on public.push_outbox to service_role;
grant usage on sequence public.push_outbox_id_seq to service_role;
grant select on public.clan_settings to service_role;   -- la función lee site_url

-- Pide a la función que envíe la cola
create or replace function public.push_post() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://ewseozbdzurcqyeqnodx.supabase.co/functions/v1/armory',
    body := '{"push_flush": true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer TU_ANON_KEY'));
end $$;
revoke execute on function public.push_post() from public, anon, authenticated;
-- Al llegar avisos nuevos se envían de inmediato (las raids nuevas esperan 1 minuto para agruparse)
create or replace function public.push_kick() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.push_post();
  return null;
end $$;
revoke execute on function public.push_kick() from public, anon, authenticated;
-- Cada minuto, si quedó algo en la cola, se envía
create or replace function public.push_kick_if_pending() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.push_outbox where sent_at is null and created_at > now() - interval '6 hours') then
    perform public.push_post();
  end if;
end $$;
revoke execute on function public.push_kick_if_pending() from public, anon, authenticated;
drop trigger if exists push_outbox_kick on public.push_outbox;
create trigger push_outbox_kick after insert on public.push_outbox
  for each statement execute function public.push_kick();

-- ---------- Raid nueva → aviso a todo el clan ----------
create or replace function public.push_raid_new() returns trigger
language plpgsql security definer set search_path = public as $$
declare prev bigint;
begin
  if new.status <> 'programada' or new.starts_at < now() then return null; end if;
  -- Raids repetidas creadas juntas (cada semana): un solo aviso
  select id into prev from public.push_outbox
    where kind = 'new' and sent_at is null and exclude_user is not distinct from new.created_by
      and created_at > now() - interval '5 minutes' order by id limit 1;
  if prev is not null then
    update public.push_outbox set extra = extra + 1, at = least(at, new.starts_at) where id = prev;
    return null;
  end if;
  insert into public.push_outbox (kind, exclude_user, raid_id, title, body, url, tag, at)
  values ('new', new.created_by, new.id, '📅 Nueva raid: ' || new.title,
          coalesce(new.instance || ' · ', '') || '{at}. ¡Inscríbete!', './#/raid/' || new.id, 'raid-' || new.id, new.starts_at);
  return null;
end $$;
drop trigger if exists raids_push_new on public.raids;
create trigger raids_push_new after insert on public.raids
  for each row execute function public.push_raid_new();

-- ---------- Lista de espera: además de Discord, aviso al que entra ----------
create or replace function public.signup_promote() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.raids; sz int; old_rank int; nxt public.signups; site text;
begin
  if old.status <> 'voy' or (tg_op = 'UPDATE' and new.status = 'voy') then return null; end if;
  select * into r from public.raids where id = old.raid_id;
  if r.id is null or r.status <> 'programada' or r.starts_at < now() then return null; end if;
  sz := public.raid_size(r);
  select count(*) + 1 into old_rank from public.signups
    where raid_id = old.raid_id and status = 'voy' and (voy_at, user_id) < (old.voy_at, old.user_id);
  if old_rank > sz then return null; end if;           -- el que se bajó estaba en espera
  select * into nxt from public.signups where raid_id = old.raid_id and status = 'voy'
    order by voy_at, user_id offset sz - 1 limit 1;
  if nxt.user_id is null then return null; end if;     -- no había nadie esperando
  site := coalesce((select value from public.clan_settings where key = 'site_url'), '');
  perform public.discord_post(format('✅ **%s** pasó de la lista de espera a confirmado para **%s** (<t:%s:F>).%s',
    public.signup_name(nxt), r.title, extract(epoch from r.starts_at)::bigint,
    case when site <> '' then E'\n' || site || '/#/raid/' || r.id else '' end));
  insert into public.push_outbox (kind, user_id, raid_id, title, body, url, tag, at)
  values ('wait', nxt.user_id, r.id, '✅ ¡Entraste a ' || r.title || '!',
          'Se liberó un cupo y pasaste de la lista de espera a confirmado. Es el {at}.', './#/raid/' || r.id, 'wait-' || r.id, r.starts_at);
  return null;
end $$;

-- ---------- Recordatorios al celular (24 h y 1 h antes) ----------
alter table public.raids add column if not exists push_24h boolean not null default false;
alter table public.raids add column if not exists push_1h  boolean not null default false;
create or replace function public.raid_reset_reminders() returns trigger
language plpgsql as $$
begin
  if new.starts_at is distinct from old.starts_at then
    new.reminded_24h := false; new.reminded_1h := false; new.push_24h := false; new.push_1h := false;
  end if;
  return new;
end $$;

create or replace function public.queue_push_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r public.raids; soon boolean; n int := 0;
begin
  for r in select * from public.raids
    where status = 'programada' and starts_at > now() and starts_at <= now() + interval '24 hours'
      and ((not push_24h and starts_at > now() + interval '75 minutes')
        or (not push_1h and starts_at <= now() + interval '75 minutes'))
  loop
    soon := r.starts_at <= now() + interval '75 minutes';
    if soon then
      -- 1 hora antes: a quienes van
      insert into public.push_outbox (kind, user_id, raid_id, title, body, url, tag, at)
      select 'remind', s.user_id, r.id, '🔔 ' || r.title || ' empieza pronto',
             'A las {time}. ¡Conéctate, repara y ten listos tus consumibles!', './#/raid/' || r.id, 'remind-' || r.id, r.starts_at
      from public.signups s where s.raid_id = r.id and s.status = 'voy';
    else
      -- 24 horas antes: a quienes van, a los "tal vez" y a los del core que no respondieron
      insert into public.push_outbox (kind, user_id, raid_id, title, body, url, tag, at)
      select 'remind', x.user_id, r.id, '⏰ Mañana: ' || r.title, x.msg, './#/raid/' || r.id, 'remind-' || r.id, r.starts_at
      from (
        select s.user_id, case when s.status = 'voy' then 'Estás anotado. Es el {at}.'
                               else 'Marcaste “Tal vez”. ¿Vas? Confírmalo en la web. Es el {at}.' end as msg
          from public.signups s where s.raid_id = r.id and s.status in ('voy', 'tal_vez')
        union
        select distinct ch.user_id, 'Aún no respondes si vas. Es el {at}.'
          from public.core_members m join public.characters ch on ch.id = m.character_id
          where r.core_id is not null and m.core_id = r.core_id
            and not exists (select 1 from public.signups s where s.raid_id = r.id and s.user_id = ch.user_id)
      ) x;
    end if;
    update public.raids set push_24h = true, push_1h = (push_1h or soon) where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.queue_push_reminders() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'push-reminders';
select cron.schedule('push-reminders', '*/10 * * * *', $job$ select public.queue_push_reminders(); $job$);
select cron.unschedule(jobid) from cron.job where jobname = 'push-flush';
select cron.schedule('push-flush', '* * * * *', $job$ select public.push_kick_if_pending(); $job$);

-- Las raids que ya pasaron o empiezan en menos de 24 h no deben mandar recordatorio atrasado
update public.raids set push_24h = true where starts_at <= now() + interval '24 hours' and not push_24h;
-- =====================================================================
--  Confirmación de un toque por WhatsApp (2026-12-03). Se puede ejecutar más de una vez.
--  El líder genera un enlace personal por jugador y raid; al tocarlo, el
--  jugador queda inscrito (Voy / Tal vez / No puedo) sin iniciar sesión.
-- =====================================================================
create table if not exists public.rsvp_tokens (
  token      text primary key default left(replace(gen_random_uuid()::text, '-', ''), 20),
  raid_id    uuid not null references public.raids(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at    timestamptz,
  unique (raid_id, user_id)
);
alter table public.rsvp_tokens enable row level security;   -- sin políticas: solo por las funciones de abajo
revoke all on public.rsvp_tokens from anon, authenticated;

-- El líder pide los enlaces de una raid para varios jugadores
create or replace function public.rsvp_links(p_raid uuid, p_users uuid[])
returns table (user_id uuid, token text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_leader() then raise exception 'Solo los líderes pueden pedir confirmación.'; end if;
  insert into public.rsvp_tokens (raid_id, user_id)
    select p_raid, u from unnest(p_users) as u
    where exists (select 1 from public.profiles p where p.id = u)
  on conflict (raid_id, user_id) do nothing;
  return query select t.user_id, t.token from public.rsvp_tokens t where t.raid_id = p_raid and t.user_id = any (p_users);
end $$;
revoke execute on function public.rsvp_links(uuid, uuid[]) from public, anon;
grant execute on function public.rsvp_links(uuid, uuid[]) to authenticated;

-- Datos que ve el jugador al abrir su enlace (solo lo de esa raid y su respuesta)
create or replace function public.rsvp_info(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare t public.rsvp_tokens; r public.raids; s public.signups; rk int; sz int;
begin
  select * into t from public.rsvp_tokens where token = p_token;
  if t.token is null then return json_build_object('error', 'Este enlace no es válido. Pídele uno nuevo a tu líder.'); end if;
  select * into r from public.raids where id = t.raid_id;
  select * into s from public.signups where raid_id = t.raid_id and user_id = t.user_id;
  sz := public.raid_size(r);
  if s.status = 'voy' then
    select count(*) into rk from public.signups
      where raid_id = r.id and status = 'voy' and (voy_at, user_id) <= (s.voy_at, s.user_id);
  end if;
  return json_build_object(
    'raid_id', r.id, 'title', r.title, 'instance', r.instance, 'starts_at', r.starts_at, 'raid_status', r.status,
    'open', r.status = 'programada' and r.starts_at > now(),
    'name', coalesce(
      (select c.name || coalesce(' ' || c.surname, '') from public.characters c where c.id = s.character_id),
      (select c.name || coalesce(' ' || c.surname, '') from public.characters c where c.user_id = t.user_id and c.is_main limit 1),
      (select display_name from public.profiles where id = t.user_id)),
    'answer', s.status,
    'wait', case when rk > sz then rk - sz end,
    'going', (select count(*) from public.signups where raid_id = r.id and status = 'voy'),
    'size', sz);
end $$;
revoke execute on function public.rsvp_info(text) from public;
grant execute on function public.rsvp_info(text) to anon, authenticated;

-- El jugador responde con su enlace
create or replace function public.rsvp_set(p_token text, p_status text) returns json
language plpgsql security definer set search_path = public as $$
declare t public.rsvp_tokens; r public.raids; ch uuid;
begin
  if p_status not in ('voy', 'tal_vez', 'no_puedo') then return json_build_object('error', 'Respuesta no válida.'); end if;
  select * into t from public.rsvp_tokens where token = p_token;
  if t.token is null then return json_build_object('error', 'Este enlace no es válido. Pídele uno nuevo a tu líder.'); end if;
  select * into r from public.raids where id = t.raid_id;
  if r.status <> 'programada' or r.starts_at <= now() then
    return json_build_object('error', 'Esta raid ya empezó o no está abierta, así que ya no se puede cambiar la respuesta.');
  end if;
  -- Personaje: el que ya tenía inscrito, si no el principal, si no el primero que tenga
  select coalesce(
    (select character_id from public.signups where raid_id = t.raid_id and user_id = t.user_id),
    (select id from public.characters where user_id = t.user_id and is_main limit 1),
    (select id from public.characters where user_id = t.user_id order by created_at limit 1)) into ch;
  insert into public.signups (raid_id, user_id, character_id, status, updated_at)
  values (t.raid_id, t.user_id, ch, p_status, now())
  on conflict (raid_id, user_id) do update set status = excluded.status, updated_at = now();
  update public.rsvp_tokens set used_at = now() where token = p_token;
  return public.rsvp_info(p_token);
end $$;
revoke execute on function public.rsvp_set(text, text) from public;
grant execute on function public.rsvp_set(text, text) to anon, authenticated;
-- =====================================================================
--  Tanda 5 (2026-12-03): fiabilidad de asistencia, calendario que se
--  sincroniza, postulaciones al clan y banco del clan.
--  Se puede ejecutar más de una vez.
-- =====================================================================

-- ---------------------------------------------------------------------
--  Avisos: dos tipos nuevos (para líderes y personales)
-- ---------------------------------------------------------------------
alter table public.push_outbox drop constraint if exists push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check
  check (kind in ('new','remind','wait','test','leader','personal'));

-- Aviso a todos los líderes (al celular) — uso interno
create or replace function public.push_to_leaders(p_title text, p_body text, p_url text, p_tag text) returns void
language sql security definer set search_path = public as $$
  insert into public.push_outbox (kind, user_id, title, body, url, tag)
  select 'leader', id, p_title, p_body, p_url, p_tag from public.profiles where role in ('lider', 'admin');
$$;
revoke execute on function public.push_to_leaders(text, text, text, text) from public, anon, authenticated;

-- =====================================================================
--  1) FIABILIDAD DE ASISTENCIA
-- =====================================================================
-- Historial de cambios de inscripción (para saber quién se bajó a última hora)
create table if not exists public.signup_log (
  id           bigserial primary key,
  raid_id      uuid not null references public.raids(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  old_status   text,
  new_status   text,
  changed_at   timestamptz not null default now(),
  hours_before numeric   -- horas que faltaban para la raid al cambiar
);
create index if not exists signup_log_user on public.signup_log (user_id);
alter table public.signup_log enable row level security;
drop policy if exists leer on public.signup_log;
create policy leer on public.signup_log for select to authenticated using (true);
grant select on public.signup_log to authenticated;

create or replace function public.log_signup_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare st timestamptz; o text; n text; rid uuid; uid uuid;
begin
  o := case when tg_op in ('UPDATE', 'DELETE') then old.status end;
  n := case when tg_op in ('INSERT', 'UPDATE') then new.status end;
  if o is not distinct from n then return null; end if;
  rid := coalesce(new.raid_id, old.raid_id);
  uid := coalesce(new.user_id, old.user_id);
  select starts_at into st from public.raids where id = rid;
  insert into public.signup_log (raid_id, user_id, old_status, new_status, hours_before)
  values (rid, uid, o, n, round(extract(epoch from (st - now())) / 3600.0, 1));
  return null;
end $$;
drop trigger if exists signups_log on public.signups;
create trigger signups_log after insert or update or delete on public.signups
  for each row execute function public.log_signup_change();

-- Resumen por jugador (solo raids completadas; "se bajó tarde" = dejó el "Voy" menos de 24 h antes)
create or replace view public.player_reliability with (security_invoker = true) as
with fin as (
  select s.user_id, a.status as att
  from public.signups s
  join public.raids r on r.id = s.raid_id and r.status = 'completada'
  left join public.attendance a on a.raid_id = s.raid_id and a.user_id = s.user_id
  where s.status = 'voy'
), agg as (
  select user_id,
    count(*) filter (where att in ('presente', 'tarde')) as cumplio,
    count(*) filter (where att = 'tarde')                as tarde,
    count(*) filter (where att = 'falta')                as falto
  from fin group by user_id
), drops as (
  select l.user_id, count(distinct l.raid_id) as bajas
  from public.signup_log l
  join public.raids r on r.id = l.raid_id and r.status <> 'cancelada' and r.starts_at < now()
  where l.old_status = 'voy' and coalesce(l.new_status, '') <> 'voy' and l.hours_before between 0 and 24
    and not exists (select 1 from public.signups s where s.raid_id = l.raid_id and s.user_id = l.user_id and s.status = 'voy')
  group by l.user_id
)
select p.id as user_id,
  coalesce(a.cumplio, 0)::int as cumplio,
  coalesce(a.tarde, 0)::int   as tarde,
  coalesce(a.falto, 0)::int   as falto,
  coalesce(d.bajas, 0)::int   as bajas_tarde,
  case when coalesce(a.cumplio, 0) + coalesce(a.falto, 0) + coalesce(d.bajas, 0) = 0 then null
       else round(100.0 * coalesce(a.cumplio, 0) / (coalesce(a.cumplio, 0) + coalesce(a.falto, 0) + coalesce(d.bajas, 0)))::int
  end as fiabilidad
from public.profiles p
left join agg a on a.user_id = p.id
left join drops d on d.user_id = p.id;
grant select on public.player_reliability to authenticated;

-- =====================================================================
--  2) CALENDARIO QUE SE SINCRONIZA (enlace .ics personal)
-- =====================================================================
create table if not exists public.cal_tokens (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  token      text not null unique default left(replace(gen_random_uuid()::text, '-', ''), 24),
  created_at timestamptz not null default now()
);
alter table public.cal_tokens enable row level security;   -- sin políticas: solo por las funciones
revoke all on public.cal_tokens from anon, authenticated;

create or replace function public.my_calendar_token(p_reset boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión primero.'; end if;
  if p_reset then delete from public.cal_tokens where user_id = auth.uid(); end if;
  insert into public.cal_tokens (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select token into t from public.cal_tokens where user_id = auth.uid();
  return t;
end $$;
revoke execute on function public.my_calendar_token(boolean) from public, anon;
grant execute on function public.my_calendar_token(boolean) to authenticated;

-- La función del servidor arma el calendario con estos datos
grant select on public.cal_tokens, public.raids, public.signups to service_role;

-- =====================================================================
--  3) POSTULACIONES AL CLAN
-- =====================================================================
create table if not exists public.applications (
  id           uuid primary key default gen_random_uuid(),
  char_name    text not null,
  char_surname text,
  class        text not null,
  role         text not null check (role in ('tanque', 'sanador', 'dps')),
  level        int check (level between 1 and 100),
  discord      text not null,
  days         text[] not null default '{}',
  schedule     text,
  experience   text,
  message      text,
  status       text not null default 'pendiente' check (status in ('pendiente', 'aceptada', 'rechazada')),
  decided_by   uuid references public.profiles(id) on delete set null,
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
alter table public.applications enable row level security;
drop policy if exists lideres on public.applications;
create policy lideres on public.applications for all to authenticated using (public.is_leader()) with check (public.is_leader());
grant select, update, delete on public.applications to authenticated;

create table if not exists public.application_comments (
  id         uuid primary key default gen_random_uuid(),
  app_id     uuid not null references public.applications(id) on delete cascade,
  author     uuid default auth.uid() references public.profiles(id) on delete set null,
  body       text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
alter table public.application_comments enable row level security;
drop policy if exists lideres on public.application_comments;
create policy lideres on public.application_comments for all to authenticated using (public.is_leader()) with check (public.is_leader());
grant select, insert, delete on public.application_comments to authenticated;

-- Formulario público: cualquiera puede postular (sin iniciar sesión), con límites anti-spam
create or replace function public.submit_application(p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare a public.applications; site text; nm text;
begin
  if coalesce(p->>'website', '') <> '' then return json_build_object('ok', true); end if;   -- trampa para bots
  if length(trim(coalesce(p->>'char_name', ''))) not between 2 and 24 then return json_build_object('error', 'Escribe el nombre de tu personaje.'); end if;
  if length(trim(coalesce(p->>'discord', ''))) not between 2 and 40 then return json_build_object('error', 'Escribe tu usuario de Discord para que podamos contactarte.'); end if;
  if coalesce(p->>'class', '') not in ('Guerrero','Paladín','Cazador','Pícaro','Sacerdote','Chamán','Mago','Brujo','Druida') then
    return json_build_object('error', 'Elige tu clase.'); end if;
  if coalesce(p->>'role', '') not in ('tanque', 'sanador', 'dps') then return json_build_object('error', 'Elige tu rol.'); end if;
  if exists (select 1 from public.applications where status = 'pendiente' and lower(discord) = lower(trim(p->>'discord'))) then
    return json_build_object('error', 'Ya tienes una postulación pendiente. Los líderes te contactarán por Discord.'); end if;
  if (select count(*) from public.applications where created_at > now() - interval '1 hour') >= 15 then
    return json_build_object('error', 'Llegaron muchas postulaciones en poco rato. Inténtalo en una hora.'); end if;
  insert into public.applications (char_name, char_surname, class, role, level, discord, days, schedule, experience, message)
  values (trim(p->>'char_name'), nullif(trim(coalesce(p->>'char_surname', '')), ''), p->>'class', p->>'role',
          nullif(p->>'level', '')::int, trim(p->>'discord'),
          coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'days', '[]'::jsonb)) x where x in ('lun','mar','mie','jue','vie','sab','dom')), '{}'),
          left(nullif(trim(coalesce(p->>'schedule', '')), ''), 60), left(nullif(trim(coalesce(p->>'experience', '')), ''), 1500),
          left(nullif(trim(coalesce(p->>'message', '')), ''), 1500))
  returning * into a;
  site := coalesce((select value from public.clan_settings where key = 'site_url'), '');
  nm := a.char_name || coalesce(' ' || a.char_surname, '');
  perform public.discord_post(format('📝 **Nueva postulación:** %s · %s (%s)%s · Discord: %s%s',
    nm, a.class, a.role, coalesce(' · nivel ' || a.level, ''), a.discord,
    case when site <> '' then E'\nRevísala: ' || site || '/#/postulaciones' else '' end));
  perform public.push_to_leaders('📝 Nueva postulación: ' || nm, a.class || ' · ' || a.role || ' · Discord: ' || a.discord, './#/postulaciones', 'app-' || a.id);
  return json_build_object('ok', true);
end $$;
revoke execute on function public.submit_application(jsonb) from public;
grant execute on function public.submit_application(jsonb) to anon, authenticated;

-- =====================================================================
--  4) BANCO DEL CLAN
-- =====================================================================
create table if not exists public.bank_items (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  item_id      int,
  item_icon    text,
  item_quality text,
  qty          int not null default 0 check (qty >= 0),
  category     text not null default 'Otros' check (category in ('Materiales', 'Consumibles', 'Equipo', 'Recetas', 'Otros')),
  note         text,
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid() references public.profiles(id) on delete set null
);
alter table public.bank_items enable row level security;
drop policy if exists leer on public.bank_items;
drop policy if exists lideres on public.bank_items;
create policy leer    on public.bank_items for select to authenticated using (true);
create policy lideres on public.bank_items for all    to authenticated using (public.is_leader()) with check (public.is_leader());
grant select, insert, update, delete on public.bank_items to authenticated;

create table if not exists public.bank_info (
  id         int primary key default 1 check (id = 1),
  gold       int not null default 0 check (gold >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
insert into public.bank_info (id) values (1) on conflict (id) do nothing;
alter table public.bank_info enable row level security;
drop policy if exists leer on public.bank_info;
drop policy if exists lideres on public.bank_info;
create policy leer    on public.bank_info for select to authenticated using (true);
create policy lideres on public.bank_info for update to authenticated using (public.is_leader()) with check (public.is_leader());
grant select, update on public.bank_info to authenticated;

create table if not exists public.bank_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  bank_item_id uuid references public.bank_items(id) on delete set null,
  item_name    text not null,
  item_id      int,
  item_icon    text,
  item_quality text,
  qty          int not null default 1 check (qty > 0),
  reason       text,
  status       text not null default 'pendiente' check (status in ('pendiente', 'aprobado', 'entregado', 'rechazado')),
  leader_note  text,
  decided_by   uuid references public.profiles(id) on delete set null,
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
alter table public.bank_requests enable row level security;
drop policy if exists leer on public.bank_requests;
drop policy if exists pedir on public.bank_requests;
drop policy if exists cancelar on public.bank_requests;
drop policy if exists lideres on public.bank_requests;
create policy leer     on public.bank_requests for select to authenticated using (true);
create policy pedir    on public.bank_requests for insert to authenticated with check (user_id = auth.uid() and status = 'pendiente');
create policy cancelar on public.bank_requests for delete to authenticated using (user_id = auth.uid() and status = 'pendiente');
create policy lideres  on public.bank_requests for all    to authenticated using (public.is_leader()) with check (public.is_leader());
grant select, insert, update, delete on public.bank_requests to authenticated;

-- Entregar: marca el pedido y descuenta del inventario (todo junto)
create or replace function public.bank_deliver(p_req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.bank_requests;
begin
  if not public.is_leader() then raise exception 'Solo los líderes pueden entregar pedidos.'; end if;
  select * into q from public.bank_requests where id = p_req for update;
  if q.id is null or q.status not in ('pendiente', 'aprobado') then raise exception 'Ese pedido ya no está pendiente.'; end if;
  update public.bank_requests set status = 'entregado', decided_by = auth.uid(), decided_at = now() where id = p_req;
  if q.bank_item_id is not null then
    update public.bank_items set qty = greatest(qty - q.qty, 0), updated_at = now(), updated_by = auth.uid() where id = q.bank_item_id;
  end if;
end $$;
revoke execute on function public.bank_deliver(uuid) from public, anon;
grant execute on function public.bank_deliver(uuid) to authenticated;

-- Avisos del banco: a los líderes cuando hay un pedido nuevo, y al jugador cuando cambia el suyo
create or replace function public.bank_request_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if tg_op = 'INSERT' then
    select display_name into who from public.profiles where id = new.user_id;
    perform public.push_to_leaders('🏦 Pedido al banco: ' || new.qty || '× ' || new.item_name,
      coalesce(who, 'Un jugador') || coalesce(' · ' || new.reason, ''), './#/banco', 'bank-' || new.id);
  elsif new.status is distinct from old.status and new.status in ('aprobado', 'entregado', 'rechazado') then
    insert into public.push_outbox (kind, user_id, title, body, url, tag)
    values ('personal', new.user_id,
      case new.status when 'aprobado' then '👍 Pedido aprobado' when 'entregado' then '📦 Pedido entregado' else '🚫 Pedido rechazado' end,
      new.qty || '× ' || new.item_name || coalesce(' · ' || new.leader_note, ''), './#/banco', 'bank-' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists bank_requests_push on public.bank_requests;
create trigger bank_requests_push after insert or update on public.bank_requests
  for each row execute function public.bank_request_push();

-- Tiempo real
do $$ begin
  begin alter publication supabase_realtime add table public.applications; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.application_comments; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.bank_items; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.bank_requests; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.bank_info; exception when duplicate_object then null; end;
end $$;
-- =====================================================================
--  Tanda 6 (2026-12-04): rotación justa de suplentes.
--  Si una raid está llena, tiene prioridad quien se quedó más veces en la
--  banca en los últimos 60 días (ajuste 'fair_bench', activado por defecto).
--  Se puede ejecutar más de una vez.
-- =====================================================================
insert into public.clan_settings (key, value, is_public) values ('fair_bench', 'true', true)
on conflict (key) do nothing;

-- Veces que cada jugador quedó en la lista de espera de una raid completada
create table if not exists public.bench_log (
  raid_id    uuid not null references public.raids(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (raid_id, user_id)
);
alter table public.bench_log enable row level security;
drop policy if exists leer on public.bench_log;
create policy leer on public.bench_log for select to authenticated using (true);
grant select on public.bench_log to authenticated;

-- Puntos de banca: últimos 60 días, sin contar las raids a las que igual vino
create or replace function public.bench_score(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.bench_log b
  where b.user_id = p_user and b.created_at > now() - interval '60 days'
    and not exists (select 1 from public.attendance a where a.raid_id = b.raid_id and a.user_id = b.user_id and a.status in ('presente', 'tarde'));
$$;

create or replace view public.bench_scores with (security_invoker = true) as
  select p.id as user_id, public.bench_score(p.id) as bench from public.profiles p;
grant select on public.bench_scores to authenticated;

-- Orden de los que marcaron "Voy": con rotación justa, primero quien tiene más banca; luego por orden de llegada
create or replace function public.raid_lineup(p_raid uuid)
returns table (user_id uuid, rn bigint, bench int, voy_at timestamptz)
language sql stable security definer set search_path = public as $$
  with f as (select coalesce((select value from public.clan_settings where key = 'fair_bench'), 'true') = 'true' as fair),
  s as (
    select s.user_id, s.voy_at, case when f.fair then public.bench_score(s.user_id) else 0 end as bench
    from public.signups s, f where s.raid_id = p_raid and s.status = 'voy'
  )
  select s.user_id, row_number() over (order by s.bench desc, s.voy_at, s.user_id), s.bench, s.voy_at from s;
$$;
grant execute on function public.raid_lineup(uuid) to authenticated;

-- Al completar una raid, se anota quién quedó en la banca
create or replace function public.raid_record_bench() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completada' and old.status is distinct from 'completada' then
    insert into public.bench_log (raid_id, user_id)
    select new.id, l.user_id from public.raid_lineup(new.id) l where l.rn > public.raid_size(new)
    on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists raids_record_bench on public.raids;
create trigger raids_record_bench after update on public.raids
  for each row execute function public.raid_record_bench();

-- Lista de espera: quién entra cuando alguien se baja (ahora según el orden con rotación)
create or replace function public.signup_promote() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.raids; sz int; ahead int; lb int; nxt public.signups; site text;
begin
  if old.status <> 'voy' or (tg_op = 'UPDATE' and new.status = 'voy') then return null; end if;
  select * into r from public.raids where id = old.raid_id;
  if r.id is null or r.status <> 'programada' or r.starts_at < now() then return null; end if;
  sz := public.raid_size(r);
  lb := case when coalesce((select value from public.clan_settings where key = 'fair_bench'), 'true') = 'true'
             then public.bench_score(old.user_id) else 0 end;
  select count(*) into ahead from public.raid_lineup(r.id) l
    where l.bench > lb or (l.bench = lb and (l.voy_at, l.user_id) < (old.voy_at, old.user_id));
  if ahead >= sz then return null; end if;             -- el que se bajó estaba en espera
  select s.* into nxt from public.raid_lineup(r.id) l join public.signups s on s.raid_id = r.id and s.user_id = l.user_id
    where l.rn = sz;
  if nxt.user_id is null then return null; end if;     -- no había nadie esperando
  site := coalesce((select value from public.clan_settings where key = 'site_url'), '');
  perform public.discord_post(format('✅ **%s** pasó de la lista de espera a confirmado para **%s** (<t:%s:F>).%s',
    public.signup_name(nxt), r.title, extract(epoch from r.starts_at)::bigint,
    case when site <> '' then E'\n' || site || '/#/raid/' || r.id else '' end));
  insert into public.push_outbox (kind, user_id, raid_id, title, body, url, tag, at)
  values ('wait', nxt.user_id, r.id, '✅ ¡Entraste a ' || r.title || '!',
          'Se liberó un cupo y pasaste de la lista de espera a confirmado. Es el {at}.', './#/raid/' || r.id, 'wait-' || r.id, r.starts_at);
  return null;
end $$;

-- Si alguien con prioridad de banca entra a una raid llena, avisa al que pasa a la lista de espera
create or replace function public.signup_bumped() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.raids; sz int; me bigint; total int; out_user uuid;
begin
  if new.status <> 'voy' or (tg_op = 'UPDATE' and old.status = 'voy') then return null; end if;
  select * into r from public.raids where id = new.raid_id;
  if r.id is null or r.status <> 'programada' or r.starts_at < now() then return null; end if;
  sz := public.raid_size(r);
  select l.rn into me from public.raid_lineup(r.id) l where l.user_id = new.user_id;
  select count(*) into total from public.signups where raid_id = r.id and status = 'voy';
  if me is null or me > sz or total <= sz then return null; end if;
  select l.user_id into out_user from public.raid_lineup(r.id) l where l.rn = sz + 1;
  if out_user is null or out_user = new.user_id then return null; end if;
  insert into public.push_outbox (kind, user_id, raid_id, title, body, url, tag, at)
  values ('wait', out_user, r.id, '⏳ Pasaste a la lista de espera de ' || r.title,
          'Por la rotación de suplentes entró alguien que se había quedado en la banca. Si se libera un cupo, vuelves a entrar. Es el {at}.',
          './#/raid/' || r.id, 'wait-' || r.id, r.starts_at);
  return null;
end $$;
drop trigger if exists signups_bumped on public.signups;
create trigger signups_bumped after insert or update on public.signups
  for each row execute function public.signup_bumped();

-- Enlace de un toque: el lugar en la lista de espera también usa el orden con rotación
create or replace function public.rsvp_info(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare t public.rsvp_tokens; r public.raids; s public.signups; rk int; sz int;
begin
  select * into t from public.rsvp_tokens where token = p_token;
  if t.token is null then return json_build_object('error', 'Este enlace no es válido. Pídele uno nuevo a tu líder.'); end if;
  select * into r from public.raids where id = t.raid_id;
  select * into s from public.signups where raid_id = t.raid_id and user_id = t.user_id;
  sz := public.raid_size(r);
  if s.status = 'voy' then select l.rn into rk from public.raid_lineup(r.id) l where l.user_id = t.user_id; end if;
  return json_build_object(
    'raid_id', r.id, 'title', r.title, 'instance', r.instance, 'starts_at', r.starts_at, 'raid_status', r.status,
    'open', r.status = 'programada' and r.starts_at > now(),
    'name', coalesce(
      (select c.name || coalesce(' ' || c.surname, '') from public.characters c where c.id = s.character_id),
      (select c.name || coalesce(' ' || c.surname, '') from public.characters c where c.user_id = t.user_id and c.is_main limit 1),
      (select display_name from public.profiles where id = t.user_id)),
    'answer', s.status,
    'wait', case when rk > sz then rk - sz end,
    'going', (select count(*) from public.signups where raid_id = r.id and status = 'voy'),
    'size', sz);
end $$;

-- Recordatorios automáticos de Discord: confirmados según el orden con rotación
create or replace function public.send_raid_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  r public.raids; n int := 0; soon boolean; sz int; site text; ep bigint;
  going int; t int; h int; d int; tt int; hh int; dd int; waiting int; pend text; miss text; msg text;
begin
  if coalesce((select value from public.clan_settings where key = 'discord_webhook'), '') = '' then return 0; end if;
  if coalesce((select value from public.clan_settings where key = 'auto_discord'), 'true') <> 'true' then return 0; end if;
  site := coalesce((select value from public.clan_settings where key = 'site_url'), '');

  for r in select * from public.raids
    where status = 'programada' and starts_at > now() and starts_at <= now() + interval '24 hours'
      and ((not reminded_24h and starts_at > now() + interval '75 minutes')
        or (not reminded_1h and starts_at <= now() + interval '75 minutes'))
  loop
    soon := r.starts_at <= now() + interval '75 minutes';
    sz := public.raid_size(r);
    ep := extract(epoch from r.starts_at)::bigint;

    with g as (
      select s.*, l.rn
      from public.raid_lineup(r.id) l join public.signups s on s.raid_id = r.id and s.user_id = l.user_id
    ), c as (
      select g.rn, coalesce(ch.role, (select m.role from public.characters m where m.user_id = g.user_id and m.is_main limit 1), 'dps') as role
      from g left join public.characters ch on ch.id = g.character_id
    )
    select count(*) filter (where rn <= sz), count(*) filter (where rn <= sz and role = 'tanque'),
           count(*) filter (where rn <= sz and role = 'sanador'), count(*) filter (where rn <= sz and role = 'dps'),
           count(*) filter (where rn > sz)
      into going, t, h, d, waiting from c;

    tt := case when sz >= 40 then 4 when sz >= 20 then 3 else 2 end;
    hh := round(sz * 0.25);
    dd := sz - tt - hh;
    miss := concat_ws(', ',
      case when tt > t then (tt - t) || case when tt - t = 1 then ' tanque' else ' tanques' end end,
      case when hh > h then (hh - h) || case when hh - h = 1 then ' sanador' else ' sanadores' end end,
      case when dd > d then (dd - d) || ' DPS' end);

    select string_agg(distinct ch.name || coalesce(' ' || ch.surname, ''), ', ') into pend
      from public.core_members m join public.characters ch on ch.id = m.character_id
      where r.core_id is not null and m.core_id = r.core_id
        and not exists (select 1 from public.signups s where s.raid_id = r.id and s.user_id = ch.user_id);

    msg := concat_ws(E'\n',
      case when soon then '🔔 **¡Falta poco!** **' || r.title || '** empieza <t:' || ep || ':R> (<t:' || ep || ':t>)'
           else '⏰ **Recordatorio:** **' || r.title || '** es <t:' || ep || ':R> (<t:' || ep || ':F>)' end,
      '👥 Confirmados: ' || going || '/' || sz || ' · 🛡️' || t || ' 💚' || h || ' ⚔️' || d
        || case when waiting > 0 then ' · ⏳ ' || waiting || ' en espera' else '' end,
      case when pend is not null then '❔ Sin responder: ' || pend end,
      case when miss <> '' then '🔎 Faltan: ' || miss else '✅ ¡Composición completa!' end,
      case when site <> '' then 'Inscríbete: ' || site || '/#/raid/' || r.id end);

    perform public.discord_post(msg);
    update public.raids set reminded_24h = true, reminded_1h = (reminded_1h or soon) where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
