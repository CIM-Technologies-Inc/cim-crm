-- Migration 14: the User Management list (kickoff §7.4).
--
-- One read function for the Users screen: search, filter, sort and page inside the database.
-- It needs users.view and checks it itself, so it refuses callers the page check missed.
-- It is the only safe way to show "last sign-in": that date lives in auth.users, which
-- clients cannot read. Only last_sign_in_at is taken from auth.users: never passwords,
-- tokens or any other Auth data.

create or replace function public.list_users(
  p_search  text    default null,
  p_role_id uuid    default null,
  p_status  text    default null,
  p_sort    text    default 'name',
  p_desc    boolean default false,
  p_limit   integer default 25,
  p_offset  integer default 0
)
returns table (
  id                   uuid,
  email                text,
  display_name         text,
  status               text,
  must_change_password boolean,
  role_id              uuid,
  role_name            text,
  last_sign_in_at      timestamptz,
  created_at           timestamptz,
  total_count          bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_desc   boolean := coalesce(p_desc, false);
  v_sort   text := coalesce(p_sort, 'name');
begin
  perform private.require_permission('users.view');

  if p_status is not null and p_status not in ('active', 'deactivated') then
    raise exception 'Unknown status: %', p_status using errcode = 'invalid_parameter_value';
  end if;
  if v_sort not in ('name', 'email', 'last_sign_in', 'created') then
    raise exception 'Unknown sort: %', v_sort using errcode = 'invalid_parameter_value';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Page size must be 1 to 100' using errcode = 'invalid_parameter_value';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Offset must be 0 or more' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_search) > 100 then
    raise exception 'Search text is too long' using errcode = 'invalid_parameter_value';
  end if;

  -- Search is a plain "contains": %, _ and \ typed by the user are matched literally.
  v_search := replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_');

  return query
  select
    p.id,
    p.email,
    p.display_name,
    p.status,
    p.must_change_password,
    r.id,
    r.name,
    u.last_sign_in_at,
    p.created_at,
    count(*) over ()
  from public.profiles p
  left join public.user_roles ur on ur.user_id = p.id and ur.revoked_at is null
  left join public.roles r       on r.id = ur.role_id
  left join auth.users u         on u.id = p.id
  where (v_search is null
         or p.display_name ilike '%' || v_search || '%'
         or p.email ilike '%' || v_search || '%')
    and (p_role_id is null or ur.role_id = p_role_id)
    and (p_status is null or p.status = p_status)
  order by
    case when v_sort = 'name' and not v_desc then lower(p.display_name) end asc,
    case when v_sort = 'name' and v_desc then lower(p.display_name) end desc,
    case when v_sort = 'email' and not v_desc then p.email end asc,
    case when v_sort = 'email' and v_desc then p.email end desc,
    case when v_sort = 'last_sign_in' and not v_desc then u.last_sign_in_at end asc nulls last,
    case when v_sort = 'last_sign_in' and v_desc then u.last_sign_in_at end desc nulls last,
    case when v_sort = 'created' and not v_desc then p.created_at end asc,
    case when v_sort = 'created' and v_desc then p.created_at end desc,
    p.email asc
  limit p_limit
  offset p_offset;
end;
$$;

comment on function public.list_users(text, uuid, text, text, boolean, integer, integer) is
  'User Management list (kickoff §7.4). Requires users.view. Reads only last_sign_in_at from auth.users.';

revoke all on function public.list_users(text, uuid, text, text, boolean, integer, integer)
  from public, anon;
grant execute on function public.list_users(text, uuid, text, text, boolean, integer, integer)
  to authenticated;
