# The Pillar Portal

Internal management and applicant-intake portal for The Pillar, a university
student publication. Next.js 16 (App Router) with Tailwind 4 and shadcn/ui,
deployed on Vercel in `sin1`, over Supabase (Postgres 17) in Singapore.

## Setup

Requires Node 24, pnpm 12 (`corepack enable` picks up the version pinned in
`package.json`) and Docker for the local Supabase stack.

```bash
pnpm install
cp .env.example .env.local
pnpm exec supabase start
pnpm exec supabase status -o env   # copy SECRET_KEY into SUPABASE_SECRET_KEY in .env.local
pnpm dev
```

The app runs at http://localhost:3000. `GET /api/health` returns
`{"status":"ok","timestamp":"..."}` once the database answers, and 503
`{"status":"error"}` when it doesn't within 5 seconds. `/login` offers the
prototype personas, and `/dashboard` is the member area.

Running production (its accounts, the go-live steps, the first-admin
bootstrap, handover, and reading the error and job records) is in
[OPERATIONS.md](OPERATIONS.md).

### Sessions and links

`src/proxy.ts` runs before every request to `/dashboard`, `/admin` and the
paths under them, and nowhere else (not `/api`, `/login`, `/auth`, `/_next`
or metadata files). It refreshes the session, so a member stays signed in
past the one-hour access token: the refreshed cookies go to the browser and
to the page being rendered. A signed-out visitor asking for a page there is
sent to `/login?next=<path and query>`, and after signing in lands on that
page, so a task link shared in Messenger opens the task. Server Action POSTs
are never redirected. The proxy only routes: the layouts, RLS and the
database commands still decide what anyone can see or do.

The redirect is built from `NEXT_PUBLIC_SITE_URL`, never from the request's
host. Every `next` the app accepts goes through `safeReturnPath`
(`src/features/members/return-path.ts`): it keeps a path on the site's own
origin (never decoding it) and turns anything else, such as another host,
`//x`, `/.//x` or `javascript:`, into `/dashboard`. An active member who
opens `/login` goes straight to `next`; a pending, declined or deactivated
member sees their account state there, and a rowless caller sees the sign-in
page.

Sessions never time out on their own: the cookies keep `@supabase/ssr`'s
defaults (400 days) and `supabase/config.toml` sets no `[auth.sessions]`
limit, which `supabase-config.test.ts` checks. Two known limits: `/login`
isn't proxied, so a refresh it triggers can't save cookies (the redirect to a
proxied page refreshes again within the 10-second reuse window), and preview
deploys send signed-out visitors to staging's `/login`, since their
`NEXT_PUBLIC_SITE_URL` is staging's.

