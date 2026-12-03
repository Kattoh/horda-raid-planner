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
