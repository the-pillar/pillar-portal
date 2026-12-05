import { existsSync, readdirSync } from "node:fs"
import path from "node:path"

import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

// AD-2 slices. `members`, `files` and `email` import no other slice.
// `tasks`, `reports` and `recruitment` may import only `members`, `files` and
// `email`.
const leafSlices = ["members", "files", "email"]
const composedSlices = ["tasks", "reports", "recruitment"]
const slices = [...leafSlices, ...composedSlices]

const sliceDir = (slice) => `./src/features/${slice}`

const ENV_MODULES = ["src/lib/env.server.ts", "src/lib/env.client.ts"]
const CN_WRAPPER = "src/lib/utils.ts"
const ENV_MESSAGE =
  "Read environment variables through src/lib/env.server.ts or src/lib/env.client.ts (AD-6)."
const TOAST_MODULE = "src/components/ui/toast.tsx"
const SONNER_MESSAGE =
  "Import toast from @/components/ui/toast, which owns the kinds, timings and pause rules (DESIGN.md › Toast)."
const RESEND_MESSAGE =
  "Only src/features/email imports resend: send mail through the email slice's outbox and sender (AD-2)."
const GET_SESSION_MESSAGE =
  "Get the caller from supabase.auth.getClaims(), which verifies the token. getSession() trusts the cookie (AD-7)."

// Every file under src/ that is not inside src/app.
const outsideApp = ["./src/!(app)/**/*", "./src/*"]

const sliceZones = [
  // Nothing outside src/app imports src/app.
  {
    target: outsideApp,
    from: "./src/app",
    message: "Only src/app may import src/app (AD-2).",
  },
  // src/lib is shared by every slice, so it imports none, not even through
  // an index.ts.
  {
    target: "./src/lib",
    from: "./src/features",
    message: "src/lib imports no slice (AD-2).",
  },
  // Code outside a slice imports it only through its index.ts.
  ...slices.map((slice) => ({
    target: [
      "./src/!(features)/**/*",
      "./src/*",
      `./src/features/!(${slice})/**/*`,
    ],
    from: sliceDir(slice),
    except: ["./index.ts"],
    message: `Import the ${slice} slice through its index.ts only (AD-2).`,
  })),
  // Leaf slices import no other slice.
  ...leafSlices.map((slice) => ({
    target: sliceDir(slice),
    from: slices.filter((other) => other !== slice).map(sliceDir),
    message: `The ${slice} slice imports no other slice (AD-2).`,
  })),
  // Composed slices import only the leaf slices.
  ...composedSlices.map((slice) => ({
    target: sliceDir(slice),
    from: composedSlices.filter((other) => other !== slice).map(sliceDir),
    message: `The ${slice} slice may import only ${leafSlices.join(", ")} (AD-2).`,
  })),
]

// AD-6: the secret-key client acts as service_role, so only the importers
// the spine names may use it. Today: the server error recorder, /api/health,
// the daily cron, the `email` sender and webhook, and the `files` slice's
// storage module. Still to come, each added here by its own story: public
// intake actions.
const ADMIN_CLIENT = "./src/lib/supabase/admin.ts"
const ADMIN_CLIENT_IMPORTERS = [
  "src/lib/record-error-event.ts",
  "src/app/api/health/route.ts",
  // The daily cron: opens the run and hands the client to the pipeline, which
  // calls service_role commands (AD-6, Story 4.3).
  "src/app/api/cron/daily/route.ts",
  // The outbox drain: claims, prepares and marks rows through service_role
  // commands (AD-6, Story 4.1).
  "src/features/email/sender.ts",
  // The Resend webhook: records a bounce through a service_role command
  // (AD-6, Story 4.2).
  "src/features/email/webhook.ts",
  // The files slice's one Storage module: signs upload URLs, reads and
  // deletes staging objects, writes validated bytes and marks an intent
  // validated (AD-6, AD-10, Story 6.2).
  "src/features/files/storage.ts",
  // The client's own test, which checks the key and options it is built
  // with.
  "src/lib/supabase/admin.test.ts",
]
const adminClientZone = {
  target: "./src",
  from: ADMIN_CLIENT,
  message: "Only the AD-6 importers may use the secret-key client.",
}

// A folder under src/features/ that isn't a known slice would escape every
// zone above, so refuse to load the config instead.
function assertKnownSlices(rootDir) {
  const featuresDir = path.join(rootDir, "src", "features")
  if (!existsSync(featuresDir)) return
  for (const entry of readdirSync(featuresDir, { withFileTypes: true })) {
    if (entry.isDirectory() && !slices.includes(entry.name)) {
      throw new Error(
        `eslint.config.mjs: src/features/${entry.name} is not an AD-2 slice ` +
          `(${slices.join(", ")}). Add it to the slice lists or move it.`
      )
    }
  }
}

