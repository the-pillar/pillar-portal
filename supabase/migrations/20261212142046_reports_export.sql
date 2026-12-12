-- reports_export: the batch ZIP export's two commands and its record (Story
-- 6.6, PRD 3.4, AD-16).
--
-- Functions and one new table only: every existing function stays as it is.
--
-- - `report_exports` records each (report, file version) a ZIP contained, one
--   export id per ZIP. Archive & Reset (6.7) reads it. Clients write
--   nothing: `record_report_export` is the only writer.
-- - `report_export_files` (invoker) is what the route reads to build the ZIP:
--   for an admin, each report's version, path, type, size, member name, desk
--   name and term; no row for anyone else. RLS still applies to every table
--   it reads.
-- - `record_report_export` (definer) locks the reports in id order, refuses
--   in a fixed order and records the versions as given, so a file replaced
--   mid-export is recorded at the version that was exported (AD-16).

create table public.report_exports (
  export_id uuid not null,
  report_id uuid not null references public.accomplishment_reports (id),
  file_version integer not null,
  exported_by uuid not null references public.members (id),
  exported_at timestamptz not null default now(),
  primary key (export_id, report_id),
  constraint report_exports_file_version_positive check (file_version >= 1)
);

-- "This admin's exports since ..." (the Archive gate's 12-hour window).
create index report_exports_by_admin_idx
  on public.report_exports (exported_by, exported_at desc);

alter table public.report_exports enable row level security;

create policy report_exports_select
  on public.report_exports
  for select
  to authenticated
  using ((select private.is_admin()));

grant select on public.report_exports to authenticated;
revoke all on table public.report_exports from service_role;

-- What the export route reads for the selected reports. Invoker: RLS shows
-- the caller only what they may read, and the `where` leaves anyone but an
-- active admin with no row.
create function public.report_export_files(ids uuid[])
returns table (
  report_id uuid,
  file_version integer,
  file_path text,
  file_mime text,
  file_size bigint,
  member_name text,
  desk_name text,
  academic_year text,
  semester public.semester
)
language sql
security invoker
stable
set search_path = ''
as $$
  select
    r.id,
    r.file_version,
    r.file_path,
    r.file_mime,
    r.file_size,
    m.name,
    d.name,
    t.academic_year,
    t.semester
  from public.accomplishment_reports r
  join public.members m on m.id = r.member_id
  join public.terms t on t.id = r.term_id
  left join public.desks d on d.id = r.desk_id
  where r.id = any (report_export_files.ids)
    and private.current_member_id() is not null
    and private.is_admin()
$$;

grant execute on function public.report_export_files(uuid[]) to authenticated;

-- Records one export: each report with the file version that went into the
-- ZIP, one `exported` activity row per report whose op id is the export id.
-- Refusals, in order: auth.not_active, reports.not_admin,
-- reports.export_too_many (over 100), reports.invalid_export (empty, uneven,
-- null or repeated), reports.not_found, then reports.invalid_export again for
-- a version below 1 or above the report's current one.
create function public.record_report_export(
  report_ids uuid[],
  file_versions integer[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_member_id();
  v_export uuid := gen_random_uuid();
  v_count integer;
  v_id uuid;
begin
  if v_actor is null then
    raise exception using errcode = 'P0001', message = 'auth.not_active';
  end if;

  if not private.is_admin() then
    raise exception using errcode = 'P0001', message = 'reports.not_admin';
  end if;

  if cardinality(record_report_export.report_ids) > 100 then
    raise exception using errcode = 'P0001',
      message = 'reports.export_too_many';
  end if;

  if record_report_export.report_ids is null
    or record_report_export.file_versions is null
    or cardinality(record_report_export.report_ids) = 0
    or cardinality(record_report_export.report_ids)
      <> cardinality(record_report_export.file_versions)
    or array_position(record_report_export.report_ids, null) is not null
    or array_position(record_report_export.file_versions, null) is not null
    or (select count(distinct x)
        from unnest(record_report_export.report_ids) x)
      <> cardinality(record_report_export.report_ids)
  then
    raise exception using errcode = 'P0001', message = 'reports.invalid_export';
  end if;

  -- In id order, so two exports of overlapping reports can't deadlock.
  perform 1
  from public.accomplishment_reports r
  where r.id = any (record_report_export.report_ids)
  order by r.id
  for update;

  select count(*) into v_count
  from public.accomplishment_reports r
  where r.id = any (record_report_export.report_ids);

  if v_count <> cardinality(record_report_export.report_ids) then
    raise exception using errcode = 'P0001', message = 'reports.not_found';
  end if;

  if exists (
    select 1
    from unnest(
      record_report_export.report_ids, record_report_export.file_versions
    ) as u (id, version)
    join public.accomplishment_reports r on r.id = u.id
    where u.version < 1 or u.version > r.file_version
  ) then
    raise exception using errcode = 'P0001', message = 'reports.invalid_export';
  end if;

  insert into public.report_exports (
    export_id, report_id, file_version, exported_by
  )
  select v_export, u.id, u.version, v_actor
  from unnest(
    record_report_export.report_ids, record_report_export.file_versions
  ) as u (id, version);

  for v_id in
    select x from unnest(record_report_export.report_ids) x order by x
  loop
    perform private.log_activity(v_export, 'report', v_id, v_actor, 'exported');
  end loop;

  return v_export;
end;
$$;

grant execute on function public.record_report_export(uuid[], integer[])
  to authenticated;
