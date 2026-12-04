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
