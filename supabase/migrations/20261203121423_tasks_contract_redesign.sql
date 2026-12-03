-- tasks_contract_redesign: the contract step of the redesign's expand and
-- contract migrations (spine AD-17, AD-24). The expand steps (Stories 8.11,
-- 8.14, 8.16) left old forms that no deployed code calls; 8.11 served
-- production from 2026-11-26T09:30:52Z, and the 7-day soak ended
-- 2026-12-03T09:30:52Z.
--
-- Dropped, in dependency order, each function by its full signature:
-- - the trigger that kept `reference_url` in step with `reference_urls`, then
--   its function and the backfill function;
-- - the two-argument `move_task`, the single-link `create_task` and
--   `update_task`;
-- - the `reference_url` column, whose CHECKs go with it.
-- The list overloads of `create_task` and `update_task`, the versioned
-- `move_task` and both link validators stay.

drop trigger tasks_sync_reference_urls on public.tasks;

drop function private.sync_reference_urls();
drop function private.backfill_reference_urls();

drop function public.move_task(uuid, public.task_column);
drop function public.create_task(text, text, text, text, timestamptz, text, jsonb);
drop function public.update_task(uuid, text, text, timestamptz, text, jsonb);

alter table public.tasks drop column reference_url;
