-- Contract step of the redesign (tasks_contract_redesign, AD-17, AD-24): the
-- two-argument move_task, the single-link create_task and update_task, the
-- reference_url column, 8.14's sync trigger and its functions are gone, an
-- untyped null in the link position reaches the list overload, and every
-- surviving public tasks command still runs once on a fresh fixture.
--
-- Fixtures are created here as `postgres` and rolled back, so the test
-- doesn't depend on seed.sql and runs on staging (`test db --linked`).

begin;

-- See responses_and_moves.test.sql: run as `postgres` with `extensions` on the
-- path, whichever role `supabase test db --linked` connected as.
set local role postgres;
set local search_path = "$user", public, extensions;

select plan(33);

-- What the migration removed.

select ok(to_regprocedure('public.move_task(uuid, public.task_column)') is null,
  'the two-argument move_task is gone');
select ok(to_regprocedure(
  'public.create_task(text, text, text, text, timestamptz, text, jsonb)') is null,
  'the single-link create_task is gone');
select ok(to_regprocedure(
  'public.update_task(uuid, text, text, timestamptz, text, jsonb)') is null,
  'the single-link update_task is gone');
select ok(to_regprocedure('private.sync_reference_urls()') is null,
  'private.sync_reference_urls is gone');
select ok(to_regprocedure('private.backfill_reference_urls()') is null,
  'private.backfill_reference_urls is gone');
select throws_ok(
  $$ select public.move_task('00000000-0000-4000-b000-0000000000c1'::uuid, 'doing'::public.task_column) $$,
  '42883', null, 'a two-argument move_task call finds no function');
select throws_ok(
  $$ select public.create_task('Old', null, null, 'layout',
       '2026-11-01T00:00:00+08'::timestamptz, 'https://example.com/old'::text, '[]'::jsonb) $$,
  '42883', null, 'a create_task call with a text link finds no function');
select throws_ok(
  $$ select public.update_task('00000000-0000-4000-b000-0000000000c1'::uuid, 'Old', null,
       '2026-11-01T00:00:00+08'::timestamptz, 'https://example.com/old'::text, '[]'::jsonb) $$,
  '42883', null, 'an update_task call with a text link finds no function');
select hasnt_column('public', 'tasks', 'reference_url',
  'tasks has no reference_url column');
select hasnt_trigger('public', 'tasks', 'tasks_sync_reference_urls',
  'tasks has no sync trigger');
select is_empty(
  $$ select n.nspname || '.' || p.proname
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')
       and p.prosrc ~ '\mreference_url\M' $$,
  'no function in public or private names reference_url');

-- Fixtures.

create function pg_temp.new_member(p_id uuid, p_email text, p_position text)
returns void
language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated',
          'authenticated', p_email, '{}');
  insert into public.member_positions (member_id, position, is_primary)
  values (p_id, p_position, true);
end;
$$;

delete from public.member_positions where position = 'editor_in_chief';

-- a02 and a05 staff layout artists, a04 head layout artist (the approver),
-- a10 managing editor (admin).
select pg_temp.new_member('00000000-0000-4000-a000-000000000002', 'ct-one@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-a000-000000000004', 'ct-head@example.com', 'head_layout_artist');
select pg_temp.new_member('00000000-0000-4000-a000-000000000005', 'ct-two@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-a000-000000000010', 'ct-admin@example.com', 'managing_editor');

-- Versions, read past RLS so a command sent as another caller still carries
-- the version the row has.
create function pg_temp.moved_at_of(p_task uuid)
returns timestamptz
language sql
security definer as $$
  select t.moved_at from public.tasks t where t.id = p_task
$$;
create function pg_temp.updated_at_of(p_task uuid)
returns timestamptz
language sql
security definer as $$
  select t.updated_at from public.tasks t where t.id = p_task
$$;
create function pg_temp.slot_version(p_slot uuid)
returns timestamptz
language sql
security definer as $$
  select a.updated_at from public.task_assignments a where a.id = p_slot
$$;
create function pg_temp.slot_of(p_task uuid)
returns uuid
language sql
security definer as $$
  select a.id from public.task_assignments a where a.task_id = p_task
$$;
create function pg_temp.slots_json(p_task uuid)
returns jsonb
language sql
security definer as $$
  select jsonb_agg(jsonb_build_object(
    'id', a.id, 'role', a.role, 'member_id', a.member_id,
    'loaded_member_id', a.member_id) order by a.created_at, a.id)
  from public.task_assignments a where a.task_id = p_task
$$;
grant execute on function pg_temp.moved_at_of(uuid),
                          pg_temp.updated_at_of(uuid),
                          pg_temp.slot_version(uuid),
                          pg_temp.slot_of(uuid),
                          pg_temp.slots_json(uuid) to authenticated;

