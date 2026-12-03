-- Wider approvers and an automatic Doing (ticket 18).
--
-- - `private.is_task_approver` is the owning head, an `approves_any_task`
--   holder (the three top editors and the Online Manager) or the task's
--   creator, each only while an active `editorial_admin`. For every caller on
--   every task, the definition, `task_capabilities`' can_manage, update_task,
--   delete_task and the `assignment_reasons` read must agree.
-- - `respond_to_slot` with on_it on a To Do task also moves it to Doing.
--
-- Fixtures are created here and rolled back. It runs locally and on staging
-- (`supabase test db --linked`), seeded or not.

begin;

-- See members/members.test.sql: run as `postgres` with `extensions` on the
-- path, whichever role `supabase test db --linked` connected as.
set local role postgres;
set local search_path = "$user", public, extensions;

select plan(22);

-- Fixtures.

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

-- Runs a statement as the caller, rolling it back: `ok` or
-- `<sqlstate> <message>`.
create function pg_temp.attempt_as(p_caller uuid, p_call text)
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

-- Runs a query returning one value as the caller, as `authenticated`.
create function pg_temp.value_as(p_caller uuid, p_query text)
returns text
language plpgsql as $$
declare
  v_value text;
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_caller, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_query into v_value;
  set local role postgres;
  return v_value;
exception when others then
  set local role postgres;
  raise;
end;
$$;

-- The definition itself, read as `postgres` with the caller's claims (the
-- `private` schema is out of reach of `authenticated`).
create function pg_temp.approver_as(p_caller uuid, p_task uuid)
returns boolean
language plpgsql as $$
declare
  v_result boolean;
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_caller, 'role', 'authenticated')::text, true);
  v_result := private.is_task_approver(p_task);
  perform set_config('request.jwt.claims', '', true);
  return v_result;
end;
$$;

delete from public.member_positions where position = 'editor_in_chief';

-- 01 pending, 02 staff assignee, 03 Finance Manager (an admin who heads
-- nothing), 04 Online Manager (a Feature Editor first, as in the org, with
-- online_manager as a second, non-primary position; the tasks are Layout's), 05 Editor-in-Chief, 06 Sports Editor (an
-- admin who heads another section), 07 a Finance Manager who is deactivated,
-- 08 a Finance Manager demoted to staff, 09 Head Layout Artist, 10 an active
-- staff writer who holds the slot with a deliverable link and is no caller,
-- 11 a declined member.
select pg_temp.new_member('00000000-0000-4000-a000-000000000001', 'wa-pending@example.com', null);
select pg_temp.new_member('00000000-0000-4000-a000-000000000002', 'wa-assignee@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-a000-000000000003', 'wa-finance@example.com', 'finance_manager');
select pg_temp.new_member('00000000-0000-4000-a000-000000000004', 'wa-online@example.com', 'feature_editor');
insert into public.member_positions (member_id, position, is_primary)
values ('00000000-0000-4000-a000-000000000004', 'online_manager', false);
select pg_temp.new_member('00000000-0000-4000-a000-000000000005', 'wa-eic@example.com', 'editor_in_chief');
select pg_temp.new_member('00000000-0000-4000-a000-000000000006', 'wa-sports@example.com', 'sports_editor');
select pg_temp.new_member('00000000-0000-4000-a000-000000000007', 'wa-former@example.com', 'finance_manager');
select pg_temp.new_member('00000000-0000-4000-a000-000000000008', 'wa-demoted@example.com', 'finance_manager');
select pg_temp.new_member('00000000-0000-4000-a000-000000000009', 'wa-head@example.com', 'head_layout_artist');
select pg_temp.new_member('00000000-0000-4000-a000-000000000010', 'wa-writer@example.com', 'staff_writer');
select pg_temp.new_member('00000000-0000-4000-a000-000000000011', 'wa-declined@example.com', null);
update public.members set declined_at = now()
where id = '00000000-0000-4000-a000-000000000011';

-- Tasks created while 07 and 08 were admins, then 07 is deactivated and 08
-- demoted to a Staff Writer.
create temp table wa_tasks (label text primary key, task_id uuid, slot_id uuid,
                            created_by uuid);
