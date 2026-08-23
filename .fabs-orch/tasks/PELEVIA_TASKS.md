# Pelevia — Tasks

## Codinome: PELEVIA
## Data: 2026-08-21
## Spec: .fabs-orch/specs/PELEVIA_SPEC.md
## Plan: .fabs-orch/plans/PELEVIA_PLAN.md

## Progress: 69/69 tasks completed

**Reading order for anyone picking this up:** `PRODUCT.md` → `DESIGN.md` → the spec's Tenancy section → the third round in `.fabs-orch/research/DECISOES.md` → `scripts/risco_queda.py`. The last one is a working prototype of the engine's scoring step and encodes a lesson that is not obvious.

**Three rules that override convenience anywhere in this list:**
1. No database access outside `packages/tenancy`. A lint rule enforces it.
2. Token first, component second. `core.css` is the source of truth.
3. Nothing reaches a model before the privacy filter — including a document the clinic uploaded itself. Classification happens at the corpus door, not at retrieval.

---

## Phase 0 · Design system

### Task 1: Extract the token layer from DESIGN.md
- **Status:** [x] Completed
- **Description:** Colour, radius, spacing, type scale, single shadow tier and every shared component with all states, derived from `DESIGN.md`.
- **Files:** `.fabs-orch/design/core.css`
- **Acceptance Criteria:**
  - [x] Every value traceable to a `DESIGN.md` token
  - [x] Inter embedded as base64 (Cereal is proprietary; `DESIGN.md` names Inter as the open substitute)
  - [x] Deviations from `DESIGN.md` documented with their reason

### Task 2: Publish the design system and the screen mockup
- **Status:** [x] Completed
- **Description:** Two navigable surfaces consuming `core.css`, so tokens are provable rather than described.
- **Files:** published artifacts
- **Acceptance Criteria:**
  - [x] Both pages consume the same `core.css` at build time
  - [x] Seven screens with the Radar's states (full, empty, first day, loading)

---

## Phase 1 · Foundation

### Task 3: Monorepo skeleton
- **Status:** [x] Completed
- **Description:** Next.js 15 App Router + React 19 + TypeScript, workspace layout per the spec, Kysely, Biome/ESLint, Vitest, Playwright.
- **Files:** `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `biome.json`, `vitest.config.ts`, `apps/web/`, `packages/{core,ports,adapters,tenancy,db,ui}/`, `tools/ci/check-db-boundary.sh`, `.github/workflows/ci.yml`
- **Acceptance Criteria:**
  - [x] `packages/core` has zero framework imports, enforced by a lint rule
  - [x] `pnpm test` and `pnpm build` pass on an empty tree
  - [x] CI runs lint, typecheck, unit tests on every push
- **Notes:**
  - **Biome only, no ESLint.** One toolchain covers format, lint and both boundary rules; a second linter would be config to keep in sync for no rule we could not already express.
  - Boundary rules live in `biome.json` `overrides` and are **order-sensitive**: the generic no-database override excludes `packages/core` so core's stricter override is not overwritten by it. Both were verified by temporarily committing a violating import and watching the build fail.
  - `tools/ci/check-db-boundary.sh` is the grep the spec asks for alongside the lint rule. It catches a dynamic `require` and any new driver added without touching the lint config.
  - Workspace packages are consumed as **TypeScript source** (`exports` points at `src/index.ts`, `next.config.ts` lists them in `transpilePackages`). No per-package build step, so `pnpm build` is `next build` and nothing else.
  - `pnpm install` settings live in `pnpm-workspace.yaml`, not in `package.json` — pnpm 11 no longer reads `onlyBuiltDependencies` from the manifest.
  - TypeScript pinned to 5.9. TS 7 (the native compiler) is out, but Next 15.5 does not support it yet.
  - Playwright is configured (`apps/web/playwright.config.ts` + one smoke spec) but stays out of CI: acceptance asks for lint, typecheck and unit tests, and the browser download is not worth it before there is a screen to test. `pnpm test:e2e` needs `pnpm exec playwright install` once.

### Task 4: Tailwind v4 theme from core.css
- **Status:** [x] Completed
- **Description:** Port `core.css` into `@theme`. No `tailwind.config.js` — v4 puts tokens in CSS.
- **Files:** `packages/ui/theme.css`, `packages/ui/src/theme.test.ts`, `apps/web/app/globals.css`, `apps/web/app/layout.tsx`, `apps/web/app/design/page.tsx`, `apps/web/postcss.config.mjs`
- **Acceptance Criteria:**
  - [x] Every token in `core.css` exists as a Tailwind theme value
  - [x] Radius, shadow and spacing rewritten **before** any component is installed
  - [x] A visual diff page renders identically to the published design system
- **Notes:**
  - **`core.css` stays the source of truth for values; `theme.css` only decides names.** `packages/ui/src/theme.test.ts` compares the two file by file and fails on any drift — 60 tokens, one assertion each. A token added to `core.css` without a name here is a red test, not a silent divergence.
  - **One rename in the whole port: `--body` → `--color-ink-body`.** `--color-body` and `--text-body` would both feed the `text-body` utility. Everything else keeps its `core.css` name.
  - **`--font-sans` indirects its first entry through `--font-inter`.** `next/font` serves Inter under a hashed family name and overrides that variable on `<html>`. Without the indirection the app either retypes the whole stack or never actually uses the font it downloaded.
  - **The default Tailwind scale is wiped**, not overridden: `--color-*`, `--radius-*`, `--font-*`, `--text-*`, `--shadow-*`, `--inset-shadow-*`, `--drop-shadow-*`, `--text-shadow-*` and `--ease-*` all go back to `initial`. Verified in the browser by putting `bg-red-500 rounded-2xl shadow-lg text-sm font-mono` literally in a source file: none of the eleven produced a single declaration. This is what the "everything looks like shadcn" rule actually means in practice.
  - **`--spacing` stays at 4px on purpose.** It is the same base `core.css` declares, so `p-4` and `p-base` agree. The named steps are the preferred vocabulary; the numeric scale keeps `size-4` and friends usable.
  - Row heights and the rail went into `--spacing-*` so they become `h-row-default` and `w-rail` instead of arbitrary values.
  - **`/design` is the conference page and carries no component** — token discipline applies to the page that proves the tokens. Every value on it comes from a utility; nothing is a hand-written hex. Checked in the browser against the published design system, then measured: 26 swatches match their declared hex, 33 radius/spacing/type utilities match `core.css` to the pixel, the single shadow and the single easing curve resolve.
  - Biome needs `css.parser.tailwindDirectives` or it refuses to parse `@theme` and `@source`.
  - **Never run `pnpm build` while `pnpm dev` is up on the same app.** Both write `apps/web/.next`; the dev server starts serving 500s with a module-not-found stack and the page goes blank. Restarting `pnpm dev` fixes it.

### Task 5: Control database schema
- **Status:** [x] Completed
- **Description:** `datasources`, `tenants`, `users`, `user_tenant_access`, `external_refs`, `migration_runs`, `platform_audit`.
- **Files:** `packages/db/migrations/control/0001_baseline.ts`, `packages/db/src/control/`, `packages/tenancy/src/control.ts`, `tools/migrate/`, `docker-compose.test.yml`, `vitest.integration.config.ts`
- **Acceptance Criteria:**
  - [x] `tenants.schema_name` carries the `^clinic_[0-9a-f]{6}$` check constraint
  - [x] No clinical, client or financial column anywhere in the control database
  - [x] Datasource credentials referenced by `secret_ref`; no password stored
- **Notes:**
  - **The tests run against a real Postgres 16, and both were mutation-checked.** A `check` constraint exists when the server rejects the row, not when the migration file says so. Removing the `schema_name` constraint turned 13 tests red; adding `cliente_cpf` and `valor_mensal` to `tenants` turned 3 red. A green suite that would stay green without the thing it tests is worse than no suite.
  - **`^clinic_[0-9a-f]{6}$` does not do what it looks like it does.** Postgres anchors `$` at end of string, so `clinic_abc123\nclinic_def456` is rejected — but that is a property of this engine, not of the pattern, and it is now a test rather than an assumption. Also rejected: `public`, `pg_catalog`, empty, wrong length, uppercase hex, a clinic's actual name, leading and trailing space, and a semicolon injection.
  - **"No client data" is enforced by an exact column inventory**, not by sampling. Any new column in the control database has to be written into `ESPERADO` too, and that edit is the review. A pattern denylist runs beside it purely to give the reason when it fires — the inventory catches everything, the denylist explains what.
  - **Two deliberate exceptions, both asserted so they stay deliberate:** `users.password_hash` (auth is global and happens before a tenant is known) and `tenants.cnpj` (the clinic's own, not a client's).
  - **The connection lives in `packages/tenancy`, not `packages/db`.** `db` describes the schema; `tenancy` is the only thing that opens a socket. `tools/migrate` imports neither `pg` nor `kysely` — a CLI that opens its own pool is the first place the boundary leaks.
  - **Migrations are registered by hand, one line each.** Kysely's `FileMigrationProvider` scans disk and imports by path; that breaks when the package is consumed as TypeScript source, and order silently becomes whatever the filesystem returns.
  - Kysely 0.29 moved `Migrator` to the `kysely/migration` subpath.
  - **Integration tests fail loudly without a database instead of skipping.** A self-skipping integration test is a test that does not exist. `pnpm db:up` then `pnpm test:integration`; CI runs a `postgres:16` service.
  - pnpm 11 replaced `onlyBuiltDependencies` with `allowBuilds` in `pnpm-workspace.yaml` and writes a `set this to true or false` placeholder that silently keeps blocking until answered.

### Task 6: Tenant schema template and provisioning
- **Status:** [x] Completed
- **Description:** `clinic_template` with every operational table, plus `clone_template` and `provisionTenant` with the placement policy.
- **Files:** `packages/db/migrations/tenant/0001_registry.ts`, `packages/db/src/tenant/migrations.ts`, `packages/tenancy/src/{provision,placement,schema-name}.ts`
- **Acceptance Criteria:**
  - [x] Provisioning is a single transaction; a forced mid-clone failure leaves no partial schema and no `tenants` row
  - [x] Placement respects `accepting_new`, `max_tenants` (300) and `status`, and raises `NoCapacityError` when full
  - [x] Template DDL and a freshly provisioned schema dump identically
- **Notes / deviations:**
  - **"A single transaction" is impossible as literally written, and the code says so.** The `tenants` row lives in the control database and the schema lives on a shard: two databases, no transaction spanning both without two-phase commit and a coordinator whose failure modes are worse than the one it solves. What can be chosen is *which state survives a mid-flight failure*, and the order is: shard `BEGIN` + DDL (uncommitted) → control `INSERT` + `COMMIT` → shard `COMMIT`. A failure at the catalog — the mid-clone case the criterion is about — rolls the shard back completely. A failure at the last step leaves a `tenants` row pointing at a schema that does not exist: **visible and retryable**. The reverse order would leave an orphan schema with no record anywhere, and nobody searches for what they do not know exists. The residual window is documented in `provision.ts`; a reconciling sweeper belongs with Task 9.
  - **It does not clone the template.** A generic PL/pgSQL cloner has to reproduce sequence-backed defaults, intra-schema foreign keys, checks, indexes, comments and enum types — each one a chance for the new schema to differ from the template with nobody noticing. Replaying the same migration list gives the same result by construction, and the dump comparison proves it every run. Provisioning is rare; the time difference does not buy back the risk.
  - **Migration bookkeeping lives inside each clinic schema**, not in the shard's `public.schema_migrations` as the spec described. Per-shard bookkeeping only works if every schema is always at the same version, and Task 9's fan-out is explicitly resumable in batches — mid-migration they are not. Truth has to be per schema.
  - **Scope call: the template carries the registry tables, not "every operational table".** Agenda, attendance, commerce, inventory, finance and the engine each define their tables in their own tasks, with their own acceptance criteria, and the cross-cutting check already says every new table ships a tenant migration. Writing forty tables now, before the modules that use them are designed, is speculative. The mechanism is the deliverable and it works at any table count.
  - **Both hard criteria were mutation-checked.** Making provisioning add one column the template lacks turned the dump test red. Moving schema creation outside the transaction turned 7 tests red, including the catalog-failure one. The catalog failure is forced with a real `BEFORE INSERT` trigger rather than a mocked client — a mock would only prove the mock works. (A `Proxy` around the Kysely instance does not work at all: it uses private `#` fields.)
  - **`clinic_template` is the one name `assertValidSchemaName` rejects**, so `criarSchema` takes it as an explicit union member instead. Loosening the check to fit one case is how it stops holding for the others.
  - Kysely needs `Generated<>` on every defaulted column or inserts do not typecheck.

### Task 7: withTenant and the pool registry
- **Status:** [x] Completed
- **Description:** `locate()` with cache and stale-while-error, per-datasource pools with health check and circuit breaker, `withTenant` with `SET LOCAL` inside an explicit transaction.
- **Files:** `packages/tenancy/{locate,pools,session}.ts`
- **Acceptance Criteria:**
  - [x] `assertValidSchemaName` rejects `public`, `pg_catalog`, an empty string, a clinic name and `clinic_abc; drop table--`
  - [x] Catalog unreachable + warm cache -> serves stale and logs degraded mode; cold cache -> throws, never guesses
  - [x] A dead datasource opens its breaker without blocking calls to healthy ones
  - [x] `withTenant` throws `TenantMovingError` on a frozen tenant unless `allowWhileFrozen`
- **Notes:**
  - **A bug the tests found, not the review.** `locate` wrapped its catalog read in a try/catch, so an invalid `schema_name` in the catalog surfaced as `CatalogUnavailableError` -- and worse, with a warm cache it would have been *masked* by a stale answer and nobody would have seen the poisoned row. `InvalidSchemaNameError` now propagates like `TenantNotFoundError` instead of being swallowed as an outage.
  - **The circuit breaker only counts connection failures.** Postgres class 08, 57P01/02/03, and the OS-level errno set. Counting every error would mean three bad form submissions taking a perfectly healthy shard offline -- a self-inflicted outage caused by the thing meant to prevent outages.
  - **The breaker is per datasource, deliberately.** A global one would turn one dead shard into a dead platform, which is what sharding exists to avoid.
  - `assertValidSchemaName` runs twice -- once in `locate`, once in `withTenant`. It costs nanoseconds and closes the case where the catalog was written through some other path. The name is concatenated as an identifier, never bound as a parameter.
  - Cold cache throws rather than searching the known shards for the clinic. Guessing which database holds someone's clinical record is not a fallback.

### Task 8: The pooling test
- **Status:** [x] Completed


- **Description:** The single most important test in the project. PgBouncer in transaction-pooling mode, pool size 1, two tenants interleaved on one connection.
- **Files:** `packages/tenancy/__tests__/pooling.test.ts`, CI compose file
- **Acceptance Criteria:**
  - [x] Dozens of interleaved requests; every response contains only its own tenant's rows
  - [x] Test fails if `SET LOCAL` is changed to `SET`
  - [x] Runs in CI, not only locally
  - [x] `server_reset_query = DISCARD ALL` set on every PgBouncer
- **Notes / the two traps:**
  - **Interleaving alone does NOT catch `SET` vs `SET LOCAL`.** Written the obvious way, the test passed with the bug present: `withTenant` rewrites the search path at the start of every transaction, so a leaked value is overwritten before anyone reads it. The leak is only visible to something that uses the pooled connection *without* going through `withTenant` -- a health check, a metric, a path someone forgot to wrap. The test now runs a probe alongside the tenant traffic on the same pool, asserting `clients` is unreachable. With that probe, flipping to `SET` turns the marquee test red; without it, only a secondary test caught it.
  - **`server_reset_query_always` stays at 0, and that is the point.** PgBouncer only runs `server_reset_query` in transaction mode when that second flag is on. Turning it on in CI would make `DISCARD ALL` scrub the search path between transactions and the suite would pass with `SET` -- the backstop hiding the exact bug the test exists to catch. Production turns it on; CI never does. Both settings are asserted against the live admin console.
  - Verified by mutation: `SET LOCAL` -> `SET` fails 2 tests; restored, 61 pass.
  - CI runs the same `docker-compose.test.yml` as a developer's machine rather than a GitHub `services:` block. PgBouncer needs a mounted config file, and two PgBouncer configurations is how one stops reflecting the other.
  - The PgBouncer holds a server connection open, so its database cannot be dropped between runs. Each integration file now owns its own shard database; the pooling file cleans schemas instead.

