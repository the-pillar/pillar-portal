-- The Sent back email (ticket 5): `send_back_task` queues one `sent_back` row
-- per active member holding an On it slot, in its own transaction; the
-- payload fits the outbox's cap; the send-time check drops a row once the
-- send back no longer stands; and the helpers are private.
--
-- Fixtures are created here and rolled back; the outbox is emptied (inside
-- the transaction) first. It runs locally and on staging.

begin;

-- See members/members.test.sql: run as `postgres` with `extensions` on the
-- path, whichever role `supabase test db --linked` connected as.
set local role postgres;
set local search_path = "$user", public, extensions;

select plan(35);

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

create function pg_temp.new_task(p_id uuid, p_column public.task_column)
returns void
language sql as $$
  insert into public.tasks (id, title, owning_desk_id, due_at, "column", done_at)
  values (p_id, 'Sent back task ' || right(p_id::text, 4), 'layout',
          '2026-12-20T08:00:00+08', p_column,
          case when p_column = 'done' then now() end)
$$;

create function pg_temp.new_slot(
  p_task uuid, p_member uuid, p_role public.production_role,
  p_state public.slot_state default 'on_it'
)
returns void
language sql as $$
  insert into public.task_assignments (task_id, member_id, role, state)
  values (p_task, p_member, p_role, p_state)
$$;

create function pg_temp.as_caller(p_caller uuid)
returns void
language plpgsql as $$
begin
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', p_caller, 'role', 'authenticated')::text,
    true
  );
  set local role authenticated;
end;
$$;

create function pg_temp.send_back_as(p_caller uuid, p_task uuid, p_note text)
returns void
language plpgsql as $$
begin
  perform pg_temp.as_caller(p_caller);
  perform public.send_back_task(p_task, p_note);
  set local role postgres;
end;
$$;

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

-- The one row for a task and member.
create function pg_temp.row_for(p_task uuid, p_member uuid)
returns public.email_outbox
language sql as $$
  select o from public.email_outbox o
  where o.task_id = p_task and o.recipient_member_id = p_member
  order by o.created_at desc limit 1
$$;

-- e1 head of layout (the approver), e2 and e3 active staff, e4 deactivated,
-- e5 pending, e6 active admin.
select pg_temp.new_member('00000000-0000-4000-a000-0000000000e1', 'sb-head@example.com', 'head_layout_artist');
select pg_temp.new_member('00000000-0000-4000-a000-0000000000e2', 'sb-staff-a@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-a000-0000000000e3', 'sb-staff-b@example.com', 'staff_writer');
select pg_temp.new_member('00000000-0000-4000-a000-0000000000e4', 'sb-deactivated@example.com', 'staff_cartoonist');
select pg_temp.new_member('00000000-0000-4000-a000-0000000000e5', 'sb-pending@example.com', null);
select pg_temp.new_member('00000000-0000-4000-a000-0000000000e6', 'sb-admin@example.com', 'sports_editor');

update public.members set deactivated_at = now()
where id = '00000000-0000-4000-a000-0000000000e4';

delete from public.email_outbox;

-- Send back: two holders, one row each.

select pg_temp.new_task('00000000-0000-4000-a100-0000000000b1', 'for_review');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b1', '00000000-0000-4000-a000-0000000000e2', 'layout_artist');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b1', '00000000-0000-4000-a000-0000000000e2', 'writer');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b1', '00000000-0000-4000-a000-0000000000e3', 'cartoonist');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b1', '00000000-0000-4000-a000-0000000000e5', 'photojournalist', 'awaiting_response');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b1', '00000000-0000-4000-a000-0000000000e6', 'broadcast_journalist', 'needs_reassignment');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b1', '00000000-0000-4000-a000-0000000000e4', 'videojournalist');

select pg_temp.send_back_as('00000000-0000-4000-a000-0000000000e1',
  '00000000-0000-4000-a100-0000000000b1', E'  Fix the crop.\nThen the caption.  ');