// `no-restricted-imports` options are replaced, not merged, when two config
// blocks match one file, so each block states its full list.
function restrictedImports({ cn, process, sonner = true, resend = true }) {
  const paths = []
  const patterns = []
  if (sonner) {
    paths.push({ name: "sonner", message: SONNER_MESSAGE })
  }
  if (resend) {
    paths.push({ name: "resend", message: RESEND_MESSAGE })
    patterns.push({ group: ["resend/*"], message: RESEND_MESSAGE })
  }
  if (cn) {
    const message = `Import cn from @/lib/utils, which knows the DESIGN.md tokens.`
    paths.push({ name: "cn", message })
    patterns.push({ group: ["cn/*"], message })
  }
  if (process) {
    for (const name of ["process", "node:process"]) {
      paths.push({ name, message: ENV_MESSAGE })
    }
  }
  return ["error", { paths, patterns }]
}

// `no-restricted-properties` options are replaced the same way. Every file
// under src/ bans getSession; all but the env modules also ban process.env.
function restrictedProperties({ processEnv }) {
  const properties = [{ property: "getSession", message: GET_SESSION_MESSAGE }]
  if (processEnv) {
    properties.push({
      object: "process",
      property: "env",
      message: ENV_MESSAGE,
    })
  }
  return ["error", ...properties]
}

/**
 * Builds the config for the project at `rootDir`. The zones, the tsconfig
 * that resolves `@/` and the slice check all hang off it, so tests can lint
 * fixture projects in a temp dir.
 */
export function createConfig(rootDir) {
  assertKnownSlices(rootDir)

  return defineConfig([
    ...nextVitals,
    ...nextTs,
    {
      name: "pillar/architecture",
      files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
      settings: {
        "import/resolver": {
          node: { extensions: [".js", ".jsx", ".ts", ".tsx"] },
          typescript: {
            alwaysTryTypes: true,
            project: path.join(rootDir, "tsconfig.json"),
          },
        },
      },
      rules: {
        "import/no-cycle": ["error", { ignoreExternal: true }],
        "import/no-restricted-paths": [
          "error",
          { basePath: rootDir, zones: sliceZones },
        ],
      },
    },
    {
      // AD-6: everything under src/ but the secret-key client's importers.
      // `import/no-restricted-paths` options are replaced, not merged, when
      // two blocks match one file, so this restates the slice zones.
      name: "pillar/admin-client",
      files: ["src/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
      ignores: ADMIN_CLIENT_IMPORTERS,
      rules: {
        "import/no-restricted-paths": [
          "error",
          { basePath: rootDir, zones: [...sliceZones, adminClientZone] },
        ],
      },
    },
    {
      // Only src/lib/utils.ts builds cn from the "cn" package.
      name: "pillar/cn-wrapper",
      files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
      ignores: [CN_WRAPPER],
      rules: {
        "no-restricted-imports": restrictedImports({
          cn: true,
          process: false,
        }),
      },
    },
    {
      // AD-7: server code reads identity from getClaims(), never getSession().
      // This block matches the env modules too; the next restates it.
      name: "pillar/no-get-session",
      files: ["src/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
      rules: {
        "no-restricted-properties": restrictedProperties({
          processEnv: false,
        }),
      },
    },
    {
      // AD-6: only the two env modules touch process (and so process.env).
      name: "pillar/env-access",
      files: ["src/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
      ignores: ENV_MODULES,
      rules: {
        "no-restricted-globals": [
          "error",
          { name: "process", message: ENV_MESSAGE },
        ],
        "no-restricted-properties": restrictedProperties({
          processEnv: true,
        }),
        "no-restricted-syntax": [
          "error",
          {
            selector:
              "MemberExpression[object.type='MemberExpression'][object.property.name='process'][property.name='env']",
            message: ENV_MESSAGE,
          },
        ],
        "no-restricted-imports": restrictedImports({
          cn: true,
          process: true,
        }),
      },
    },
    {
      name: "pillar/cn-wrapper-env",
      files: [CN_WRAPPER],
      rules: {
        "no-restricted-imports": restrictedImports({
          cn: false,
          process: true,
        }),
      },
    },
    {
      // Only the toast module wraps sonner. The blocks above replace this
      // rule's options, so this restates them without the sonner entry.
      name: "pillar/toast-module",
      files: [TOAST_MODULE],
      rules: {
        "no-restricted-imports": restrictedImports({
          cn: true,
          process: true,
          sonner: false,
        }),
      },
    },
    {
      // Only the email slice imports resend. The blocks above replace this
      // rule's options, so this restates them without the resend entry.
      name: "pillar/email-slice",
      files: ["src/features/email/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
      rules: {
        "no-restricted-imports": restrictedImports({
          cn: true,
          process: true,
          resend: false,
        }),
      },
    },
    // Override default ignores of eslint-config-next.
    globalIgnores([
      // Default ignores of eslint-config-next:
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      // Local planning material and tooling, never published:
      "_bmad/**",
      "_bmad-output/**",
      ".claude/**",
      "docs/**",
    ]),
  ])
}

export default createConfig(import.meta.dirname)
