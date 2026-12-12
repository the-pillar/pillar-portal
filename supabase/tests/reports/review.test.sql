-- Report review (Story 6.5): accept_report, send_back_report,
-- report_review_capabilities and the report_notice email. Far-future term;
-- real rows are cleared inside the transaction so it passes on staging data.
-- Everything rolls back.

begin;

set local role postgres;
set local search_path = "$user", public, extensions;

select plan(45);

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
  p_id uuid, p_member uuid, p_status text, p_tag text
)
returns uuid
language sql as $$
  insert into public.accomplishment_reports (
    id, member_id, term_id, status, file_path, file_name, file_mime, file_size,
    desk_id, position_ids, created_by, updated_by)
  values (p_id, p_member, '00000000-0000-4000-e500-0000000000f1', p_status::public.report_status,
          '00000000-0000-4000-e500-0000000000f1/' || p_member::text || '/rv-' || p_tag || '.pdf',
          'rv-' || p_tag || '.pdf', 'application/pdf', 1000,
          'layout', array['staff_layout_artist'], p_member, p_member)
  returning id
$$;

create function pg_temp.state(p_id uuid)
returns text
language sql as $$
  select r.status::text || '/' || r.file_version::text
  from public.accomplishment_reports r where r.id = p_id
$$;


create function pg_temp.m(n int) returns uuid language sql as
$$ select ('00000000-0000-4000-e500-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.r(n int) returns uuid language sql as
$$ select ('00000000-0000-4000-e501-' || lpad(n::text, 12, '0'))::uuid $$;

-- The outbox row for a report (the newest).
create function pg_temp.row_for(p_report uuid)
returns public.email_outbox
language sql as $$
  select o from public.email_outbox o
  where o.payload ->> 'report_id' = p_report::text
  order by o.created_at desc limit 1
$$;

-- m01 Managing Editor (reviewer), m02 Sports Editor (admin), m03 staff, m04
-- pending, m05..m11 staff owners, m06 deactivated.
select pg_temp.new_member('00000000-0000-4000-e500-000000000001'::uuid, 'rv-top@example.com', 'managing_editor');
select pg_temp.new_member('00000000-0000-4000-e500-000000000002'::uuid, 'rv-admin@example.com', 'sports_editor');
select pg_temp.new_member('00000000-0000-4000-e500-000000000003'::uuid, 'rv-staff@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e500-000000000004'::uuid, 'rv-pending@example.com', null);
select pg_temp.new_member('00000000-0000-4000-e500-000000000005'::uuid, 'rv-s5@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e500-000000000006'::uuid, 'rv-gone@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e500-000000000007'::uuid, 'rv-s7@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e500-000000000008'::uuid, 'rv-s8@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e500-000000000009'::uuid, 'rv-s9@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e500-000000000010'::uuid, 'rv-s10@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e500-000000000011'::uuid, 'rv-s11@example.com', 'staff_layout_artist');
select pg_temp.new_member('00000000-0000-4000-e500-000000000012'::uuid, 'rv-declined@example.com', null);
select pg_temp.new_member('00000000-0000-4000-e500-000000000013'::uuid, 'rv-former@example.com', 'sports_editor');
update public.members set deactivated_at = now() where id = '00000000-0000-4000-e500-000000000006'::uuid;
update public.members set declined_at = now() where id = '00000000-0000-4000-e500-000000000012'::uuid;
update public.members set deactivated_at = now() where id = '00000000-0000-4000-e500-000000000013'::uuid;

update public.terms set is_current = false where is_current;
delete from public.email_outbox;
delete from public.upload_intents;
delete from public.report_exports;
delete from public.accomplishment_reports;
insert into public.terms (id, academic_year, semester, is_current, opens_at, closes_at) values
  ('00000000-0000-4000-e500-0000000000f1', '2096-2097', '1st_sem', true, now() - interval '1 day', now() + interval '1 day');

-- r1 submitted, r2 accepted, r3 needs revision (with a note), r4 the
-- reviewer's own, r5 submitted (deactivated owner), r6 and r7 submitted,
-- r8 and r9 submitted (long notes).
select pg_temp.seed_report('00000000-0000-4000-e501-000000000001'::uuid, '00000000-0000-4000-e500-000000000003'::uuid, 'submitted', 'r1');
select pg_temp.seed_report('00000000-0000-4000-e501-000000000002'::uuid, '00000000-0000-4000-e500-000000000005'::uuid, 'accepted', 'r2');
select pg_temp.seed_report('00000000-0000-4000-e501-000000000003'::uuid, '00000000-0000-4000-e500-000000000007'::uuid, 'needs_revision', 'r3');
update public.accomplishment_reports
set revision_note = 'Old note', revision_note_by = '00000000-0000-4000-e500-000000000001'::uuid, revision_note_at = now()
where id = '00000000-0000-4000-e501-000000000003'::uuid;
select pg_temp.seed_report('00000000-0000-4000-e501-000000000004'::uuid, '00000000-0000-4000-e500-000000000001'::uuid, 'submitted', 'r4');
select pg_temp.seed_report('00000000-0000-4000-e501-000000000005'::uuid, '00000000-0000-4000-e500-000000000006'::uuid, 'submitted', 'r5');
select pg_temp.seed_report('00000000-0000-4000-e501-000000000006'::uuid, '00000000-0000-4000-e500-000000000008'::uuid, 'submitted', 'r6');
select pg_temp.seed_report('00000000-0000-4000-e501-000000000007'::uuid, '00000000-0000-4000-e500-000000000009'::uuid, 'submitted', 'r7');
select pg_temp.seed_report('00000000-0000-4000-e501-000000000008'::uuid, '00000000-0000-4000-e500-000000000010'::uuid, 'submitted', 'r8');
select pg_temp.seed_report('00000000-0000-4000-e501-000000000009'::uuid, '00000000-0000-4000-e500-000000000011'::uuid, 'submitted', 'r9');

-- Capabilities.
select is(
  pg_temp.run_as('00000000-0000-4000-e500-000000000001'::uuid, $$
    select string_agg(
      (select right(report_id::text, 1)) || ':' || can_accept || ':' || can_send_back,
      ',' order by report_id)
    from public.report_review_capabilities(
      array['00000000-0000-4000-e501-000000000001'::uuid, '00000000-0000-4000-e501-000000000002'::uuid, '00000000-0000-4000-e501-000000000003'::uuid, '00000000-0000-4000-e501-000000000004'::uuid]) $$),
  '1:true:true,2:false:true,3:false:false,4:false:false',
  'capabilities: submitted offers both, accepted only Send back, needs revision and own nothing');
select is(
  pg_temp.run_as('00000000-0000-4000-e500-000000000002'::uuid, $$
    select can_accept::text || can_send_back::text
    from public.report_review_capabilities(array['00000000-0000-4000-e501-000000000001'::uuid]) $$),
  'truetrue', 'an admin who is not a top editor may review');
select is(
  pg_temp.run_as('00000000-0000-4000-e500-000000000003'::uuid, $$
    select can_accept::text || can_send_back::text
    from public.report_review_capabilities(array['00000000-0000-4000-e501-000000000001'::uuid]) $$),
  'falsefalse', 'staff reading their own report are offered nothing');
select is(
  pg_temp.run_as('00000000-0000-4000-e500-000000000004'::uuid, $$
    select count(*)::text from public.report_review_capabilities(array['00000000-0000-4000-e501-000000000001'::uuid]) $$),
  '0', 'a pending member reads no row');

-- A declined member and a deactivated former admin are not active.
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000012'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000001'::uuid, 1) $$),
  'P0001 auth.not_active', 'accept: a declined caller is not active');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000012'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000001'::uuid, 'x', 1) $$),
  'P0001 auth.not_active', 'send back: a declined caller is not active');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000013'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000001'::uuid, 1) $$),
  'P0001 auth.not_active', 'accept: a deactivated former admin is not active');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000013'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000001'::uuid, 'x', 1) $$),
  'P0001 auth.not_active', 'send back: a deactivated former admin is not active');