select is(
  (select string_agg(o.recipient_member_id::text, ',' order by o.recipient_member_id)
   from public.email_outbox o where o.task_id = '00000000-0000-4000-a100-0000000000b1'),
  '00000000-0000-4000-a000-0000000000e2,00000000-0000-4000-a000-0000000000e3',
  'one row per active On it holder: a member with two slots has one; awaiting, handed-back and deactivated holders have none');

select is(
  (select count(*)::int from public.email_outbox o
   where o.task_id = '00000000-0000-4000-a100-0000000000b1'
     and o.kind = 'sent_back' and o.template = 'sent_back'
     and o.status = 'queued' and o.priority = 4 and o.requires_action),
  2, 'both rows are queued sent_back, priority 4, requiring action, with the task set');

select is(
  (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                   '00000000-0000-4000-a000-0000000000e2')).dedupe_key,
  'sent_back:00000000-0000-4000-a100-0000000000b1:00000000-0000-4000-a000-0000000000e2:'
    || to_char((select t.revision_note_at at time zone 'utc' from public.tasks t
                where t.id = '00000000-0000-4000-a100-0000000000b1'),
               'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'the dedupe key is sent_back:<task>:<member>:<revision_note_at>');

select is(
  (select jsonb_build_object(
            'keys', (select jsonb_agg(k order by k) from jsonb_object_keys(o.payload) k),
            'by_name', o.payload ->> 'by_name',
            'excerpt', o.payload ->> 'note_excerpt',
            'title', o.payload ->> 'title')
   from public.email_outbox o
   where o.id = (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                                 '00000000-0000-4000-a000-0000000000e2')).id),
  jsonb_build_object(
    'keys', jsonb_build_array('by_name', 'note_excerpt', 'revision_note_at', 'task_id', 'title'),
    'by_name', (select m.name from public.members m where m.id = '00000000-0000-4000-a000-0000000000e1'),
    'excerpt', E'Fix the crop.\nThen the caption.',
    'title', 'Sent back task 00b1'),
  'the payload freezes the title, the approver''s name and the trimmed note with its line break');

select is(
  (select (o.payload ->> 'revision_note_at')::timestamptz = t.revision_note_at
          and (o.payload ->> 'revision_note_at') ~ '\.\d{6}Z$'
   from public.email_outbox o join public.tasks t on t.id = o.task_id
   where o.id = (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                                 '00000000-0000-4000-a000-0000000000e2')).id),
  true, 'revision_note_at is the task''s, UTC ISO with microseconds');

-- Send-time checks on that task: still stands.

select is(
  private.email_send_check_sent_back(
    (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                     '00000000-0000-4000-a000-0000000000e2')).id),
  null, 'a send back that still stands is sent');

-- Dedupe: the same task, member and revision_note_at (one transaction, one now()).

update public.tasks set "column" = 'for_review'
where id = '00000000-0000-4000-a100-0000000000b1';
select pg_temp.send_back_as('00000000-0000-4000-a000-0000000000e1',
  '00000000-0000-4000-a100-0000000000b1', 'Fix the crop.');

select is(
  (select count(*)::int from public.email_outbox
   where task_id = '00000000-0000-4000-a100-0000000000b1'),
  2, 'the same task, member and version queue no second row');

select is(
  private.enqueue_email('sent_back', '00000000-0000-4000-a000-0000000000e2',
    'sent_back', '{}', (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                        '00000000-0000-4000-a000-0000000000e2')).dedupe_key,
    '{}', true),
  null, 'enqueue_email returns null on the taken key');

-- Superseded: a newer send back changes the version.

update public.tasks set revision_note_at = revision_note_at + interval '1 second'
where id = '00000000-0000-4000-a100-0000000000b1';
select is(
  private.email_send_check_sent_back(
    (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                     '00000000-0000-4000-a000-0000000000e2')).id),
  'sent_back.superseded', 'a newer send back supersedes the row');

update public.tasks set revision_note_at = revision_note_at - interval '1 second'
where id = '00000000-0000-4000-a100-0000000000b1';

