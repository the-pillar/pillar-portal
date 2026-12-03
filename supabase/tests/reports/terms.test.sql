-- Terms and the report window (Story 6.1): create_term, set_report_window,
-- private.is_report_window_open, the terms and activity RLS reads, and the
-- table's CHECKs. Far-future years keep it clear of real terms, and the
-- fixtures clear `is_current` first so it also passes on staging data
-- (`supabase test db --linked`). Everything rolls back.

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

-- Runs a statement as the caller; returns 'ok' or "<sqlstate> <message>".
-- Every attempt rolls back through a sentinel, so state is never kept.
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

-- Runs a statement as the caller and keeps its effects.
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

-- Callers: ..01 pending, ..04 active staff, ..05 active admin.
select pg_temp.new_member('00000000-0000-4000-e000-000000000001', 'rt-pending@example.com', null);
select pg_temp.new_member('00000000-0000-4000-e000-000000000004', 'rt-staff@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e000-000000000005', 'rt-admin@example.com', 'sports_editor');

update public.terms set is_current = false where is_current;

-- Pins.
select has_table('public', 'terms', 'terms exists');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.terms'::regclass),
  'terms has RLS on');
select ok(
  not has_table_privilege('service_role', 'public.terms', 'select'),
  'service_role has no grant on terms');
select ok(
  not has_function_privilege('authenticated', 'private.is_report_window_open()', 'execute'),
  'the window helper is granted to no one');

-- Callers.
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000001',
    $$ select public.create_term('2090-2091', '1st_sem') $$),
  'P0001 auth.not_active', 'a pending caller is refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000004',
    $$ select public.create_term('2090-2091', '1st_sem') $$),
  'P0001 reports.not_admin', 'staff cannot create a term');
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000004',
    $$ select public.set_report_window('2090-08-01 00:00+00', '2090-09-01 00:00+00') $$),
  'P0001 reports.not_admin', 'staff cannot set the window');
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000001',
    $$ select public.set_report_window('2090-08-01 00:00+00', '2090-09-01 00:00+00') $$),
  'P0001 auth.not_active', 'a pending caller cannot set the window');

-- Bad years.
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('2090-2092', '1st_sem') $$),
  'P0001 reports.invalid_year', 'a year that skips is refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('90-91', '1st_sem') $$),
  'P0001 reports.invalid_year', 'a short year is refused');
select throws_ok(
  $$ insert into public.terms (academic_year, semester) values ('2090-2092', '1st_sem') $$,
  '23514', null, 'the CHECK refuses a bad year too');

-- No term yet.
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.set_report_window('2090-08-01 00:00+00', '2090-09-01 00:00+00') $$),
  'P0001 reports.no_current_term', 'no current term: refused');
select is(
  (select count(*) from public.terms where academic_year = '2090-2091'),
  0::bigint, 'and nothing was created');

-- Window order is checked before the term.
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.set_report_window('2090-09-01 00:00+00', '2090-09-01 00:00+00') $$),
  'P0001 reports.window_order', 'closing at the opening time is refused');

-- First term.
select isnt(
  pg_temp.run_as('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('2090-2091', '1st_sem')::text $$),
  null, 'the first term is created');
select results_eq(
  $$ select is_current, opens_at is null, closes_at is null
     from public.terms where academic_year = '2090-2091' and semester = '1st_sem' $$,
  $$ values (true, true, true) $$,
  'it is current with no window');
select is(
  (select count(*) from public.activity a join public.terms t on t.id = a.entity_id
   where a.entity_type = 'term' and a.action = 'created' and t.academic_year = '2090-2091'),
  1::bigint, 'one created activity row');

-- Duplicate and earlier.
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('2090-2091', '1st_sem') $$),
  'P0001 reports.term_exists', 'the same semester is refused');

