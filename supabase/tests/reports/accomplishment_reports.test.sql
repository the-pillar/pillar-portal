-- Accomplishment reports (Story 6.2): record_report_file, can_create_report,
-- the unique report per member and term, the desk and positions snapshot, the
-- RLS reads and the storage SELECT policy. Far-future terms; `is_current` is
-- cleared first so it passes on staging data. Everything rolls back.

begin;

set local role postgres;
set local search_path = "$user", public, extensions;

select plan(38);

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

-- Callers: ..01 pending, ..04 staff, ..05 admin, ..06 other staff,
-- ..07 Managing Editor.
select pg_temp.new_member('00000000-0000-4000-e200-000000000001', 'ar-pending@example.com', null);
select pg_temp.new_member('00000000-0000-4000-e200-000000000004', 'ar-staff@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e200-000000000005', 'ar-admin@example.com', 'sports_editor');
select pg_temp.new_member('00000000-0000-4000-e200-000000000006', 'ar-other@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e200-000000000007', 'ar-eic@example.com', 'managing_editor');

update public.terms set is_current = false where is_current;
-- Staging may hold live intents and reports; the assertions below count them.
delete from public.upload_intents;
delete from public.report_exports;
delete from public.accomplishment_reports;

-- Pins.
select ok(
  (select relrowsecurity from pg_class where oid = 'public.accomplishment_reports'::regclass),
  'accomplishment_reports has RLS on');
select ok(
  not has_table_privilege('service_role', 'public.accomplishment_reports', 'select'),
  'service_role has no grant on accomplishment_reports');
select ok(
  not has_table_privilege('authenticated', 'public.accomplishment_reports', 'insert')
  and not has_table_privilege('authenticated', 'public.accomplishment_reports', 'update')
  and not has_table_privilege('authenticated', 'public.accomplishment_reports', 'delete'),
  'clients write no report');

-- can_create_report: no term, closed window, open window.
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000004', $$ select public.can_create_report()::text $$),
  'false', 'no term: cannot create');

insert into public.terms (academic_year, semester, is_current, opens_at, closes_at)
values ('2090-2091', '1st_sem', true, now() - interval '2 days', now() - interval '1 day');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000004', $$ select public.can_create_report()::text $$),
  'false', 'closed window: cannot create');

update public.terms set opens_at = now() - interval '1 day', closes_at = now() + interval '1 day'
where is_current;
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000004', $$ select public.can_create_report()::text $$),
  'true', 'open window: an active member can create');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000001', $$ select public.can_create_report()::text $$),
  'false', 'a pending caller cannot create');

-- Refusals.
select is(
  pg_temp.attempt('00000000-0000-4000-e200-000000000001',
    $$ select public.record_report_file(gen_random_uuid()) $$),
  'P0001 auth.not_active', 'a pending caller is refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e200-000000000004',
    $$ select public.record_report_file(gen_random_uuid()) $$),
  'P0001 files.not_found', 'an unknown upload is refused');

-- An authorized (unchecked) intent can't be recorded.
select pg_temp.run_as('00000000-0000-4000-e200-000000000004',
  $$ select public.authorize_upload('report', 1000, 'application/pdf', 'u.pdf')::text $$);
select is(
  pg_temp.attempt('00000000-0000-4000-e200-000000000004',
    format($f$ select public.record_report_file(%L) $f$, (select id from public.upload_intents))),
  'P0001 files.not_found', 'an unvalidated upload is refused');
delete from public.upload_intents;

-- Someone else's validated upload can't be recorded.
select pg_temp.validated_intent('00000000-0000-4000-e200-0000000000a1', '00000000-0000-4000-e200-000000000006');
select is(
  pg_temp.attempt('00000000-0000-4000-e200-000000000004',
    $$ select public.record_report_file('00000000-0000-4000-e200-0000000000a1') $$),
  'P0001 files.not_found', 'another member''s upload is refused');

-- Window closed between authorize and record: nothing is recorded.
select pg_temp.validated_intent('00000000-0000-4000-e200-0000000000a2', '00000000-0000-4000-e200-000000000004');
update public.terms set closes_at = now() - interval '1 second' where is_current;
select is(
  pg_temp.attempt('00000000-0000-4000-e200-000000000004',
    $$ select public.record_report_file('00000000-0000-4000-e200-0000000000a2') $$),
  'P0001 reports.window_closed', 'the window closed mid-upload: refused');
update public.terms set closes_at = now() + interval '1 day' where is_current;
select is(
  (select status::text from public.upload_intents where id = '00000000-0000-4000-e200-0000000000a2'),
  'validated', 'and the intent was not consumed');
select is((select count(*) from public.accomplishment_reports), 0::bigint, 'and no report exists');

-- Happy path, through the whole database flow.
delete from public.upload_intents;
select pg_temp.run_as('00000000-0000-4000-e200-000000000004',
  $$ select public.authorize_upload('report', 3145728, 'application/pdf', 'my report.pdf')::text $$);
select ok(
  pg_temp.run_service(format($f$ select public.mark_upload_validated(%L, 'application/pdf', 3145728) $f$,
    (select id from public.upload_intents))) like '%.pdf',
  'the server validates the upload');
create temp table rep (id text);
grant all on rep to public;
select ok(
  pg_temp.run_as('00000000-0000-4000-e200-000000000004',
    format($f$ select public.record_report_file(%L)::text $f$, (select id from public.upload_intents)))
    is not null,
  'staff records the report');