update public.tasks set "column" = 'for_review'
where id = '00000000-0000-4000-a100-0000000000b1';
select is(
  private.email_send_check_sent_back(
    (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                     '00000000-0000-4000-a000-0000000000e2')).id),
  'sent_back.task_moved', 'a task handed in (For Review) is dropped as task_moved');

update public.tasks set "column" = 'to_do'
where id = '00000000-0000-4000-a100-0000000000b1';
select is(
  private.email_send_check_sent_back(
    (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                     '00000000-0000-4000-a000-0000000000e2')).id),
  'sent_back.task_moved', 'a task moved to To Do is dropped as task_moved');

update public.tasks set "column" = 'doing'
where id = '00000000-0000-4000-a100-0000000000b1';

update public.task_assignments set state = 'needs_reassignment'
where task_id = '00000000-0000-4000-a100-0000000000b1'
  and member_id = '00000000-0000-4000-a000-0000000000e3';
select is(
  private.email_send_check_sent_back(
    (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                     '00000000-0000-4000-a000-0000000000e3')).id),
  'sent_back.slot_closed', 'a slot no longer On it is dropped as slot_closed');
update public.task_assignments set state = 'on_it'
where task_id = '00000000-0000-4000-a100-0000000000b1'
  and member_id = '00000000-0000-4000-a000-0000000000e3';

update public.members set deactivated_at = now()
where id = '00000000-0000-4000-a000-0000000000e3';
select is(
  private.email_send_check_sent_back(
    (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                     '00000000-0000-4000-a000-0000000000e3')).id),
  'sent_back.member_inactive', 'a deactivated member is dropped as member_inactive');
update public.members set deactivated_at = null
where id = '00000000-0000-4000-a000-0000000000e3';

update public.tasks set "column" = 'done', done_at = now()
where id = '00000000-0000-4000-a100-0000000000b1';
select is(
  private.email_send_check_sent_back(
    (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                     '00000000-0000-4000-a000-0000000000e2')).id),
  'sent_back.task_gone', 'a Done task is dropped as task_gone');

update public.tasks set "column" = 'doing', done_at = null, deleted_at = now()
where id = '00000000-0000-4000-a100-0000000000b1';
select is(
  private.email_send_check_sent_back(
    (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                     '00000000-0000-4000-a000-0000000000e2')).id),
  'sent_back.task_gone', 'a deleted task is dropped as task_gone');

select is(
  private.email_send_check_sent_back('00000000-0000-4000-a900-000000000000'),
  'sent_back.row_gone', 'a row that is gone is dropped as row_gone');

-- Through the drain's own command.

update public.tasks set deleted_at = null
where id = '00000000-0000-4000-a100-0000000000b1';
update public.email_outbox set status = 'sending', attempt_count = 1
where id = (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                            '00000000-0000-4000-a000-0000000000e2')).id;
select is(
  (select outcome from public.prepare_email_send(
     (pg_temp.row_for('00000000-0000-4000-a100-0000000000b1',
                      '00000000-0000-4000-a000-0000000000e2')).id, 1)),
  'ready', 'prepare_email_send lets a standing send back through');

-- The approver holding an On it slot: no row for them.

select pg_temp.new_task('00000000-0000-4000-a100-0000000000b7', 'for_review');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b7', '00000000-0000-4000-a000-0000000000e1', 'layout_artist');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b7', '00000000-0000-4000-a000-0000000000e2', 'writer');
select pg_temp.send_back_as('00000000-0000-4000-a000-0000000000e1',
  '00000000-0000-4000-a100-0000000000b7', 'Tighten it.');
select is(
  (select string_agg(o.recipient_member_id::text, ',')
   from public.email_outbox o where o.task_id = '00000000-0000-4000-a100-0000000000b7'),
  '00000000-0000-4000-a000-0000000000e2',
  'the approver who sent it back gets no row, even holding an On it slot');

-- Pending holder: no row.

