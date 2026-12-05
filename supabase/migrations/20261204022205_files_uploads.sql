-- files_uploads: the private `reports` bucket, upload intents and the storage
-- budget (Story 6.2, AD-10).
--
-- A member asks `authorize_upload` for an upload: it checks the budget under an
-- advisory lock, asks the owning slice whether the member may upload
-- (`private.reports_can_upload`, the same helper `can_create_report` uses) and
-- writes an intent that holds a size reservation for 2 hours. The browser
-- PUTs the bytes to `staging/<upload_id>`; the server validates them and calls
-- `mark_upload_validated` (service_role only, so a member can never record an
-- unchecked file), then the owning slice's record command calls
-- `private.consume_upload`. Clients write no table and no storage object.

create type public.upload_purpose as enum ('report');
create type public.upload_status as enum ('authorized', 'validated', 'recorded');

-- Private, 10 MB, PDF and DOCX only. No client INSERT/UPDATE/DELETE policy
-- exists on storage.objects: the secret-key client writes, and reads go
-- through the owning slice's SELECT policy.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'reports',
  'reports',
  false,
  10485760,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do nothing;

create table public.upload_intents (
  id uuid primary key default gen_random_uuid(),
  purpose public.upload_purpose not null,
  owner_id uuid not null references public.members (id),
  term_id uuid references public.terms (id),
  file_name text not null
    constraint upload_intents_file_name_length
      check (char_length(file_name) between 1 and 255),
  declared_size bigint not null
    constraint upload_intents_declared_size_range
      check (declared_size between 1 and 10485760),
  declared_type text not null,
  file_mime text,
  file_size bigint,
  file_path text,
  status public.upload_status not null default 'authorized',
  expires_at timestamptz not null default now() + interval '2 hours',
  created_at timestamptz not null default now()
);

create index upload_intents_owner_idx on public.upload_intents (owner_id);
create index upload_intents_created_idx on public.upload_intents (created_at);

alter table public.upload_intents enable row level security;

-- AD-19: an intent is readable by its owner.
create policy upload_intents_select_owner
  on public.upload_intents
  for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    and (select private.is_active_member())
  );

grant select on public.upload_intents to authenticated;
revoke all on table public.upload_intents from service_role;

-- Bytes counted against the 400 MB budget: every object in the bucket except
-- a staging object whose intent is still live (that upload is covered by its
-- reservation), plus the reservations of unexpired authorized and validated
-- intents. A staging object left after its intent expired counts until the
-- daily sweep deletes it. No grant: the commands and the owner call it.
create function private.files_bytes_used()
returns bigint
language sql
security definer
stable
set search_path = ''
as $$
  select
    coalesce((
      select sum((o.metadata ->> 'size')::bigint)
      from storage.objects o
      where o.bucket_id = 'reports'
        and not (
          o.name like 'staging/%'
          and exists (
            select 1
            from public.upload_intents i
            where i.id::text = substr(o.name, 9)
              and i.status in ('authorized', 'validated')
              and i.expires_at > now()
          )
        )
    ), 0)
    + coalesce((
      select sum(i.declared_size)
      from public.upload_intents i
      where i.status in ('authorized', 'validated')
        and i.expires_at > now()
    ), 0)
$$;

revoke all on function private.files_bytes_used()
  from public, anon, authenticated, service_role;