`.env.example` holds working local values, except `SUPABASE_SECRET_KEY`,
which each machine copies from its own stack. `next dev`, `next build` and
`next start` stop with the variable named when a `NEXT_PUBLIC_*` value is
missing or malformed, and the server refuses to start when a server-only one
is:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | The site's http(s) URL |
| `NEXT_PUBLIC_SUPABASE_URL` | The Supabase API URL: `http://127.0.0.1:54321` locally |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | A publishable key (`sb_publishable_...`); a secret key or a legacy JWT key is refused. `.env.example` holds the local stack's fixed demo key |
| `PROTOTYPE_PERSONAS` | Server-only, optional. `true` turns on persona sign-in; unset or `false` leaves it off. It may be `true` only when `NEXT_PUBLIC_SUPABASE_URL` is the local stack (`localhost` or `127.0.0.1`) or the staging project |
| `PROTOTYPE_PERSONA_PASSWORD` | Server-only, at least 16 characters; required when personas are on. Locally it must match `supabase/seed.sql` (`.env.example` has the value); staging's is generated and set on Vercel |
| `SUPABASE_SECRET_KEY` | Server-only, required. A Supabase secret key (`sb_secret_...`); a publishable key or a legacy JWT key is refused. Locally, `SECRET_KEY` from `pnpm exec supabase status -o env` (`.env.example` leaves it empty, so no secret key is ever committed); on Vercel, a dedicated key from the project's dashboard, set for Production and Preview. Only `src/lib/supabase/admin.ts` reads it |
| `CRON_SECRET` | Server-only, required, at least 32 characters (`openssl rand -hex 32`). The bearer token `/api/cron/daily` checks in constant time; Vercel Cron sends it from the same variable, so set it for Production and Preview on every Vercel project. Locally any random value: `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/daily` runs the day's steps |
| `EMAIL_MODE` | Server-only, `sink` (default) or `send`. Sink runs the whole send path but records each email in memory instead of sending it. `send` really sends through Resend and boot refuses it outside production (a Vercel production deploy on the production Supabase project), or without `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `EMAIL_FROM` |
| `RESEND_API_KEY` | Server-only, `re_...`; required in `send` mode. Only `src/features/email` reads it |
| `RESEND_WEBHOOK_SECRET` | Server-only, `whsec_...`, the signing secret of the Resend webhook that posts to `/api/webhooks/resend`; required in `send` mode, and without it the webhook refuses every request. Only `src/features/email` reads it |
| `EMAIL_FROM` | Server-only, an address or `Name <address>`; required in `send` mode |
| `EMAIL_DAILY_LIMIT`, `EMAIL_MONTHLY_LIMIT`, `EMAIL_CONFIRMATION_DAILY_CAP` | Server-only positive integers, defaulting to 100, 3000 and 30: Resend's free plan, counted per UTC day and month, and the daily cap on confirmation and status-code emails inside it |
| `EXPORT_MAX_BYTES` | Server-only positive integer, default 157286400 (150 MB): the most bytes one report ZIP export may hold. The browser gets it from the page, never from the environment |

### Prototype personas

While `PROTOTYPE_PERSONAS=true`, `/login` shows three buttons: **Staff Layout
Artist**, **Head Layout Artist** and **Editor-in-Chief**. Each signs in as a
shared Supabase Auth user (`src/features/members/personas.ts`) with the
password only the server holds, under the same RLS as any member. Sign out
ends only that browser's session, so others using the same persona stay
signed in. An Auth hook (`private.before_user_created`) refuses every sign-up
that isn't Google's, so every account is a persona, a seeded member, or a
Google sign-in waiting for approval.

Staging is public by design: anyone who opens the staging URL can sign in as
any persona, including the Editor-in-Chief. So staging holds synthetic data
only, and real member data never goes there.

### Local Supabase

The Supabase CLI is a dev dependency, so run it as `pnpm exec supabase`.
`supabase start` runs the whole stack in Docker (API on port 54321, Postgres
on 54322) and applies `supabase/migrations/`; `supabase stop` stops it.
`supabase db start` starts only the database, which is enough for the database
checks below.

The CLI uses the current Docker context. If that context's published ports
don't reach 127.0.0.1 (rootless Docker can do this, which shows up as
`ECONNREFUSED 127.0.0.1:54322`), point the CLI at a daemon whose ports do with
`DOCKER_HOST` in that shell, rather than changing the Docker context:

```bash
export DOCKER_HOST=unix:///var/run/docker.sock   # fish: set -x DOCKER_HOST ...
```

Migrations are named `<timestamp>_<slice>_<change>.sql`
(`pnpm exec supabase migration new <slice>_<change> </dev/null`; without a
terminal the command waits for SQL on stdin). `<slice>` is one of the six
slices (`members`, `tasks`, `reports`, `recruitment`, `email`, `files`), or
`core` for cross-cutting migrations such as the security baseline and the
sections, desks and positions data. The first, `core_security_baseline`,
turns off Supabase's default grants to `anon` and `authenticated`, so every
object a later migration adds starts with no API access and gets only the
grants it names.

`supabase db reset` applies the migrations, then `supabase/seed.sql`: the
three personas (with the local persona password) and 14 synthetic members
with no password, covering every desk and every approver path. It creates
auth users only; a trigger turns each into a pending member, and the seed
then sets names and positions, which set the role. Running it again changes
nothing. `members.role` always follows the positions held: none is
`pending`, only Staff positions is `staff`, any Board position is
`editorial_admin`.

### Schema to hosted Supabase

The schema changes only through `supabase/migrations`, never by dashboard
edits, and each migration stays backward-compatible for one deploy (AD-17).
Link a project once, then push its migrations before the deploy that needs
them:

```bash
pnpm exec supabase link --project-ref <ref>
pnpm exec supabase db push
```

Staging's `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are set on the Vercel project, not in
this repository, as are `PROTOTYPE_PERSONAS`, `PROTOTYPE_PERSONA_PASSWORD` and
`SUPABASE_SECRET_KEY` (Production and Preview, since a preview deploy needs
it to start).

