-- reports_accomplishment_reports: a member's report for a term and the command
-- that records the file they uploaded (Story 6.2, PRD 3.1, AD-10, AD-19).
--
-- One report per member per term. Clients write nothing: `record_report_file`
-- is the only writer. The row snapshots the member's desk and positions at
-- submit time, so a later promotion doesn't rewrite last term's report.

create type public.report_status as enum (
  'submitted',
  'accepted',
  'needs_revision'
);

create table public.accomplishment_reports (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id),
  term_id uuid not null references public.terms (id),
  status public.report_status not null default 'submitted',
  file_path text not null,
  file_name text not null,
  file_mime text not null,
  file_size bigint not null,
  file_version integer not null default 1,
  file_uploaded_at timestamptz not null default now(),
  desk_id text references public.desks (id),
  position_ids text[] not null default '{}',
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references public.members (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.members (id),
  constraint accomplishment_reports_member_term_key unique (member_id, term_id),
  constraint accomplishment_reports_file_path_key unique (file_path)
);

alter table public.accomplishment_reports enable row level security;

-- AD-19: the owner and admins.
create policy accomplishment_reports_select
  on public.accomplishment_reports
  for select
  to authenticated
  using (
    (member_id = (select auth.uid()) and (select private.is_active_member()))
    or (select private.is_admin())
  );

grant select on public.accomplishment_reports to authenticated;
revoke all on table public.accomplishment_reports from service_role;

-- The caller is an active member, the current term's window is open and they
-- have no report this term. Granted so `can_create_report` (invoker) can call
-- it; `authorize_upload` and `record_report_file` use the same checks.
create function private.reports_can_upload()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select private.is_report_window_open()
    and not exists (
      select 1
      from public.accomplishment_reports r
      join public.terms t on t.id = r.term_id
      where t.is_current
        and r.member_id = (select auth.uid())
    )
$$;

grant execute on function private.reports_can_upload() to authenticated;

create function public.can_create_report()
returns boolean
language sql
security invoker
stable
set search_path = ''
as $$
  select private.reports_can_upload()
$$;

grant execute on function public.can_create_report() to authenticated;

-- Storage SELECT is authorized by `exists` on the owning row, never by parsing
-- the path (AD-10): the owner and admins read a report's file.
create function private.can_read_report_file(name text)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.accomplishment_reports r
    where r.file_path = can_read_report_file.name
      and (
        (r.member_id = (select auth.uid()) and private.is_active_member())
        or private.is_admin()
      )
  )
$$;

grant execute on function private.can_read_report_file(text) to authenticated;

create policy reports_objects_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'reports'
    and (select private.can_read_report_file(name))
  );

-- Records the caller's validated upload as their report for its term.
create function public.record_report_file(upload_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_op uuid := gen_random_uuid();
  v_intent public.upload_intents;
  v_term uuid;
  v_desk text;
  v_positions text[];
  v_id uuid;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  -- Two tabs recording at once queue here; the second sees the first's row.
  perform pg_advisory_xact_lock(hashtext('reports.record:' || v_actor::text));

  -- A failure below rolls this back with everything else.
  v_intent := private.consume_upload(
    record_report_file.upload_id, 'report'
  );

  if exists (
    select 1
    from public.accomplishment_reports r
    where r.member_id = v_actor and r.term_id = v_intent.term_id
  ) then
    raise exception using errcode = 'P0001', message = 'reports.exists';
  end if;

  select t.id into v_term
  from public.terms t
  where t.is_current
    and t.id = v_intent.term_id
    and t.opens_at <= now()
    and now() < t.closes_at;

  if v_term is null then
    raise exception using errcode = 'P0001', message = 'reports.window_closed';
  end if;

  select p.desk_id into v_desk
  from public.member_positions mp
  join public.positions p on p.id = mp.position
  where mp.member_id = v_actor and mp.is_primary;

  select coalesce(array_agg(mp.position order by mp.is_primary desc, p.sort_order), '{}')
  into v_positions
  from public.member_positions mp
  join public.positions p on p.id = mp.position
  where mp.member_id = v_actor;

  insert into public.accomplishment_reports (
    member_id, term_id, file_path, file_name, file_mime, file_size,
    desk_id, position_ids, created_by, updated_by
  )
  values (
    v_actor, v_term, v_intent.file_path, v_intent.file_name,
    v_intent.file_mime, v_intent.file_size, v_desk, v_positions,
    v_actor, v_actor
  )
  returning id into v_id;

  perform private.log_activity(v_op, 'report', v_id, v_actor, 'submitted');

  return v_id;
end;
$$;

grant execute on function public.record_report_file(uuid) to authenticated;
