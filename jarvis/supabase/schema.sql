-- Jarvis team workspace schema.
-- Run this once in your Supabase project: SQL Editor -> New query -> Run.
--
-- Design notes:
--  * The anon key is public. It is NOT what protects this data.
--  * Row level security denies anon any direct access to the table.
--  * All access goes through SECURITY DEFINER functions that require the
--    workspace key, so reading anything means knowing a 48-character secret.
--  * That key is a shared password: anyone holding it can read and write the
--    whole workspace. There is no per-person revoke without Supabase Auth.
--    To revoke, create a new workspace key and re-share it.

create table if not exists public.jarvis_workspace_items (
  workspace_key text        not null,
  id            text        not null,
  kind          text        not null check (kind in ('agent', 'skill')),
  name          text        not null default '',
  payload       jsonb       not null default '{}'::jsonb,
  updated_at    timestamptz not null default now(),
  updated_by    text        not null default '',
  primary key (workspace_key, id)
);

create index if not exists jarvis_workspace_items_key_idx
  on public.jarvis_workspace_items (workspace_key, kind);

-- Deny all direct access. No policies are created, so anon and authenticated
-- roles cannot select, insert, update or delete rows directly.
alter table public.jarvis_workspace_items enable row level security;
revoke all on public.jarvis_workspace_items from anon, authenticated;

-- Reject short keys everywhere, so a workspace can never be brute forced cheaply.
create or replace function public.jarvis_ws_guard(p_key text)
returns void
language plpgsql
as $$
begin
  if p_key is null or length(p_key) < 32 then
    raise exception 'workspace key must be at least 32 characters';
  end if;
end;
$$;

create or replace function public.jarvis_ws_list(p_key text)
returns table (id text, kind text, name text, payload jsonb, updated_at timestamptz, updated_by text)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.jarvis_ws_guard(p_key);
  return query
    select i.id, i.kind, i.name, i.payload, i.updated_at, i.updated_by
    from public.jarvis_workspace_items i
    where i.workspace_key = p_key
    order by i.kind, i.name;
end;
$$;

create or replace function public.jarvis_ws_upsert(p_key text, p_items jsonb, p_device text default '')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  perform public.jarvis_ws_guard(p_key);

  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a JSON array';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'too many items in one call (max 200)';
  end if;

  insert into public.jarvis_workspace_items (workspace_key, id, kind, name, payload, updated_at, updated_by)
  select
    p_key,
    item->>'id',
    item->>'kind',
    coalesce(item->>'name', ''),
    coalesce(item->'payload', '{}'::jsonb),
    now(),
    coalesce(left(p_device, 64), '')
  from jsonb_array_elements(p_items) as item
  where item->>'id' is not null
    and item->>'kind' in ('agent', 'skill')
    and pg_column_size(item) < 100000
  on conflict (workspace_key, id) do update
    set kind       = excluded.kind,
        name       = excluded.name,
        payload    = excluded.payload,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;

  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.jarvis_ws_delete(p_key text, p_id text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  perform public.jarvis_ws_guard(p_key);
  delete from public.jarvis_workspace_items
  where workspace_key = p_key and id = p_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.jarvis_ws_guard(text) from anon, authenticated;

grant execute on function public.jarvis_ws_list(text)                    to anon, authenticated;
grant execute on function public.jarvis_ws_upsert(text, jsonb, text)     to anon, authenticated;
grant execute on function public.jarvis_ws_delete(text, text)            to anon, authenticated;