Auth settings live in `supabase/config.toml` (`[auth]`, with the staging
Site URL and redirect in `[remotes.staging]`). Check what would change with
`pnpm exec supabase config diff` before `pnpm exec supabase config push`.

### Staging personas

Migrations never create personas. After `db push`, create or update them on
staging with:

```bash
node scripts/staging-personas.mjs
```

It reads `.env.staging.local` (git-ignored, mode 0600) holding
`STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SECRET_KEY` (an `sb_secret_` key)
and `PROTOTYPE_PERSONA_PASSWORD` (the value also set on Vercel, never the
local one). Before any network or CLI call it refuses unless all three are
valid, none is already set in the shell, and the CLI is linked to staging.
It then checks the migrations are there ("run db push first"), creates or
updates each persona through the Auth admin API, and runs
`supabase/seed.sql` on the linked project for the synthetic members, which
skips the personas. Last, it exits 1 if any staging user has the committed
local persona password. The Supabase CLI it spawns never sees the key or the
password. It prints counts only, and running it again changes nothing.

## Checks

CI runs these in order on every pull request and on pushes to `main`, and a
failing step blocks the merge:

| Command | What it checks |
|---|---|
| `pnpm lint` | ESLint, including the architecture rules: only `src/lib/env.server.ts` and `src/lib/env.client.ts` use `process`; no `getSession` anywhere under `src/` (server code gets the caller from `supabase.auth.getClaims()`); no import cycles; slices under `src/features/` are imported only through their `index.ts`; `members`, `files` and `email` import no other slice, and `tasks`, `reports` and `recruitment` may import only `members`, `files` and `email`; nothing outside `src/app` imports `src/app`; only `src/lib/utils.ts` imports the `cn` package (everything else uses `cn` from `@/lib/utils`); only the importers AD-6 names import the secret-key client `src/lib/supabase/admin.ts` (today the error recorder and `/api/health`) |
| `pnpm typecheck` | `next typegen`, then `tsc --noEmit` |
| `pnpm check:hex` | No hex color in any file under `src/` except `src/app/globals.css`, which holds the design tokens |
| `pnpm test` | Vitest: unit tests, component tests in jsdom with an axe accessibility check, plus tests that run the lint config and the three check scripts (two against temp-dir fixture projects, `check:env` against this repo) |
| `pnpm exec supabase db start`, then `pnpm exec supabase db reset` | The migrations apply cleanly to a fresh database |
| `pnpm exec supabase test db` | pgTAP: the catalog test in `supabase/tests/00_security/` (see below), `supabase/tests/core/` (the org reference data, and the operations records: who reads `job_runs` and `error_events`, their commands and CHECKs), members in `supabase/tests/members/` (the new-user trigger, role derivation, constraints, a table-driven caller matrix of helper results and RLS visibility, approval and the first-admin bootstrap) tasks in `supabase/tests/tasks/` and the email outbox in `supabase/tests/email/` (enqueue and its dedupe, claim order and quota, prepare and the marks, RLS) |
| `pnpm db:types && git diff --exit-code -- src/lib/supabase/database.types.ts` | The committed types match the schema. Run `pnpm db:types` after any schema change and commit the result; Prettier leaves the file alone |
| `pnpm build` | Runs `pnpm check:env` first (imports `src/lib/env.server.ts`, so a missing or malformed server-only variable stops the build with its name, reading `.env.local` when there is one), then the production build |
| `pnpm email:tokens` | Regenerates `src/features/email/tokens.ts` (the email shell's colors and font) from the DESIGN.md tokens in `src/app/globals.css`; `pnpm check:email-tokens` fails when the file is stale, and CI runs it |
| `pnpm check:bundle` | Browser-facing build output (`.next/static`, and prerendered `.html`, `.rsc` and `.body` files) contains no Supabase secret key and no server-only env value of 8+ characters; run after `pnpm build`. It reads `.env.local` when there is one (variables already set in the shell win). Unset server-only variables are listed as not scanned, and under `CI=true` they fail the check (every server-only variable needs a canary value in CI) |

To run the whole gate locally:

```bash
pnpm lint && pnpm typecheck && pnpm check:hex && pnpm test
pnpm exec supabase db start && pnpm exec supabase db reset && pnpm exec supabase test db
pnpm db:types && git diff --exit-code -- src/lib/supabase/database.types.ts
pnpm build && pnpm check:bundle
```

### The catalog test

`supabase/tests/00_security/catalog.test.sql` checks the `public` and `private`
schemas and fails, naming the object, when:

1. `anon` holds any privilege on either schema or anything in it (grants to
   PUBLIC count).
2. `authenticated` holds CREATE on either schema, more than SELECT on a
   `public` table or view, or anything on a `private` table or view or on any
   sequence.
3. A `public` table doesn't have row level security enabled, or `public` holds
   a materialized view or foreign table (neither can have RLS).
4. A `security definer` function doesn't `set search_path = ''`.
5. A view isn't `security_invoker` (`public.member_directory` is the one
   exception).