select pg_temp.new_task('00000000-0000-4000-a100-0000000000b2', 'for_review');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b2', '00000000-0000-4000-a000-0000000000e5', 'writer');
select pg_temp.send_back_as('00000000-0000-4000-a000-0000000000e1',
  '00000000-0000-4000-a100-0000000000b2', 'Redo it.');
select is(
  (select count(*)::int from public.email_outbox
   where task_id = '00000000-0000-4000-a100-0000000000b2'),
  0, 'a pending holder gets no row, and the send back still succeeds');

-- Long note: 599 code points plus an ellipsis.

select pg_temp.new_task('00000000-0000-4000-a100-0000000000b3', 'for_review');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b3', '00000000-0000-4000-a000-0000000000e2', 'writer');
select pg_temp.send_back_as('00000000-0000-4000-a000-0000000000e1',
  '00000000-0000-4000-a100-0000000000b3', repeat('😀', 5000));
select is(
  (select jsonb_build_array(char_length(o.payload ->> 'note_excerpt'),
                            right(o.payload ->> 'note_excerpt', 1),
                            octet_length(o.payload::text) <= 4096)
   from public.email_outbox o where o.task_id = '00000000-0000-4000-a100-0000000000b3'),
  jsonb_build_array(600, '…', true),
  'a 5,000-character note of 4-byte characters is cut to 599 code points plus an ellipsis and enqueues');

-- Short note: untouched.

select pg_temp.new_task('00000000-0000-4000-a100-0000000000b4', 'for_review');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b4', '00000000-0000-4000-a000-0000000000e2', 'writer');
select pg_temp.send_back_as('00000000-0000-4000-a000-0000000000e1',
  '00000000-0000-4000-a100-0000000000b4', repeat('a', 600));
select is(
  (select o.payload ->> 'note_excerpt'
   from public.email_outbox o where o.task_id = '00000000-0000-4000-a100-0000000000b4'),
  repeat('a', 600), 'a 600-character note is kept whole, with no ellipsis');

-- Pathological bytes: control characters in the title, name and note.

select pg_temp.new_task('00000000-0000-4000-a100-0000000000b5', 'for_review');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b5', '00000000-0000-4000-a000-0000000000e2', 'writer');
update public.tasks set title = repeat(chr(1), 200)
where id = '00000000-0000-4000-a100-0000000000b5';
update public.members set name = repeat(chr(2), 100)
where id = '00000000-0000-4000-a000-0000000000e1';
select pg_temp.send_back_as('00000000-0000-4000-a000-0000000000e1',
  '00000000-0000-4000-a100-0000000000b5', repeat(chr(3), 5000));
select is(
  (select octet_length(o.payload::text) <= 4096
          and char_length(o.payload ->> 'note_excerpt') between 1 and 600
   from public.email_outbox o where o.task_id = '00000000-0000-4000-a100-0000000000b5'),
  true, 'control characters shrink the excerpt until the payload fits, and the send back succeeds');

select is(
  (select t."column"::text from public.tasks t where t.id = '00000000-0000-4000-a100-0000000000b5'),
  'doing', 'the pathological send back moved the task to Doing');

update public.members set name = 'Head Layout'
where id = '00000000-0000-4000-a000-0000000000e1';

-- Rows exist inside the caller's transaction (one savepoint, then rolled back).

savepoint sp;
select pg_temp.new_task('00000000-0000-4000-a100-0000000000b6', 'for_review');
select pg_temp.new_slot('00000000-0000-4000-a100-0000000000b6', '00000000-0000-4000-a000-0000000000e2', 'writer');
select pg_temp.send_back_as('00000000-0000-4000-a000-0000000000e1',
  '00000000-0000-4000-a100-0000000000b6', 'Again.');
select is(
  (select count(*)::int from public.email_outbox
   where task_id = '00000000-0000-4000-a100-0000000000b6'),
  1, 'the row exists in the command''s own transaction');
rollback to savepoint sp;
select is(
  (select count(*)::int from public.email_outbox
   where task_id = '00000000-0000-4000-a100-0000000000b6'),
  0, 'and rolls back with it');

-- Claim order: reminder, then sent_back, then a not-selected decision.

