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
