-- tasks_wider_approvers: wider approvers and an automatic Doing (ticket 18).
--
-- - `private.is_task_approver` is the owning head, any `approves_any_task`
--   holder, or the task's creator, each only while an active
--   `editorial_admin`, and false for a deleted task. Every approver command,
--   read, queue and count follows from it.
-- - `public.respond_to_slot` moves a To Do task to Doing on I'm on it, logged
--   `moved_to_doing` under the same op after `slot_on_it`. Rebuilt from
--   members_onboarding; the grant survives.
-- - `private.tasks_due_for_reminder` skips For Review, and
--   `private.email_send_check_reminder` drops a queued reminder for a task
--   that has since gone to For Review (`reminder.for_review`).

create or replace function private.is_task_approver(p_task_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.tasks t
    join public.members m on m.id = (select auth.uid())
    where t.id = p_task_id
      and t.deleted_at is null
      and private.is_member_active(m.id)
      and m.role = 'editorial_admin'
      and (
        t.created_by = m.id
        or exists (
          select 1
          from public.member_positions mp
          join public.positions p on p.id = mp.position
          where mp.member_id = m.id
            and (
              p.approves_any_task
              or p.heads_section_id = t.owning_section_id
              or p.heads_desk_id = t.owning_desk_id
            )
        )
      )
  )
$$;

create or replace function public.respond_to_slot(
  slot_id uuid,
  response public.slot_state,
  reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_op uuid := gen_random_uuid();
  v_slot_id uuid;
  v_task_id uuid;
  v_column public.task_column;
  v_reason text;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  select a.id into v_slot_id
  from public.task_assignments a
  where a.id = respond_to_slot.slot_id
  for update;

  if v_slot_id is null then
    raise exception using errcode = 'P0001', message = 'tasks.not_found';
  end if;

  -- Lock the task too, as hand_back_slot does, so a Mark done can't commit
  -- between the check below and the write. A deleted task is missing.
  select t.id, t."column" into v_task_id, v_column
  from public.tasks t
  join public.task_assignments a on a.task_id = t.id
  where a.id = v_slot_id
    and t.deleted_at is null
  for update of t;

  if v_task_id is null then
    raise exception using errcode = 'P0001', message = 'tasks.not_found';
  end if;

  if respond_to_slot.response is null
    or respond_to_slot.response not in ('on_it', 'needs_reassignment')
    or not private.can_respond_to_slot(v_slot_id)
  then
    raise exception using errcode = 'P0001', message = 'tasks.not_allowed';
  end if;

  update public.task_assignments a
  set state = respond_to_slot.response,
      updated_at = now()
  where a.id = v_slot_id;

  perform private.close_first_run(v_actor);

  v_reason := nullif(
    regexp_replace(
      coalesce(respond_to_slot.reason, ''),
      '^[[:space:]]+|[[:space:]]+$', '', 'g'
    ),
    ''
  );

  if respond_to_slot.response = 'needs_reassignment' and v_reason is not null then
    insert into public.assignment_reasons (assignment_id, reason)
    values (v_slot_id, v_reason)
    on conflict (assignment_id) do update
      set reason = excluded.reason,
          updated_at = now();
  else
    delete from public.assignment_reasons r
    where r.assignment_id = v_slot_id;
  end if;

  perform private.log_activity(
    v_op, 'task_assignment', v_slot_id, v_actor,
    'slot_' || respond_to_slot.response::text
  );

  -- An I'm on it on a To Do task starts the work: the same write as
  -- move_task's, versioned by the stamp trigger.
  if respond_to_slot.response = 'on_it' and v_column = 'to_do' then
    update public.tasks t
    set "column" = 'doing',
        revision_note = null,
        revision_note_by = null,
        revision_note_at = null,
        updated_at = now()
    where t.id = v_task_id;

    perform private.log_activity(
      v_op, 'task', v_task_id, v_actor, 'moved_to_doing'
    );
  end if;
end;
$$;

create or replace function private.tasks_due_for_reminder(
  p_now timestamptz default now()
)
returns table (
  task_id uuid,
  member_id uuid,
  due_at timestamptz,
  title text,
  roles text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, a.member_id, t.due_at, t.title,
         array_agg(a.role::text order by a.role::text)
  from public.tasks t
  join public.task_assignments a on a.task_id = t.id
  where t.deleted_at is null
    and t."column" not in ('done', 'for_review')
    and a.state in ('awaiting_response', 'on_it')
    and t.due_at > p_now
    and t.due_at < (
      (date_trunc('day', p_now at time zone 'Asia/Manila') + interval '1 day'
        + interval '9 hours') at time zone 'Asia/Manila'
    )
    and private.is_member_active(a.member_id)
  group by t.id, a.member_id, t.due_at, t.title
$$;

create or replace function private.email_send_check_reminder(p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.email_outbox%rowtype;
  v_task public.tasks%rowtype;
  v_due timestamptz;
begin
  select o.* into v_row from public.email_outbox o where o.id = p_id;
  if not found then
    return 'reminder.row_gone';
  end if;

  if not private.is_member_active(v_row.recipient_member_id) then
    return 'reminder.member_inactive';
  end if;

  select t.* into v_task
  from public.tasks t
  where t.id = v_row.task_id
    and t.deleted_at is null
    and t."column" <> 'done';
  if not found then
    return 'reminder.task_gone';
  end if;

  if v_task."column" = 'for_review' then
    return 'reminder.for_review';
  end if;

  if not exists (
    select 1
    from public.task_assignments a
    where a.task_id = v_task.id
      and a.member_id = v_row.recipient_member_id
      and a.state in ('awaiting_response', 'on_it')
  ) then
    return 'reminder.slot_closed';
  end if;

  v_due := (v_row.payload ->> 'due_at')::timestamptz;
  if v_due is null
    or date_trunc('milliseconds', v_task.due_at) <> v_due
  then
    return 'reminder.due_changed';
  end if;

  if v_task.due_at <= now() then
    return 'reminder.past_due';
  end if;

  return null;
end;
$$;
