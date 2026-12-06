-- reports_report_replace: a member replaces their report's file, and a report
-- carries the revision note a reviewer sends back with (Story 6.3, PRD 3.2,
-- AD-10, AD-19, AD-20).
--
-- One rule decides who may upload and for which term, shared by
-- `authorize_upload`, `record_report_file` and `report_capabilities`
-- (`private.reports_upload_term`): the caller's own report may be replaced
-- while it needs revision (any time, any term) or, if it is submitted or
-- accepted, only in the current term while its window is open.

-- The revision note, mirrored from tasks (all three set or all three null,
-- trimmed, 1-5,000 characters). Nothing writes it until 6.5's send-back.
alter table public.accomplishment_reports
  add column revision_note text,
  add column revision_note_by uuid references public.members (id),
  add column revision_note_at timestamptz,
  add constraint accomplishment_reports_revision_note_format check (
    revision_note is null
    or (
      char_length(revision_note) between 1 and 5000
      and revision_note = regexp_replace(
        revision_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'
      )
    )
  ),
  add constraint accomplishment_reports_revision_note_complete check (
    num_nonnulls(revision_note, revision_note_by, revision_note_at) in (0, 3)
  );

-- The term an upload by the caller would belong to, or null when they may not
-- upload. Null id: the current term, if its window is open and the caller has
-- no report in it. An id: that report's term, if it is the caller's own and
-- the replace rule holds. Null for a caller who isn't an active member.
create function private.reports_upload_term(p_report_id uuid default null)
returns uuid
language sql
security definer
stable
set search_path = ''
as $$
  select case
    when p_report_id is null then (
      select t.id
      from public.terms t
      where t.is_current
        and private.is_report_window_open()
        and not exists (
          select 1
          from public.accomplishment_reports r
          where r.term_id = t.id
            and r.member_id = (select auth.uid())
        )
    )
    else (
      select r.term_id
      from public.accomplishment_reports r
      join public.terms t on t.id = r.term_id
      where r.id = p_report_id
        and r.member_id = (select auth.uid())
        and private.is_active_member()
        and (
          r.status = 'needs_revision'
          or (t.is_current and private.is_report_window_open())
        )
    )
  end
$$;

revoke all on function private.reports_upload_term(uuid)
  from public, anon, authenticated, service_role;

drop function private.reports_can_upload();

create function private.reports_can_upload(p_report_id uuid default null)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select private.reports_upload_term(p_report_id) is not null
$$;

grant execute on function private.reports_can_upload(uuid) to authenticated;

create or replace function public.can_create_report()
returns boolean
language sql
security invoker
stable
set search_path = ''
as $$
  select private.reports_can_upload(null)
$$;

-- Whether the caller may replace each of these reports' files. Invoker: RLS
-- shows the caller only the reports they may read, and the helper answers
-- false for any that isn't their own (an admin reading someone else's).
create function public.report_capabilities(ids uuid[])
returns table (report_id uuid, can_replace boolean)
language sql
security invoker
stable
set search_path = ''
as $$
  select r.id, private.reports_can_upload(r.id)
  from public.accomplishment_reports r
  where r.id = any (report_capabilities.ids)
$$;

grant execute on function public.report_capabilities(uuid[]) to authenticated;

-- authorize_upload gains `target_id`: the report a replace is for.
drop function public.authorize_upload(public.upload_purpose, bigint, text, text);

create function public.authorize_upload(
  purpose public.upload_purpose,
  declared_size bigint,
  declared_type text,
  file_name text,
  target_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_purpose public.upload_purpose := authorize_upload.purpose;
  v_size bigint := authorize_upload.declared_size;
  v_type text := authorize_upload.declared_type;
  v_name text := authorize_upload.file_name;
  v_target uuid := authorize_upload.target_id;
  v_term uuid;
  v_id uuid;
  c_budget constant bigint := 400 * 1024 * 1024;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  if v_purpose is null or v_name is null
     or char_length(v_name) not between 1 and 255 then
    raise exception using errcode = 'P0001', message = 'files.wrong_type';
  end if;

  if v_type is null or v_type not in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) then
    raise exception using errcode = 'P0001', message = 'files.wrong_type';
  end if;

  if v_size is null or v_size < 1 or v_size > 10485760 then
    raise exception using errcode = 'P0001', message = 'files.too_big';
  end if;

  perform pg_advisory_xact_lock(hashtext('files.budget'));

  -- The owning slice decides who may upload and when.
  if v_purpose = 'report' then
    v_term := private.reports_upload_term(v_target);
    if v_term is null then
      raise exception using
        errcode = 'P0001',
        message = case
          when v_target is null and private.is_report_window_open()
            then 'reports.exists'
          else 'reports.window_closed'
        end;
    end if;
  end if;

  -- One live reservation per member and purpose: a retry replaces the last
  -- attempt's instead of adding to it.
  update public.upload_intents i
  set expires_at = now()
  where i.owner_id = v_actor
    and i.purpose = v_purpose
    and i.status = 'authorized'
    and i.expires_at > now();

  if private.files_bytes_used() + v_size > c_budget then
    raise exception using errcode = 'P0001', message = 'files.budget_full';
  end if;

  insert into public.upload_intents (
    purpose, owner_id, term_id, file_name, declared_size, declared_type
  )
  values (v_purpose, v_actor, v_term, v_name, v_size, v_type)
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function
  public.authorize_upload(public.upload_purpose, bigint, text, text, uuid)
  to authenticated;

-- record_report_file: null `expected_file_version` creates the report (6.2's
-- behavior); a version replaces the caller's report for the intent's term if
-- that file version is still the one they saw.
drop function public.record_report_file(uuid);

create function public.record_report_file(
  upload_id uuid,
  expected_file_version integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_op uuid := gen_random_uuid();
  v_intent public.upload_intents;
  v_report public.accomplishment_reports;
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

  select p.desk_id into v_desk
  from public.member_positions mp
  join public.positions p on p.id = mp.position
  where mp.member_id = v_actor and mp.is_primary;

  select coalesce(array_agg(mp.position order by mp.is_primary desc, p.sort_order), '{}')
  into v_positions
  from public.member_positions mp
  join public.positions p on p.id = mp.position
  where mp.member_id = v_actor;

  if record_report_file.expected_file_version is not null then
    select r.* into v_report
    from public.accomplishment_reports r
    where r.member_id = v_actor and r.term_id = v_intent.term_id
    for update;

    if not found then
      raise exception using errcode = 'P0001', message = 'reports.window_closed';
    end if;

    if v_report.file_version <> record_report_file.expected_file_version then
      raise exception using errcode = 'P0001', message = 'reports.stale';
    end if;

    if private.reports_upload_term(v_report.id) is null then
      raise exception using errcode = 'P0001', message = 'reports.window_closed';
    end if;

    update public.accomplishment_reports r
    set file_path = v_intent.file_path,
        file_name = v_intent.file_name,
        file_mime = v_intent.file_mime,
        file_size = v_intent.file_size,
        file_version = r.file_version + 1,
        file_uploaded_at = now(),
        desk_id = v_desk,
        position_ids = v_positions,
        status = 'submitted',
        revision_note = null,
        revision_note_by = null,
        revision_note_at = null,
        updated_at = now(),
        updated_by = v_actor
    where r.id = v_report.id;

    perform private.log_activity(v_op, 'report', v_report.id, v_actor, 'replaced');

    return v_report.id;
  end if;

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

grant execute on function public.record_report_file(uuid, integer)
  to authenticated;
