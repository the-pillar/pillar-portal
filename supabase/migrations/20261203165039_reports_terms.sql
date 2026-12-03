-- reports_terms: the current semester and its report collection window
-- (Story 6.1, PRD 3.7).
--
-- `terms` holds one row per semester; at most one is current. Clients read
-- it (active members) and write nothing: `create_term` is the only writer of
-- `is_current` and of new rows, `set_report_window` the only writer of the
-- window. "Open" is `opens_at <= now() < closes_at` on the current term,
-- defined once in `private.is_report_window_open()`.

create type public.semester as enum ('1st_sem', '2nd_sem');

create table public.terms (
  id uuid primary key default gen_random_uuid(),
  academic_year text not null
    constraint terms_academic_year_format check (
      case
        when academic_year ~ '^[0-9]{4}-[0-9]{4}$'
          then substr(academic_year, 6, 4)::int
            = substr(academic_year, 1, 4)::int + 1
        else false
      end
    ),
  semester public.semester not null,
  opens_at timestamptz,
  closes_at timestamptz,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references public.members (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.members (id),
  constraint terms_window_order check (closes_at > opens_at),
  constraint terms_year_semester_key unique (academic_year, semester)
);

create unique index terms_one_current_idx
  on public.terms (is_current)
  where is_current;

alter table public.terms enable row level security;

create policy terms_select_active
  on public.terms
  for select
  to authenticated
  using ((select private.is_active_member()));

grant select on public.terms to authenticated;
revoke all on table public.terms from service_role;

create policy activity_select_term
  on public.activity
  for select
  to authenticated
  using (
    entity_type = 'term'
    and (select private.is_active_member())
  );

-- Whether the current term's collection window is open right now. False for
-- a caller who isn't an active member, a missing term and an unset window.
-- No grant: definer commands and the owner call it.
create function private.is_report_window_open()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select private.is_active_member()
    and exists (
      select 1
      from public.terms t
      where t.is_current
        and t.opens_at <= now()
        and now() < t.closes_at
    )
$$;

revoke all on function private.is_report_window_open()
  from public, anon, authenticated, service_role;

-- Starts a semester and makes it current, clearing the old current term in
-- the same transaction. The new term must come after the current one.
create function public.create_term(
  academic_year text,
  semester public.semester
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_op uuid := gen_random_uuid();
  v_year text := create_term.academic_year;
  v_sem public.semester := create_term.semester;
  v_current record;
  v_id uuid;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  if not private.is_admin() then
    raise exception using errcode = 'P0001', message = 'reports.not_admin';
  end if;

  if v_year is null
     or v_sem is null
     or v_year !~ '^[0-9]{4}-[0-9]{4}$'
     or substr(v_year, 6, 4)::int <> substr(v_year, 1, 4)::int + 1 then
    raise exception using errcode = 'P0001', message = 'reports.invalid_year';
  end if;

  perform pg_advisory_xact_lock(hashtext('reports.create_term'));

  if exists (
    select 1
    from public.terms t
    where t.academic_year = v_year and t.semester = v_sem
  ) then
    raise exception using errcode = 'P0001', message = 'reports.term_exists';
  end if;

  select t.id, t.academic_year, t.semester into v_current
  from public.terms t
  where t.is_current
  for update;

  if found and (v_year, v_sem) <= (v_current.academic_year, v_current.semester) then
    raise exception using errcode = 'P0001', message = 'reports.term_not_later';
  end if;

  update public.terms t
  set is_current = false,
      updated_at = now(),
      updated_by = v_actor
  where t.is_current;

  insert into public.terms (academic_year, semester, is_current, created_by, updated_by)
  values (v_year, v_sem, true, v_actor, v_actor)
  returning id into v_id;

  perform private.log_activity(v_op, 'term', v_id, v_actor, 'created');

  return v_id;
end;
$$;

grant execute on function public.create_term(text, public.semester) to authenticated;

-- Sets the current term's collection window.
create function public.set_report_window(
  opens_at timestamptz,
  closes_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_op uuid := gen_random_uuid();
  v_opens timestamptz := set_report_window.opens_at;
  v_closes timestamptz := set_report_window.closes_at;
  v_id uuid;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  if not private.is_admin() then
    raise exception using errcode = 'P0001', message = 'reports.not_admin';
  end if;

  if v_opens is null or v_closes is null or v_closes <= v_opens then
    raise exception using errcode = 'P0001', message = 'reports.window_order';
  end if;

  select t.id into v_id
  from public.terms t
  where t.is_current
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'reports.no_current_term';
  end if;

  update public.terms t
  set opens_at = v_opens,
      closes_at = v_closes,
      updated_at = now(),
      updated_by = v_actor
  where t.id = v_id;

  perform private.log_activity(v_op, 'term', v_id, v_actor, 'window_set');
end;
$$;

grant execute on function public.set_report_window(timestamptz, timestamptz)
  to authenticated;
