-- Report replace (Story 6.3): the shared replace rule (authorize_upload,
-- record_report_file, report_capabilities), the versioned swap, the stale and
-- window refusals and the revision note's constraints. Far-future terms;
-- `is_current` is cleared first so it passes on staging data. Everything
-- rolls back.

begin;

set local role postgres;
set local search_path = "$user", public, extensions;

select plan(39);

create function pg_temp.new_member(p_id uuid, p_email text, p_position text)
returns void
language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated',
          'authenticated', p_email, '{}');
  if p_position is not null then
    insert into public.member_positions (member_id, position, is_primary)
    values (p_id, p_position, true);
  end if;
end;
$$;

create function pg_temp.attempt(p_caller uuid, p_call text)
returns text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_caller, 'role', 'authenticated')::text, true);
  begin
    set local role authenticated;
    execute p_call;
    raise exception using errcode = 'P0001', message = 'probe.accepted';
  exception when others then
    return case when sqlerrm = 'probe.accepted' then 'ok'
                else sqlstate || ' ' || sqlerrm end;
  end;
end;
$$;

create function pg_temp.run_as(p_caller uuid, p_call text)
returns text
language plpgsql as $$
declare
  v_out text;
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_caller, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_call into v_out;
  set local role postgres;
  return v_out;
end;
$$;

create function pg_temp.run_service(p_call text)
returns text
language plpgsql as $$
declare
  v_out text;
begin
  set local role service_role;
  execute p_call into v_out;
  set local role postgres;
  return v_out;
exception when others then
  set local role postgres;
  return sqlstate || ' ' || sqlerrm;
end;
$$;

-- A validated intent for a member, as the server would leave it.
create function pg_temp.validated_intent(p_id uuid, p_owner uuid)
returns void
language sql as $$
  insert into public.upload_intents (
    id, purpose, owner_id, term_id, file_name, declared_size, declared_type,
    file_mime, file_size, file_path, status)
  select p_id, 'report', p_owner, t.id, 'report-' || right(p_id::text, 4) || '.pdf',
         3145728, 'application/pdf', 'application/pdf', 3145728,
         t.id::text || '/' || p_owner::text || '/' || p_id::text || '.pdf', 'validated'
  from public.terms t where t.is_current
$$;


-- A report row for a member and term, as 6.2 left it.
create function pg_temp.seed_report(
  p_member uuid, p_term uuid, p_status text, p_tag text
)
returns uuid
language sql as $$
  insert into public.accomplishment_reports (
    member_id, term_id, status, file_path, file_name, file_mime, file_size,
    desk_id, position_ids, created_by, updated_by)
  values (p_member, p_term, p_status::public.report_status,
          p_term::text || '/' || p_member::text || '/seed-' || p_tag || '.pdf',
          'seed-' || p_tag || '.pdf', 'application/pdf', 1000,
          'layout', array['staff_layout_artist'], p_member, p_member)
  returning id
$$;

-- A validated intent for a member in an explicit term.
create function pg_temp.intent_for(p_id uuid, p_owner uuid, p_term uuid)
returns void
language sql as $$
  insert into public.upload_intents (
    id, purpose, owner_id, term_id, file_name, declared_size, declared_type,
    file_mime, file_size, file_path, status)
  values (p_id, 'report', p_owner, p_term, 'new-' || right(p_id::text, 4) || '.pdf',
          2000, 'application/pdf', 'application/pdf', 2000,
          p_term::text || '/' || p_owner::text || '/' || p_id::text || '.pdf', 'validated')
$$;

-- Callers: ..04 staff (submitted), ..05 admin (needs revision, earlier term),
-- ..06 other staff (needs revision), ..07 Managing Editor (accepted),
-- ..08 staff with no report.
select pg_temp.new_member('00000000-0000-4000-e300-000000000004', 'rr-staff@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e300-000000000005', 'rr-admin@example.com', 'sports_editor');
select pg_temp.new_member('00000000-0000-4000-e300-000000000006', 'rr-other@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e300-000000000007', 'rr-eic@example.com', 'managing_editor');
select pg_temp.new_member('00000000-0000-4000-e300-000000000008', 'rr-none@example.com', 'staff_layout_artist');

