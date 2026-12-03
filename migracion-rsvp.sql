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
