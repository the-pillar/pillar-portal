-- Uploads (Story 6.2): authorize_upload (permission, window, type, size and
-- the 400 MB budget with two reservations), mark_upload_validated, the intent
-- RLS read, the grants and the 24-hour sweep. Far-future terms keep it clear
-- of real data, and the fixtures clear `is_current` first so it also passes
-- on staging (`supabase test db --linked`). Everything rolls back.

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

-- The same, as the secret-key client (service_role), keeping its effects.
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

-- Callers: ..01 pending, ..04 active staff, ..05 active admin, ..06 staff.
select pg_temp.new_member('00000000-0000-4000-e100-000000000001', 'up-pending@example.com', null);
select pg_temp.new_member('00000000-0000-4000-e100-000000000004', 'up-staff@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e100-000000000005', 'up-admin@example.com', 'sports_editor');
select pg_temp.new_member('00000000-0000-4000-e100-000000000006', 'up-other@example.com', 'staff_layout_artist');

update public.terms set is_current = false where is_current;
-- Staging may hold live intents; the assertions below count them.
delete from public.upload_intents;


-- Pins.
select ok(
  (select relrowsecurity from pg_class where oid = 'public.upload_intents'::regclass),
  'upload_intents has RLS on');
select ok(
  not has_table_privilege('service_role', 'public.upload_intents', 'select'),
  'service_role has no grant on upload_intents');
select ok(
  not has_table_privilege('authenticated', 'public.upload_intents', 'insert'),
  'clients have no INSERT on upload_intents');
select results_eq(
  $$ select public, file_size_limit, allowed_mime_types @> array['application/pdf'] and cardinality(allowed_mime_types) = 2
     from storage.buckets where id = 'reports' $$,
  $$ values (false, 10485760::bigint, true) $$,
  'the reports bucket is private, 10 MB, PDF and DOCX');
select is(
  (select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')),
  0::bigint, 'no client write policy on storage.objects');
select ok(
  not has_function_privilege('authenticated', 'private.files_bytes_used()', 'execute')
  and not has_function_privilege('authenticated',
    'private.consume_upload(uuid, public.upload_purpose)', 'execute'),
  'the budget and consume helpers are granted to no one');
select ok(
  not has_function_privilege('authenticated', 'public.mark_upload_validated(uuid, text, bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.sweep_upload_intents()', 'execute'),
  'members cannot validate an upload or sweep');

-- Refusals before any term exists.
select is(
  pg_temp.attempt('00000000-0000-4000-e100-000000000001',
    $$ select public.authorize_upload('report', 1000, 'application/pdf', 'r.pdf') $$),
  'P0001 auth.not_active', 'a pending caller is refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e100-000000000004',
    $$ select public.authorize_upload('report', 1000, 'image/jpeg', 'r.jpg') $$),
  'P0001 files.wrong_type', 'a JPEG type is refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e100-000000000004',
    $$ select public.authorize_upload('report', 10485761, 'application/pdf', 'r.pdf') $$),
  'P0001 files.too_big', 'over 10 MB is refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e100-000000000004',
    $$ select public.authorize_upload('report', 1000, 'application/pdf', 'r.pdf') $$),
  'P0001 reports.window_closed', 'no current term: refused');

-- A closed window.
insert into public.terms (academic_year, semester, is_current, opens_at, closes_at)
values ('2090-2091', '1st_sem', true, now() - interval '2 days', now() - interval '1 day');
select is(
  pg_temp.attempt('00000000-0000-4000-e100-000000000004',
    $$ select public.authorize_upload('report', 1000, 'application/pdf', 'r.pdf') $$),
  'P0001 reports.window_closed', 'a closed window: refused');

-- An open window.
update public.terms
set opens_at = now() - interval '1 day', closes_at = now() + interval '1 day'
where academic_year = '2090-2091';

