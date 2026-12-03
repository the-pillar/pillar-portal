-- email_sent_back_priority: `sent_back` shares report_notice's priority 4.
-- Regenerated from email_outbox's `private.enqueue_email`, changing only the
-- priority case.

create or replace function private.enqueue_email(
  kind public.email_kind,
  recipient_member_id uuid,
  template text,
  payload jsonb,
  dedupe_key text,
  refs jsonb default '{}'::jsonb,
  requires_action boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task_id uuid;
  v_priority smallint;
  v_id uuid;
begin
  if exists (
    select 1
    from jsonb_object_keys(coalesce(enqueue_email.refs, '{}'::jsonb)) k
    where k <> 'task_id'
  ) then
    raise exception using errcode = 'P0001', message = 'email.unknown_ref';
  end if;

  v_task_id := (coalesce(enqueue_email.refs, '{}'::jsonb) ->> 'task_id')::uuid;

  v_priority := case
    when enqueue_email.kind = 'reminder' then 1
    when enqueue_email.kind = 'decision'
      and coalesce(enqueue_email.requires_action, false) then 2
    when enqueue_email.kind in ('confirmation', 'status_code') then 3
    when enqueue_email.kind in ('report_notice', 'sent_back') then 4
    else 5
  end;

  insert into public.email_outbox (
    kind, recipient_member_id, template, payload, dedupe_key, task_id,
    requires_action, priority
  )
  values (
    enqueue_email.kind,
    enqueue_email.recipient_member_id,
    enqueue_email.template,
    coalesce(enqueue_email.payload, '{}'::jsonb),
    enqueue_email.dedupe_key,
    v_task_id,
    coalesce(enqueue_email.requires_action, false),
    v_priority
  )
  on conflict on constraint email_outbox_dedupe_key_unique do nothing
  returning email_outbox.id into v_id;

  return v_id;
end;
$$;

revoke all on function
  private.enqueue_email(public.email_kind, uuid, text, jsonb, text, jsonb, boolean)
from public, anon, authenticated;