insert into wa_tasks values
  ('created by 03 (active Finance Manager)',
   '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-000000000001',
   '00000000-0000-4000-a000-000000000003'),
  ('created by 07 (deactivated)',
   '00000000-0000-4000-b000-000000000002', '00000000-0000-4000-c000-000000000002',
   '00000000-0000-4000-a000-000000000007'),
  ('created by 08 (demoted to staff)',
   '00000000-0000-4000-b000-000000000003', '00000000-0000-4000-c000-000000000003',
   '00000000-0000-4000-a000-000000000008');

insert into public.tasks (id, title, description, owning_desk_id, due_at,
                          reference_urls, created_by, created_at, updated_at)
select task_id, 'Fixture ' || label, 'Fixture description', 'layout',
       '2026-12-01T00:00:00+08', array['https://example.com/fixture'], created_by,
       '2026-10-01T00:00:00+08', '2026-10-01T00:00:00+08'
from wa_tasks;

-- Each task holds the assignee's handed-back slot with a reason, which only
-- the assignee and an approver read.
insert into public.task_assignments (id, task_id, member_id, role, state)
select slot_id, task_id, '00000000-0000-4000-a000-000000000002',
       'layout_artist', 'needs_reassignment'
from wa_tasks;

insert into public.assignment_reasons (assignment_id, reason)
select slot_id, 'Exams' from wa_tasks;

-- The writer's On it slot on each task, with a deliverable link: only an
-- approver or the writer may remove it, and the writer calls nothing.
create temp table wa_links as
select task_id, gen_random_uuid() as slot_id, gen_random_uuid() as link_id
from wa_tasks;

insert into public.task_assignments (id, task_id, member_id, role, state)
select slot_id, task_id, '00000000-0000-4000-a000-000000000010', 'writer', 'on_it'
from wa_links;

insert into public.task_deliverable_links (id, slot_id, url, added_by)
select link_id, slot_id, 'https://example.com/deliverable',
       '00000000-0000-4000-a000-000000000010'
from wa_links;

update public.members set deactivated_at = now()
where id = '00000000-0000-4000-a000-000000000007';
delete from public.member_positions
where member_id = '00000000-0000-4000-a000-000000000008';
insert into public.member_positions (member_id, position, is_primary)
values ('00000000-0000-4000-a000-000000000008', 'staff_writer', true);

select is(
  (select role::text from public.members
   where id = '00000000-0000-4000-a000-000000000008'),
  'staff',
  'fixture: the demoted creator is staff');

select results_eq(
  $$ select m.role::text, mp.is_primary
     from public.members m
     join public.member_positions mp on mp.member_id = m.id
     where m.id = '00000000-0000-4000-a000-000000000004'
       and mp.position = 'online_manager' $$,
  $$ values ('editorial_admin', false) $$,
  'fixture: the Online Manager caller is an editorial_admin who holds online_manager as a non-primary position');

-- The matrix: every caller on every task.

create temp table wa_callers (label text primary key, member_id uuid not null);
insert into wa_callers values
  ('pending', '00000000-0000-4000-a000-000000000001'),
  ('staff assignee', '00000000-0000-4000-a000-000000000002'),
  ('Finance Manager', '00000000-0000-4000-a000-000000000003'),
  ('Online Manager', '00000000-0000-4000-a000-000000000004'),
  ('Editor-in-Chief', '00000000-0000-4000-a000-000000000005'),
  ('Sports Editor', '00000000-0000-4000-a000-000000000006'),
  ('deactivated Finance Manager', '00000000-0000-4000-a000-000000000007'),
  ('demoted Finance Manager', '00000000-0000-4000-a000-000000000008'),
  ('Head Layout Artist', '00000000-0000-4000-a000-000000000009'),
  ('declined', '00000000-0000-4000-a000-000000000011');