-- Next term swaps is_current.
select isnt(
  pg_temp.run_as('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('2090-2091', '2nd_sem')::text $$),
  null, 'the next semester is created');
select results_eq(
  $$ select semester::text, is_current from public.terms
     where academic_year = '2090-2091' order by semester $$,
  $$ values ('1st_sem', false), ('2nd_sem', true) $$,
  'is_current moved to the new term');
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('2090-2091', '1st_sem') $$),
  'P0001 reports.term_exists', 'an earlier existing term is a duplicate');
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('2089-2090', '2nd_sem') $$),
  'P0001 reports.term_not_later', 'an earlier new term is refused');
select throws_ok(
  $$ update public.terms set is_current = true where semester = '1st_sem' and academic_year = '2090-2091' $$,
  '23505', null, 'two current terms are impossible');

-- Window.
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.set_report_window('2090-09-02 00:00+00', '2090-09-01 00:00+00') $$),
  'P0001 reports.window_order', 'closing before opening is refused');
select is(
  pg_temp.run_as('00000000-0000-4000-e000-000000000005',
    $$ select public.set_report_window('2090-08-01 00:00+00', '2090-09-01 00:00+00')::text $$),
  '', 'the window is set');
select results_eq(
  $$ select opens_at, closes_at from public.terms where is_current $$,
  $$ values ('2090-08-01 00:00+00'::timestamptz, '2090-09-01 00:00+00'::timestamptz) $$,
  'on the current term');
select is(
  (select count(*) from public.activity a join public.terms t on t.id = a.entity_id
   where a.entity_type = 'term' and a.action = 'window_set' and t.academic_year = '2090-2091'),
  1::bigint, 'one window_set activity row');

-- The helper at the edges, as an active member (staff).
select set_config('request.jwt.claims',
  jsonb_build_object('sub', '00000000-0000-4000-e000-000000000004', 'role', 'authenticated')::text, true);
select is(
  (select private.is_report_window_open()), false, 'a window in 2090 is not open yet');
update public.terms set opens_at = now() - interval '1 day', closes_at = now() + interval '1 day'
  where is_current;
select is((select private.is_report_window_open()), true, 'open inside the window');
select set_config('request.jwt.claims',
  jsonb_build_object('sub', '00000000-0000-4000-e000-000000000001', 'role', 'authenticated')::text, true);
select is((select private.is_report_window_open()), false, 'false for a pending caller while open');
select set_config('request.jwt.claims',
  jsonb_build_object('sub', '00000000-0000-4000-e000-000000000004', 'role', 'authenticated')::text, true);
update public.terms set opens_at = now() + interval '1 second', closes_at = now() + interval '1 day'
  where is_current;
select is((select private.is_report_window_open()), false, 'closed just before it opens');
update public.terms set opens_at = now() - interval '1 day', closes_at = now() - interval '1 second'
  where is_current;
select is((select private.is_report_window_open()), false, 'closed just after it closes');
update public.terms set opens_at = null, closes_at = null where is_current;
select is((select private.is_report_window_open()), false, 'closed with no window');

-- RLS reads.
update public.terms set opens_at = now() - interval '1 day', closes_at = now() + interval '1 day'
  where is_current;
select is(
  pg_temp.run_as('00000000-0000-4000-e000-000000000001',
    $$ select count(*)::text from public.terms $$),
  '0', 'a pending member reads no terms');
select is(
  pg_temp.run_as('00000000-0000-4000-e000-000000000004',
    $$ select (count(*) >= 2)::text from public.terms $$),
  'true', 'an active member reads terms');
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ update public.terms set is_current = false $$),
  '42501 permission denied for table terms', 'clients write no table');

-- Earlier, in the 2nd semester's own year: the 1st doesn't exist yet.
select isnt(
  pg_temp.run_as('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('2095-2096', '2nd_sem')::text $$),
  null, 'a 2nd semester can start first');
select is(
  pg_temp.attempt('00000000-0000-4000-e000-000000000005',
    $$ select public.create_term('2095-2096', '1st_sem') $$),
  'P0001 reports.term_not_later', 'the 1st semester after the 2nd of its year is refused');

select * from finish();

rollback;