select ok(
  pg_temp.run_as('00000000-0000-4000-e100-000000000004',
    $$ select public.authorize_upload('report', 3145728, 'application/pdf', 'report.pdf')::text $$)
    is not null,
  'staff gets an upload id with the window open');
select results_eq(
  $$ select status::text, owner_id, declared_size, declared_type, file_name,
            term_id = (select id from public.terms where is_current),
            expires_at > now() + interval '119 minutes'
              and expires_at < now() + interval '121 minutes'
     from public.upload_intents $$,
  $$ values ('authorized', '00000000-0000-4000-e100-000000000004'::uuid,
             3145728::bigint, 'application/pdf', 'report.pdf', true, true) $$,
  'the intent holds the declared facts and a 2 hour expiry');

-- RLS reads.
select is(
  pg_temp.run_as('00000000-0000-4000-e100-000000000004',
    $$ select count(*)::text from public.upload_intents $$),
  '1', 'the owner reads the intent');
select is(
  pg_temp.run_as('00000000-0000-4000-e100-000000000005',
    $$ select count(*)::text from public.upload_intents $$),
  '0', 'another member, an admin included, reads none');
select is(
  pg_temp.run_as('00000000-0000-4000-e100-000000000001',
    $$ select count(*)::text from public.upload_intents $$),
  '0', 'a pending caller reads none');
select ok(
  pg_temp.attempt('00000000-0000-4000-e100-000000000004',
    $$ update public.upload_intents set status = 'validated' $$) like '42501%',
  'a member cannot write an intent');

-- mark_upload_validated.
create temp table up as
select id from public.upload_intents limit 1;
grant select on up to public;

select ok(
  pg_temp.attempt('00000000-0000-4000-e100-000000000004',
    format($f$ select public.mark_upload_validated(%L, 'application/pdf', 100) $f$, (select id from up)))
    like '42501%',
  'a member calling mark_upload_validated is refused');
select is(
  pg_temp.run_service(format($f$ select public.mark_upload_validated(%L, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 100) $f$, (select id from up))),
  'P0001 files.not_document', 'content that is not the declared type is refused');
select is(
  (select status::text from public.upload_intents), 'authorized',
  'and the intent stays authorized');
select is(
  pg_temp.run_service(format($f$ select public.mark_upload_validated(%L, 'application/pdf', 3145728) $f$, (select id from up))),
  (select id::text from public.terms where is_current)
    || '/00000000-0000-4000-e100-000000000004/' || (select id::text from up) || '.pdf',
  'a valid PDF is marked and returns <term>/<owner>/<id>.pdf');
select results_eq(
  $$ select status::text, file_mime, file_size from public.upload_intents $$,
  $$ values ('validated', 'application/pdf', 3145728::bigint) $$,
  'the intent is validated with the checked mime and size');
select is(
  pg_temp.run_service(format($f$ select public.mark_upload_validated(%L, 'application/pdf', 3145728) $f$, (select id from up))),
  'P0001 files.not_found', 'a second validation is refused');
select is(
  pg_temp.run_service($$ select public.mark_upload_validated(gen_random_uuid(), 'application/pdf', 1) $$),
  'P0001 files.not_found', 'an unknown id is refused');

-- An expired intent can't be validated.
insert into public.upload_intents (id, purpose, owner_id, term_id, file_name, declared_size, declared_type, expires_at)
values ('00000000-0000-4000-e100-0000000000a1', 'report', '00000000-0000-4000-e100-000000000004',
        (select id from public.terms where is_current), 'old.pdf', 10, 'application/pdf', now() - interval '1 minute');
select is(
  pg_temp.run_service($$ select public.mark_upload_validated('00000000-0000-4000-e100-0000000000a1', 'application/pdf', 10) $$),
  'P0001 files.not_found', 'an expired intent is refused');

-- Budget: two members' reservations, the second crossing 400 MB. A stored
-- object leaves 15 MB of headroom, whatever the database already holds.
delete from public.upload_intents;
insert into storage.objects (bucket_id, name, metadata)
select 'reports', 'zz-fixture/budget.pdf',
       jsonb_build_object('size',
         400 * 1024 * 1024 - private.files_bytes_used() - 15 * 1024 * 1024);
