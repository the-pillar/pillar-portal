-- reports_review: an admin accepts a report or sends it back with a note, and
-- the owner is emailed once (Story 6.5, PRD 3.6, AD-9, AD-19).
--
-- Functions only: uploads are live, so every existing function stays as it
-- is.
--
-- - `private.report_review_allowed` is the one rule: the caller is an active
--   admin, the report isn't theirs, and its status permits the action
--   (`accept`: submitted; `send_back`: submitted or accepted). The commands
--   and `report_review_capabilities` share it.
-- - `accept_report` and `send_back_report` lock the report FOR UPDATE, refuse
--   in a fixed order (auth.not_active, reports.not_admin, reports.not_found,
--   reports.own_report, reports.stale, reports.not_reviewable,
--   reports.invalid_note) and log `accepted` / `sent_back` on `report`.
-- - A send back queues one `report_notice` row in its own transaction;
--   `private.email_send_check_report_notice` drops it at send time unless the
--   report is still in Needs revision with that note.

create function private.report_review_allowed(p_report_id uuid, p_action text)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.accomplishment_reports r
    where r.id = p_report_id
      and private.current_member_id() is not null
      and private.is_admin()
      and r.member_id <> (select auth.uid())
      and case p_action
        when 'accept' then r.status = 'submitted'
        when 'send_back' then r.status in ('submitted', 'accepted')
        else false
      end
  )
$$;

grant execute on function private.report_review_allowed(uuid, text)
  to authenticated;

-- Whether the caller may accept or send back each of these reports. Invoker:
-- RLS shows the caller only the reports they may read.
create function public.report_review_capabilities(ids uuid[])
returns table (report_id uuid, can_accept boolean, can_send_back boolean)
language sql
security invoker
stable
set search_path = ''
as $$
  select
    r.id,
    private.report_review_allowed(r.id, 'accept'),
    private.report_review_allowed(r.id, 'send_back')
  from public.accomplishment_reports r
  where r.id = any (report_review_capabilities.ids)
$$;

grant execute on function public.report_review_capabilities(uuid[])
  to authenticated;

-- The frozen payload: the note's excerpt is at most 600 code points and
-- shrinks until the payload fits the outbox's 4,096-byte cap.
create function private.report_notice_payload(
  p_report_id uuid,
  p_school_year text,
  p_semester text,
  p_by_name text,
  p_note text,
  p_at_text text
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_keep integer := case when char_length(p_note) > 600 then 599
                         else char_length(p_note) end;
  v_cut boolean := char_length(p_note) > 600;
  v_payload jsonb;
begin
  loop
    v_payload := jsonb_build_object(
      'report_id', p_report_id,
      'school_year', p_school_year,
      'semester', p_semester,
      'by_name', p_by_name,
      'note_excerpt',
        case when v_cut then left(p_note, v_keep) || '…' else p_note end,
      'revision_note_at', p_at_text
    );
    exit when octet_length(v_payload::text) <= 4096 or v_keep <= 0;
    -- Control characters escape to six bytes each: cut the excerpt harder.
    v_keep := greatest(v_keep - 100, 0);
    v_cut := true;
  end loop;
  return v_payload;
end;
$$;

-- Send-time check: null sends the row, text is the reason to drop it.
create function private.email_send_check_report_notice(p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.email_outbox%rowtype;
begin
  select o.* into v_row from public.email_outbox o where o.id = p_id;
  if not found then
    return 'report_notice.row_gone';
  end if;

  if not private.is_member_active(v_row.recipient_member_id) then
    return 'report_notice.member_inactive';
  end if;

  if not exists (
    select 1
    from public.accomplishment_reports r
    where r.id = (v_row.payload ->> 'report_id')::uuid
      and r.member_id = v_row.recipient_member_id
      and r.status = 'needs_revision'
      and r.revision_note_at is not null
      and r.revision_note_at =
        (v_row.payload ->> 'revision_note_at')::timestamptz
  ) then
    return 'report_notice.superseded';
  end if;

  return null;
end;
$$;

revoke all on function
  private.report_notice_payload(uuid, text, text, text, text, text),
  private.email_send_check_report_notice(uuid)
from public, anon, authenticated;

create function public.accept_report(
  report_id uuid,
  expected_file_version integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_op uuid := gen_random_uuid();
  v_report public.accomplishment_reports;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  if not private.is_admin() then
    raise exception using errcode = 'P0001', message = 'reports.not_admin';
  end if;

  select r.* into v_report
  from public.accomplishment_reports r
  where r.id = accept_report.report_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'reports.not_found';
  end if;

  if v_report.member_id = v_actor then
    raise exception using errcode = 'P0001', message = 'reports.own_report';
  end if;

  if v_report.file_version is distinct from accept_report.expected_file_version
  then
    raise exception using errcode = 'P0001', message = 'reports.stale';
  end if;

  if not private.report_review_allowed(v_report.id, 'accept') then
    raise exception using errcode = 'P0001', message = 'reports.not_reviewable';
  end if;

  update public.accomplishment_reports r
  set status = 'accepted',
      updated_at = now(),
      updated_by = v_actor
  where r.id = v_report.id;

  perform private.log_activity(v_op, 'report', v_report.id, v_actor, 'accepted');
end;
$$;

create function public.send_back_report(
  report_id uuid,
  note text,
  expected_file_version integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_op uuid := gen_random_uuid();
  v_report public.accomplishment_reports;
  v_note text;
  v_at timestamptz;
  v_at_text text;
  v_by_name text;
  v_year text;
  v_semester text;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  if not private.is_admin() then
    raise exception using errcode = 'P0001', message = 'reports.not_admin';
  end if;

  select r.* into v_report
  from public.accomplishment_reports r
  where r.id = send_back_report.report_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'reports.not_found';
  end if;

  if v_report.member_id = v_actor then
    raise exception using errcode = 'P0001', message = 'reports.own_report';
  end if;

  if v_report.file_version is distinct from
    send_back_report.expected_file_version
  then
    raise exception using errcode = 'P0001', message = 'reports.stale';
  end if;

  if not private.report_review_allowed(v_report.id, 'send_back') then
    raise exception using errcode = 'P0001', message = 'reports.not_reviewable';
  end if;

  v_note := regexp_replace(
    coalesce(send_back_report.note, ''),
    '^[[:space:]]+|[[:space:]]+$', '', 'g'
  );

  if v_note = '' or char_length(v_note) > 5000 then
    raise exception using errcode = 'P0001', message = 'reports.invalid_note';
  end if;

  update public.accomplishment_reports r
  set status = 'needs_revision',
      revision_note = v_note,
      revision_note_by = v_actor,
      revision_note_at = now(),
      updated_at = now(),
      updated_by = v_actor
  where r.id = v_report.id
  returning r.revision_note_at into v_at;

  perform private.log_activity(v_op, 'report', v_report.id, v_actor, 'sent_back');

  v_at_text := to_char(
    v_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
  );
  select m.name into v_by_name from public.members m where m.id = v_actor;
  select t.academic_year, t.semester::text into v_year, v_semester
  from public.terms t
  where t.id = v_report.term_id;

  perform private.enqueue_email(
    'report_notice',
    v_report.member_id,
    'report_notice',
    private.report_notice_payload(
      v_report.id, v_year, v_semester, v_by_name, v_note, v_at_text
    ),
    'report_notice:' || v_report.id || ':' || v_at_text,
    '{}'::jsonb,
    true
  );
end;
$$;

grant execute on function
  public.accept_report(uuid, integer),
  public.send_back_report(uuid, text, integer)
to authenticated;