update public.terms set is_current = false where is_current;
-- Staging may hold live intents; the assertions below count them.
delete from public.upload_intents;
insert into public.terms (id, academic_year, semester, is_current, opens_at, closes_at) values
  ('00000000-0000-4000-e300-0000000000f1', '2092-2093', '1st_sem', false, now() - interval '90 days', now() - interval '60 days'),
  ('00000000-0000-4000-e300-0000000000f2', '2092-2093', '2nd_sem', true, now() - interval '1 day', now() + interval '1 day');

create temp table rep (name text, id uuid);
grant all on rep to public;
insert into rep values
  ('staff', pg_temp.seed_report('00000000-0000-4000-e300-000000000004', '00000000-0000-4000-e300-0000000000f2', 'submitted', 'a')),
  ('admin_old', pg_temp.seed_report('00000000-0000-4000-e300-000000000005', '00000000-0000-4000-e300-0000000000f1', 'needs_revision', 'b')),
  ('other', pg_temp.seed_report('00000000-0000-4000-e300-000000000006', '00000000-0000-4000-e300-0000000000f2', 'needs_revision', 'c')),
  ('eic', pg_temp.seed_report('00000000-0000-4000-e300-000000000007', '00000000-0000-4000-e300-0000000000f2', 'accepted', 'd'));

-- The revision note columns: all three together or none.
select ok(
  pg_temp.attempt('00000000-0000-4000-e300-000000000004', $$ select 1 $$) = 'ok', 'fixtures load');
select throws_ok(
  $$ update public.accomplishment_reports set revision_note = 'x' where id = (select id from rep where name = 'other') $$,
  '23514', null, 'a note without its author and time is refused');
select throws_ok(
  $$ update public.accomplishment_reports
     set revision_note = ' padded ', revision_note_by = '00000000-0000-4000-e300-000000000005', revision_note_at = now()
     where id = (select id from rep where name = 'other') $$,
  '23514', null, 'an untrimmed note is refused');
update public.accomplishment_reports
set revision_note = 'Add your signature.', revision_note_by = '00000000-0000-4000-e300-000000000005', revision_note_at = now()
where id in (select id from rep where name in ('other', 'admin_old'));

-- report_capabilities, window open.
select is(
  pg_temp.run_as('00000000-0000-4000-e300-000000000004',
    $$ select string_agg(can_replace::text, ',') from public.report_capabilities((select array_agg(id) from rep)) $$),
  'true', 'staff sees only their own report, replaceable (submitted, open)');
select is(
  pg_temp.run_as('00000000-0000-4000-e300-000000000006',
    $$ select string_agg(can_replace::text, ',') from public.report_capabilities((select array_agg(id) from rep)) $$),
  'true', 'needs revision, open: replaceable');
select is(
  pg_temp.run_as('00000000-0000-4000-e300-000000000007',
    $$ select string_agg(can_replace::text, ',') from public.report_capabilities((select array_agg(id) from rep where name = 'eic')) $$),
  'true', 'accepted, open: replaceable');
select is(
  pg_temp.run_as('00000000-0000-4000-e300-000000000005',
    $$ select string_agg(r.name || '=' || c.can_replace::text, ',' order by r.name)
       from public.report_capabilities((select array_agg(id) from rep)) c join rep r on r.id = c.report_id $$),
  'admin_old=true,eic=false,other=false,staff=false',
  'an admin reads every report but may replace only their own earlier one');

-- Another member's target is refused at authorize.
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000006',
    format($f$ select public.authorize_upload('report', 1000, 'application/pdf', 'x.pdf', %L) $f$,
      (select id from rep where name = 'staff'))),
  'P0001 reports.window_closed', 'another member''s target_id gets no intent');
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000008',
    format($f$ select public.authorize_upload('report', 1000, 'application/pdf', 'x.pdf', %L) $f$,
      (select id from rep where name = 'staff'))),
  'P0001 reports.window_closed', 'a member with no report cannot target another''s');
select is((select count(*) from public.upload_intents), 0::bigint, 'and no intent was written');

-- Create with a report already there stays reports.exists.
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000004',
    $$ select public.authorize_upload('report', 1000, 'application/pdf', 'x.pdf') $$),
  'P0001 reports.exists', 'a create upload with a report is still refused');