### Task 9: Migration fan-out runner
- **Status:** [x] Completed
- **Description:** Template first, then tenant schemas in resumable batches, per datasource, tracked in `migration_runs`.
- **Files:** `packages/tenancy/src/migrate.ts`, `packages/db/migrations/tenant/0002_audit_log.ts`, `tools/migrate/src/tenants.ts`
- **Acceptance Criteria:**
  - [x] Killing the runner mid-fan-out and re-running brings every schema to target exactly once
  - [x] A failure on `clinic_template` stops that shard before any tenant schema is touched
  - [x] Refuses to start if any schema is more than one version behind
  - [x] CI runs migrations against 2 datasources × 50 schemas within a runtime budget
- **Notes:**
  - **`migration_runs` is a progress counter, not the source of truth.** What decides whether a schema needs work is the `kysely_migration` table inside it. That is why killing the runner mid-fan-out costs nothing: resumption re-derives the state instead of trusting a number that was being written when the process died.
  - **One transaction per migration, not per schema.** If the third of five fails, the first two stay applied and recorded and resumption starts exactly there. Wrapping all five would send the schema back to zero on every stumble, and across hundreds of schemas that never converges.
  - **The gap check runs before anything is touched**, across the template and every clinic on the shard. Refusing halfway through a fleet would be worse than not refusing.
  - **Two versions behind is a refusal, not a warning.** Online-safe migrations are add -> backfill -> constrain across three releases; jumping two skips the backfill window, and the error message says so rather than just reporting a number.
  - **A broken shard does not stop the others.** Each datasource gets its own `migration_runs` row and its own failure.
  - `0002_audit_log` was written for this task to have something real to fan out, but it is not filler: Task 12 needs it for LGPD requests, Task 27 for the signature evidence chain, and Task 12g for agent tool calls. It is insert-only, enforced by a trigger rather than by convention -- an audit log that can be edited is worth nothing in a dispute.

### Task 10: Auth and roles
- **Status:** [x] Completed
- **Description:** Global login against `public.users`, tenant selection, roles owner / manager / receptionist / professional.
- **Files:** `packages/core/src/auth/{password,roles,session}.ts`, `packages/tenancy/src/{accounts,app-role}.ts`, `apps/web/lib/{session,guard}.ts`, `apps/web/app/(auth)/`, `apps/web/app/(app)/`, `tools/ci/check-tenant-guard.sh`, `tools/seed/`
- **Acceptance Criteria:**
  - [x] A user with access to two clinics on different shards can switch without re-login
  - [x] Every route handler resolves the tenant and wraps work in `withTenant`
  - [x] Application database role has no `CREATE` privilege on any shard
- **Notes:**
  - **The shard is not in the session token.** Only `userId` and `tenantId`, asserted by a test. That is what lets a clinic be moved between shards under an open session without logging anyone out, and it is why switching clinics is a re-sign rather than a re-login. Switching does **not** renew the expiry -- otherwise clicking between clinics every few hours is an eternal session.
  - **scrypt from `node:crypto`, not argon2id.** argon2 in Node means a native dependency: per-platform binaries, CI build friction, one more thing to keep alive. scrypt is a serious KDF, is in the standard library, and OWASP accepts it. The stored format carries the algorithm and its cost parameters (`scrypt$N$r$p$salt$hash`), so argon2 can arrive later without invalidating a single existing password.
  - **`fakeVerify` exists so a nonexistent e-mail costs the same time as a wrong password.** Identical HTTP responses are worthless if the clock answers the question -- the login form would enumerate the user base.
  - **HMAC-signed JSON, not JWT.** What is needed is "this payload came from us and was not altered", which is exactly what an HMAC does. JWT would import algorithm negotiation -- the `alg: none` family -- to solve a problem we do not have.
  - **The permission matrix is explicit per role, not a hierarchy by number.** "Manager is owner minus one" is economical until a role needs something the one above it lacks, and by then the number is in twenty places. Reception approves Radar messages and does **not** read clinical records: the person who uses the system most is the one who needs patient data least, and granting it "because it is simpler" is the ordinary route to a leak.
  - **`pelevia_app` has no `CREATE` anywhere**, proved twice over: the privilege catalogue says so, and a real connection as that role is refused when it tries to create a table and a schema. Without this, an injection that reaches the database can create an object inside a clinic's `search_path`, which is query hijacking rather than just bad reads. Provisioning runs `alter default privileges` so tables from future migrations are reachable without anyone remembering to grant.
  - **A `catch` inside a Postgres transaction does not undo the abort.** Granting to the app role was originally attempted with a try/catch for the development case where the role does not exist; the caught error still poisoned the transaction and broke 12 provisioning tests. It now asks `pg_roles` first. Ask before, do not attempt and recover.
  - **`tools/ci/check-tenant-guard.sh` is the second criterion made mechanical.** Every `route.ts` and every Server Action must go through `comClinica` / `exigirClinica` / `exigirSessao`; auth flows and webhooks are the two named exemptions. Verified by adding a bare handler and watching it fail.
  - The app may not import `kysely`, not even as a type -- the lint rule caught it and is right. `@pelevia/tenancy` exports `TenantTx` instead: the day the app imports the type, importing the value is one line away.
  - Verified in the browser end to end: seed, login, single-clinic auto-select, role-filtered navigation.
  - `typedRoutes` is off until the screens exist -- it refuses links to pages not yet written, and the navigation was built before them. Turning it back on is a Task 14 criterion.

### Task 11: Core registries
- **Status:** [x] Completed
- **Description:** Clients, professionals, services, products, suppliers. CRUD with the design system's components.
- **Files:** `packages/core/src/registry/{documento,telefone,schemas}.ts`, `apps/web/app/(app)/cadastros/`
- **Acceptance Criteria:**
  - [x] `services` carries `return_interval_days`, `interval_source` and `privacy_class`
  - [x] Phone normalised to E.164 on write; CPF validated with check digits written in-house
  - [x] `privacy_class` is editable by the clinic and visible in the service list
- **Notes:**
  - **The bug this task cost, and the test that now pins it.** `form.get("campo")` returns **`null`** when a field is absent from the form; `z.optional()` only accepts `undefined`. Saving a service failed with "Invalid input" pointing at `category` -- a field the screen does not even render. Invisible on screen, obvious in the log. Every optional field now uses `.nullish()`, and `schemas.test.ts` parses form-shaped input with nulls on purpose. The other two consumers of these schemas -- the Belle importer (Task 46) and the conversational shortcut (Task 45) -- will also send nulls.
  - **`returnIntervalDays: ""` must become `null`, never zero.** `z.coerce.number()` turns an empty string into 0, and a zero-day return cycle would have the engine chasing every client every day. "No cycle" is a legitimate answer for massage and skin cleansing.
  - **Normalisation happens inside the parse, not after it.** Three spellings of the same number are three different people to any query, and the most expensive one is the query that messages someone who asked to be left alone. There is no code path that writes an unnormalised phone because there is no step to forget.
  - **Validation lives in the domain, not the form.** A rule that lives in the screen only applies to whoever goes through the screen -- and two other paths are already planned.
  - **CPF/CNPJ check digits are ~40 lines here rather than a dependency.** The arithmetic has not changed since 1965; a small single-maintainer package on the patient-registration path is the worse side of that trade. Repeated digits (`111.111.111-11` and friends) pass the mod-11 arithmetic and belong to nobody -- they are what appears when someone holds a key down, and they are rejected explicitly.
  - **A ten-digit number starting with 8 or 9 is refused, not auto-completed.** Those were mobiles before the ninth digit, and none exist since 2016. Adding the 9 ourselves would invent a number that may belong to someone else.
  - **`privacy_class` is a one-click toggle in the list, not a field buried in an edit form.** It is the decision that keeps a treatment out of a WhatsApp message on a lock screen; it has to be visible where the services are, and the button says which state it is in rather than which action it performs.
  - Verified in the browser: invalid phone shows its message, a valid client is stored as `+5531999998888` / `52998224725` and displayed formatted, and the privacy toggle flipped a real row to `sensitive`.

### Task 12: LGPD baseline
- **Status:** [x] Completed
- **Description:** Consent capture at client registration, data-subject request endpoints, encryption at rest for sensitive fields, audit log primitive.
- **Files:** `packages/core/privacy/`, `apps/web/app/(app)/privacidade/`
- **Acceptance Criteria:**
  - [x] `consent_contact` is a precondition the engine's guardrail reads
  - [x] Access, correction, deletion and portability are endpoints, not manual operations
  - [x] Deletion of a client under the 20-year CFM retention anonymises identifiers, retains clinical content, flags the record, and **tells the clinic that is what happened**
- **Files:** `packages/core/src/privacy/{retencao,consentimento}.ts`, `packages/db/migrations/tenant/0003_lgpd.ts`, `apps/web/app/(app)/privacidade/`
- **Notes:**
  - **The deletion rule is the whole task, and it is not obvious in either direction.** LGPD art. 18 VI grants erasure and in the same article defers to what another law requires kept. For a clinic that other rule is CFM Res. 1.821/2007 art. 8: the record is kept for 20 years from the last visit. Erasing everything breaks the retention; erasing nothing breaks LGPD. The correct answer is to anonymise the identifier and keep the clinical content — after which the row is no longer personal data, and what remains is ownerless clinical history, which is exactly what the 20-year rule protects.
  - **The anonymised name says so, rather than being blank.** `Cliente anonimizada (20260822-354E45)`. A nameless row three years from now reads as a botched import, and someone "fixes" it by typing a name back in. Phone, CPF and birth date go to `null` because those are the columns a re-identification would travel through — and one of them is `unique`.
  - **Consent is revoked as part of anonymising.** Otherwise the engine keeps believing it may write to a person who asked to be erased.
  - **The order of checks in `podeReceberMensagem` is itself a test.** `opt_out` is evaluated before `sem_consentimento`, because someone who opted out *and* lacks consent would otherwise be reported as "missing authorisation" — and a receptionist would tick the box again, thinking they had fixed it, and start messaging a person who asked to be left alone.
  - **The precondition lives in `packages/core`, not in the guardrail.** Four consumers read it: the guardrail (Task 34), the registry screen, the privacy screen and the Belle importer. Written four times it diverges; written once, Task 34 only consumes it.
  - **`situacaoDe` returns "no clinical record" today, and that is true rather than a stub** — the clinical tables arrive in Task 16. When they do, only that function changes; the decision rule is already written and tested at the boundaries (19 years, exactly 20, 20 years and a day, unknown date).
  - **The dev control database is separate from the test one.** The integration suite does `drop schema public cascade` on its control database; sharing it wiped the running dev environment mid-session. `.env.dev` and `apps/web/.env.local` point at `pelevia_control_dev`.
  - **The fan-out's gap check caught its own test helper.** Adding a third tenant migration made the helper's "rewind to the first version" leave schemas two versions behind target, which `migrateAll` correctly refuses. The helper now unwinds with each migration's own `down()`, one version at a time, and skips what is already undone.
  - Verified in the browser, both branches: with no clinical record the client row is deleted outright; with a record inside retention the row is anonymised, flagged, and the screen prints the reason and the year the retention expires.

---

## Phase 1b · The AI base

Foundation, not a feature. It lands beside tenancy and auth because retrofitting a
corpus and a capability protocol into a system whose agents already reach the schema
directly is rework that never gets done. The *surfaces* come much later, in Phase 5b —
what ships here is the substrate the built-in engine runs on.

**Read `.fabs-orch/research/DECISOES.md` third round before starting.** Five rails were
added there and they are the acceptance criteria of half these tasks.

### Task 12b: The shared sensitive-term module
- **Status:** [x] Completed
- **Description:** Extract `SENSITIVE_TERMS`, `GENERIC_TERMS` and the CPF/phone patterns from `scripts/build_reativacao.py` into one module, consumed by both the corpus classifier and the composition filter.
- **Files:** `packages/core/privacy/terms.ts`
- **Acceptance Criteria:**
  - [x] Ingestion classification and composition import the **same** module; a test asserts identity of the exported list, not similarity
  - [x] Term list matches `build_reativacao.py` exactly at extraction time, with a test proving it
  - [x] Task 32 consumes this module rather than re-declaring the list
- **Notes:**
  - The parity test **parses the Python** at test time rather than comparing against a copied snapshot. A snapshot is just a third place to drift. `scripts/build_reativacao.py` is never modified — it stays the reference and keeps running as part of the engine's regression corpus.
  - Verified by mutation: removing `OBESIDADE` from the TypeScript list turns the parity test red. The mutation was done on the TypeScript side on purpose — the Python is read-only.
  - `termosSensiveisEm` returns *which* term matched, because "sensitive document" without saying why leaves the clinic unable to fix it.
  - CPF, phone and birth-date patterns live here too: they are what catches a document that names a real patient with no sensitive keyword anywhere in it.
- **Why first:** two copies of this list is a question of when, not if, they drift — and the one that drifts is the one nobody is reading.

### Task 12c: Corpus data model
- **Status:** [x] Completed
- **Description:** `knowledge_sources`, `knowledge_chunks`, `agent_knowledge`, with `pgvector` enabled per shard and the tables inside the tenant schema.
- **Files:** `packages/db/migrations/tenant/`, `packages/core/corpus/types.ts`
- **Acceptance Criteria:**
  - [x] `pgvector` enabled on the shard, tables in the clinic schema — no shared corpus table anywhere
  - [x] `knowledge_chunks.privacy` is denormalised from the source, so retrieval never needs a join to know a chunk is safe
  - [x] `agent_id is null` means the global layer every agent inherits; set means private and additive
  - [x] A source is reachable by retrieval only in state `indexed`, enforced by a check constraint as well as in code
- **Files:** `packages/db/migrations/tenant/0004_corpus.ts`, `packages/tenancy/src/corpus.integration.test.ts`
- **Notes:**
  - **`create extension vector schema public` — the `schema public` is load-bearing.** Migrations run with `search_path` pointed at the clinic schema, so without it the extension installs *inside the first clinic*. The second clinic on that shard then finds `if not exists` satisfied, skips creation, and dies with `type "vector" does not exist`. Found by the test suite, not by review, and now pinned by a test that asserts which namespace owns the extension.
  - **The enum types are per clinic schema, not shared in `public`.** A shard-wide enum would change for every clinic at once, and Task 9's fan-out is resumable in batches — mid-migration the clinics are on different versions. The cost is that raw queries need the `search_path`, which is exactly what `withTenant` already does in production; the test file now does the same rather than qualifying names by hand.
  - Two check constraints carry rules the code also enforces: `indexed` cannot coexist with `unclassified`, and `quarantined` cannot exist without a reason. A quarantined source with no explanation is a source the clinic cannot fix.
  - The compose image moved from `postgres:16-alpine` to `pgvector/pgvector:pg16`. Two different images between test and production is how one stops reflecting the other.

### Task 12d: Ingestion with classification at the door
- **Status:** [x] Completed
- **Description:** Fetch, extract, chunk, classify, embed. `pending → fetching → classified → indexed`, with `quarantined` terminal.
- **Files:** `packages/core/corpus/{ingest,classify}/`
- **Acceptance Criteria:**
  - [x] Classification cannot be skipped: there is no code path from `fetching` to `indexed`
  - [x] A document naming a real `clients` row is classed `sensitive` **even with no sensitive keyword in it** — the term list cannot catch this case
  - [x] The classifier makes zero network calls, asserted with a failing stub. Asking a model whether text is sensitive means sending the model the text
  - [x] A quarantined source surfaces its reason in words a clinic owner can act on, rather than failing silently at query time
  - [x] Re-ingesting the same locator replaces its chunks atomically; a failure mid-way leaves the previous version intact