-- Starts an upload: budget, then the owning slice's permission and window.
create function public.authorize_upload(
  purpose public.upload_purpose,
  declared_size bigint,
  declared_type text,
  file_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_purpose public.upload_purpose := authorize_upload.purpose;
  v_size bigint := authorize_upload.declared_size;
  v_type text := authorize_upload.declared_type;
  v_name text := authorize_upload.file_name;
  v_term uuid;
  v_id uuid;
  c_budget constant bigint := 400 * 1024 * 1024;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  if v_purpose is null or v_name is null
     or char_length(v_name) not between 1 and 255 then
    raise exception using errcode = 'P0001', message = 'files.wrong_type';
  end if;

  if v_type is null or v_type not in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) then
    raise exception using errcode = 'P0001', message = 'files.wrong_type';
  end if;

  if v_size is null or v_size < 1 or v_size > 10485760 then
    raise exception using errcode = 'P0001', message = 'files.too_big';
  end if;

  perform pg_advisory_xact_lock(hashtext('files.budget'));

  -- The owning slice decides who may upload and when.
  if v_purpose = 'report' then
    if not private.reports_can_upload() then
      raise exception using
        errcode = 'P0001',
        message = case
          when private.is_report_window_open() then 'reports.exists'
          else 'reports.window_closed'
        end;
    end if;
    select t.id into v_term from public.terms t where t.is_current;
  end if;

  -- One live reservation per member and purpose: a retry replaces the last
  -- attempt's instead of adding to it.
  update public.upload_intents i
  set expires_at = now()
  where i.owner_id = v_actor
    and i.purpose = v_purpose
    and i.status = 'authorized'
    and i.expires_at > now();

  if private.files_bytes_used() + v_size > c_budget then
    raise exception using errcode = 'P0001', message = 'files.budget_full';
  end if;

  insert into public.upload_intents (
    purpose, owner_id, term_id, file_name, declared_size, declared_type
  )
  values (v_purpose, v_actor, v_term, v_name, v_size, v_type)
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function
  public.authorize_upload(public.upload_purpose, bigint, text, text)
  to authenticated;

-- The server's word that it read the staging bytes and they are what the
-- member declared. Only service_role may call it. Returns the path the object
-- is promoted to, `<term>/<owner>/<upload_id>.<pdf|docx>`.
create function public.mark_upload_validated(
  upload_id uuid,
  file_mime text,
  file_size bigint
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := mark_upload_validated.upload_id;
  v_mime text := mark_upload_validated.file_mime;
  v_size bigint := mark_upload_validated.file_size;
  v_intent public.upload_intents;
  v_ext text;
  v_path text;
begin
  select i.* into v_intent
  from public.upload_intents i
  where i.id = v_id
  for update;

  if not found
     or v_intent.status <> 'authorized'
     or v_intent.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'files.not_found';
  end if;

  if v_mime is distinct from v_intent.declared_type then
    raise exception using errcode = 'P0001', message = 'files.not_document';
  end if;

  v_ext := case v_mime
    when 'application/pdf' then 'pdf'
    when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      then 'docx'
  end;
  if v_ext is null or v_size is null or v_size < 1 then
    raise exception using errcode = 'P0001', message = 'files.not_document';
  end if;

  v_path := coalesce(v_intent.term_id::text, 'none')
    || '/' || v_intent.owner_id::text
    || '/' || v_intent.id::text || '.' || v_ext;

  update public.upload_intents i
  set status = 'validated',
      file_mime = v_mime,
      file_size = v_size,
      file_path = v_path
  where i.id = v_id;

  return v_path;
end;
$$;

grant execute on function public.mark_upload_validated(uuid, text, bigint)
  to service_role;

-- Called by the owning slice's record command, inside its transaction: the
-- caller's own validated, unexpired intent of that purpose becomes recorded.
-- No grant: only definer commands call it.
create function private.consume_upload(
  p_upload_id uuid,
  p_purpose public.upload_purpose
)
returns public.upload_intents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_intent public.upload_intents;
begin
  select i.* into v_intent
  from public.upload_intents i
  where i.id = p_upload_id
    and i.purpose = p_purpose
    and i.owner_id = v_actor
  for update;

  if not found
     or v_intent.status <> 'validated'
     or v_intent.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'files.not_found';
  end if;

  update public.upload_intents i
  set status = 'recorded'
  where i.id = p_upload_id
  returning i.* into v_intent;

  return v_intent;
end;
$$;

revoke all on function private.consume_upload(uuid, public.upload_purpose)
  from public, anon, authenticated, service_role;

-- The daily job's sweep: intents older than 24 hours go. Returns the count.
create function public.sweep_upload_intents()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.upload_intents i
  where i.created_at < now() - interval '24 hours';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.sweep_upload_intents() to service_role;