delete from public.email_outbox;
select private.enqueue_email('decision', '00000000-0000-4000-a000-0000000000e2',
  'pgtap_template', '{}', 'pgtap:z-decision', '{}', false);
select private.enqueue_email('sent_back', '00000000-0000-4000-a000-0000000000e2',
  'sent_back', '{}', 'pgtap:y-sent-back', '{}', true);
select private.enqueue_email('reminder', '00000000-0000-4000-a000-0000000000e2',
  'pgtap_template', '{}', 'pgtap:x-reminder', '{}', false);

select is(
  (select array_agg(c.dedupe_key)
   from public.claim_email_batch(10, 100, 3000, 30) c),
  array['pgtap:x-reminder', 'pgtap:y-sent-back', 'pgtap:z-decision'],
  'a claim takes the reminder, then the sent back email, then the not-selected decision');

-- Quota: a queued sent_back row counts.

delete from public.email_outbox;
select private.enqueue_email('sent_back', '00000000-0000-4000-a000-0000000000e2',
  'sent_back', '{}', 'pgtap:quota', '{}', true);
select pg_temp.as_caller('00000000-0000-4000-a000-0000000000e6');
select is(
  (select s.queued from public.email_quota_status(100, 3000, 30) s),
  1, 'email_quota_status counts a queued sent_back row');
set local role postgres;

-- Pins and grants.

select results_eq(
  $$ select p.proname::text collate "default", p.prosecdef,
            pg_get_userbyid(p.proowner)::text collate "default",
            p.proconfig::text[] collate "default"
     from pg_proc p
     where p.oid in (
       'private.task_on_it_holders(uuid)'::regprocedure,
       'private.email_send_check_sent_back(uuid)'::regprocedure)
     order by 1 $$,
  $$ values ('email_send_check_sent_back', true, 'postgres', array['search_path=""']),
            ('task_on_it_holders', true, 'postgres', array['search_path=""']) $$,
  'the holders query and the check are definer, owned by postgres, with an empty search_path');

select is(
  (select count(*)::int from pg_proc p
   where p.oid in (
     'private.task_on_it_holders(uuid)'::regprocedure,
     'private.email_send_check_sent_back(uuid)'::regprocedure)
     and p.provolatile = 's'),
  2, 'both are stable');

select is(
  (select pg_get_functiondef('private.task_on_it_holders(uuid)'::regprocedure)
     !~* 'for\s+update'),
  true, 'the holders query takes no lock');

select is(
  (select p.proconfig is not distinct from array['search_path=""']
   from pg_proc p
   where p.oid = 'private.sent_back_email_payload(uuid, text, text, text, text)'::regprocedure),
  true, 'the payload builder pins an empty search_path');

select is(
  (select count(*)::int
   from unnest(array['anon', 'authenticated']) r,
        unnest(array[
          'private.task_on_it_holders(uuid)',
          'private.sent_back_email_payload(uuid, text, text, text, text)',
          'private.email_send_check_sent_back(uuid)']) f
   where has_function_privilege(r, f, 'EXECUTE')),
  0, 'anon and authenticated cannot run the three helpers');

select is(
  pg_temp.attempt_as('00000000-0000-4000-a000-0000000000e1',
    $q$ select private.task_on_it_holders('00000000-0000-4000-a100-0000000000b1') $q$),
  '42501 permission denied for function task_on_it_holders',
  'a signed-in member cannot call the holders query');

select is(
  pg_temp.attempt_as('00000000-0000-4000-a000-0000000000e6',
    $q$ select private.email_send_check_sent_back('00000000-0000-4000-a900-000000000000') $q$),
  '42501 permission denied for function email_send_check_sent_back',
  'an admin cannot call the check');

select is(
  has_function_privilege('service_role', 'private.email_send_check_sent_back(uuid)', 'EXECUTE')
  or has_function_privilege('service_role', 'private.task_on_it_holders(uuid)', 'EXECUTE'),
  false, 'service_role cannot call the helpers either');

select * from finish();
rollback;