select is(
  pg_temp.run_as('00000000-0000-4000-e500-000000000012'::uuid, $$
    select count(*)::text from public.report_review_capabilities(array['00000000-0000-4000-e501-000000000001'::uuid]) $$),
  '0', 'capabilities offer a declined member nothing');
select is(
  pg_temp.run_as('00000000-0000-4000-e500-000000000013'::uuid, $$
    select count(*)::text from public.report_review_capabilities(array['00000000-0000-4000-e501-000000000001'::uuid]) $$),
  '0', 'capabilities offer a deactivated former admin nothing');

-- Refusals, in order.
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000004'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000001'::uuid, 1) $$),
  'P0001 auth.not_active', 'accept: a pending caller is not active');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000004'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000001'::uuid, 'x', 1) $$),
  'P0001 auth.not_active', 'send back: a pending caller is not active');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000003'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000001'::uuid, 1) $$),
  'P0001 reports.not_admin', 'accept: staff are refused');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000003'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-0000000000ff', 'x', 1) $$),
  'P0001 reports.not_admin', 'not_admin comes before not_found');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-0000000000ff', 1) $$),
  'P0001 reports.not_found', 'an unknown report');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000004'::uuid, 99) $$),
  'P0001 reports.own_report', 'own_report comes before stale');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000001'::uuid, '', 2) $$),
  'P0001 reports.stale', 'stale comes before the note');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000002'::uuid, 2) $$),
  'P0001 reports.stale', 'stale comes before not_reviewable');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000002'::uuid, 1) $$),
  'P0001 reports.not_reviewable', 'accepting an accepted report');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000003'::uuid, '', 1) $$),
  'P0001 reports.not_reviewable', 'sending back a Needs revision report, before the note');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000003'::uuid, 1) $$),
  'P0001 reports.not_reviewable', 'accepting a Needs revision report');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000001'::uuid, E'  \n ', 1) $$),
  'P0001 reports.invalid_note', 'a blank note');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000001'::uuid, null, 1) $$),
  'P0001 reports.invalid_note', 'a null note');