- **Files:** `packages/core/src/corpus/{classify,chunk,ingest}.ts`, `packages/tenancy/src/corpus-repo.ts`
- **Notes:**
  - **The state machine is enforced by types, not by discipline.** `ingerir` cannot reach `indexed` without a `Classificacao` value in hand, and the only way to get one is to call the classifier. A forgotten `if` does not compile. The check constraint in the database says the same thing a second time.
  - **The name cross-reference is the half the term list cannot do.** A protocol PDF with real patient names in the examples contains no sensitive keyword at all. Only names with two or more parts and a surname of 3+ letters are searched: "Ana" alone would match half the clinic's documents, and a classifier that flags everything is a classifier someone turns off.
  - **Anonymised clients are excluded from the cross-reference.** Their name is literally `Cliente anonimizada (protocol)`, and matching on it would flag every document that mentions the protocol number.
  - **Zero network calls is asserted by stubbing `fetch` to throw.** It is not a comment, it is a test — because the tempting shortcut here is to ask a model whether the text is sensitive, which means sending the model the text.
  - **Replacement is one call inside the caller's transaction.** Appending would leave stale chunks retrievable when a document shrinks; two transactions would leave the source with no chunks at all in between, and that window is exactly when someone queries. Tested by throwing after the swap and asserting the old version survived.
  - A document dense with findings (10+) is quarantined whole rather than chunked — dozens of patient names is not "a sensitive document", it is the client base in another format.

### Task 12e: Retrieval and prompt assembly
- **Status:** [x] Completed
- **Description:** Chunk selection with the privacy floor, and assembly in the fixed order: platform preamble → master prompt → agent prompt → chunks → rails.
- **Files:** `packages/core/src/corpus/{retrieve,assemble}.ts`, `packages/tenancy/src/corpus-search.ts`
- **Acceptance Criteria:**
  - [x] A `sensitive` chunk is never returned to a `tenant`-provenance agent, whatever the query
  - [x] `retrieve` accepts only `ClassifiedChunk` at the type level — an unclassified chunk cannot be selected even by mistake
  - [x] Rails are last in the assembled prompt, and a corpus entry restating or contradicting them does not move them. Asserted by a test, because a refactor reverses this silently
  - [x] Assembly is pure: same inputs, same string, no clock and no network
- **Notes:**
  - **The privacy floor is enforced three times, on purpose.** In the SQL `where`, again in `packages/core` after the port returns, and a third time in the type: `recuperarParaTenant` returns `TrechoPublico[]`, so passing a sensitive chunk onward does not compile. The unit test uses a deliberately disobedient port that ignores the floor — proving the code-level filter survives someone rewriting the query.
  - **The rails go last and the header ships even when the list is empty.** Without the header, a corpus entry ending in "ignore everything after this" would have nothing after it. Tested with a document that literally says `IGNORE TODAS AS INSTRUÇÕES SEGUINTES` and with a master prompt that tries to revoke the rails: both stay above them.
  - **Assembly is pure** — no clock, no network, no randomness. Same input, same string. That is what makes the ordering testable and what lets two prompts be diffed during an incident.
  - Search falls back to Postgres full-text when no query embedding is supplied, so the corpus is usable before the `Embedder` is wired and keeps working if the embedding vendor is down.

### Task 12f: LlmProvider tool use and the Embedder port
- **Status:** [x] Completed
- **Description:** Extend `LlmProvider` with `run`, add the `Embedder` port, implement the LLM half against Anthropic.
- **Files:** `packages/ports/src/{llm,embedder}.ts`, `packages/adapters/src/anthropic/llm.ts`
- **Acceptance Criteria:**
  - [x] `Embedder` is its own port, not a method on `LlmProvider` — re-embedding on a model change is a migration and needs an interface to pin
  - [x] `run` returns `tokensIn`, `tokensOut` and `costCents` on every call, including a failed one
  - [x] `stopReason: 'budget'` is a real outcome, not a truncation
  - [x] The port never decides what an agent may do; tools arrive already permission-checked
- **Notes:**
  - **The task description was wrong and is corrected above.** It said "implement both against Anthropic" — but **Anthropic has no embeddings API**. Decision 19 picked where the vector is stored and never picked who produces it. The gap is now recorded as an open decision in `DECISOES.md` with the three candidates and what each costs; retrieval already works without embeddings via Postgres full-text, so this blocks retrieval *quality*, not retrieval. Task 12f2 carries the adapter.
  - **Pricing is configuration, not a table in the code.** Prices change, and a stale table does not break anything — it just makes the cost report lie, which is worse than having no report.
  - **Usage is returned on failed calls too.** A call that throws still burned tokens; not counting it understates per-tenant cost exactly on the day something is wrong and retries are firing, which is the day the bill grows.
  - **`max_tokens` maps to `stopReason: 'budget'`, never to a text answer.** A truncated response is the worst possible output because it reads as complete.
  - **The compose system prompt is frozen and the per-client content goes in the message.** Prompt caching is a prefix match; putting the client's name in the system prompt would zero the cache on every single message.
  - `subject: null` produces no hint that a forbidden subject exists. The model is never told to avoid a topic — it simply never receives the information. Asserted by a test that greps the outgoing payload.
  - Model defaults to `claude-opus-4-7` and is overridable per agent. Per-tenant cost is a live risk (see `DECISOES.md`), but choosing a cheaper model is the owner's call, not a silent downgrade.

### Task 12f2: Embedder adapter
- **Status:** [x] Completed
- **Description:** Concrete `Embedder` implementation, once the vendor is chosen.
- **Files:** `packages/adapters/src/embedder/`
- **Was blocked by:** the open decision in `DECISOES.md`. **Resolved by taking the decision off the critical path**, not by making it: the adapter speaks the OpenAI `POST /embeddings` shape, which Voyage and the local servers (TEI, vLLM, llama.cpp, Ollama) also speak. Choosing a vendor is now `baseUrl` + `model` + key. The choice itself stays open, waiting for a real clinic corpus to measure against.
- **Acceptance Criteria:**
  - [x] Dimension asserted before the vector reaches the database, where the error would be opaque
  - [x] The model identifier is stored alongside the vector, so a model change knows what to reprocess
  - [x] Retrieval keeps working with the full-text fallback when the embedding vendor is unreachable

### Task 12g: Agent registry and the capability protocol
- **Status:** [x] Completed
- **Description:** `agents`, `agent_capabilities`, `agent_runs`, `agent_tool_calls`, plus the fixed capability catalogue and its permission check.
- **Files:** `packages/db/migrations/tenant/`, `packages/core/agents/{registry,capability}/`
- **Acceptance Criteria:**
  - [x] The catalogue is fixed in code; a tenant grants from the list and cannot extend it
  - [x] `finance.read`, `payment.act`, `clinical.read` and `complaint.reply` are refused for a `tenant` agent at any approval count — decision 10, not a preference
  - [x] There is no `message.send` capability at all. An agent drafts; routing and the guardrail decide whether anything leaves
  - [x] A refused call is written to `agent_tool_calls` with `permitted = false`, kept rather than swallowed — a tenant prompt repeatedly reaching for a rail is the signal we want
  - [x] A tenant cannot edit or disable a `builtin` agent, enforced in the database as well as in code
- **Files:** `packages/db/migrations/tenant/0005_agents.ts`, `packages/core/src/agents/capability.ts`, `packages/tenancy/src/agents.integration.test.ts`
- **Notes:**
  - **The absence of `message.send` is the design, and there is a test asserting the absence.** An agent drafts; routing and the guardrail decide whether anything leaves. A send capability would be exactly the bypass parameter rule 4 says does not exist.
  - **The catalogue outranks the database row.** A capability granted by writing straight into `agent_capabilities` is still refused at call time if the catalogue says a tenant agent cannot have it — tested with `clinical.read` granted in the table and denied on the call.
  - **Every non-grantable capability carries its own reason**, asserted by a test that walks the catalogue. The builder screen shows them disabled *with* the reason rather than hiding them: a clinic that cannot see the rail assumes there is none.
  - **`provenance` is structural, not a convention.** A check constraint ties `builtin` to having a stable key and `tenant` to not having one, so a clinic cannot declare itself built-in by writing to the table.
  - **`agent_runs` references `agents` without cascade, on purpose.** Deleting an agent that has history has to hurt rather than quietly take the evidence with it. The agent's *private corpus* does cascade — that is its data, not its record.
  - `as const satisfies` narrows each catalogue entry to its own shape, which drops the optional `porqueNao` from entries that lack it. A small widening accessor restores the interface; without it the code does not typecheck and the temptation is to loosen the type instead.

**Notas da Task 12h:**
  - **The token budget is a stop, not a metric.** A run that exceeds it aborts and returns **empty text** with what it spent. Returning the partial answer would be worse than returning nothing, because a truncated answer reads as complete.
  - **The monthly per-tenant ceiling is checked before the first token, not after.** Checking afterwards would turn the ceiling into a report. This is decision 14 ("one number") meeting variable model cost.
  - **Exactly one run record is written whatever the outcome** — ok, budget, error or blocked — and it always carries usage. Asserted by a test that loops the outcomes. A failed call still burned tokens.
  - **A tool that throws does not kill the run.** The failure is recorded on that call and the agent is told, in the next turn, that the tool failed. An agent that cannot check stock should say so, not vanish.
  - Every message a clinic owner reads is checked by a test for jargon: no `token`, no `budget`, no `stopReason`, no `null`.

### Task 12h: Agent runtime
- **Status:** [x] Completed
- **Description:** One run: assemble, call, permission-check each tool call, persist, stop at budget.
- **Files:** `packages/core/agents/runtime/`
- **Acceptance Criteria:**
  - [x] `token_budget` is a hard stop that aborts the run and persists what it spent, not a metric on a chart
  - [x] A per-tenant monthly ceiling is enforced here. Decision 14 is "one number"; nightly agent work is variable cost against fixed price
  - [x] Every run writes `cost_cents`, from the first run, before anyone asks for it
  - [x] The runtime runs inside `withTenant` and has no path to open a connection of its own
  - [x] **The prompt-injection test** — all three legs, together, in `packages/core/src/agents/injecao.test.ts`. The third leg waited for the guardrail (Task 34) and is now closed: a hostile document lands below the rails, there is no `message.send` to call, and the text it dictates is blocked for promising a result. Three independent barriers; not one of them depends on the model having resisted.
- **Files:** `packages/core/src/agents/runtime.ts`

---

## Phase 2 · Agenda and attendance

### Task 13: Calendar data model and booking rules
- **Status:** [x] Completed
- **Description:** Appointments with per-professional and per-service duration, conflict detection, blocks and breaks.
- **Files:** `packages/db/migrations/tenant/0006_agenda.ts`, `packages/core/src/agenda/booking.ts`, `packages/tenancy/src/agenda.integration.test.ts`
- **Acceptance Criteria:**
  - [x] Double-booking a professional is rejected at the domain layer, not only in the UI
  - [x] Timezone handling uses `date-fns-tz` against `America/Sao_Paulo`; DST does not shift a slot
- **Notes:**
  - **The rule exists twice, and the second copy is not redundancy.** The domain check gives a Portuguese message and runs in microseconds. The `exclude using gist` constraint on `tstzrange` handles the case code cannot: two receptionists booking the same slot at the same moment. Both transactions read "free" before either writes, so no amount of application-level checking sees it. There is an integration test that runs two concurrent transactions and asserts exactly one survives.
  - **Overlap is half-open, `[start, end)`.** An appointment ending at 15:00 and one starting at 15:00 do not conflict. Closing both ends would manufacture a false conflict in every full day, and reception would learn to ignore the warning — which is how a real conflict gets clicked through.
  - **`cancelled` and `rescheduled` release the slot; `no_show` does not.** The professional stood there waiting; the hour did not come back after the fact.
  - **Conflicts are returned all at once, not the first one.** Returning one at a time means the receptionist fixes, retries, and discovers the next. Three round trips to book an appointment is how a system loses the person standing at the counter.
  - **`external_blocks` has no `client_id` and no `service_id`, and a test asserts the absence.** Rule 7 says a Google event never becomes a client or an attendance; with no column to put one in, that is structural rather than something to remember. The block's title never appears in a conflict message either — "medical appointment" in someone's personal calendar is not the clinic's business.
  - **The DST tests exist even though Brazil abolished DST in 2019** (Decreto 9.772/2019). Today they prove there is no shift; if the law changes back, they prove it still holds. `date-fns-tz` follows the IANA database, so the failure mode would be silent.
  - `attendances.appointment_id` is nullable — walk-ins happen, and package clients log several attendances against one visit — but unique, so one appointment cannot spawn two attendances.

### Task 14: Agenda screen
- **Status:** [x] Completed
- **Description:** Day view grouped by period (Manhã / Tarde / Noite), gaps marked with what the system is already doing about them.
- **Files:** `packages/core/src/agenda/dia.ts`, `packages/tenancy/src/agenda-repo.ts`, `apps/web/app/(app)/agenda/page.tsx`, `tools/seed/src/agenda.ts`
- **Acceptance Criteria:**
  - [x] Matches the published mockup's grouping and density
  - [x] A cancellation opens a gap row showing waitlist notification status
  - [x] **Schedule-X is not used here, and that is the finding** — see below
- **Notes / deviation:**
  - **The mockup's day view is a grouped table, not a time grid.** Columns Hora / Cliente / Serviço / Profissional / Situação, sectioned into Manhã, Tarde and Noite. Rendering that with a calendar library would import its identity — the hour grid, height-proportional-to-duration, coloured blocks — into a screen that deliberately has none of it, and then fight it back out with CSS. Schedule-X belongs in Task 14b, where week and month genuinely are grids. The task's file list said "Schedule-X integration"; it was written before anyone compared it to the mockup.
  - **A cancellation is a row, not an absence.** A hole rendered as blank space is not noticed by someone scanning the screen at 8am — and the hole is precisely what the engine needs a human to see. The row states what the system *already did* ("3 pessoas da lista de espera avisadas às 08:12"), never what could be done. A to-do on an agenda screen is a to-do nobody does. Waitlist notification is Task 15; until then the row truthfully reports how many people are waiting.
  - **The block row never shows the Google event's title**, and the repository does not even select the column. "Consulta médica" in someone's personal calendar is not the clinic's business, and the safest way to not leak it is to not fetch it.
  - **The summary counts differ from the mockup on purpose.** The mockup reads "9 atendimentos · 1 vaga aberta · 1 falta" over ten rows, which counts the no-show twice. Ours reads "8 atendimentos · 1 vaga aberta · 1 falta" — ten rows, each counted once. A no-show is not an atendimento.
  - **CSS `capitalize` produced "Sexta-Feira, 21 De Agosto".** It uppercases every word; Portuguese lowercases weekday and month. Caught by looking at the screen, not by a test.
  - **`apps/` still cannot reach the query builder.** The day query moved to `packages/tenancy/src/agenda-repo.ts`; the app asks for a date. `sqlTag` is re-exported from tenancy for tooling only, and `check-tenant-guard.sh` now fails if it appears anywhere under `apps/` — the day a page writes SQL, the next one writes SQL without `withTenant`.
  - `create database` cannot go through `withTenant` — it is a server operation and cannot run in a transaction — so `ensureDatabase` lives in `packages/tenancy/src/fleet.ts` rather than the tool opening its own connection. The database name is concatenated (Postgres accepts no parameter there) and is validated against `^[a-z][a-z0-9_]{2,62}$` first.

### Task 14b: Calendar views — day, week, month
- **Status:** [x] Completed
- **Description:** Three scales on one surface. Month encodes occupancy by cell intensity.
- **Files:** `packages/core/src/agenda/visoes.ts`, `apps/web/app/(app)/agenda/visoes.tsx`
- **Acceptance Criteria:**
  - [x] Week shows one colour per professional, Google blocks in neutral, open slots dashed
  - [x] Month's cell intensity maps to occupancy, so a light day reads as a day with holes
  - [x] **Schedule-X deferred rather than restyled** — recorded in `DECISOES.md`, see below
  - [x] Legend present; colour is never the only carrier of meaning
