-- core_approves_any_task: the positions that may approve any task (ticket 18).
-- `private.is_task_approver` reads this flag, not `is_top_editor`, which keeps
-- grouping the roster and counting reports to review. Both statements can be
-- re-run safely.

alter table public.positions
  add column if not exists approves_any_task boolean not null default false;

update public.positions
set approves_any_task = id in (
  'editor_in_chief', 'associate_editor', 'managing_editor', 'online_manager'
);