select is(
  pg_temp.attempt('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000001'::uuid, repeat('x', 5001), 1) $$),
  'P0001 reports.invalid_note', 'a note over 5,000 characters');
select is(
  pg_temp.state('00000000-0000-4000-e501-000000000001'::uuid) || ' ' || (select count(*) from public.email_outbox)::text,
  'submitted/1 0', 'no refusal changed the report or queued an email');

-- Accept.
select pg_temp.run_as('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000001'::uuid, 1)::text $$);
select is(pg_temp.state('00000000-0000-4000-e501-000000000001'::uuid), 'accepted/1', 'accept: submitted becomes accepted');
select is(
  (select count(*)::int from public.activity a
   where a.entity_type = 'report' and a.entity_id = '00000000-0000-4000-e501-000000000001'::uuid
     and a.action = 'accepted' and a.actor_id = '00000000-0000-4000-e500-000000000001'::uuid),
  1, 'accept is logged');
select is((select count(*)::int from public.email_outbox), 0, 'accepting sends nothing');

-- An admin who is not a top editor accepts too.
select pg_temp.run_as('00000000-0000-4000-e500-000000000002'::uuid, $$ select public.accept_report('00000000-0000-4000-e501-000000000007'::uuid, 1)::text $$);
select is(pg_temp.state('00000000-0000-4000-e501-000000000007'::uuid), 'accepted/1', 'any admin may accept');

-- Send back from Accepted: the note is trimmed, its author and time stored.
select pg_temp.run_as('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000002'::uuid, E'  Missing: signature\non page 2  ', 1)::text $$);
select is(
  (select r.status::text || '|' || r.revision_note || '|' || (r.revision_note_by = '00000000-0000-4000-e500-000000000001'::uuid)::text
          || '|' || (r.revision_note_at is not null)::text
   from public.accomplishment_reports r where r.id = '00000000-0000-4000-e501-000000000002'::uuid),
  E'needs_revision|Missing: signature\non page 2|true|true',
  'send back from accepted: trimmed note, author and time');
select is(
  (select count(*)::int from public.activity a
   where a.entity_type = 'report' and a.entity_id = '00000000-0000-4000-e501-000000000002'::uuid and a.action = 'sent_back'),
  1, 'send back is logged');
select is(
  (select jsonb_build_array(o.kind::text, o.template, o.status::text, o.priority,
            o.recipient_member_id = '00000000-0000-4000-e500-000000000005'::uuid, o.task_id is null,
            o.dedupe_key = 'report_notice:' || '00000000-0000-4000-e501-000000000002'::uuid || ':' || (o.payload ->> 'revision_note_at'))
   from public.email_outbox o where o.payload ->> 'report_id' = '00000000-0000-4000-e501-000000000002'::uuid::text),
  '["report_notice","report_notice","queued",4,true,true,true]'::jsonb,
  'one queued report_notice row, priority 4, to the owner, with the dedupe key');
select is(
  (select jsonb_build_array(o.payload ->> 'school_year', o.payload ->> 'semester',
            o.payload ->> 'by_name', o.payload ->> 'note_excerpt',
            (o.payload ->> 'revision_note_at') ~ '\.\d{6}Z$',
            (o.payload ->> 'revision_note_at')::timestamptz = r.revision_note_at)
   from public.email_outbox o
   join public.accomplishment_reports r on r.id = '00000000-0000-4000-e501-000000000002'::uuid
   where o.payload ->> 'report_id' = '00000000-0000-4000-e501-000000000002'::uuid::text),
  jsonb_build_array('2096-2097', '1st_sem',
    (select name from public.members where id = '00000000-0000-4000-e500-000000000001'::uuid),
    E'Missing: signature\non page 2', true, true),
  'the payload freezes the semester, the reviewer, the note and its time');