6. A function's EXECUTE grants differ from `function-grants.txt`. The failure
   lists the extra and missing lines. The test also fails if it can't read
   the file.
7. A Storage bucket is public.
8. The `supabase_realtime` publication differs from the expected list at the
   top of the test, is missing, or publishes all tables.

It also checks that pg_graphql is not installed. A self-test then creates a
violation for every branch of every check and asserts each is reported, and
asserts that allowed objects (a `security definer` function with an empty
`search_path`, a `security_invoker` view, `public.member_directory`) are not.

Two lists change with the schema, in the same commit as the migration:

- **`supabase/tests/00_security/function-grants.txt`**: one line per EXECUTE
  grant, `<grantee> <schema>.<function>(<argument types>)`, such as
  `authenticated public.task_capabilities(uuid[])`. Use `public` for PUBLIC,
  and write argument types as Postgres prints them (runs of whitespace count
  as one space). When check 6 fails, its
  extra and missing lines are the lines to add or remove.
- **`expected_realtime_tables`** in `catalog.test.sql`: the tables the
  migration adds to the `supabase_realtime` publication.

## Security headers

`next.config.ts` sends these on every route, pages and route handlers alike
(built by `src/lib/security-headers.ts`):

- A static `Content-Security-Policy` that allows only this site and the
  Supabase origin, with `frame-ancestors 'none'`. The Supabase origin is
  allowed in `connect-src` (`https` plus `wss` for Realtime on hosted
  projects; `http` and `ws` for the local stack) and in `img-src`. Scripts and
  styles allow `'unsafe-inline'`, and `next dev` adds `'unsafe-eval'`.
  Previews block the Vercel toolbar.
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: same-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `Cross-Origin-Opener-Policy: same-origin`
- `Strict-Transport-Security: max-age=63072000`, only to an https site
  (`NEXT_PUBLIC_SITE_URL`) outside `next dev`. It has no `includeSubDomains`
  and no `preload`.

There is no CSP violation reporting. `OPERATIONS.md` (go-live step 15)
records why.

## Layout

- `src/app/` routes: `(auth)/login`, the `(member)` layout and `dashboard`,
  and `api/health`
- `src/proxy.ts` refreshes the session on `/dashboard` and `/admin` and sends
  signed-out visitors to `/login?next=...`
- `src/features/members/` the members slice: personas, the sign-in and
  sign-out actions, `getCurrentMember()`, `safeReturnPath`, the persona
  buttons and the avatar menu
- `src/components/app-header.tsx` the navy header with the logo and wordmark
- `src/lib/` shared code, including the two env modules and the security
  headers
- `src/lib/supabase/` the server client (`server.ts`), the browser client
  (`client.ts`), the secret-key client (`admin.ts`, server-only) and the
  generated `database.types.ts`
- `src/lib/record-error-event.ts` records unexpected server errors in
  `error_events`, keeping only an allowlist of fields (no personal data)
- `src/components/ui/` shadcn components
- `src/instrumentation.ts` validates the env modules when the server starts,
  and records every error Next.js captures on the server
- `supabase/` the CLI config, migrations, `seed.sql` and pgTAP tests
- `scripts/` the `check:hex` and `check:bundle` scripts, and
  `staging-personas.mjs`
- `OPERATIONS.md` the production runbook
