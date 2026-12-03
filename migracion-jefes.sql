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
