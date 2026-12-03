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
