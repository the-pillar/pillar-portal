-- Batch ZIP export (Story 6.6): report_export_files, record_report_export and
-- the report_exports table. Far-future term; real rows are cleared inside the
-- transaction so it passes on staging data. Everything rolls back.

begin;

set local role postgres;
set local search_path = "$user", public, extensions;

select plan(32);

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

create function pg_temp.m(n int) returns uuid language sql as
$$ select ('00000000-0000-4000-e600-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.r(n int) returns uuid language sql as
$$ select ('00000000-0000-4000-e601-' || lpad(n::text, 12, '0'))::uuid $$;

create function pg_temp.seed_report(p_n int, p_member uuid, p_desk text)
returns uuid
language sql as $$
  insert into public.accomplishment_reports (
    id, member_id, term_id, status, file_path, file_name, file_mime, file_size,
    desk_id, position_ids, created_by, updated_by)
  values (pg_temp.r(p_n), p_member, '00000000-0000-4000-e600-0000000000f1', 'submitted',
          '00000000-0000-4000-e600-0000000000f1/' || p_member::text || '/ex-' || p_n || '.pdf',
          'ex-' || p_n || '.pdf', 'application/pdf', 1000 * p_n,
          p_desk, array['staff_layout_artist'], p_member, p_member)
  returning id
$$;

-- m1 Managing Editor, m2 Sports Editor (admins), m3 staff, m4 pending,
-- m5 declined, m6 deactivated former admin, m7 staff owner of r4.
select pg_temp.new_member(pg_temp.m(1), 'ex-top@example.com', 'managing_editor');
select pg_temp.new_member(pg_temp.m(2), 'ex-admin@example.com', 'sports_editor');
select pg_temp.new_member(pg_temp.m(3), 'ex-staff@example.com', 'staff_layout_artist');
select pg_temp.new_member(pg_temp.m(4), 'ex-pending@example.com', null);
select pg_temp.new_member(pg_temp.m(5), 'ex-declined@example.com', null);
select pg_temp.new_member(pg_temp.m(6), 'ex-former@example.com', 'sports_editor');
select pg_temp.new_member(pg_temp.m(7), 'ex-s7@example.com', 'staff_layout_artist');
update public.members set declined_at = now() where id = pg_temp.m(5);
update public.members set deactivated_at = now() where id = pg_temp.m(6);

update public.terms set is_current = false where is_current;
delete from public.email_outbox;
delete from public.upload_intents;
delete from public.report_exports;
delete from public.accomplishment_reports;
insert into public.terms (id, academic_year, semester, is_current, opens_at, closes_at) values
  ('00000000-0000-4000-e600-0000000000f1', '2098-2099', '1st_sem', true, now() - interval '1 day', now() + interval '1 day');

-- r1 (layout desk), r2 (no desk), r3 replaced once (version 2), r4 the staff
-- owner's.
select pg_temp.seed_report(1, pg_temp.m(3), 'layout');
select pg_temp.seed_report(2, pg_temp.m(1), null);
select pg_temp.seed_report(3, pg_temp.m(2), 'layout');
update public.accomplishment_reports set file_version = 2 where id = pg_temp.r(3);
select pg_temp.seed_report(4, pg_temp.m(7), 'layout');

-- report_export_files: the admins read; everyone else gets no row.
select is(
  pg_temp.run_as(pg_temp.m(1), format($$
    select string_agg(report_id::text, ',' order by report_id)
    from public.report_export_files(array[%L, %L, %L]::uuid[]) $$,
    pg_temp.r(1), pg_temp.r(2), pg_temp.r(3))),
  pg_temp.r(1)::text || ',' || pg_temp.r(2)::text || ',' || pg_temp.r(3)::text,
  'a top editor reads the files of the reports');
select is(
  pg_temp.run_as(pg_temp.m(2), format($$
    select string_agg(report_id::text, ',') from public.report_export_files(array[%L]::uuid[]) $$,
    pg_temp.r(1))),
  pg_temp.r(1)::text, 'an admin who is not a top editor reads them too');
select is(
  pg_temp.run_as(pg_temp.m(1), format($$
    select jsonb_build_array(file_version, file_mime, file_size,
      member_name = (select name from public.members where id = %L),
      desk_name is not null, academic_year, semester::text)::text
    from public.report_export_files(array[%L]::uuid[]) $$,
    pg_temp.m(3), pg_temp.r(1))),
  '[1, "application/pdf", 1000, true, true, "2098-2099", "1st_sem"]',
  'the row carries version, type, size, member, desk and term');
select is(
  pg_temp.run_as(pg_temp.m(1), format($$
    select desk_name is null from public.report_export_files(array[%L]::uuid[]) $$, pg_temp.r(2))),
  'true', 'a report with no desk has a null desk name');
select is(
  pg_temp.run_as(pg_temp.m(3), format($$
    select count(*)::text from public.report_export_files(array[%L]::uuid[]) $$, pg_temp.r(1))),
  '0', 'staff reading their own report get no row');
select is(
  pg_temp.run_as(pg_temp.m(4), format($$
    select count(*)::text from public.report_export_files(array[%L]::uuid[]) $$, pg_temp.r(1))),
  '0', 'a pending member gets no row');
select is(
  pg_temp.run_as(pg_temp.m(5), format($$
    select count(*)::text from public.report_export_files(array[%L]::uuid[]) $$, pg_temp.r(1))),
  '0', 'a declined member gets no row');
select is(
  pg_temp.run_as(pg_temp.m(6), format($$
    select count(*)::text from public.report_export_files(array[%L]::uuid[]) $$, pg_temp.r(1))),
  '0', 'a deactivated former admin gets no row');

-- Refusals.
select is(
  pg_temp.attempt(pg_temp.m(4), format($$ select public.record_report_export(array[%L]::uuid[], array[1]) $$, pg_temp.r(1))),
  'P0001 auth.not_active', 'a pending caller is not active');
select is(
  pg_temp.attempt(pg_temp.m(5), format($$ select public.record_report_export(array[%L]::uuid[], array[1]) $$, pg_temp.r(1))),
  'P0001 auth.not_active', 'a declined caller is not active');
select is(
  pg_temp.attempt(pg_temp.m(6), format($$ select public.record_report_export(array[%L]::uuid[], array[1]) $$, pg_temp.r(1))),
  'P0001 auth.not_active', 'a deactivated former admin is not active');
select is(
  pg_temp.attempt(pg_temp.m(3), format($$ select public.record_report_export(array[%L]::uuid[], array[1]) $$, pg_temp.r(1))),
  'P0001 reports.not_admin', 'staff are refused, even for their own report');
select is(
  pg_temp.attempt(pg_temp.m(3), $$ select public.record_report_export(array[]::uuid[], array[]::integer[]) $$),
  'P0001 reports.not_admin', 'not_admin comes before the shape');
select is(
  pg_temp.attempt(pg_temp.m(1), $$
    select public.record_report_export(
      (select array_agg(gen_random_uuid()) from generate_series(1, 101)),
      (select array_agg(1) from generate_series(1, 101))) $$),
  'P0001 reports.export_too_many', 'more than 100 reports');
select is(
  pg_temp.attempt(pg_temp.m(1), $$ select public.record_report_export(array[]::uuid[], array[]::integer[]) $$),
  'P0001 reports.invalid_export', 'an empty list');
select is(
  pg_temp.attempt(pg_temp.m(1), format($$ select public.record_report_export(array[%L, %L]::uuid[], array[1]) $$, pg_temp.r(1), pg_temp.r(2))),
  'P0001 reports.invalid_export', 'uneven lists');
select is(
  pg_temp.attempt(pg_temp.m(1), format($$ select public.record_report_export(array[%L, %L]::uuid[], array[1, 1]) $$, pg_temp.r(1), pg_temp.r(1))),
  'P0001 reports.invalid_export', 'a repeated report');
select is(
  pg_temp.attempt(pg_temp.m(1), $$ select public.record_report_export(null, null) $$),
  'P0001 reports.invalid_export', 'null lists');
select is(
  pg_temp.attempt(pg_temp.m(1), format($$ select public.record_report_export(array[%L, '00000000-0000-4000-e601-0000000000ff']::uuid[], array[1, 1]) $$, pg_temp.r(1))),
  'P0001 reports.not_found', 'a report that is gone');
select is(
  pg_temp.attempt(pg_temp.m(1), format($$ select public.record_report_export(array[%L]::uuid[], array[0]) $$, pg_temp.r(1))),
  'P0001 reports.invalid_export', 'a version below 1');
select is(
  pg_temp.attempt(pg_temp.m(1), format($$ select public.record_report_export(array[%L]::uuid[], array[2]) $$, pg_temp.r(1))),
  'P0001 reports.invalid_export', 'a version above the current one');
select is(
  (select count(*)::int from public.report_exports) + (select count(*)::int from public.activity where action = 'exported' and entity_type = 'report'),
  0, 'no refusal recorded anything');

-- A recorded export: the current version, and a superseded version as given.
create temp table export_ids (id uuid);
grant all on export_ids to authenticated;
select pg_temp.run_as(pg_temp.m(1), format($$
  insert into export_ids select public.record_report_export(array[%L, %L, %L]::uuid[], array[1, 1, 1])
  returning id::text $$, pg_temp.r(1), pg_temp.r(2), pg_temp.r(3)));
select is(
  (select string_agg(e.report_id::text || ':' || e.file_version, ',' order by e.report_id)
   from public.report_exports e where e.export_id = (select id from export_ids)),
  pg_temp.r(1)::text || ':1,' || pg_temp.r(2)::text || ':1,' || pg_temp.r(3)::text || ':1',
  'each report is recorded, a superseded version (r3 is at 2) as given');
select is(
  (select count(*)::int from public.report_exports e
   where e.export_id = (select id from export_ids) and e.exported_by = pg_temp.m(1) and e.exported_at is not null),
  3, 'the rows name the exporting admin');
select is(
  (select count(*)::int from public.activity a
   where a.op_id = (select id from export_ids) and a.entity_type = 'report'
     and a.action = 'exported' and a.actor_id = pg_temp.m(1)),
  3, 'one exported activity row per report, its op id the export id');

select pg_temp.run_as(pg_temp.m(2), format($$
  select public.record_report_export(array[%L]::uuid[], array[2])::text $$, pg_temp.r(3)));
select is(
  (select count(*)::int from public.report_exports e where e.report_id = pg_temp.r(3) and e.file_version = 2),
  1, 'the current version is recorded, and another admin may export the same report');

-- The table.
select is(
  pg_temp.run_as(pg_temp.m(2), $$ select count(*)::text from public.report_exports $$),
  '4', 'any admin reads the records');
select is(
  pg_temp.run_as(pg_temp.m(3), $$ select count(*)::text from public.report_exports $$),
  '0', 'staff read none');
select is(
  pg_temp.attempt(pg_temp.m(1), format($$ insert into public.report_exports (export_id, report_id, file_version, exported_by) values (gen_random_uuid(), %L, 1, %L) $$, pg_temp.r(1), pg_temp.m(1))),
  '42501 permission denied for table report_exports', 'clients write no row');
select is(
  (select bool_or(has_table_privilege('service_role', 'public.report_exports', p)
                  or has_table_privilege('anon', 'public.report_exports', p))
   from unnest(array['select', 'insert', 'update', 'delete']) p),
  false, 'service_role and anon have no privilege on the table');
select is(
  (select bool_or(has_function_privilege('service_role', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE'))
   from unnest(array[
     'public.report_export_files(uuid[])',
     'public.record_report_export(uuid[], integer[])']) f),
  false, 'anon and service_role execute neither function');
select is(
  (select p.prosecdef and p.proconfig = array['search_path=""']
   from pg_proc p where p.oid = 'public.record_report_export(uuid[], integer[])'::regprocedure),
  true, 'the command is definer with an empty search_path');

select * from finish();
rollback;