select pg_temp.validated_intent('00000000-0000-4000-e300-0000000000a1', '00000000-0000-4000-e300-000000000004');
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000004',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a1') $$),
  'P0001 reports.exists', 'record with no version over an existing report is refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000004',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a1', null) $$),
  'P0001 reports.exists', 'null version is the create path');
delete from public.upload_intents;

-- Replace submitted (through the whole flow): v2, refreshed snapshot.
insert into public.member_positions (member_id, position, is_primary)
values ('00000000-0000-4000-e300-000000000004', 'staff_writer', false);
select pg_temp.run_as('00000000-0000-4000-e300-000000000004',
  format($f$ select public.authorize_upload('report', 2000, 'application/pdf', 'v2.pdf', %L)::text $f$,
    (select id from rep where name = 'staff')));
select is(
  (select term_id::text from public.upload_intents),
  '00000000-0000-4000-e300-0000000000f2', 'the intent carries the report''s term');
select ok(
  pg_temp.run_service(format($f$ select public.mark_upload_validated(%L, 'application/pdf', 2000) $f$,
    (select id from public.upload_intents))) like '00000000-0000-4000-e300-0000000000f2/%.pdf',
  'the server validates it under the report''s term');
select is(
  pg_temp.run_as('00000000-0000-4000-e300-000000000004',
    format($f$ select public.record_report_file(%L, 1)::text $f$, (select id from public.upload_intents))),
  (select id::text from rep where name = 'staff'), 'the replace returns the report id');
select results_eq(
  $$ select file_version, status::text, file_name, file_size, position_ids, revision_note
     from public.accomplishment_reports where id = (select id from rep where name = 'staff') $$,
  $$ values (2, 'submitted', 'v2.pdf', 2000::bigint, array['staff_layout_artist', 'staff_writer'], null::text) $$,
  'v2, still submitted, new file, snapshot refreshed');
select is(
  (select file_path from public.accomplishment_reports where id = (select id from rep where name = 'staff')),
  (select file_path from public.upload_intents), 'the report holds the new path');
select is(
  (select count(*) from public.activity
   where entity_type = 'report' and action = 'replaced'
     and entity_id = (select id from rep where name = 'staff')),
  1::bigint, 'one replaced activity row');

-- Stale: an intent for the version the member saw before the swap.
select pg_temp.intent_for('00000000-0000-4000-e300-0000000000a2', '00000000-0000-4000-e300-000000000004', '00000000-0000-4000-e300-0000000000f2');
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000004',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a2', 1) $$),
  'P0001 reports.stale', 'a replace of a version since replaced is stale');
select results_eq(
  $$ select status::text from public.upload_intents where id = '00000000-0000-4000-e300-0000000000a2' $$,
  $$ values ('validated') $$, 'and the intent was not consumed');
select is(
  (select file_version from public.accomplishment_reports where id = (select id from rep where name = 'staff')),
  2, 'and the version did not move');