-- Runs one statement as the caller, then puts the role back.
create function pg_temp.run_as(p_caller uuid, p_sql text)
returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_caller, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql;
  set local role postgres;
end;
$$;

create temp table ct (task uuid, link uuid);
grant all on ct to authenticated;

-- An untyped null in the link position resolves to the list overload.

select throws_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000010',
       $q$ select public.create_task('Untyped null', null, null, 'layout',
             '2026-11-01T00:00:00+08', null,
             '[{"member_id":"00000000-0000-4000-a000-000000000002","role":"layout_artist"}]') $q$) $$,
  'P0001', 'tasks.invalid_links',
  'create_task with an untyped null link argument raises tasks.invalid_links');

-- Every surviving command, once, on one fresh task's life.

select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000010',
       $q$ insert into ct (task)
           select public.create_task('Contract task', null, null, 'layout',
             '2026-11-01T00:00:00+08', array['https://example.com/one'],
             '[{"member_id":"00000000-0000-4000-a000-000000000002","role":"layout_artist"}]') $q$) $$,
  'create_task runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000004',
       format($q$ select public.update_task(%L, 'Contract task, edited', null,
                   '2026-11-01T00:00:00+08',
                   array['https://example.com/one', 'https://example.com/two'], %L::jsonb) $q$,
         (select task from ct), pg_temp.slots_json((select task from ct)))) $$,
  'update_task runs');
select is(
  (select reference_urls from public.tasks where id = (select task from ct)),
  array['https://example.com/one', 'https://example.com/two'],
  'update_task saved the list');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000002',
       format($q$ select public.respond_to_slot(%L, 'on_it', null) $q$,
         pg_temp.slot_of((select task from ct)))) $$,
  'respond_to_slot runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000002',
       format($q$ select public.add_deliverable_links(%L, array['https://example.com/d1']) $q$,
         pg_temp.slot_of((select task from ct)))) $$,
  'add_deliverable_links runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000002',
       format($q$ select public.remove_deliverable_link(%L) $q$,
         (select l.id from public.task_deliverable_links l
          where l.slot_id = pg_temp.slot_of((select task from ct))))) $$,
  'remove_deliverable_link runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000002',
       format($q$ select public.hand_back_slot(%L, 'Busy') $q$,
         pg_temp.slot_of((select task from ct)))) $$,
  'hand_back_slot runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000004',
       format($q$ select public.reassign_slot(%L, '00000000-0000-4000-a000-000000000005', %L) $q$,
         pg_temp.slot_of((select task from ct)),
         pg_temp.slot_version(pg_temp.slot_of((select task from ct))))) $$,
  'reassign_slot runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000005',
       format($q$ select public.respond_to_slot(%L, 'on_it', null) $q$,
         pg_temp.slot_of((select task from ct)))) $$,
  'respond_to_slot runs for the new holder');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000005',
       format($q$ select public.move_task(%L, 'for_review', %L) $q$,
         (select task from ct), pg_temp.moved_at_of((select task from ct)))) $$,
  'move_task runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000004',
       format($q$ select public.send_back_task(%L, 'Redo it') $q$, (select task from ct))) $$,
  'send_back_task runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000005',
       format($q$ select public.move_task(%L, 'for_review', %L) $q$,
         (select task from ct), pg_temp.moved_at_of((select task from ct)))) $$,
  'move_task runs again after a send back');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000004',
       format($q$ select public.mark_done(%L) $q$, (select task from ct))) $$,
  'mark_done runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000004',
       format($q$ select public.reopen_task(%L) $q$, (select task from ct))) $$,
  'reopen_task runs');

-- The reads, before the task is deleted.

select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000004',
       format($q$ select count(*) from public.task_capabilities(array[%L::uuid]) $q$,
         (select task from ct))) $$,
  'task_capabilities runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000005',
       $q$ select count(*) from public.my_open_slots() $q$) $$,
  'my_open_slots runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000010',
       $q$ select public.can_create_task() $q$) $$,
  'can_create_task runs');
select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000004',
       $q$ select count(*) from public.member_open_slot_counts() $q$) $$,
  'member_open_slot_counts runs');

select lives_ok(
  $$ select pg_temp.run_as('00000000-0000-4000-a000-000000000004',
       format($q$ select public.delete_task(%L, %L) $q$,
         (select task from ct), pg_temp.updated_at_of((select task from ct)))) $$,
  'delete_task runs');
set local role service_role;
select lives_ok($$ select public.enqueue_due_reminders() $$,
  'enqueue_due_reminders runs as service_role');
set local role postgres;

select isnt(
  (select deleted_at from public.tasks where id = (select task from ct)),
  null::timestamptz,
  'the task is deleted');

select * from finish();

rollback;
