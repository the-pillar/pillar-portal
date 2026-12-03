-- tasks_sent_back_email: the Sent back email (ticket 5; spine AD-9).
--
-- - `private.task_on_it_holders` lists the active members holding an On it
--   slot on a task: a stable read, no lock (every slot writer holds the task
--   lock, and the sender of a send back already does).
-- - `private.sent_back_email_payload` builds the frozen payload, with a note
--   excerpt of at most 600 code points that shrinks until the payload fits
--   the outbox's 4,096-byte cap.
-- - `private.email_send_check_sent_back` drops a queued row once the send
--   back no longer stands.
-- - `public.send_back_task` queues one `sent_back` row per holder other than
--   the approver who sent it back, in the command's transaction. Its body still takes exactly one lock and never
--   mentions `task_assignments`.

create function private.task_on_it_holders(p_task_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct a.member_id
  from public.task_assignments a
  where a.task_id = p_task_id
    and a.state = 'on_it'
    and private.is_member_active(a.member_id)
$$;

create function private.sent_back_email_payload(
  p_task_id uuid,
  p_title text,
  p_by_name text,
  p_note text,
  p_at_text text
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_keep integer := case when char_length(p_note) > 600 then 599
                         else char_length(p_note) end;
  v_cut boolean := char_length(p_note) > 600;
  v_payload jsonb;
begin
  loop
    v_payload := jsonb_build_object(
      'task_id', p_task_id,
      'title', p_title,
      'by_name', p_by_name,
      'note_excerpt',
        case when v_cut then left(p_note, v_keep) || '…' else p_note end,
      'revision_note_at', p_at_text
    );
    exit when octet_length(v_payload::text) <= 4096 or v_keep <= 0;
    -- Control characters escape to six bytes each: cut the excerpt harder.
    v_keep := greatest(v_keep - 100, 0);
    v_cut := true;
  end loop;
  return v_payload;
end;
$$;

create function private.email_send_check_sent_back(p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.email_outbox%rowtype;
  v_task public.tasks%rowtype;
begin
  select o.* into v_row from public.email_outbox o where o.id = p_id;
  if not found then
    return 'sent_back.row_gone';
  end if;

  if not private.is_member_active(v_row.recipient_member_id) then
    return 'sent_back.member_inactive';
  end if;

  select t.* into v_task
  from public.tasks t
  where t.id = v_row.task_id
    and t.deleted_at is null
    and t."column" <> 'done';
  if not found then
    return 'sent_back.task_gone';
  end if;

  if v_task."column" <> 'doing' then
    return 'sent_back.task_moved';
  end if;

  if v_task.revision_note_at is null
    or v_task.revision_note_at is distinct from
      (v_row.payload ->> 'revision_note_at')::timestamptz
  then
    return 'sent_back.superseded';
  end if;

  if not exists (
    select 1
    from public.task_assignments a
    where a.task_id = v_task.id
      and a.member_id = v_row.recipient_member_id
      and a.state = 'on_it'
  ) then
    return 'sent_back.slot_closed';
  end if;

  return null;
end;
$$;

revoke all on function
  private.task_on_it_holders(uuid),
  private.sent_back_email_payload(uuid, text, text, text, text),
  private.email_send_check_sent_back(uuid)
from public, anon, authenticated;

create or replace function public.send_back_task(task_id uuid, note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_op uuid := gen_random_uuid();
  v_task_id uuid;
  v_title text;
  v_note text;
  v_at timestamptz;
  v_at_text text;
  v_by_name text;
  v_holder uuid;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  select t.id, t.title into v_task_id, v_title
  from public.tasks t
  where t.id = send_back_task.task_id and t.deleted_at is null
  for update;

  if v_task_id is null then
    raise exception using errcode = 'P0001', message = 'tasks.not_found';
  end if;

  if not private.can_review_task(v_task_id) then
    raise exception using errcode = 'P0001', message =
      case when private.is_task_approver(v_task_id)
        then 'tasks.stale' else 'tasks.not_approver' end;
  end if;

  v_note := regexp_replace(
    coalesce(send_back_task.note, ''),
    '^[[:space:]]+|[[:space:]]+$', '', 'g'
  );

  if v_note = '' or char_length(v_note) > 5000 then
    raise exception using errcode = 'P0001', message = 'tasks.invalid_note';
  end if;

  update public.tasks t
  set "column" = 'doing',
      revision_note = v_note,
      revision_note_by = v_actor,
      revision_note_at = now(),
      updated_at = now()
  where t.id = v_task_id
  returning t.revision_note_at into v_at;

  perform private.log_activity(v_op, 'task', v_task_id, v_actor, 'sent_back');

  v_at_text := to_char(
    v_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
  );
  select m.name into v_by_name from public.members m where m.id = v_actor;

  -- The approver who sent it back is told nothing, even when they hold a slot.
  for v_holder in
    select h from private.task_on_it_holders(v_task_id) h where h <> v_actor
  loop
    perform private.enqueue_email(
      'sent_back',
      v_holder,
      'sent_back',
      private.sent_back_email_payload(
        v_task_id, v_title, v_by_name, v_note, v_at_text
      ),
      'sent_back:' || v_task_id || ':' || v_holder || ':' || v_at_text,
      jsonb_build_object('task_id', v_task_id),
      true
    );
  end loop;
end;
$$;