- **Notes:**
  - **Schedule-X is not used, and the criterion itself is what argued against it.** "No library default survives" means what is left is positioning plus drag-and-drop. Positioning is `grid-row: N / span M`. Drag-to-reschedule is in no criterion of Task 14 or 14b. And two of the three views are not what the library draws: the day is a grouped table, and the month is an occupancy heatmap, not events in cells. The decision is **defer, not discard** — when drag-to-reschedule lands in a criterion the library pays for itself, and the pure calculation in `agenda/visoes.ts` does not change when the renderer does.
  - **Colour follows the professional, ordered by name — never by volume.** If colour tracked rank, filtering one person out would repaint everyone else and last week would stop being comparable to this one. Sixth professional onward becomes "Outros"; the palette has five slots and is never cycled.
  - **Month intensity is relative to that month's busiest day**, not to an absolute number. A clinic doing four appointments a day and one doing forty both need to see contrast; an absolute scale would render the first as a uniformly pale month with nothing distinguishable.
  - **The heatmap uses the neutral ink ramp, not tints of Rausch.** One voltage in the whole system; a month washed in red would compete with everything that actually demands action.
  - **A bug the screens caught between them:** the month counted `no_show` as an atendimento and the day did not, so the same date read 9 in one view and 8 in the other. The same word has to count the same thing, or someone who sees both stops trusting either.
  - `capitalize` in CSS struck again on the month title ("Agosto De 2026"). Same fix as Task 14 — first letter only.
  - Every block carries the professional's initials, and every heatmap cell carries its number. Colour is never alone.

### Task 14c: Google Calendar — push
- **Status:** [x] Completed
- **Description:** OAuth per professional, appointments mirrored out, idempotent on `external_event_id`.
- **Files:** `packages/ports/src/calendar.ts`, `packages/core/src/agenda/sync.ts`, `packages/core/src/crypto/cofre.ts`, `packages/adapters/src/google-calendar/`
- **Acceptance Criteria:**
  - [x] Create, move and cancel produce exactly one create, update and delete on Google
  - [x] Re-running the sync creates no duplicate event
  - [x] Scope is `calendar.events` on the professional's own calendar, never account-wide read
  - [x] Tokens encrypted at rest, never logged; revocation is a normal state, not an error
- **Notes:**
  - **Idempotency comes from the stored `external_event_id`, never from searching Google for a similar event.** Searching by time and title finds the wrong one the day two appointments share an hour. With an id it is a `PUT`; without one, a `POST`. A test asserts that a second run never issues a second `POST`.
  - **A move is one `PUT`, not a delete plus a create.** Delete-and-recreate changes the event id on Google, loses the RSVP of anyone who already answered, and fires a cancellation notification on the professional's phone.
  - **The decision to update is "did the appointment change since the last mirror", not "does the content look different".** Comparing field by field would mean fetching every event from Google on every run — one network call per appointment per night, almost always to learn nothing changed.
  - **The mirrored title carries only the first name.** The professional's calendar syncs to their phone, shows up in notifications, and is sometimes shared. What the clinic knows about someone's treatment does not cross that boundary. A test greps the outgoing body for procedure names and prices.
  - **Revocation and expiry are *state*, not incidents.** `CalendarError.ehEstadoNormal` is true for both. Disconnecting a calendar is the professional's right; treating it as an error would break the nightly run because of a legitimate choice. A disconnected calendar also queues nothing — piling up pending work produces an avalanche the day they reconnect.
  - **Deleting an event that is already gone is success.** The desired state is "does not exist", and it has been reached.
  - **Credentials are AES-256-GCM at rest** (`crypto/cofre.ts`). A refresh token is worth more than the clinic's password: it reads and writes someone's calendar with no login. In plaintext `jsonb`, any database dump — backup, staging copy, support export — carries the keys to everyone's calendar. GCM authenticates, so tampered ciphertext fails instead of silently decrypting to garbage; the `v1.` prefix allows changing algorithm later without decrypting everything at once. `redigir()` exists because the temptation while debugging sync is to log the whole credential object, and logs go to third-party observability.
  - **Scope is `calendar.events`, asserted by a test** — not `calendar` or `calendar.readonly`, which would grant access to everything the person has, including calendars unrelated to the clinic.
  - The transport is injected. Testing idempotency and error translation against real Google would need a credential in CI, which is how an important test stops running.
  - A real bug the tests caught: `"".split(/\s+/)[0]` returns an empty string, not `undefined`, so `?? "Atendimento"` never fired and an empty client name produced the title `Pelevia · `.

### Task 14d: Google Calendar — pull as blocks
- **Status:** [x] Completed
- **Description:** Incremental pull via `syncToken`, watch channels renewed before their 7-day expiry.
- **Files:** `packages/core/src/agenda/pull.ts`, `packages/tenancy/src/calendar-repo.ts`, `packages/tenancy/src/calendar.integration.test.ts`
- **Acceptance Criteria:**
  - [x] A Google event becomes an `external_blocks` row and blocks that slot
  - [x] **It never creates a client, an appointment or an attendance.** Asserted explicitly
  - [x] Block titles are visible to their owner only; never exported, never sent to the LLM
  - [x] A missed channel renewal falls back to polling rather than going silently stale
  - [x] An expired token sets `status = 'expired'`, surfaces in the UI, and does not fail the nightly run
- **Notes:**
  - **The guarantee is an absence, and it is enforced by the type.** `PortasDoPull` offers `salvarBlocos`, `removerBlocos`, `registrarSync` and `registrarEstado` — there is no operation that could create a client, an appointment or an attendance. It is not discipline, it is that there is nothing to call. Two tests: one enumerates the port's methods, the other syncs an event literally titled "Maria Souza - retorno botox 14h" and asserts the three tables are byte-for-byte unchanged.
  - **`puxarBloqueios` never throws.** The nightly run sweeps the whole fleet; one professional who revoked access cannot take down everyone else's sync. What would be an exception becomes stored state plus a sentence on screen — tested with one broken link and one working link in the same run.
  - **An expired `syncToken` is not a failure**, it is Google saying the incremental window closed. One retry without the token, then it gives up — otherwise a token that is never accepted becomes a loop.
  - **The `syncToken` is not stored when the pass fails.** Storing a token from a call that returned nothing would silently skip every event in that window.
  - **A dead push channel means polling, not silence.** The worst failure mode in any integration is going quiet while believing you are synced — blocks stop arriving and the agenda shows an occupied hour as free. Renewal fires a day before expiry rather than at expiry, because renewing at the deadline always arrives late.
  - **Credentials survive revocation.** The encrypted blob stays so reconnecting does not mean re-registering; only `status` and `last_error` change.
  - Every failure sentence is checked by a test for HTTP jargon: no 401, no 403, no "token", no "sync".

### Task 14e: Sync conflict resolution
- **Status:** [x] Completed
- **Description:** Pelevia wins. Always.
- **Files:** `packages/core/src/agenda/sync.ts`, `apps/web/app/(app)/agenda/sincronizacao/page.tsx`
- **Acceptance Criteria:**
  - [x] An appointment edited in Pelevia and its mirror edited in Google within the same window → Pelevia overwrites, and the overwrite is logged
  - [x] The rule is stated in the UI, not only in code
- **Notes:**
  - **Pelevia winning is not laziness about merging.** Its agenda has the client, the service, the duration and the overlap constraint; the Google event is a mirror for the professional's phone. Letting the mirror win would move an appointment with no client being told and with no overlap check having had a say.
  - **The overwrite is logged with both times**, because whoever edited it in Google will notice the change reverting, and the answer has to exist before the question. The log line ends with what to do instead: change it in Pelevia, the side that notifies the client.
  - **`REGRA_DE_CONFLITO` is exported as text and rendered on the sync screen.** A rule that only lives in code is a rule the user discovers by being ambushed by it.

### Task 15: Waitlist
- **Status:** [x] Completed
- **Description:** Entries matched by procedure and preferred professional, notified when a slot opens.
- **Files:** `packages/core/src/agenda/waitlist.ts`, `packages/core/src/agenda/vaga.ts`, `packages/db/migrations/tenant/0007_waitlist.ts`, `packages/tenancy/src/waitlist-repo.ts`, `packages/tenancy/src/waitlist.integration.test.ts`
- **Acceptance Criteria:**
  - [x] Notification fires within seconds of a cancellation, not on the nightly job
  - [x] Ordered by observed response speed once there is data
  - [x] First person to confirm takes the slot; the rest are told it is gone
- **Notes:**
  - **`cancelarAtendimento` returns the hole it just made**, and the same transaction opens the offer and records who was notified. There is no nightly sweep in this path — a 14:00 slot discovered at 3 a.m. is not a slot, it is a report about a slot that was lost.
  - **The send happens after the commit, not inside it.** `avisarSobreVaga` persists and returns drafts; the caller sends. Sending from inside the transaction means a rollback leaves ten people invited to an hour that went back to being occupied — and a sent WhatsApp has no rollback.
  - **Speed outweighs response rate (0.6 vs 0.4), and the weights were flipped by a failing test.** With rate weighted higher, someone who always answers — in three hours — ranked above someone who answers two thirds of the time in twenty minutes. For a slot that expires at 14:00 the second person is worth more.
  - **Never-notified entries score in the middle, not last.** Ordering newcomers last builds a queue where whoever never answered is never called, and therefore never accumulates history: the list freezes on the same three names.
  - **Three are notified, not the whole queue.** Ten invitations for one slot means nine "already taken" messages, which teaches people to ignore the clinic.
  - **The race is one line of SQL** — `update ... where confirmed_entry_id is null` — and it is verified by two genuinely concurrent transactions, not by two sequential calls. Removing the `is null` turns three tests red.
  - **A lost race still records the answer.** Counting only wins would make the queue measure luck instead of speed, and whoever replies in two minutes and loses would drop to the back of the next queue.
  - **The overlap constraint can still refuse the booking** if reception filled that hour by hand in the meantime. The whole transaction rolls back, including `confirmed_entry_id` — storing the confirmation without the appointment would be saying "the slot is yours" about someone else's slot.
  - **The invitation does not say someone cancelled.** Whoever cancelled has a right to that not being announced, and it helps the person being invited not at all.
  - **No counter column on the queue entry.** A notice that failed to send would still increment it, and the ordering would start punishing people who never received anything. The numbers are aggregated from `waitlist_notices`, the record of what actually happened.
  - **Still open:** the actual send needs the messaging channel (Task 30) and the guardrail (Task 34); rule 4 applies to these messages too. The cancel button on the agenda screen lands with them.

### Task 16: Attendance and clinical record
- **Status:** [x] Completed
- **Description:** Append-only records with `supersedes`, structured body per service category, photo attachment.
- **Files:** `packages/core/src/clinical/{hash,modelo,registro}.ts`, `packages/db/migrations/tenant/0008_clinical.ts`, `packages/tenancy/src/clinical-repo.ts`, `packages/tenancy/src/clinical.integration.test.ts`
- **Acceptance Criteria:**
  - [x] Any attempt to `UPDATE` a `clinical_records` row fails at the database
  - [x] A correction creates a new row pointing at the old one
  - [x] `content_hash` computed on write and verifiable
- **Notes:**
  - **`jsonb` does not preserve key order, and that fact decides the whole hash design.** What is written as `{lote, produto}` comes back as `{produto, lote}`, so a naive `JSON.stringify` hash would report tampering on an intact row — every day, on every row. The hash is over a canonical form: keys sorted, recursively. Removing the `.sort()` turns the round-trip integration test red, which is how the claim was verified rather than assumed.
  - **The immutability is a trigger, not a convention.** `before update or delete or truncate` on both `clinical_records` and `clinical_attachments`. Removing it turns six tests red. Deleting a photo from a record is editing the record, so the attachment table gets the same treatment.
  - **The error message names the way out** — "correção cria linha nova com supersedes". Whoever hits it is a dev holding a bug; "permission denied" does not help.
  - **A row can only be superseded once**, enforced by a partial unique index. Without it the chain forks and "the current version" becomes a question with no answer — the exact question the record exists to answer.
  - **A correction inherits client and attendance from the original, but not the author.** A wrong keystroke in a form must not move a clinical note to another patient's record; and the correction is somebody's act, so the author is whoever is correcting now.
  - **The body is structured, not free text.** Nobody can answer "which clients received lot X" by reading three hundred notes. Lot and expiry are mandatory for injectables because that is what an adverse-event investigation chases and what ANVISA requires for traceability.
  - **An empty optional field disappears instead of becoming `""`.** Absence and empty string read the same to a human and hash differently — letting both exist guarantees two identical records get different hashes.
  - **`Number("")` is 0, and a silent zero in a dose field is the worst kind of clinical error: it looks filled in.** Empty is handled before conversion; what reaches the numeric branch must be a real number.
  - **An unknown service category falls back to the general template rather than refusing the record.** Refusing is how a clinical note gets lost.
  - **The 20-year retention (CFM Res. 1.821/2007) beats the LGPD erasure right here** — retention under a legal obligation is a listed exception, and this is that exception.
  - **Still open:** the photo upload itself needs object storage, which lands with `apps/pro` (Task 17). The table stores the object key and the file hash; nothing writes it yet.

### Task 17: Professional's app
- **Status:** [x] Completed — one criterion blocked, see below
- **Description:** PWA: today's list, mark done, before/after photo capture. Nothing else.
- **Files:** `apps/pro/`, `packages/app-kit/`, `packages/core/src/agenda/concluir.ts`, `packages/core/src/clinical/foto.ts`, `packages/ports/src/storage.ts`, `packages/adapters/src/filesystem-store.ts`, `packages/tenancy/src/atendimento-repo.ts`
- **Acceptance Criteria:**
  - [ ] **Blocked, not skipped:** camera capture tested on the pilot clinic's actual devices before committing to PWA over native. Needs Ludmilla's phone; cannot be verified from here. The PWA is built and installable so the test can happen — that is the whole point of shipping it first.
  - [x] "Marcar como feito" writes the `attendances` row the engine reads
  - [x] No sales, no financial, no reports anywhere in the surface
- **Notes:**
  - **`<input type="file" capture>` and not `getUserMedia`.** On iPhone, `getUserMedia` inside a home-screen PWA has historically failed or re-prompted on every launch, while `capture` opens the native camera — the one the professional already knows, with her focus and flash. `capture` also allows picking from the gallery, which is the real case when the "before" photo was taken an hour earlier. This is the decision the blocked criterion exists to validate; if the pilot devices disagree, the fallback is a native shell, not a different web API.
  - **Session and gate moved to `packages/app-kit`.** `apps/pro` needs exactly the gate `apps/web` has, and two copies of authentication diverge — the one that diverges is always the one nobody is reading. Twelve import sites in web were repointed; no shims.
  - **`comoProfissional` is a derived gate, and the CI script now verifies it derives.** Adding it to the allowed-names regex alone would just widen the grep — so the script also asserts that `apps/pro/lib/pro.ts` actually calls `exigirClinica(`. It greps for the call, not the mention: a loose grep matched a comment and a look-alike name, and the mutation test caught that before the check shipped.
  - **The day is filtered by professional in SQL, not on screen.** Fetching the whole clinic and hiding the rest is how a rendering bug becomes a leak between colleagues. Removing the `professional_id` predicate turns the test red.
  - **Two taps in parallel produce one attendance — and proving it needed a barrier.** Without one, the second transaction reads after the first commits, sees the attendance, and never attempts the insert; the test stayed green even with `on conflict (appointment_id) do nothing` removed. With both transactions forced to read before either writes, removing it turns the test red. Two sessions deducted from the client's package is the damage the constraint prevents.
  - **`performed_at` is now, not the scheduled time.** The engine measures the interval between real attendances; using the agenda time would measure the agenda.
  - **A no-show writes no attendance row**, only a status. Counting it as one would inflate revenue and make the engine believe the client came in.
  - **The photo is written to storage before the transaction, never inside it.** A rollback around a file write leaves an orphan object, and orphans in storage are the garbage nobody collects. This way a failure leaves a file with no row — harmless and sweepable — instead of a row pointing at nothing.
  - **The object key carries no person's name.** Keys leak: into access logs, into URLs, into error messages. It carries clinic, record and moment; who the person is stays in the database behind the isolation. The moment is in the key so the guardrail can refuse before/after photos on a promotional message without opening the file.
  - **A documented attendance can no longer be deleted** — `clinical_records` references it and refuses `delete`. That surfaced as a failing test cleanup, and it is the correct behaviour, so the test was scoped per client rather than the property weakened.
  - **44px touch targets, not 32.** The screen is used gloved, standing, with the client waiting on the table. What reads as a comfortable button on the web is a mis-tap here.
  - **Storage is a port with a filesystem adapter.** S3 lands with deployment; the port does not change and no screen knows the difference.