-- Needs revision: replaced, note cleared.
select pg_temp.intent_for('00000000-0000-4000-e300-0000000000a3', '00000000-0000-4000-e300-000000000006', '00000000-0000-4000-e300-0000000000f2');
select isnt(
  pg_temp.run_as('00000000-0000-4000-e300-000000000006',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a3', 1)::text $$),
  null, 'needs revision is replaced');
select results_eq(
  $$ select status::text, file_version, revision_note, revision_note_by, revision_note_at
     from public.accomplishment_reports where id = (select id from rep where name = 'other') $$,
  $$ values ('submitted', 2, null::text, null::uuid, null::timestamptz) $$,
  'now submitted, v2, the note cleared');

-- Accepted goes back to submitted.
select pg_temp.intent_for('00000000-0000-4000-e300-0000000000a4', '00000000-0000-4000-e300-000000000007', '00000000-0000-4000-e300-0000000000f2');
select isnt(
  pg_temp.run_as('00000000-0000-4000-e300-000000000007',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a4', 1)::text $$),
  null, 'accepted is replaced');
select is(
  (select status::text from public.accomplishment_reports where id = (select id from rep where name = 'eic')),
  'submitted', 'and goes back to submitted');

-- Earlier term, needs revision, current window open: allowed; path under the
-- report's term.
select pg_temp.run_as('00000000-0000-4000-e300-000000000005',
  format($f$ select public.authorize_upload('report', 2000, 'application/pdf', 'old.pdf', %L)::text $f$,
    (select id from rep where name = 'admin_old')));
select is(
  (select term_id::text from public.upload_intents where owner_id = '00000000-0000-4000-e300-000000000005'),
  '00000000-0000-4000-e300-0000000000f1', 'an earlier term''s intent carries that term');
select ok(
  pg_temp.run_service(format($f$ select public.mark_upload_validated(%L, 'application/pdf', 2000) $f$,
    (select id from public.upload_intents where owner_id = '00000000-0000-4000-e300-000000000005'))) like '00000000-0000-4000-e300-0000000000f1/%.pdf',
  'its object path is under the earlier term');
select isnt(
  pg_temp.run_as('00000000-0000-4000-e300-000000000005',
    format($f$ select public.record_report_file(%L, 1)::text $f$,
      (select id from public.upload_intents where owner_id = '00000000-0000-4000-e300-000000000005'))),
  null, 'an earlier term''s needs-revision report is replaced');
select is(
  (select status::text from public.accomplishment_reports where id = (select id from rep where name = 'admin_old')),
  'submitted', 'and is submitted');

-- Window closed: submitted/accepted refused, needs revision allowed.
update public.accomplishment_reports set status = 'needs_revision'
where id = (select id from rep where name = 'other');
update public.accomplishment_reports set status = 'accepted'
where id = (select id from rep where name = 'eic');
select pg_temp.intent_for('00000000-0000-4000-e300-0000000000a5', '00000000-0000-4000-e300-000000000004', '00000000-0000-4000-e300-0000000000f2');
select pg_temp.intent_for('00000000-0000-4000-e300-0000000000a6', '00000000-0000-4000-e300-000000000007', '00000000-0000-4000-e300-0000000000f2');
select pg_temp.intent_for('00000000-0000-4000-e300-0000000000a7', '00000000-0000-4000-e300-000000000006', '00000000-0000-4000-e300-0000000000f2');
update public.terms set closes_at = now() - interval '1 second' where is_current;

select is(
  pg_temp.run_as('00000000-0000-4000-e300-000000000004',
    $$ select string_agg(can_replace::text, ',') from public.report_capabilities((select array_agg(id) from rep)) $$),
  'false', 'window closed: a submitted report is not replaceable');
select is(
  pg_temp.run_as('00000000-0000-4000-e300-000000000007',
    $$ select string_agg(can_replace::text, ',') from public.report_capabilities((select array_agg(id) from rep where name = 'eic')) $$),
  'false', 'window closed: an accepted report is not replaceable');
select is(
  pg_temp.run_as('00000000-0000-4000-e300-000000000006',
    $$ select string_agg(can_replace::text, ',') from public.report_capabilities((select array_agg(id) from rep)) $$),
  'true', 'window closed: a needs-revision report is replaceable');
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000004',
    format($f$ select public.authorize_upload('report', 1000, 'application/pdf', 'x.pdf', %L) $f$,
      (select id from rep where name = 'staff'))),
  'P0001 reports.window_closed', 'window closed: no intent for a submitted report');
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000004',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a5', 2) $$),
  'P0001 reports.window_closed', 'a forged submitted replace is refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000007',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a6', 2) $$),
  'P0001 reports.window_closed', 'a forged accepted replace is refused');
select isnt(
  pg_temp.run_as('00000000-0000-4000-e300-000000000006',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a7', 2)::text $$),
  null, 'needs revision is replaced with the window closed');
select is(
  (select status::text from public.upload_intents where id = '00000000-0000-4000-e300-0000000000a5'),
  'validated', 'a refused replace leaves its intent unconsumed');

-- A replace with no report in the intent's term.
select pg_temp.intent_for('00000000-0000-4000-e300-0000000000a8', '00000000-0000-4000-e300-000000000008', '00000000-0000-4000-e300-0000000000f2');
select is(
  pg_temp.attempt('00000000-0000-4000-e300-000000000008',
    $$ select public.record_report_file('00000000-0000-4000-e300-0000000000a8', 1) $$),
  'P0001 reports.window_closed', 'a replace with no report of one''s own is refused');

select * from finish();
rollback;
