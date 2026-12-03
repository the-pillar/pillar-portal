-- members_name_cap: the name CHECK drops from 200 to 100 characters, with the
-- same blank rule. Story 8.2's display-names migration already cut every
-- existing name to 100, so no row can fail this.

alter table public.members
  drop constraint members_name_length,
  add constraint members_name_length check (
    char_length(name) <= 100
    and regexp_replace(name, '^[[:space:]]+|[[:space:]]+$', '', 'g') <> ''
  );