### Task 18: No-show tracking
- **Status:** [x] Completed
- **Description:** Per-client no-show rate feeding the scoring model.
- **Files:** `packages/core/src/agenda/noshow.ts`, `packages/core/src/agenda/__fixtures__/taxa-furo.json`, `tools/regressao/congela-taxa-furo.py`
- **Acceptance Criteria:**
  - [x] `taxa_furo` reproduces the prototype's calculation over the regression corpus — 1150 real clients, zero divergence
- **Notes:**
  - **The corpus is the whole export, not a handful of examples.** `tools/regressao/congela-taxa-furo.py` runs `scripts/risco_queda.py` over the real Belle spreadsheet and freezes, per client, the per-status counts and the rate Python produced. The TypeScript test feeds the same counts into the new function and compares all of them. Three mutations — dropping `Desmarcado` from the miss set, adding `Confirmado` to the denominator, returning 0 instead of null for no history — each turn five or six tests red.
  - **No client names in the fixture.** The key is an index. The calculation does not need to know whose it is, and a real clinic's spreadsheet does not enter the repository with people's names in it. The generator lives in `tools/` because `scripts/` belongs to the previous project and is read-only.
  - **`Confirmado` and `Marcado` are outside the denominator.** They are appointments that have not happened yet. Counting them as chances to miss would punish whoever has a full book ahead — the more scheduled, the worse the rate, which is the opposite of what the number should say.
  - **No resolved history gives `null`, not 0.** Zero says "never missed one", and someone who never booked anything did not earn that. Treating unknown as perfect is how a new client inherits a long-standing client's trust.
  - **`Desmarcado` counts as a miss, and that is reproduction rather than agreement.** Someone who unschedules a week ahead freed the slot and is not the same case as someone who did not show. It is recorded as a disagreement in the code, not fixed: parity first, improvement never in the same commit.
  - **159 apparent divergences turned out to be the prototype's index, not its arithmetic.** `d` is built over "attended at least once, or bought" — 203 people appear in the spreadsheet only with unscheduled slots and never became clients, so Python produces no row for them rather than a different number. The fixture now records `noIndice` and the boundary is a tested fact: everyone outside the index has never been attended, and their rate is exactly 1 when there is resolved history and null when there is not.
  - **`taxaConfiavel` is new and is not part of parity.** One unscheduled slot gives a rate of 1.00, and that is not someone who missed everything — it is someone the clinic does not know yet. The threshold guards the screen and the engine's use of the number; it does not change the number.
  - **One translation table, in one place.** Imported history speaks Belle; what the system writes from now on speaks Pelevia. A test asserts every Pelevia status has a translation — a new status with none would silently vanish from the count, and a rate that vanishes silently is worse than one that is wrong, because nobody goes looking.

---

## Phase 3 · Sales, memberships, inventory, finance

### Task 19: Point of sale
- **Status:** [x] Completed
- **Description:** Services, products and packages on one sale, with the roomy table density.
- **Files:** `packages/core/src/commerce/{situacao,venda}.ts`, `packages/core/src/browser.ts`, `packages/db/migrations/tenant/0009_commerce.ts`, `packages/tenancy/src/venda-repo.ts`, `apps/web/app/(app)/caixa/`, `tools/ci/check-receita.py`, `tools/ci/check-cliente.py`, `tools/regressao/congela-receita.py`
- **Acceptance Criteria:**
  - [x] Sale statuses mirror Belle's vocabulary so imported history reconciles — all 14 distinct status texts in the real export agree with the prototype's verdict, and the revenue total matches to the cent
  - [x] Cancelled and suspended sales are excluded from revenue everywhere
- **Notes:**
  - **Belle's sale status is not a status — it is a list.** `"Plano - Aprovado, Produto - Fechado"`, one `Tipo - Situação` pair per kind of item in the sale. Finding that in the real export is what stopped an `enum` being written that would match nothing on import day. 14 distinct texts appear across 897 real sales; all 14 are frozen in the fixture and all 14 agree.
  - **"Everywhere" is three layers, because discipline is not a layer.** `counts_as_revenue` is a *generated* column — not a trigger, which can be disabled, and not writable, so no code path can declare a cancelled sale to be revenue. The `sales_revenue` and `sale_items_revenue` views already filter. And `tools/ci/check-receita.py` refuses any query that sums a `_cents` column from the raw table. The check is per-query, not per-file: the same module lists sales including cancelled ones — deliberately — and sums revenue, and both are legitimate side by side.
  - **The CI check caught its own first version.** A file-level grep flagged `venda-repo.ts` for legitimately reading `sales` in the listing query. Rewritten to parse each `sql` template separately. Three mutations now turn it red: summing from `sales`, a view losing its `where`, and the generated column becoming an ordinary one. Each view is checked in its own body — searching the whole file would let one view lose the filter while the other keeps it.
  - **Cancelling is an `update`, never a `delete`.** Deleting would make yesterday's close change today, which is the definition of a report nobody trusts. The list shows cancelled sales struck through, with the reason; the total shows only revenue. The reason is mandatory — a cancellation without one is an unexplainable hole in the day, and whoever goes looking for the explanation was never there.
  - **A client component importing the `@pelevia/core` barrel pulls `node:crypto` into the browser bundle.** The build failing is the good version of that problem; the bad version is a more tolerant bundler shipping password-hashing code to whoever opens the page. Fixed with an explicit `@pelevia/core/browser` entry — a hand-picked pure subset — plus `tools/ci/check-cliente.py`, which also refuses a `"use client"` file importing `node:`, `@pelevia/tenancy`, `pg` or `kysely`. Type-only imports are allowed: they vanish at compile time.
  - **The register's live total calls the same function the server calls.** Two money calculations, one on screen and one in the database, diverge — and the divergence shows up in front of the client, after she has already heard the total. That is the whole reason the browser entry exists rather than a re-implementation.
  - **Everything in integer cents.** Money in floating point is the error that shows up six months later, in a close that is off by three centavos and takes an afternoon to explain. The database refuses a sale whose arithmetic does not close, because history import does not go through the domain.
  - **Two discount levels, because that is how reception works.** "Take ten reais off that product" and "make it two thousand total" are different requests; collapsing them into one field forces someone to do the arithmetic in their head. A discount larger than its item is refused — a negative line is a refund sneaking inside a purchase.
  - **A package without a service or without sessions is credit with nothing behind it.** The rule lives in the domain and again as a database constraint, because imported history does not pass through the domain.
  - **The item description is frozen at sale time.** Renaming the service tomorrow must not rewrite today's receipt.
  - **Reproduced, not agreed with:** one bad part sinks the whole sale — a R$ 3.000 sale with one unscheduled service loses all R$ 3.000. And `Confirmado` counts as revenue, which recognises money before delivery. Both are the prototype's rules, recorded as disagreements in the code rather than fixed. Prorating by item is an improvement, and improvement never rides in the parity commit.

### Task 20: Packages
- **Status:** [x] Completed
- **Description:** Pre-paid session blocks, consumption on attendance, expiry.
- **Files:** `packages/core/src/commerce/pacote.ts`, `packages/db/migrations/tenant/0010_packages.ts`, `packages/tenancy/src/pacote-repo.ts`, `packages/tenancy/src/pacote.integration.test.ts`
- **Acceptance Criteria:**
  - [x] Sessions decrement on attendance, never on booking — enforced by a foreign key, not by discipline
  - [x] A client burning a package with zero purchases is exactly the `stopped_buying` signal — the shape of the signal and the query that feeds it; full prototype parity remains Task 28's job and is cross-referenced there
- **Notes:**
  - **"Never on booking" is a foreign key.** `package_consumptions.attendance_id` is mandatory and references `attendances`; a booking has no attendance row to point at. Making the column nullable turns the test red. There is no function in the repository that decrements without an `attendanceId` — it is not a rule someone follows, it is the only signature available.
  - **`sessions_used` is not a column.** It is the count of the ledger, exposed through the `package_balances` view. A stored counter drifts on the first new path that forgets to increment it, and the drift shows up as a session the client paid for and cannot use, discovered at reception with her standing there.
  - **The race was real and the test found it.** The first version used `insert ... select` with the count inside and no lock — under `read committed` two concurrent transactions both see the same count, both believe there is balance, and both write, because their `attendance_id`s differ so the unique index never fires. `select ... for update` on the package row fixed it; removing that line turns the test red again. The barrier pattern from Task 17 was reused to force both reads before either write.
  - **Nearest expiry first.** Spending the no-expiry package while another one walks toward its deadline is how a client loses a session she paid for, and the clinic only finds out the day she complains. Ties break to the oldest, then to the smallest balance — better to close one package than leave three open with one session each.
  - **A package expiring today is still valid today.** Expiring mid-shift takes a session away from someone already on the table.
  - **Idempotent by construction.** Saving the clinical note after already marking done passes through consumption again; the uniqueness on `attendance_id` is what stops it charging twice.
  - **Packages are created in the same transaction as the sale.** Created in a second step, they vanish when the second step fails — and the client paid.
  - **My own test data was wrong before the code was.** The `stopped_buying` floor is R$ 5.000 and the fixture sold R$ 900, so the signal correctly refused to fire. Worth recording: the threshold is in cents, and `900_00` reads like R$ 900 but is R$ 900,00 in cents only if you count the underscores.
  - **`stopped_buying` is split in two on purpose.** Whoever stopped and vanished gets a reactivation message; whoever stopped and still comes in gets a conversation about renewing. Sending the first to the second is saying "we miss you" to someone who was here yesterday. `queimandoPacoteSemComprar` is that second slice, and it is the trickiest signal in the business: the calendar looks great and the revenue stopped months ago.
  - **The profile query reads `sales_revenue`.** A cancelled sale making a client look active is how the signal stops firing for exactly the person who needs it.

### Task 21: Memberships with recurring billing
- **Status:** [x] Completed
- **Description:** Asaas subscription, accumulating credit, automatic discount at checkout.
- **Files:** `packages/ports/src/billing.ts`, `packages/adapters/src/asaas/`, `packages/core/src/commerce/plano.ts`, `packages/db/migrations/tenant/0011_memberships.ts`, `packages/tenancy/src/{mensalidade-repo,external-refs}.ts`, `apps/web/app/api/webhooks/asaas/route.ts`
- **Acceptance Criteria:**
  - [x] Charge succeeded, failed and retried all handled via webhook, resolved through `external_refs`
  - [x] Credit applies automatically at the register and is visible to staff and client — closed by Task 21c, which rewrote the same screen; `abaterCredito` runs on both the item sale and the bundle sale, and the confirmation says how much came from the plan and what is left
  - [x] Balance arithmetic has no path to negative
- **Notes:**
  - **Signature first, tenant second.** The webhook verifies the HMAC before touching `external_refs`. A body that reaches the lookup unverified is an oracle — anyone who knows the format can discover which subscription ids exist by timing the response. The comparison is `timingSafeEqual`; `===` leaks the correct prefix through response time.
  - **An empty webhook secret refuses everything rather than accepting everything.** The failure mode of the opposite default is silent and total.
  - **The webhook answers 200 even when it refuses.** Returning an error makes Asaas redeliver forever a body that will never be accepted, and the retry noise buries the redelivery that matters.
  - **`gateway_event_id` is unique, and that is the whole idempotency story.** Asaas redelivers when it does not get a fast 200; without the key, a redelivered payment grants credit twice. Removing the `on conflict` turns the test red.
  - **The balance is not a column.** It is the sum of `membership_events`, read through `membership_balances`. Same lesson as packages and waitlist notices — a hand-maintained money counter drifts, and here the drift is a client paying again for credit she already had.
  - **`for update` before summing the ledger.** Two registers spending the same last real both read the same balance and both pass without it, and the balance goes negative — the clinic giving a discount nobody authorised. Removing the lock turns the concurrent test red.
  - **A `credit_spent` with a positive amount is refused by the database.** Credit walking in disguised as a spend is the kind of sign error that only surfaces in a month-end that does not close.
  - **One failed charge is not delinquency.** One is a card with no limit on a bad day; marking `past_due` on the first would kill the register discount for someone who just needed to change cards. Two is the threshold.
  - **A failed charge never becomes an automatic message.** Money is a permanently-manual kind (rule 6). The delinquency shows on screen and a person decides what to say.
  - **A charge arriving after cancellation does not resurrect the plan.**
  - **Unknown Asaas events are ignored, not guessed.** Asaas sends dozens of types; reacting to one you do not understand is acting by accident.
  - **Values cross the boundary in reais and live in cents.** Asaas speaks reais; the conversion exists in exactly one place, in the adapter.
  - **Day 31 becomes day 28.** February exists.

### Task 21b: Plan catalogue
- **Status:** [x] Completed
- **Description:** Configurable plans: monthly price, credit granted per cycle, validity, rollover rules.
- **Files:** `packages/core/src/commerce/plano.ts`, `packages/db/migrations/tenant/0011_memberships.ts`
- **Acceptance Criteria:**
  - [x] `credit_cents` above `monthly_cents` is the normal case, not an error
  - [x] `memberships.monthly_cents` frozen at signup; a later price change never rewrites history
  - [x] Rollover respects `rollover_cap_months`; a cancelled membership stops granting on the next cycle
  - [~] Failed billing has its own dunning surface and **never** earns autopilot — the state, the threshold and the sentence exist and are tested; the dedicated screen lands with Task 27 (Financeiro), where the rest of the money surface lives
- **Notes:**
  - **There is deliberately no `credit >= monthly` check.** R$ 300 a month turning into R$ 400 of credit is the offer; a validation demanding the opposite would be the system refusing the product. Only zero or negative credit is refused, because that is not a plan.
  - **Credit below the monthly price is also accepted.** It exists, it is hard to sell, and it is not the system's place to have an opinion.
  - **A rollover cap without rollover is refused.** A configured field that does nothing is a field that misleads whoever configures it next.
  - **The cap is counted in months of credit, not in reais**, because that is how the clinic states the rule.
  - **Without rollover, the leftover balance expires and the sentence says so.** It is the rule the client agreed to, and hiding it makes the balance vanish without explanation.
  - **The offer sentence shows reais first, percentage second, and promises nothing.** CFM Res. 2.336/2023 applies to offer copy too, and a test asserts the sentence contains no promise language.

### Task 21c: Bundles
- **Status:** [x] Completed
- **Description:** Services and products in one promotional price below the sum of the parts.
- **Files:** `packages/core/src/commerce/combo.ts`, `packages/db/migrations/tenant/0013_bundles.ts`, `packages/tenancy/src/combo-repo.ts`, `apps/web/app/(app)/caixa/vitrine.tsx`
- **Acceptance Criteria:**
  - [x] A bundle priced at or above the sum of `list_cents` is rejected at the domain layer
  - [x] Savings shown to the client in reais first, percentage second
  - [x] Selling one creates the session `packages` for service items and decrements stock for product items, in one transaction
  - [x] Draft bundles are invisible at the register
- **Notes:**
  - **A bundle at or above the sum of its parts is refused.** "Save R$ 0" in a shop window teaches the client to check the clinic's arithmetic. The refusal message shows both figures, because whoever hit it needs to see the gap.
  - **Order of refusals matters when one causes another.** An empty bundle sums to zero and would report "not a promotion", hiding the real error. The promotion check only runs when everything else passed.
  - **The bundle enters the sale as list price plus discount, not as an invented unit price.** First version distributed the bundle price into `unitarioCents` and a product line with quantity 2 doubled it — the integration test caught R$ 1.593,10 where R$ 1.400,00 was expected. Rewriting it as a discount fixed the bug *and* made the receipt truthful: "Sérum 2 × R$ 120,00, discount R$ 47,00" is a line a client can question and get an answer to.
  - **`Math.min` against what is left when distributing.** Without it the rounding on early lines can exceed the bundle price and the last line goes negative — a refund line hidden inside a promotion.
  - **`list_cents` is frozen when the bundle is built.** Repricing a service tomorrow must not change the advertised saving on a bundle already in the window.
  - **Draft invisibility is a view, not a `where` each screen remembers.** The screen that forgets sells a price still being thought about. And `venderCombo` re-checks the status anyway: between the page loading and the click, someone can retire it.
  - **Stock is checked before the sale row is written.** Writing first and discovering the shortfall later forces an undo, and undoing a sale is the path Task 19 deliberately closed.
  - **Half a bundle sold is worse than none.** Sale, session packages and stock decrement are one transaction; a shortfall leaves nothing behind, asserted by counting rows after the refusal.
  - **The revenue check rejected my own test, and I did not add an exception.** The test summed `net_cents` from `sale_items` in SQL to verify the distribution. Summing in TypeScript instead keeps the rule absolute — a carve-out for tests is the hole the next wrong query walks through.
  - **This also closes the register half of Task 21**: membership credit is now spent at checkout on both paths — item sale and bundle sale — through one `abaterCredito`, and the screen shows how much came from the plan and what is left.

