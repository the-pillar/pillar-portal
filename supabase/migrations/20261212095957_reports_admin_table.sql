-- Admin report table (Story 6.4): the storage meter's read and the Reports to
-- review count. Functions only; authorize_upload and every existing function
-- stay as they are.

-- Bytes counted against the report-storage budget, for admins only: the figure
-- authorize_upload checks (reservations included), null for anyone else.
create function private.files_storage_used()
returns bigint
language sql
security definer
stable
set search_path = ''
as $$
  select case when private.is_admin() then private.files_bytes_used() end
$$;

grant execute on function private.files_storage_used() to authenticated;

-- One row for an admin: bytes used against the budget, the budget, and the
-- stored reports' count and average size; no row for anyone else. The limit
-- is the constant authorize_upload refuses past (400 MB).
create function public.report_storage_status()
returns table (
  used_bytes bigint,
  limit_bytes bigint,
  stored_reports bigint,
  average_bytes bigint
)
language sql
security invoker
stable
set search_path = ''
as $$
  select
    private.files_storage_used(),
    (400 * 1024 * 1024)::bigint,
    (select count(*) from public.accomplishment_reports),
    (select coalesce(round(avg(r.file_size)), 0)::bigint
     from public.accomplishment_reports r)
  where private.is_admin()
$$;

grant execute on function public.report_storage_status() to authenticated;

-- Submitted reports other than the caller's own, for a top editor; 0 for
-- anyone else. Invoker: RLS lets admins read every report.
create function public.count_reports_to_review()
returns integer
language sql
security invoker
stable
set search_path = ''
as $$
  select case
    when private.is_top_editor() then (
      select count(*)::integer
      from public.accomplishment_reports r
      where r.status = 'submitted'
        and r.member_id <> (select auth.uid())
    )
    else 0
  end
$$;

grant execute on function public.count_reports_to_review() to authenticated;
