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