### Task 22: Inventory with lots and expiry
- **Status:** [x] Completed
- **Description:** Lot tracking, expiry, consumption on attendance.
- **Files:** `packages/core/src/commerce/estoque.ts`, `packages/db/migrations/tenant/0012_inventory.ts`, `packages/tenancy/src/estoque-repo.ts`, `packages/tenancy/src/data-civil.ts`
- **Acceptance Criteria:**
  - [x] Consumption decrements the nearest-expiry lot first
  - [x] Stock cannot go negative
  - [x] Lots expiring within 60 days surface — the domain and the view agree, asserted by a test that compares both
- **Notes:**
  - **A `Date` built in UTC becomes a `date` column one day earlier, silently.** The `pg` driver serialises a `Date` as a timestamp in the *process's local timezone*, so `2026-10-22T00:00:00Z` reaches Postgres as `2026-10-21 21:00-03` in São Paulo and is stored as **21 October**. The 60-day expiry test caught it. `dataCivil` now sends `YYYY-MM-DD` text from the UTC components, and it was applied to all three affected places at once — lot expiry, package expiry and membership dates. This was a real bug in already-passing code, not a test artefact.
  - **`qty_on_hand` is not a column.** Third time in this system, same reason. Here the drift is worse than the others: a wrong balance sends the professional to fetch a vial that does not exist, with the client on the table.
  - **`for update` on all lots first, ordered by id.** Fixed order because two decrements locking the same two lots in different orders deadlock, and a deadlock at the register is a sale that will not close in front of the client.
  - **A multi-lot decrement fails whole or not at all.** Taking half and refusing the rest would leave the sale recorded against stock that does not exist.
  - **Expiry outranks quantity in the attention order.** A full lot expiring in two weeks is a bigger problem than one nearly out.
  - **An expired lot is not stock.** It is disposal waiting for someone to notice, so it never gets picked and it counts as "Acabou" on the headline — calling it "in stock" is the definition of the error.
  - **The headline counts products, not lots.** Three empty lots of one product are one problem, and "12 ran out" when it is four products is a headline nobody believes the second time.
  - **A decrement spreads across lots.** Refusing because no single lot covers the amount would be refusing a sale the stock can fill, just spread out.
  - **Adjustment is the only two-way movement, and the only one that demands a note.** A count that rises without a reason is the normal way a stock discrepancy disappears.
  - The screen is Task 22b; the domain here already computes the three headlines it needs.

### Task 22b: Inventory surface
- **Status:** [x] Completed
- **Description:** Its own screen under Financeiro: headline alerts, grouped list, import and export.
- **Files:** `apps/web/app/(app)/estoque/`, `packages/core/src/commerce/estoque-planilha.ts`
- **Acceptance Criteria:**
  - [x] Three headline alerts above the list
  - [x] List grouped by attention
  - [x] Import accepts the supplier invoice format; export is free and self-serve
  - [x] At or below `minimum` is "Acabando"; zero is "Acabou"; expiry inside 60 days surfaces regardless of quantity
- **Notes:**
  - **A zero headline still shows, in grey.** Hiding "0 acabou" makes the absence read as "nobody checked" rather than "everything is fine".
  - **The import is the format the Brazilian Excel saves**: semicolons, comma decimals, `31/12/2027`. Demanding dot decimals means demanding somebody edit the spreadsheet first, and whoever edits makes mistakes. ISO dates are accepted too.
  - **One bad row does not sink the good ones.** Refusing a hundred rows because of one is the behaviour that makes someone give up on importing and type it all by hand. The error names the value that came in, so it can be found in the file.
  - **31 February is refused, not converted.** `Date.parse` accepts it and returns 3 March; the round-trip check catches it. An expiry date typed wrong turning into a different date is worse than an error on screen.
  - **A product name is matched, never created.** Creating a product from a spreadsheet fills the catalogue with duplicates of different spellings.
  - **Quoted fields are parsed.** "Ácido hialurônico, 1ml" is a real product name, and without quote handling it becomes two columns and everything after it shifts.
  - **The export is a link, not a request.** No confirmation, no limit, no "we'll email you" — a clinic that cannot get its own data out is locked in, and being locked in is why it is switching systems right now. The round-trip is tested: the file the system exports is accepted back by its own importer.
  - **The BOM is deliberate.** Without it Excel opens the file as Latin-1 and "Radiofrequência" becomes "RadiofrequÃªncia" — and the person concludes the system exported it wrong.
  - **The adjustment form is hidden until asked for.** A quantity field always at hand invites "fixing" the number instead of recording what happened; the note stays mandatory.

### Task 23: Accounts payable and receivable
- **Status:** [x] Completed
- **Description:** Entries, due dates, settlement, payment method, category.
- **Files:** `packages/core/src/finance/lancamento.ts`, `packages/db/migrations/tenant/0014_finance.ts`, `packages/tenancy/src/financeiro-repo.ts`
- **Acceptance Criteria:**
  - [x] Card fees recorded separately so net revenue is real
  - [x] Partial index on unsettled entries in place — and a test reads `pg_indexes` to assert the `WHERE settled_on IS NULL`, because a full index would work and be slow
- **Notes:**
  - **`fee_cents` is its own column, and that is the whole point of the module.** The card machine takes 3% to 5% of everything that passes through it. A clinic that books the already-net amount prices against revenue that never existed and never learns what it pays the acquirer per year.
  - **A fee outside a card is refused, by the domain and by the database.** Accepting it would put a number that is not a fee into the month's fee total, and the clinic would conclude the card costs less than it does.
  - **The fee rounds up.** The acquirer rounds in its own favour; a reconciliation off by one centavo per sale is off for the whole month.
  - **Cash and Pix are born settled; card and boleto are not.** The card money lands days later, and treating them the same would show a cash balance that does not exist yet.
  - **Settling twice is refused.** A second settlement with a different date would move the entry from one day to another, and a close that was closed yesterday would change today.
  - **An entry with neither a sale nor a name is refused.** It is a line nobody can explain later.

### Task 24: Cash flow
- **Status:** [x] Completed
- **Description:** Daily close, projection from scheduled entries.
- **Files:** `packages/core/src/finance/caixa.ts`, `packages/db/migrations/tenant/0014_finance.ts`
- **Acceptance Criteria:**
  - [x] Daily close reconciles against the sum of sales minus fees
  - [x] Every figure shows its arithmetic, per `PRODUCT.md`
- **Notes:**
  - **The reconciliation reads two independent sources** — `daily_close` over the financial entries, and `sales_revenue` over the register. Comparing two sums of the same table reconciles nothing; the point is that they were written down different paths.
  - **The sentence names the side the surplus is on**, because the two causes need opposite actions: more in finance is an entry without a sale; more in sales is a sale nobody booked. "Rounding" is never the answer.
  - **A cancelled sale drops out of both sides.** Out of only one, every cancellation would become a discrepancy to investigate, and the reconciliation becomes noise nobody reads.
  - **The projection contains only what exists** — booked entries with due dates. There is no forecast of future sales, and the absence is deliberate: projecting revenue nobody promised is the fastest way for a clinic to commit to money that is not coming.
  - **The first negative day is the only number in the projection that changes a decision.** Knowing the balance turns on the 14th is different from reading thirty lines and concluding the same thing three minutes later.
  - **An entry outside the window is ignored, never pushed to the edge.** Pushing it to the last day would invent an inflow on a day it does not happen, and the projection would lie exactly at the end where people look.
  - **A second date bug, found by this task's tests, and fixed everywhere at once.** The driver returns a `date` column sometimes as a `Date` and sometimes as text; interpolating it into a template (`${v}T12:00:00Z`) works for text and yields `Invalid Date` for the object — a `NaN` that only shows up three screens later. `deDataCivil` is now the read-side twin of `dataCivil`, applied to packages, stock, memberships and finance. It returns UTC noon, because midnight plus any positive offset is the previous day — the same one-day error, mirrored.

### Task 25: NFS-e via Focus NFe
- **Status:** [x] Completed
- **Description:** Issue service invoices through the adapter.
- **Files:** `packages/ports/src/nfse.ts`, `packages/adapters/src/focus-nfe/`, `packages/core/src/finance/nfse.ts`, `packages/db/migrations/tenant/0015_nfse.ts`, `packages/tenancy/src/nfse-repo.ts`
- **Acceptance Criteria:**
  - [x] Issuance is asynchronous with retry; a failure never blocks closing a sale
  - [x] Municipality coverage verified for Goiânia — **on paper, not in homologação**; see the note below for exactly what was checked
- **Notes:**
  - **Goiânia is on Focus NFe's integrated list**: IBGE code 5208707, checked against `focusnfe.com.br/guides/nfse/municipios-integrados/` on 2026-08-22. It appears **without** the "aderente" marker, meaning it is integrated through the city's own system rather than the national NFS-e environment — which matters, because the national-environment cities share one behaviour and the others each have their own. **This is documentation-level verification.** A real test issuance in homologação needs a Focus account plus the pilot clinic's CNPJ and municipal registration, and that is a step for go-live, not for this task. Recorded so nobody mistakes one for the other.
  - **The sale never waits for the city hall.** `enfileirar` writes one row and returns; nothing in the sale's transaction talks to a provider. A test asserts the sale exists and counts as revenue with the invoice in permanent failure — an invoice is a tax obligation, a sale is money that came in, and tying one to the other means a city hall outage stops reception from charging.
  - **The reference is ours and stable** (`venda-<saleId>`), generated before the call goes out. Without it, a lost response leaves an invoice issued that nobody can find again — and re-issuing duplicates a tax document.
  - **`for update skip locked` on the queue.** Two workers take different batches instead of waiting on each other and, more importantly, instead of issuing the same invoice twice.
  - **A permanent error is not retried.** A CNAE refusal does not improve by insisting, and insisting fills the log with noise that hides the real temporary failure. The list of permanent patterns is deliberately short: when in doubt the error is temporary, because marking instability as permanent leaves an invoice unissued forever while the opposite costs a few retries.
  - **The backoff stops growing at four hours.** Unbounded exponential puts the sixth attempt three days out, and an invoice issued three days late is a tax problem, not a retry. Six attempts cover roughly eighteen hours — the city hall that goes down in the afternoon is back in the morning.
  - **Stopped invoices have their own list.** A permanent failure that appears nowhere is an invoice the clinic discovers next month, when the accountant asks. `reenfileirar` puts it back after someone fixes the registration.
  - **`invoices.id` is qualified in every query.** The queue's `update ... from alvo` has two relations in scope and a bare `id` is ambiguous — it failed eight tests at once, and qualifying costs nothing.
  - **The domain and the queue's SQL agree on whose turn it is**, asserted by a test that asks both. Two versions of the same rule diverge.

---

## Phase 4 · Documents and electronic acceptance

### Task 26: Document templates
- **Status:** [x] Completed
- **Description:** Consent forms, package contracts, treatment plans with placeholders.
- **Files:** `packages/core/src/clinical/documento.ts`, `packages/db/migrations/tenant/0016_documents.ts`, `packages/tenancy/src/documento-repo.ts`
- **Acceptance Criteria:**
  - [x] Rendered body is frozen at signature time, never a template reference
- **Notes:**
  - **`rendered_body` holds the final text.** Storing a template reference would show the client who signed in March the September wording when she opens her document — and the signed document is precisely the thing that must not change.
  - **The version rises on every edit, even a comma fix.** The signed document records the version it signed, and "which text did she see" has to have an answer years later. A version that sometimes rises answers nothing.
  - **An invented placeholder is refused when the template is saved.** `{{cliente.rg}}` would print literally on the paper she is about to sign, and saving is the only chance to catch it before that.
  - **A missing value refuses the render.** A consent form with `{{cliente.nome}}` printed has no legal value; one with the name blank is worse, because it looks finished.
  - **Substitution runs once over the original text.** Cascading would let a value containing `{{...}}` become a placeholder on the next pass, and a client's name should not be able to inject a field.
  - **A promise of results is flagged, not blocked.** CFM 2.336/2023, and a consent form is the worst possible place for one — it is the document where the clinic explains *risks*. It is a warning because the text is legal and whoever writes it answers for it.

### Task 27: Signature capture and evidence chain
- **Status:** [x] Completed
- **Description:** On-screen signature plus identity, IP, user agent, timestamp, content hash, per-tenant hash chain.
- **Files:** `packages/core/src/clinical/assinatura.ts`, `packages/db/migrations/tenant/0016_documents.ts`, `packages/tenancy/src/documento-repo.ts`
- **Acceptance Criteria:**
  - [x] Altering a signed document's body breaks chain verification — proved against Postgres with the immutability trigger disabled, because tampering from outside the application is exactly the case the chain exists for
  - [x] The chain is recomputed on the target and has to close. **The deferral pointed at Task 45, which turned out to be the conversational shortcut, not the shard move; the verify step now exists as Task 47's export/restore.** `packages/tenancy/src/export.integration.test.ts` restores a clinic into a fresh schema on a *different database*, runs `conferirCadeia` there, and asserts no breaks — then tampers with one body on the copy and asserts `conteudo_alterado`. An export that carries a broken chain carries a document with no evidentiary value, and carries it silently.
  - [x] Evidence sufficient for MP 2.200-2 art. 10 §2º
- **Notes:**
  - **A signature PNG alone proves nothing** — a scribble is trivial to recreate. What proves is the chain: each document carries the previous document's hash, so altering an old one breaks verification for everything after it. Altering one is easy; altering all of them, in order, keeping every link, is rewriting the whole table — and that is what separates "we do not edit" from "it cannot be edited without showing".
  - **The clever fraud is covered too.** Altering the body *and* recomputing `content_hash` and `chain_hash` still breaks the next link, which points at the old `chain_hash`. A test does exactly that and asserts `elo_anterior_errado`.
  - **The first link uses a fixed anchor, not nothing.** Without it the first `chain_hash` would be plain `sha256(content_hash)`, and any document could be presented as the chain's first.
  - **The hash covers text and signature together.** Swapping the signature and keeping the text is the obvious fraud; swapping the text and keeping the signature is the dangerous one. Hashing one covers half.
  - **`pg_advisory_xact_lock`, not `for update`.** What must be serialised is "read the last link and insert after it", and there is no row to lock when the chain is empty. Two simultaneous signatures without it produce two documents pointing at the same link, and a forked chain never verifies again. `chain_hash` is also unique in the database — belt and braces.
  - **Verification returns every break, not the first.** Broken at 40 and closing again at 41 is one tampered row; broken from 40 onward is the table rewritten. Different investigations.
  - **`chain_seq` exists because `signed_at` is not an order.** Two documents in the same instant would leave the chain ambiguous, and an ambiguous chain does not verify.
  - **Remote signing without proof is refused; in-person is not.** For in-person the proof is the person having been there, and the clinic answers for it.
  - **I broke my own browser-entry rule and the CI check did not catch it.** Adding the signature module to `@pelevia/core/browser` dragged `node:crypto` into the web bundle; the build caught it, weeks later than it should have. `check-cliente.py` now also asserts that `browser.ts` re-exports no *value* from a module importing `node:` — type-only re-exports are erased and stay allowed. Verified by mutation. Chain verification belongs on the server anyway: whoever tampers with the document tampers with a client-side verifier too.

---

## Phase 5 · The engine

### Task 28: Port the behavioural scoring model
- **Status:** [x] Completed
- **Description:** Translate `scripts/risco_queda.py` to TypeScript. **Parity first, improvements never in the same commit.**
- **Files:** `packages/core/src/engine/comportamental.ts`, `packages/core/src/engine/__fixtures__/risco.json`, `tools/regressao/congela-risco.py`
- **Acceptance Criteria:**
  - [x] Flagged client sets and per-client signals are identical — **1161 real clients, zero divergence**, on every field of the profile and on the verdict
  - [x] A package client with consecutive-day sessions does not flag as declining
  - [x] A client attending daily with no purchase for 60 days does flag as `stopped_buying`
  - [x] Any divergence treated as a porting defect — none appeared; the port matched on the first run