select is(pg_temp.state('00000000-0000-4000-e501-000000000002'::uuid), 'needs_revision/1', 'the version is unchanged');

-- Send back from Submitted.
select pg_temp.run_as('00000000-0000-4000-e500-000000000002'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000006'::uuid, 'Add proof', 1)::text $$);
select is(pg_temp.state('00000000-0000-4000-e501-000000000006'::uuid), 'needs_revision/1', 'send back: submitted becomes needs revision');

-- Payload cap with a 5,000-character note, and with control characters.
select pg_temp.run_as('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000008'::uuid, repeat('x', 5000), 1)::text $$);
select is(
  (select jsonb_build_array(char_length(o.payload ->> 'note_excerpt'),
            right(o.payload ->> 'note_excerpt', 1),
            octet_length(o.payload::text) <= 4096)
   from public.email_outbox o where o.payload ->> 'report_id' = '00000000-0000-4000-e501-000000000008'::uuid::text),
  '[600, "…", true]'::jsonb, 'a 5,000-character note is excerpted to 600 characters');
select pg_temp.run_as('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000009'::uuid, repeat(chr(1), 5000), 1)::text $$);
select is(
  (select octet_length(o.payload::text) <= 4096
          and char_length(o.payload ->> 'note_excerpt') between 1 and 600
   from public.email_outbox o where o.payload ->> 'report_id' = '00000000-0000-4000-e501-000000000009'::uuid::text),
  true, 'control characters shrink the excerpt until the payload fits');

-- Send-time check.
select is(private.email_send_check_report_notice((pg_temp.row_for('00000000-0000-4000-e501-000000000002'::uuid)).id), null,
  'the check sends a row whose report still needs revision with that note');
select is(private.email_send_check_report_notice('00000000-0000-4000-e900-000000000000'),
  'report_notice.row_gone', 'the check drops a row that is gone');

select pg_temp.run_as('00000000-0000-4000-e500-000000000001'::uuid, $$ select public.send_back_report('00000000-0000-4000-e501-000000000005'::uuid, 'Fix it', 1)::text $$);
select is(private.email_send_check_report_notice((pg_temp.row_for('00000000-0000-4000-e501-000000000005'::uuid)).id),
  'report_notice.member_inactive', 'a deactivated owner: recorded, dropped at send');
select is(pg_temp.state('00000000-0000-4000-e501-000000000005'::uuid), 'needs_revision/1', 'the send back was still recorded');

-- Re-uploaded before the drain: what record_report_file writes.
update public.accomplishment_reports
set status = 'submitted', file_version = file_version + 1,
    revision_note = null, revision_note_by = null, revision_note_at = null
where id = '00000000-0000-4000-e501-000000000006'::uuid;
select is(private.email_send_check_report_notice((pg_temp.row_for('00000000-0000-4000-e501-000000000006'::uuid)).id),
  'report_notice.superseded', 'a re-upload before the drain drops the row');
update public.accomplishment_reports
set revision_note_at = revision_note_at + interval '1 second'
where id = '00000000-0000-4000-e501-000000000008'::uuid;
select is(private.email_send_check_report_notice((pg_temp.row_for('00000000-0000-4000-e501-000000000008'::uuid)).id),
  'report_notice.superseded', 'a newer note drops the older row');

-- Grants and shape.
select is(
  (select bool_or(has_function_privilege('service_role', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE'))
   from unnest(array[
     'public.accept_report(uuid, integer)',
     'public.send_back_report(uuid, text, integer)',
     'public.report_review_capabilities(uuid[])',
     'private.report_review_allowed(uuid, text)',
     'private.report_notice_payload(uuid, text, text, text, text, text)',
     'private.email_send_check_report_notice(uuid)']) f),
  false, 'anon and service_role execute none of the new functions (the rule included)');
select is(
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=""'])
   from pg_proc p
   where p.oid in ('public.accept_report(uuid, integer)'::regprocedure,
                   'public.send_back_report(uuid, text, integer)'::regprocedure,
                   'private.report_review_allowed(uuid, text)'::regprocedure)),
  true, 'the commands and the rule are definer with an empty search_path');

select * from finish();
rollback;