-- Who approves which task. The Online Manager, the Editor-in-Chief and the
-- Head Layout Artist (the tasks are Layout's) approve all three; a creator
-- approves only while an active admin; nobody else does.
create temp table wa_expected (caller uuid, task_id uuid, allowed boolean);
insert into wa_expected
select c.member_id, t.task_id,
       (c.label in ('Online Manager', 'Editor-in-Chief', 'Head Layout Artist')
        or (c.member_id = t.created_by
            and c.label not in ('deactivated Finance Manager',
                                'demoted Finance Manager')))
from wa_callers c cross join wa_tasks t;

-- A capability column of task_capabilities, read as the caller (no row for a
-- caller who can't read the task is false).
create function pg_temp.cap_as(p_caller uuid, p_task uuid, p_column text)
returns boolean
language sql as $$
  select coalesce(pg_temp.value_as(p_caller, format(
    'select %I::text from public.task_capabilities(array[%L::uuid])',
    p_column, p_task)) = 'true', false)
$$;

-- Phase 1, every task in To Do.
create temp table wa_observed as
select e.caller, e.task_id, e.allowed,
       pg_temp.approver_as(e.caller, e.task_id) as approver,
       pg_temp.cap_as(e.caller, e.task_id, 'can_manage') as can_manage,
       pg_temp.cap_as(e.caller, e.task_id, 'can_reassign') as can_reassign,
       pg_temp.cap_as(e.caller, e.task_id, 'can_remove_deliverables') as can_remove,
       pg_temp.attempt_as(e.caller, format(
         'select public.update_task(%L, ''Edited'', null, %L, ''{}''::text[], %L::jsonb)',
         e.task_id, '2026-12-05T17:00:00+08',
         (select jsonb_agg(jsonb_build_object(
            'id', a.id, 'role', a.role, 'member_id', a.member_id,
            'loaded_member_id', a.member_id) order by a.created_at, a.id)
          from public.task_assignments a where a.task_id = e.task_id))) as updated,
       pg_temp.attempt_as(e.caller, format(
         'select public.reassign_slot(%L, %L, %L)',
         t.slot_id, '00000000-0000-4000-a000-000000000010',
         (select a.updated_at from public.task_assignments a
          where a.id = t.slot_id))) as reassigned,
       pg_temp.attempt_as(e.caller, format(
         'select public.remove_deliverable_link(%L)', l.link_id)) as unlinked,
       pg_temp.attempt_as(e.caller, format(
         'select public.delete_task(%L, (select updated_at from public.tasks where id = %L))',
         e.task_id, e.task_id)) as deleted,
       coalesce((select pg_temp.value_as(e.caller, format(
         'select count(*)::text from public.assignment_reasons where assignment_id = %L',
         t.slot_id)) = '1'), false) as reads_reason
from wa_expected e
join wa_tasks t on t.task_id = e.task_id
join wa_links l on l.task_id = e.task_id;

-- Phase 2, every task in For Review.
update public.tasks set "column" = 'for_review'
where id in (select task_id from wa_tasks);

create temp table wa_review as
select e.caller, e.task_id, e.allowed,
       pg_temp.cap_as(e.caller, e.task_id, 'can_review') as can_review,
       pg_temp.attempt_as(e.caller, format(
         'select public.mark_done(%L)', e.task_id)) as marked_done,
       pg_temp.attempt_as(e.caller, format(
         'select public.send_back_task(%L, ''Please redo the caption'')',
         e.task_id)) as sent_back
from wa_expected e;

-- Phase 3, every task in Done.
update public.tasks set "column" = 'done', done_at = now()
where id in (select task_id from wa_tasks);

create temp table wa_done as
select e.caller, e.task_id, e.allowed,
       pg_temp.cap_as(e.caller, e.task_id, 'can_reopen') as can_reopen,
       pg_temp.attempt_as(e.caller, format(
         'select public.reopen_task(%L)', e.task_id)) as reopened
from wa_expected e;

select is(
  (select count(*)::int from wa_observed), 30, 'ten callers on three tasks');

select is_empty(
  $$ select * from wa_observed where approver is distinct from allowed $$,
  'is_task_approver is true for exactly the owner''s head, an approves_any_task holder and an active admin creator');

select is_empty(
  $$ select * from wa_observed where can_manage is distinct from allowed $$,
  'task_capabilities offers can_manage to exactly the approvers');

select is_empty(
  $$ select * from wa_observed
     where (updated = 'ok') is distinct from allowed $$,
  'update_task accepts exactly the approvers');

select is_empty(
  $$ select * from wa_observed
     where (deleted = 'ok') is distinct from allowed $$,
  'delete_task accepts exactly the approvers');

select is_empty(
  $$ select * from wa_observed
     where (reassigned = 'ok') is distinct from allowed
        or can_reassign is distinct from allowed $$,
  'reassign_slot on a handed-back slot, and can_reassign, agree with the approvers');

select is_empty(
  $$ select * from wa_observed
     where (unlinked = 'ok') is distinct from allowed
        or can_remove is distinct from allowed $$,
  'remove_deliverable_link on another member''s link, and can_remove_deliverables, agree with the approvers');

select is_empty(
  $$ select * from wa_review where can_review is distinct from allowed $$,
  'in For Review, task_capabilities offers can_review to exactly the approvers');

select is_empty(
  $$ select * from wa_review where (marked_done = 'ok') is distinct from allowed $$,
  'in For Review, mark_done accepts exactly the approvers');

select is_empty(
  $$ select * from wa_review where (sent_back = 'ok') is distinct from allowed $$,
  'in For Review, send_back_task accepts exactly the approvers');

select is_empty(
  $$ select * from wa_done where can_reopen is distinct from allowed $$,
  'in Done, task_capabilities offers can_reopen to exactly the approvers');

select is_empty(
  $$ select * from wa_done where (reopened = 'ok') is distinct from allowed $$,
  'in Done, reopen_task accepts exactly the approvers');

select is_empty(
  $$ select * from wa_observed
     where reads_reason is distinct from (
       allowed or caller = '00000000-0000-4000-a000-000000000002') $$,
  'a handed-back slot''s reason is read by exactly the assignee and the approvers');

select is(
  (select updated from wa_observed
   where caller = '00000000-0000-4000-a000-000000000008'
     and task_id = '00000000-0000-4000-b000-000000000003'),
  'P0001 tasks.not_approver',
  'a demoted creator is refused on their own task with tasks.not_approver');

select is(
  (select updated from wa_observed
   where caller = '00000000-0000-4000-a000-000000000001'
     and task_id = '00000000-0000-4000-b000-000000000001'),
  'P0001 auth.not_active',
  'a pending caller gets auth.not_active');

select is(
  (select count(*)::int from wa_observed
   where caller = '00000000-0000-4000-a000-000000000004' and approver),
  3,
  'the Online Manager, whose online_manager position is not primary, approves every task');

-- The automatic Doing. d1 To Do, d2 Doing, d3 For Review, each with an
-- awaiting slot for the assignee; d4 To Do for Can't take this; d5 To Do
-- with an On it slot to hand back.
insert into public.tasks (id, title, owning_desk_id, due_at, "column",
                          created_by, created_at, updated_at)
values
  ('00000000-0000-4000-d000-000000000001', 'Auto d1', 'layout', '2026-12-01T00:00:00+08', 'to_do', '00000000-0000-4000-a000-000000000003', '2026-10-01T00:00:00+08', '2026-10-01T00:00:00+08'),
  ('00000000-0000-4000-d000-000000000002', 'Auto d2', 'layout', '2026-12-01T00:00:00+08', 'doing', '00000000-0000-4000-a000-000000000003', '2026-10-01T00:00:00+08', '2026-10-01T00:00:00+08'),
  ('00000000-0000-4000-d000-000000000003', 'Auto d3', 'layout', '2026-12-01T00:00:00+08', 'for_review', '00000000-0000-4000-a000-000000000003', '2026-10-01T00:00:00+08', '2026-10-01T00:00:00+08'),
  ('00000000-0000-4000-d000-000000000004', 'Auto d4', 'layout', '2026-12-01T00:00:00+08', 'to_do', '00000000-0000-4000-a000-000000000003', '2026-10-01T00:00:00+08', '2026-10-01T00:00:00+08'),
  ('00000000-0000-4000-d000-000000000005', 'Auto d5', 'layout', '2026-12-01T00:00:00+08', 'to_do', '00000000-0000-4000-a000-000000000003', '2026-10-01T00:00:00+08', '2026-10-01T00:00:00+08');

insert into public.task_assignments (id, task_id, member_id, role, state)
values
  ('00000000-0000-4000-d100-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-a000-000000000002', 'layout_artist', 'awaiting_response'),
  ('00000000-0000-4000-d100-000000000002', '00000000-0000-4000-d000-000000000002', '00000000-0000-4000-a000-000000000002', 'layout_artist', 'awaiting_response'),
  ('00000000-0000-4000-d100-000000000003', '00000000-0000-4000-d000-000000000003', '00000000-0000-4000-a000-000000000002', 'layout_artist', 'awaiting_response'),
  ('00000000-0000-4000-d100-000000000004', '00000000-0000-4000-d000-000000000004', '00000000-0000-4000-a000-000000000002', 'layout_artist', 'awaiting_response'),
  ('00000000-0000-4000-d100-000000000005', '00000000-0000-4000-d000-000000000005', '00000000-0000-4000-a000-000000000002', 'layout_artist', 'on_it');

create temp table wa_before as
select id, "column", moved_at, moved_by, updated_at from public.tasks
where id::text like '00000000-0000-4000-d000-%';

select set_config('request.jwt.claims',
  jsonb_build_object('sub', '00000000-0000-4000-a000-000000000002',
                     'role', 'authenticated')::text, true);
set local role authenticated;
select public.respond_to_slot('00000000-0000-4000-d100-000000000001', 'on_it');
select public.respond_to_slot('00000000-0000-4000-d100-000000000002', 'on_it');
select public.respond_to_slot('00000000-0000-4000-d100-000000000003', 'on_it');
select public.respond_to_slot('00000000-0000-4000-d100-000000000004', 'needs_reassignment');
select public.hand_back_slot('00000000-0000-4000-d100-000000000005', 'Busy');
set local role postgres;

select results_eq(
  $$ select t."column"::text, t.moved_by,
            t.moved_at > b.moved_at, t.updated_at > b.updated_at
     from public.tasks t join wa_before b on b.id = t.id
     where t.id = '00000000-0000-4000-d000-000000000001' $$,
  $$ values ('doing', '00000000-0000-4000-a000-000000000002'::uuid, true, true) $$,
  'I''m on it on a To Do task moves it to Doing, by the responder, with a new moved_at and version');

select is_empty(
  $$ select t.id from public.tasks t join wa_before b on b.id = t.id
     where t.id in ('00000000-0000-4000-d000-000000000002',
                    '00000000-0000-4000-d000-000000000003',
                    '00000000-0000-4000-d000-000000000004',
                    '00000000-0000-4000-d000-000000000005')
       and (t."column", t.moved_at, t.moved_by)
           is distinct from (b."column", b.moved_at, b.moved_by) $$,
  'I''m on it on Doing or For Review, Can''t take this and a hand back leave the column, moved_at and moved_by alone');

select bag_eq(
  $$ select entity_type, entity_id, action from public.activity
     where entity_id::text like '00000000-0000-4000-d000-%'
        or entity_id::text like '00000000-0000-4000-d100-%' $$,
  $$ values ('task_assignment', '00000000-0000-4000-d100-000000000001'::uuid, 'slot_on_it'),
            ('task', '00000000-0000-4000-d000-000000000001'::uuid, 'moved_to_doing'),
            ('task_assignment', '00000000-0000-4000-d100-000000000002'::uuid, 'slot_on_it'),
            ('task_assignment', '00000000-0000-4000-d100-000000000003'::uuid, 'slot_on_it'),
            ('task_assignment', '00000000-0000-4000-d100-000000000004'::uuid, 'slot_needs_reassignment'),
            ('task_assignment', '00000000-0000-4000-d100-000000000005'::uuid, 'slot_needs_reassignment') $$,
  'only the To Do on_it logs moved_to_doing, beside its slot_on_it row');

select is(
  (select count(distinct a.op_id)::int from public.activity a
   where a.entity_id in ('00000000-0000-4000-d000-000000000001',
                         '00000000-0000-4000-d100-000000000001')),
  1,
  'the slot row and the move share one op_id');

select * from finish();
rollback;