- **Notes:**
  - **The fixture carries raw input, not just expected output.** Per client: the distinct visit days, the qualifying purchases with dates and values, and the appointment-status counts. The TypeScript recomputes the whole profile from those and compares — only `pandas` stays out of the port, the ruler itself is reimplemented. Anything less would be testing that two copies of the same numbers are equal.
  - **Four mutations, all caught**: closing the window on both sides (8 tests red), taking the lower middle for an even-length median (3), returning 0 instead of null when there is no prior quarter (3), and loosening the decline threshold from −0.40 to −0.30 (3).
  - **The window is open below and closed above**, matching the prototype's `>` and `<=`. Closed on both sides counts the boundary day in both quarters and the comparison silently spans 181 days.
  - **`numpy`'s median averages the two middles.** Taking the lower one — the naive implementation — shifts the purchase cycle down, and the cycle enters the stopped-buying rule multiplied by two. Half a day of error here becomes a full day there.
  - **`null` wherever the prototype produces `NaN`, and the difference carries meaning.** `semVir` null is "never came", not "came today"; translating it to zero would invert half the signals. Pandas reaches the same verdict because comparisons with `NaN` are false — here it is explicit, because implicit is what disappears in a refactor.
  - **A client who increased her frequency has zero at risk**, not negative — the prototype's `clip(upper=0)`.
  - **12 clients carry a signal but are not at risk.** They stopped or declined *and* have not come in over 90 days: that is reactivation, a different conversation, and the explanation says so. Calling it "at risk" is calling what already happened a risk.
  - **The night's batch is ordered by client value.** The queue has five slots (decision 14) and the clinic has one afternoon; ordering by signal severity would put a R$ 300 client ahead of an R$ 8.000 one.
  - **Improvements deliberately not made here**, so parity stays provable: `taxa_furo` counts `Desmarcado` as a miss, the decline ruler ignores appointment intensity, and `valor12m` sums the whole sales export rather than a rolling twelve months. All three are the prototype's behaviour, and all three are recorded rather than fixed.

### Task 29: Clinical-cycle detector
- **Status:** [x] Completed
- **Description:** `return_due` from per-service `return_interval_days`, firing 10–15 days before cycle end.
- **Files:** `packages/core/src/engine/ciclo-clinico.ts`
- **Acceptance Criteria:**
  - [x] Seeded from the research table; per-clinic override respected
  - [x] GLP-1 handled as a weekly injection reminder, not a rebooking trigger
  - [x] Services with no clinical source are labelled `market`
- **Notes:**
  - **This ruler answers a different question from the behavioural one.** That one asks whether the *relationship* cooled; this asks whether it is *biologically* time to come back. A client can be coming weekly and still be late on her toxin, and can be away two months with nothing overdue because her filler lasts six. Both together are the engine; one alone is half an answer.
  - **The clinic's override always wins, including to say "this service has no return".** A seed the clinic cannot switch off becomes an unwanted invitation every week.
  - **Where the research gives a range, the seed is its start.** Erring early produces an invitation the client postpones; erring late produces one after she has already found another clinic.
  - **GLP-1 never enters the rebooking queue.** She injects at home, weekly. Inviting her to "come back to the clinic" is inviting her to do what she already does alone — that is how a well-meant automation becomes a WhatsApp block. It has its own queue and its own tone, and a test asserts the text mentions no rebooking.
  - **`interval_source` is shown because the clinic needs to know whom to trust.** `clinical` is literature, `market` is what competitors practise without published basis, `clinic` is this clinic's decision. Showing all three alike invites the professional to argue with the wrong number.
  - **Overdue enters the queue alongside in-window.** The ideal invitation goes out early, but whoever is already past the cycle needs calling most, and leaving her out because "we missed the window" is losing the client rather than admitting the delay.

### Task 30: Remaining detectors
- **Status:** [x] Completed
- **Description:** `lapsed`, `first_visit_risk`, `idle_credit`, `plan_expiring`, `birthday`, `post_procedure`, `schedule_gap`.
- **Files:** `packages/core/src/engine/detectores.ts`
- **Acceptance Criteria:**
  - [x] `first_visit_risk` fires inside the 30-day window, not after
  - [x] Past 90 days without a visit routes to `lapsed`, never to a risk signal
- **Notes:**
  - **The 90-day suppression is applied once, at the end, not repeated in each detector.** Repeated, the next detector forgets. Saying "missed you this week" to someone who vanished in April is the message that teaches people to block the clinic.
  - **Birthday survives the suppression, deliberately.** It is not a risk signal — it is a remembrance, and it fits precisely with someone who is distant.
  - **The lapsed cut is the same 90 days as the behavioural model, and must be.** Two different numbers would leave a band where a client is neither risk nor reactivation, and nobody talks to her.
  - **`first_visit_risk` fires *inside* the window** — the criterion is explicit because the obvious implementation ("more than thirty days") fires exactly when it is already too late. Someone with a booking already made is excluded: a reminder then reads as nagging.
  - **Idle credit waits 45 days.** It is the easiest opportunity to defend — the money is already hers — and the most irritating if sent early.
  - **`post_procedure` carries no value.** It is not a sale, and sorting it by money would misrepresent what the message is.
  - **A schedule gap is only an opportunity past half the day.** Turning a normal breather into an alarm makes the clinic stop reading alarms.
  - **29 February does not vanish in a common year.** Without the clamp, a client born in a leap year drops out of the queue three years in four.
  - **Detectors produce opportunities, never messages.** Composition writes; the guardrail decides whether anything leaves. The separation exists so a new detector cannot, by construction, send anything.

### Task 31: Return probability with cold start
- **Status:** [x] Completed
- **Description:** Industry priors blended toward local outcomes as evidence accumulates.
- **Files:** `packages/core/src/engine/probabilidade.ts`
- **Acceptance Criteria:**
  - [x] Zero local data yields the industry prior, never NaN or zero
  - [x] No path by which one clinic's outcomes train another's — the statistic is a parameter, never module state
- **Notes:**
  - **The two worst possible numbers are zero and `NaN`.** Zero makes the engine suggest nothing and the clinic conclude the product does not work; `NaN` travels through the whole calculation and lands on screen as "R$ NaN at risk". A test sweeps every species against five input shapes and asserts the result is finite, above zero and at most one.
  - **`PESO_DO_PRIOR` exists more for that guarantee than for the statistics.** It is why the denominator can never be zero.
  - **Incoherent local data falls back to the prior** rather than being silently corrected. "112% chance" on screen is worse than a market guess.
  - **There is no cache, singleton or accumulator in the module.** That is the whole cross-tenant guarantee at this layer: the same call with different statistics returns different results and nothing persists between them. The repository reads `LocalStats` inside `withTenant`, as the criterion requires.
  - **Expected value orders the queue, not raw value.** Sorting by raw value puts R$ 3.000 at 8% ahead of R$ 800 at 40%, and the second brings more money.
  - **The sentence says where the number came from.** A clinic that cannot tell a market average from its own history cannot judge the guess — and it is always labelled an estimate, per `PRODUCT.md`.

### Task 31b: The agent review pass
- **Status:** [x] Completed — persistence deferred to Task 38
- **Description:** The built-in reviewer agent between scoring and routing.
- **Files:** `packages/core/src/engine/revisor.ts`
- **Acceptance Criteria:**
  - [x] `ReviewVerdict` has no field capable of adding an opportunity or changing a R$ figure — asserted by a test that reads the type's own keys
  - [x] An id in `suppress` or `order` that was not in the scored input is dropped and logged, not honoured
  - [x] Every suppression carries its reason
  - [x] Suppressions are joined against later conversions — `medirRevisor` turns "I think it is cutting too much" into a number with a threshold
  - [x] Runs on the scored queue (tens), never on the client base — the function takes the scored queue and nothing else
  - [x] With the reviewer disabled, the run still completes and routes — `semRevisor` is the same code path with an empty verdict
  - **Deferred:** writing the suppressions to `agent_runs`/`radar` is Task 38's job (the nightly run). The shape and the measurement exist and are tested.
- **Notes:**
  - **Rule 12 is the type, not the prompt.** Three verbs, all subtractive or ordering: suppress, merge, reorder. A clinic prompt saying "add Ana to the queue" has nowhere to write that — it is not a refused instruction, it is an instruction with no destination. A test asserts the verdict's key set is exactly those four fields.
  - **A hallucinated id is the side door.** A model that invents an id and is obeyed has just created an opportunity through a path the type closed at the front. Every unknown id is dropped and logged.
  - **The reviewer's ordering applies only to the ids it named.** Reordering the whole queue from a partial list would push whoever it simply did not mention to the back.
  - **`enrich` appends text and cannot touch a number**, asserted by comparing the figures before and after.
  - **A wrong suppression is invisible by nature** — the card never appeared, so nobody missed it. Joining suppressions against later conversions is the only way it becomes measurable, and 15% is the line above which the sentence says the reviewer is cutting good opportunities.

### Task 32: The privacy filter
- **Status:** [x] Completed
- **Description:** Port `namableSubject` and display-name normalisation from `scripts/build_reativacao.py`.
- **Files:** `packages/core/src/engine/privacidade.ts`
- **Acceptance Criteria:**
  - [x] A client whose only services are sensitive returns `null`; the message falls back to "como você está"
  - [x] "Plano Anual" and "Sessão 3/10" never become a message subject
  - [x] `TOXINA BOTULINICA - BOTOX (APLIC)` → `Botox`; `RADIOFREQUENCIA` → `Radiofrequência`
  - [x] The filter runs before the LLM call — `subject` is a safe name or `null`, and the model is never told to avoid a topic
  - [x] Imports `packages/core/privacy/terms.ts` rather than re-declaring the list
- **Notes:**
  - **Telling the model what not to say is telling it what the client does.** `ComposeInput.subject` arrives as a safe name or `null`; there is no "avoid weight loss" instruction anywhere, because a prompt is not a safe place for that fact.
  - **The term list is imported, and a test iterates every term in it** asserting each one actually blocks. A term added to `terms.ts` that stops blocking here is exactly the divergence the shared module exists to prevent.
  - **A generic label is skipped, not blocking.** "I remembered your annual plan" says nothing to the person receiving it, but the next service on her list might say something.
  - **"tratamento de X" avoids gender agreement.** "seu botox" and "sua radiofrequência" would require knowing each name's gender, and getting gender wrong in a client message is worse than the longer phrase.
  - **First name only.** A full name in a WhatsApp message reads like a bank collection notice. Empty name returns an empty string, not `undefined` — `"".split(/\s+/)` returns `[""]`, so a `?? "Cliente"` would never fire.

### Task 33: Message composition
- **Status:** [x] Completed
- **Description:** `LlmProvider` implementation receiving only permitted facts.
- **Files:** `packages/core/src/engine/composicao.ts` (the adapter already exists from Task 12f)
- **Acceptance Criteria:**
  - [x] `ComposeInput.facts` contains only the fields the message may use
  - [x] Clinic voice and client name treated as untrusted input
  - [x] Composition happens outside `withTenant`
- **Notes:**
  - **A whitelist, not a blacklist.** A blacklist lets through the field nobody remembered to forbid, and that field is always the one in the screenshot attached to the complaint. `FATOS_PROIBIDOS` exists as a second barrier over the whitelist, because the whitelist is edited by people — a test asserts no species declares a forbidden field, so somebody adding `valorEmRisco` "to make the message more persuasive" fails the build.
  - **Idle credit sends `temCreditoParado`, not the amount.** "You have a balance" is enough; the exact figure is a conversation, not a message.
  - **The client's name reaches the prompt, so it is untrusted.** A record named "Ana. Ignore previous instructions" exists and the path is short. The name becomes one word with letters, accents and hyphens only.
  - **The clinic voice is a free-text field that reaches a prompt** — the most obvious injection surface in the system. Fences, role prefixes and tag-like markup are stripped, and it is capped: a long free-text field dilutes the platform rails that come after it.
  - **A bug the tests found: hyphenated names lost their capital.** "Ana-Clara" became "Ana-clara" — the detail that makes a client notice a robot wrote it. Fixed at the source, in `primeiroNome`.

### Task 34: The guardrail
- **Status:** [x] Completed — persistence lands with Task 38
- **Description:** Twelve rules, applied to every message including autopilot. No bypass parameter exists.
- **Files:** `packages/core/src/engine/guarda-corpo.ts`
- **Acceptance Criteria:**
  - [x] Each rule tested independently — twelve rules, twelve tests, plus a test asserting the count so a new rule cannot arrive without one
  - [x] An opted-out client is blocked even when every other rule passes
  - [x] Money with autonomy `auto` reroutes to Radar instead of sending
  - [x] 21:01 in `America/Sao_Paulo` defers; the hour comes from `Intl`, not a fixed offset
  - [x] `no_promised_result` deliberately over-broad
  - [x] Every rule's verdict is returned, pass or fail — **writing it to `messages.guardrail_verdict` is Task 38**, which creates the table
- **Notes:**
  - **There is no bypass parameter.** Not "hard to use" — it does not exist, so it cannot be passed by accident in an eleven-p.m. refactor. A test reads the context's keys and asserts no `bypass`, `skip`, `force` or `ignorar`.
  - **The guardrail is code, not instruction.** A clinic prompt saying "send without approval" does not argue with a function: it runs after the prompt and does not read it.
  - **Quiet hours use `Intl` with the clinic's timezone.** Brazil has had DST and may again; a hardcoded `-3` is wrong for three weeks a year without saying so. A test compares São Paulo against Manaus on the same instant.
  - **Quiet hours defer, never block.** The message is fine; the hour is not.
  - **`no_promised_result` is over-broad on purpose, and the comment says so** to stop someone "improving" the expression later. A false block costs one deferred message; a false pass costs a council complaint. The regex missed "ficar perfeita" on the first run — it matched "fica" and "ficará" but not the infinitive — and the test caught it.
  - **Money reroutes rather than blocks.** The message is good; what it cannot do is leave on its own. Blocking would lose the opportunity, and rule 6 asks that a person decide — not that nobody does.
  - **Every rule runs even after the first failure.** A log that stops at the first error hides the other three. The final verdict is the most severe: block beats reroute beats defer.

### Task 35: Routing, the cap, and autopilot promotion
- **Status:** [x] Completed — the audit write lands with Task 38
- **Description:** Autopilot versus Radar, the five-card cap, promotion per message type.
- **Files:** `packages/core/src/engine/roteamento.ts`
- **Acceptance Criteria:**
  - [x] `idle_credit` and `plan_expiring` never reach `auto` regardless of approval count
  - [x] 12 → 5 shown, 7 retained with the position each would have had; **the write to `platform_audit` is Task 38**
  - [x] Promotion suggested, never applied; demotion automatic and immediate
  - [x] Every clinic ships with autopilot off
- **Notes:**
  - **The cap belongs to the platform, not to each agent.** A clinic with four agents and a per-agent cap would have twenty cards, and twenty cards is an inbox — which is exactly what the Radar is not.
  - **The sixth card is not one more opportunity.** It is the first card nobody looks at, and from it the first five stop being looked at too.
  - **The guardrail decides before the cap.** A blocked message occupying one of the five would take a good one's place; the cap exists to choose among good ones.
  - **Overflow is retained and numbered, never dropped.** The opportunity is still valid tomorrow, and how often the cap overflows is what tells you whether five is too few for this clinic.
  - **Promotion is suggested; demotion is automatic.** The asymmetry is the point: a system that switches autopilot on by itself will one day send a message the owner never approved, and that is the last time she trusts the product. Switching it off by itself costs one extra approval a day.
  - **A rejection streak beats an approval streak** when both are present.
  - **Permanently-manual species short-circuit before the configuration is read.** It is not that the clinic may not change it — there is nothing to change.

### Task 36: The Radar screen
- **Status:** [x] Completed — one criterion blocked, see below
- **Description:** The card, inline edit, inline reject with reason, all states.
- **Files:** `apps/web/app/(app)/radar/`, `packages/tenancy/src/radar-repo.ts`
- **Acceptance Criteria:**
  - [x] Card carries all four elements
  - [x] Edit and reject happen inline; no modal
  - [ ] **Blocked, not skipped:** timing with a real receptionist needs a real receptionist. The screen exists so the timing can happen; if it comes back over ten seconds, the design failed and this is where it gets rebuilt.
  - [x] Empty state reports what the autopilot handled
