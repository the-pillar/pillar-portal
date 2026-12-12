-- Admin report table (Story 6.4): report_storage_status, count_reports_to_review
-- and files_storage_used by caller. Far-future term; real rows are cleared
-- inside the transaction so it passes on staging data. Everything rolls back.

begin;

set local role postgres;
set local search_path = "$user", public, extensions;

select plan(18);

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

create function pg_temp.seed_report(
  p_member uuid, p_term uuid, p_status text, p_tag text, p_size bigint
)
returns uuid
language sql as $$
  insert into public.accomplishment_reports (
    member_id, term_id, status, file_path, file_name, file_mime, file_size,
    desk_id, position_ids, created_by, updated_by)
  values (p_member, p_term, p_status::public.report_status,
          p_term::text || '/' || p_member::text || '/seed-' || p_tag || '.pdf',
          'seed-' || p_tag || '.pdf', 'application/pdf', p_size,
          'layout', array['staff_layout_artist'], p_member, p_member)
  returning id
$$;

-- ..01 Managing Editor (top editor), ..02 Sports Editor (admin, not top),
-- ..03 staff, ..04 a second Managing Editor, ..05 pending.
select pg_temp.new_member('00000000-0000-4000-e400-000000000001', 'at-top@example.com', 'managing_editor');
select pg_temp.new_member('00000000-0000-4000-e400-000000000002', 'at-admin@example.com', 'sports_editor');
select pg_temp.new_member('00000000-0000-4000-e400-000000000003', 'at-staff@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e400-000000000004', 'at-top2@example.com', 'managing_editor');
select pg_temp.new_member('00000000-0000-4000-e400-000000000005', 'at-pending@example.com', null);
-- ..06 and ..07 are staff with no report, who may start an upload.
select pg_temp.new_member('00000000-0000-4000-e400-000000000006', 'at-up1@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e400-000000000007', 'at-up2@example.com', 'staff_layout_artist');

update public.terms set is_current = false where is_current;
delete from public.upload_intents;
delete from public.report_exports;
delete from public.accomplishment_reports;
insert into public.terms (id, academic_year, semester, is_current, opens_at, closes_at) values
  ('00000000-0000-4000-e400-0000000000f1', '2094-2095', '1st_sem', true, now() - interval '1 day', now() + interval '1 day');

-- Submitted: staff and the second top editor and the first top editor (own).
-- Accepted: the Sports Editor's, not counted.
select pg_temp.seed_report('00000000-0000-4000-e400-000000000003', '00000000-0000-4000-e400-0000000000f1', 'submitted', 'a', 1000);
select pg_temp.seed_report('00000000-0000-4000-e400-000000000004', '00000000-0000-4000-e400-0000000000f1', 'submitted', 'b', 3000);
select pg_temp.seed_report('00000000-0000-4000-e400-000000000001', '00000000-0000-4000-e400-0000000000f1', 'submitted', 'c', 2000);
select pg_temp.seed_report('00000000-0000-4000-e400-000000000002', '00000000-0000-4000-e400-0000000000f1', 'accepted', 'd', 2000);

-- count_reports_to_review
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000001', $$ select public.count_reports_to_review()::text $$),
  '2', 'a top editor counts submitted reports that are not their own');
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000004', $$ select public.count_reports_to_review()::text $$),
  '2', 'the other top editor counts theirs excluded');
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000002', $$ select public.count_reports_to_review()::text $$),
  '0', 'an admin who is not a top editor gets 0');
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000003', $$ select public.count_reports_to_review()::text $$),
  '0', 'staff get 0');
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000005', $$ select public.count_reports_to_review()::text $$),
  '0', 'a pending member gets 0');

-- report_storage_status
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000002',
    $$ select stored_reports::text || ',' || average_bytes::text from public.report_storage_status() $$),
  '4,2000', 'an admin reads the stored count and average size');
-- Fill storage to 1000 bytes under the budget, whatever the database holds.
insert into storage.objects (bucket_id, name, metadata)
select 'reports', 'zz-fixture/admin-table.pdf',
       jsonb_build_object('size',
         400 * 1024 * 1024 - private.files_bytes_used() - 1000);
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000002',
    $$ select limit_bytes::text from public.report_storage_status() $$),
  (400 * 1024 * 1024)::text, 'the limit is 400 MB');
select ok(
  pg_temp.run_as('00000000-0000-4000-e400-000000000006',
    $$ select public.authorize_upload('report', 1000, 'application/pdf', 'a.pdf')::text $$) is not null,
  'an upload bringing the total to exactly limit_bytes is accepted');
select is(
  pg_temp.attempt('00000000-0000-4000-e400-000000000007',
    $$ select public.authorize_upload('report', 1, 'application/pdf', 'b.pdf') $$),
  'P0001 files.budget_full', 'one byte past limit_bytes is refused');
-- The accepted upload left a live reservation: it is counted.
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000002',
    $$ select used_bytes::text from public.report_storage_status() $$),
  private.files_bytes_used()::text,
  'used_bytes is what authorize_upload checks, reservation included');
select is(
  private.files_bytes_used(), (400 * 1024 * 1024)::bigint,
  'with the reservation the total sits at the limit');
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000002',
    $$ select private.files_storage_used()::text $$),
  private.files_bytes_used()::text, 'an admin gets the same figure from files_storage_used');
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000003',
    $$ select count(*)::text from public.report_storage_status() $$),
  '0', 'staff get no row');
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000005',
    $$ select count(*)::text from public.report_storage_status() $$),
  '0', 'a pending member gets no row');

-- files_storage_used
select is(
  pg_temp.run_as('00000000-0000-4000-e400-000000000003', $$ select coalesce(private.files_storage_used()::text, 'null') $$),
  'null', 'staff get null');

-- Grants
select ok(
  has_function_privilege('authenticated', 'public.report_storage_status()', 'execute'),
  'authenticated runs report_storage_status');
select ok(
  not has_function_privilege('anon', 'public.report_storage_status()', 'execute'),
  'anon does not');
select ok(
  not has_function_privilege('anon', 'public.count_reports_to_review()', 'execute'),
  'anon does not run count_reports_to_review');

select * from finish();
rollback;
