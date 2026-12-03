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
  source       text not null default 'wowhead' check (source in ('wowhead','wowtbc')),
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