select is(
  private.files_bytes_used(), (400 * 1024 * 1024 - 15 * 1024 * 1024)::bigint,
  'stored objects count toward the budget');
select ok(
  pg_temp.run_as('00000000-0000-4000-e100-000000000004',
    $$ select public.authorize_upload('report', 10485760, 'application/pdf', 'a.pdf')::text $$) is not null,
  'the first 10 MB reservation fits');
select is(
  private.files_bytes_used(), (400 * 1024 * 1024 - 5 * 1024 * 1024)::bigint,
  'the reservation counts toward the budget');
select is(
  pg_temp.attempt('00000000-0000-4000-e100-000000000006',
    $$ select public.authorize_upload('report', 10485760, 'application/pdf', 'b.pdf') $$),
  'P0001 files.budget_full', 'another member crossing 400 MB: no intent');
select ok(
  pg_temp.run_as('00000000-0000-4000-e100-000000000004',
    $$ select public.authorize_upload('report', 5242880, 'application/pdf', 'a2.pdf')::text $$) is not null,
  'the same member authorizing again is accepted');
select is(
  (select count(*) from public.upload_intents
   where owner_id = '00000000-0000-4000-e100-000000000004' and expires_at > now()),
  1::bigint, 'and it superseded the first: one live reservation per member');
select is(
  private.files_bytes_used(), (400 * 1024 * 1024 - 10 * 1024 * 1024)::bigint,
  'only the newer reservation counts');
select ok(
  pg_temp.run_as('00000000-0000-4000-e100-000000000006',
    $$ select public.authorize_upload('report', 5242880, 'application/pdf', 'c.pdf')::text $$) is not null,
  'a file that still fits is authorized for the other member');
-- A staging object with a live intent is covered by its reservation.
insert into storage.objects (bucket_id, name, metadata)
select 'reports', 'staging/' || id::text, '{"size": 9999999}'
from public.upload_intents
where owner_id = '00000000-0000-4000-e100-000000000006';
select is(
  private.files_bytes_used(), (400 * 1024 * 1024 - 5 * 1024 * 1024)::bigint,
  'a staging object with a live intent is not counted twice');
-- A staging object with no live intent counts.
insert into storage.objects (bucket_id, name, metadata)
values ('reports', 'staging/zz-fixture', '{"size": 1000}');
select is(
  private.files_bytes_used(), (400 * 1024 * 1024 - 5 * 1024 * 1024 + 1000)::bigint,
  'a staging object without a live intent counts');
-- Expired reservations are released, and their staging objects now count.
update public.upload_intents set expires_at = now() - interval '1 minute';
select is(
  private.files_bytes_used(),
  (400 * 1024 * 1024 - 15 * 1024 * 1024 + 1000 + 9999999)::bigint,
  'expired reservations are released and their leftover staging counts');

-- Sweep.
delete from public.upload_intents;
insert into public.upload_intents (purpose, owner_id, term_id, file_name, declared_size, declared_type, created_at)
select 'report', '00000000-0000-4000-e100-000000000004', (select id from public.terms where is_current),
       'x.pdf', 10, 'application/pdf', now() - interval '25 hours'
from generate_series(1, 2);
insert into public.upload_intents (purpose, owner_id, term_id, file_name, declared_size, declared_type, created_at)
values ('report', '00000000-0000-4000-e100-000000000004', (select id from public.terms where is_current),
        'y.pdf', 10, 'application/pdf', now() - interval '23 hours');
select is(
  pg_temp.run_service($$ select public.sweep_upload_intents()::text $$), '2',
  'the sweep deletes intents older than 24 hours');
select is(
  (select count(*) from public.upload_intents), 1::bigint,
  'and keeps the newer one');

select * from finish();
rollback;