insert into rep select id::text from public.accomplishment_reports;
select results_eq(
  $$ select member_id, status::text, file_name, file_mime, file_size, desk_id, position_ids
     from public.accomplishment_reports $$,
  $$ values ('00000000-0000-4000-e200-000000000004'::uuid, 'submitted', 'my report.pdf',
             'application/pdf', 3145728::bigint, 'layout', array['staff_layout_artist']) $$,
  'the report snapshots the file, the desk and the positions');
select is(
  (select count(*) from public.accomplishment_reports
   where created_by = member_id and updated_by = member_id
     and member_id = '00000000-0000-4000-e200-000000000004'),
  1::bigint, 'created_by and updated_by are the actor');
select is(
  (select file_path from public.accomplishment_reports),
  (select file_path from public.upload_intents),
  'the report holds the path the server derived');
select is(
  (select status::text from public.upload_intents), 'recorded', 'the intent is recorded');
select is(
  (select count(*) from public.activity
   where entity_type = 'report' and action = 'submitted'
     and actor_id = '00000000-0000-4000-e200-000000000004'
     and entity_id = (select id::uuid from rep)),
  1::bigint, 'one submitted activity row');

-- Already submitted.
select pg_temp.validated_intent('00000000-0000-4000-e200-0000000000a3', '00000000-0000-4000-e200-000000000004');
select is(
  pg_temp.attempt('00000000-0000-4000-e200-000000000004',
    $$ select public.record_report_file('00000000-0000-4000-e200-0000000000a3') $$),
  'P0001 reports.exists', 'a second report this term is refused');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000004', $$ select public.can_create_report()::text $$),
  'false', 'and the member can no longer create one');
select is(
  pg_temp.attempt('00000000-0000-4000-e200-000000000004',
    $$ select public.authorize_upload('report', 1000, 'application/pdf', 'again.pdf') $$),
  'P0001 reports.exists', 'and cannot start another upload');
select ok(
  pg_temp.attempt('00000000-0000-4000-e200-000000000004',
    $$ delete from public.accomplishment_reports $$) like '42501%',
  'a member cannot delete a report');

-- A top editor's snapshot has no desk.
select pg_temp.validated_intent('00000000-0000-4000-e200-0000000000b1', '00000000-0000-4000-e200-000000000007');
select isnt(
  pg_temp.run_as('00000000-0000-4000-e200-000000000007',
    $$ select public.record_report_file('00000000-0000-4000-e200-0000000000b1')::text $$),
  null, 'the Managing Editor records a report');
select results_eq(
  $$ select desk_id, position_ids from public.accomplishment_reports
     where member_id = '00000000-0000-4000-e200-000000000007' $$,
  $$ values (null::text, array['managing_editor']) $$,
  'a top editor has no desk in the snapshot');

-- A member with two positions: primary first.
insert into public.member_positions (member_id, position, is_primary)
values ('00000000-0000-4000-e200-000000000006', 'staff_writer', false);
select pg_temp.validated_intent('00000000-0000-4000-e200-0000000000c1', '00000000-0000-4000-e200-000000000006');
select isnt(
  pg_temp.run_as('00000000-0000-4000-e200-000000000006',
    $$ select public.record_report_file('00000000-0000-4000-e200-0000000000c1')::text $$),
  null, 'a member with two positions records');
select results_eq(
  $$ select desk_id, position_ids from public.accomplishment_reports
     where member_id = '00000000-0000-4000-e200-000000000006' $$,
  $$ values ('layout'::text, array['staff_layout_artist', 'staff_writer']) $$,
  'the primary position sets the desk and comes first');

-- RLS reads: owner, admin; not other staff, not pending.
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000004',
    $$ select count(*)::text from public.accomplishment_reports $$),
  '1', 'the owner reads only their own report');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000005',
    $$ select count(*)::text from public.accomplishment_reports $$),
  '3', 'an admin reads every report');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000001',
    $$ select count(*)::text from public.accomplishment_reports $$),
  '0', 'a pending caller reads none');
delete from public.accomplishment_reports where member_id = '00000000-0000-4000-e200-000000000006';
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000006',
    $$ select count(*)::text from public.accomplishment_reports $$),
  '0', 'other staff do not read someone else''s report');

-- Storage SELECT: through the report row, never the path.
insert into storage.objects (bucket_id, name, metadata)
select 'reports', file_path, '{"size": 3145728}'::jsonb from public.accomplishment_reports
where member_id = '00000000-0000-4000-e200-000000000004';
insert into storage.objects (bucket_id, name, metadata)
values ('reports', 'staging/e200-fixture', '{"size": 10}'),
       ('reports', (select id::text from public.terms where is_current) || '/00000000-0000-4000-e200-000000000004/unrecorded.pdf', '{"size": 10}');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000004',
    $$ select count(*)::text from storage.objects where bucket_id = 'reports' and name like '%e200%' $$),
  '1', 'the owner reads their recorded file, not staging nor an unrecorded path');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000005',
    $$ select count(*)::text from storage.objects where bucket_id = 'reports' and name like '%e200%' $$),
  '1', 'an admin reads the recorded file');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000006',
    $$ select count(*)::text from storage.objects where bucket_id = 'reports' and name like '%e200%' $$),
  '0', 'other staff read no report file');
select is(
  pg_temp.run_as('00000000-0000-4000-e200-000000000001',
    $$ select count(*)::text from storage.objects where bucket_id = 'reports' and name like '%e200%' $$),
  '0', 'a pending caller reads no report file');
select ok(
  pg_temp.attempt('00000000-0000-4000-e200-000000000004',
    $$ insert into storage.objects (bucket_id, name) values ('reports', 'staging/mine') $$) like '42501%',
  'a member cannot write storage.objects');

select * from finish();
rollback;