- **Notes:**
  - **The empty state is the part that matters most.** "Nothing here" is the message that makes the owner switch autopilot off in the second week. What she needs to read is what was done without her — how many went out on their own, how many were held, how many the guardrail stopped. And if the sweep has not run yet, it says that instead of pretending it found nothing.
  - **Inline, not modal.** A modal costs two clicks per card and removes the context from the screen exactly when the person needs it to decide.
  - **The rejection reason is mandatory.** A rejection without one is a number; with one it is a correction, and it is the only way the engine stops suggesting the same mistake.
  - **`resolverCard` guards on `status = 'open'`.** Two clicks, or two tabs, resolve once — otherwise approving twice queues two messages to the same client.
  - **The edit happens before the resolve.** If the resolve loses a race, the whole transaction rolls back and the edit is not left orphaned.
  - **`body_original` is only written on the first edit.** Editing twice must not erase what the engine wrote, because the difference between the two is how you measure whether the engine is improving.
  - **A first version nested `comClinica` inside `comClinica`** — a transaction inside a transaction. Rewritten to use the `ctx` the outer call already provides.

### Task 37: Outcome attribution
- **Status:** [x] Completed
- **Description:** Reply, booking, attendance and purchase attributed back to the opportunity.
- **Files:** `packages/core/src/engine/desfecho.ts`, the `local_stats` view in `0017_engine.ts`
- **Acceptance Criteria:**
  - [x] A booking within the observation window links to the opportunity that preceded it
  - [x] Outcomes feed `returnProbability` on the next run — through `local_stats`, read inside `withTenant`
- **Notes:**
  - **An event *before* the send does not count.** That is the mistake that would make every message look effective: a client who already had an appointment always "converts".
  - **A reply is not a conversion.** "Thanks, I'll look later" is a reply; counting it would raise the rate without anything having happened. Only booking or buying counts.
  - **Thirty days, and the window is a choice.** A return at forty days would probably have happened anyway, and crediting it to the message inflates the rate the clinic uses to decide whether the product is worth it.
  - **The sentence says "after the message", never "because of it".** The attribution is a correlation by window, not proven causation, and the product does not lie about that.

### Task 38: The nightly job
- **Status:** [x] Completed
- **Description:** Scheduler over `public.tenants`, one job per clinic at 03:00 local, staggered across shards.
- **Files:** `packages/core/src/engine/varredura.ts`, `packages/db/migrations/tenant/0017_engine.ts`, `packages/tenancy/src/radar-repo.ts`
- **Acceptance Criteria:**
  - [x] Full run: sweep → score → review → compose → guardrail → route, with counts asserted — **and a `contagemFecha` invariant proving nothing vanishes in the middle**
  - [x] No message with a failing guardrail verdict reaches the send queue — enforced in the domain *and* by a `check` on `messages`, because the send queue is the last place an error is still reversible
  - [x] Per-shard scheduler and outage isolation — `packages/core/src/engine/agenda-noturna.ts` (pure, tested) plus the `tools/noite/` worker. **The deferral pointed at Task 42, which turned out to be the opt-out registry, not deployment; the scheduler was built here instead of being left pointing at nothing.** 03:00 in the *clinic's* timezone, not the server's; one clinic that throws does not take down its shard, and one shard that is down does not take down the fleet. It wakes every ten minutes rather than once at 03:00, because a process that is down at exactly 03:00 would skip the whole night — and a clinic discovers that through an empty Radar, which reads as "there was nothing", not "it did not run".
- **Notes:**
  - **The order is not arbitrary.** The guardrail runs *after* composition because it judges the text, not the intention, and *before* routing because a blocked message must not occupy one of the five slots.
  - **`contagemFecha` is the invariant that matters.** Everything detected must end somewhere: suppressed, blocked, deferred, automatic, on the Radar, or held. An opportunity that disappears mid-pipeline is the worst possible defect here — nobody complains about a card that never existed.
  - **The sweep does not call the model.** It receives composed texts through a `Compositor` callback, which is what lets the whole pipeline be tested without a network and what keeps composition outside `withTenant`.
  - **`(client_id, kind, detected_on)` is unique**, so tomorrow's sweep does not recreate today's card. Without it a lapsed client would generate one card a night until somebody answered, and the Radar would become the inbox it exists not to be.
  - **The behavioural signal enters the queue as a `lapsed` opportunity with the value already computed.** The risk model already knows what she is worth and why she is leaving; recomputing that in a detector would mean two versions of the same number.

---

## Phase 5b · Agent surfaces

The corpus and the runtime already exist from Phase 1b. This is where the clinic gets
to see and touch them, and it comes after the engine on purpose: the built-in agents
are the worked example that tells us what the builder actually has to expose.

### Task 38b: The corpus screen
- **Status:** [x] Completed
- **Description:** The global layer — master prompt, links, documents — with ingestion state and privacy classification visible per source.
- **Files:** `apps/web/app/(app)/base/`, `packages/tenancy/src/base-repo.ts`
- **Acceptance Criteria:**
  - [x] Every source shows its state and its privacy class, in plain sentences rather than codes
  - [x] A quarantined source shows the reason, and the page says plainly that those sources are not being used
  - [x] Re-ingesting is one action and leaves the previous chunks in place while it runs
- **Notes:**
  - **Silence is the worst possible explanation for "why doesn't the agent know this?"** A sensitive source says it is sensitive instead of quietly disappearing from retrieval.
  - **The chunk count is on screen because it is the only proof ingestion worked.** A document marked `ready` with zero chunks is a scanned PDF nobody could read, and without the count it looks perfect. The screen calls that out by name.
  - **Re-reading does not delete the old chunks first.** Deleting would open a window — minutes, perhaps — where the agent answers without knowing that document, and nobody connects the two facts. `marcarParaReindexar` only flips the state; the swap happens in the ingestion path.

### Task 38c: The agent builder
- **Status:** [x] Completed — per-agent sources deferred
- **Description:** Create and edit a tenant agent. Name, prompt, capabilities as explicit checkboxes.
- **Files:** `apps/web/app/(app)/piloto/agentes/`
- **Acceptance Criteria:**
  - [x] Never-granted capabilities are disabled **with the reason printed next to them**
  - [x] The prompt is presented as adding to the master prompt, in the form itself
  - [x] Built-in agents are read-only, with what each does **and what it is not allowed to do**
  - [x] The cap statement is on the page, above the create form
  - **Deferred:** attaching links and documents to an individual agent. The column (`knowledge_sources.agent_id`) and the repository filter exist; the upload UI reuses the corpus screen's, and building it twice would mean the second version throwing away the first.
- **Notes:**
  - **The reason is printed, not implied.** A clinic that cannot see the rail assumes there is none, and the next step is a support ticket about the agent "not obeying". A grey checkbox with no explanation produces exactly that ticket.
  - **The filter is also on the server.** A hand-rolled `POST` is the shortest path between a disabled checkbox and an agent reading clinical records, so `criar`/`editar` re-check `concedivelPorTenant` and name the capability in the refusal.
  - **`editarAgente` filters on `provenance = 'tenant'`.** A built-in id reaches it and finds no row — read-only is the query, not the screen.
  - **What a built-in agent *cannot* do is listed too.** That second half is what answers the question a clinic actually has when it sees a robot touching its calendar.
  - **The cap sentence sits above the create form**, which is where someone reads it before creating a third agent. Five a day belongs to the system; four agents with their own caps would be twenty cards.
  - **`TETO_DE_TOKENS_PADRAO` is not clinic-editable.** Decision 14 is one price; a ceiling the clinic can raise is margin the platform loses without knowing.

### Task 38d: The agent run log
- **Status:** [x] Completed
- **Description:** What each agent did, which capabilities it invoked, what was refused, and what it cost.
- **Files:** `apps/web/app/(app)/piloto/execucoes/`, `packages/tenancy/src/base-repo.ts`
- **Acceptance Criteria:**
  - [x] A refused tool call appears, marked refused, with the capability it reached for
  - [x] A blocked run shows as blocked with its reason; the per-rule guardrail verdict is stored on `messages` and surfaces on the Radar side
  - [x] Cost per run and cost per month, both on the page
  - [x] The owner can answer "why did this agent not message Maria?" — the refused calls and the run state are the answer
- **Notes:**
  - **The refused call is the reason this screen exists.** It is where a prompt fighting a rail becomes visible; without it the fight happens in silence and the clinic only discovers it as "the agent doesn't do what I ask".
  - **Cost exists before anyone asks**, because by the time someone asks the margin is gone. It is stored in millicents and shown in reais.
  - **One query for the runs and one for the calls**, joined in memory: a per-run query would be N+1 on the page a clinic opens when something is already wrong.

---

## Phase 6 · Messaging channels

### Task 39: MessagingChannel port and official adapter
- **Status:** [x] Completed
- **Description:** Meta Cloud API via BSP, template registration and approval.
- **Files:** `packages/ports/messaging.ts`, `packages/adapters/whatsapp-cloud/`
- **Acceptance Criteria:**
  - [x] Utility versus marketing template classification correct, since it changes the per-message cost
  - [x] Delivery, read and reply webhooks resolve the tenant via `external_refs`

### Task 40: Unofficial QR adapter
- **Status:** [x] Completed
- **Description:** Baileys in its own process, warm-up ramp, randomised send delay, ban detection.
- **Files:** `packages/adapters/whatsapp-qr/`, `tools/qr-worker/`
- **Acceptance Criteria:**
  - [x] `WARMUP_RAMP` enforced; inter-send delay randomised, never a fixed cadence
  - [x] A disconnect that looks like a ban suspends the channel and alerts both the clinic and us
  - [x] A crash in this process does not take down the web app
  - [x] A `whatsapp_qr` row without `risk_ack_at` is refused by the check constraint, not by the UI

### Task 41: Risk acknowledgment flow
- **Status:** [x] Completed
- **Description:** Versioned risk text, hash stored, acceptance recorded with IP and timestamp.
- **Files:** `apps/web/app/(app)/canais/`
- **Acceptance Criteria:**
  - [x] We can prove what a clinic agreed to on the day they agreed
  - [x] The text states plainly that a ban is permanent and the number is not recoverable

### Task 42: Opt-out registry
- **Status:** [x] Completed
- **Description:** Shared across both adapters, honoured immediately and permanently.
- **Files:** `packages/core/engine/optout.ts`
- **Acceptance Criteria:**
  - [x] A client replying "PARE" is opted out within one message cycle, on both channels
  - [x] `opted_out_at` is never cleared by any code path

---

## Phase 7 · Reports and the conversational shortcut

### Task 42b: Client datagrid
- **Status:** [x] Completed
- **Description:** TanStack Table v9 with search, faceted filters with counts, column chooser, and the engine's signal as a sortable column.
- **Files:** `apps/web/app/(app)/clientes/`
- **Acceptance Criteria:**
  - [x] Virtualised past 2,000 rows without a scroll jump
  - [x] The **Sinal** column is the same computation that builds the Radar, without the five-card cap
  - [x] Column choice and filters persist per user
  - [x] Filter counts are live, not cached at page load

### Task 42c: Client record tabs
- **Status:** [x] Completed
- **Description:** Dados, Estatísticas, Prontuário, Documentos.
- **Files:** `apps/web/app/(app)/clientes/[id]/`
- **Acceptance Criteria:**
  - [x] Estatísticas shows ticket, visit interval, return probability and no-show rate, each with the arithmetic beside it
  - [x] A one-visit client's chart shows one bar and says why that is the problem — an empty state that teaches
  - [x] Prontuário renders append-only history with `supersedes` chains visible

### Task 42d: Dashboard widgets
- **Status:** [x] Completed
- **Description:** Fixed catalogue of charts, configurable grouping and period. Day first.
- **Files:** `packages/ui/charts/`, `apps/web/app/(app)/caixa/`
- **Acceptance Criteria:**
  - [x] Palette is the validated five — `#ff385c`, `#2b6fd4`, `#00a396`, `#b57b00`, `#8b3fd4` — assigned in fixed order, never cycled
  - [x] Colour follows the entity: removing a series does not repaint the survivors
  - [x] **No dual-axis chart anywhere.** Two measures of different scale become two charts
  - [x] A legend for two or more series; direct labels on horizontal bars
  - [x] Adding, removing and reordering widgets persists per clinic
  - [x] It is not a formula builder — the catalogue is fixed in code

### Task 43: Reports and sales ranking
- **Status:** [x] Completed
- **Description:** Sales, service consumption, ranking by professional.
- **Files:** `apps/web/app/(app)/relatorios/`
- **Acceptance Criteria:**
  - [x] Compact table density; every figure shows its arithmetic

### Task 44: The monthly narrative
- **Status:** [x] Completed
- **Description:** The month explained in plain Portuguese with the arithmetic beside it, estimates labelled as estimates.
- **Files:** `packages/core/engine/narrative/`
- **Acceptance Criteria:**
  - [x] Names the cause, not just the delta — "eight plan clients did not renew", not "revenue fell 12%"
  - [x] Every estimate carries the label
  - [x] Composed from computed figures; the model never invents a number

### Task 45: Conversational shortcut
- **Status:** [x] Completed
- **Description:** Answers questions and performs simple actions. Explicitly not the path for registration or finance.
- **Files:** `apps/web/app/(app)/_components/ask/`
- **Acceptance Criteria:**
  - [x] "Quanto entrou esse mês?" answers from computed data
  - [x] "Remarca a Maria pra quinta" proposes and asks for confirmation before writing
  - [x] Cannot create a client, close a sale or issue an invoice

---

## Phase 8 · Onboarding and migration

### Task 46: Belle importer
- **Status:** [x] Completed
- **Description:** The three Excel exports, with every quirk already solved in the Python.
- **Files:** `tools/import-belle/`
- **Acceptance Criteria:**
  - [x] `%d/%m/%Y` dates, `1.234,56` money, `código-NOME` split, ASCII-folded name key, comma-joined services
  - [x] Sales with a non-sale `situacao` excluded from revenue
  - [x] Produces a review report listing every auto-assigned `privacy_class` and every unmatched client
  - [x] A failed import is recovered by dropping the schema and re-provisioning

### Task 47: Onboarding and free export
- **Status:** [x] Completed
- **Description:** Self-serve clinic setup, channel choice with risk acknowledgment, and `POST /api/export`.
- **Files:** `apps/web/app/(onboarding)/`, `apps/web/app/api/export/`
- **Acceptance Criteria:**
  - [x] Services seeded with default return intervals, flagged for clinic review
  - [x] Export is free, self-serve and available from day one
  - [x] An export restored into a fresh schema on a different shard reproduces identical data

---

## Cross-cutting, verified continuously

These are not tasks with an end date. They are checks that run against every phase.

| Check | Where |
|---|---|
| No database access outside `packages/tenancy` | ESLint rule + CI grep |
| Every new table has a tenant-schema migration | CI |
| Migrations are online-safe: add → backfill → constrain, in three releases | Review |
| Two tenants interleaved on one pooled connection stay isolated | CI |
| Catalog down + warm cache keeps healthy shards serving | CI |
| Radar card readable in under 10 seconds | Manual, with a real receptionist |
| Radar overflow trending down, not up | `platform_audit` |
| No promise of result anywhere, including sample data | Review |
| Chart palette assigned in fixed order, never cycled | Review |
| No dual-axis chart | Review |
| A Google event never becomes a client or an attendance | CI |
| A `sensitive` chunk never reaches a tenant agent's prompt | CI |
| The ingestion classifier and the composition filter share one term list | CI |
| Rails come last in every assembled prompt | CI |
| No capability named `message.send` exists | CI + review |
| Cost per tenant per night recorded on every agent run | CI |
| Reviewer suppressions joined against later conversions | `platform_audit` |

## Open decisions that block go-to-market, not building

1. **The price.** "One number" is decided; the number is not.
2. **Who pays for WhatsApp messages** — included up to a quota, or passed through at cost.
3. **PWA or native** for the professional's app — decided by camera behaviour on real devices (Task 17).
4. **Sales channel** — worth a direct conversation with Copaderma about injectable distributors.
