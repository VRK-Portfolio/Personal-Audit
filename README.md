<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Salary and annual incentive plan API

These cookie-authenticated routes belong to the signed-in user, not a shared
workspace. Request bodies must contain numbers for amounts (up to two decimal
places), all listed fields, and no extra fields such as `userId`.

| Method | Route | Behaviour |
| --- | --- | --- |
| POST | `/salary/calculate` | Calculate FY 2026–27 salary/AIP and the alternative regime, without saving. |
| GET | `/salary/preferences` | Read personal settings, or return `data: null` when none are saved. |
| PUT | `/salary/preferences` | Replace the signed-in user's settings; return the saved inputs and timestamp. |

POST and PUT use the same body:

```json
{
  "gross": 1200000,
  "bonus": 25,
  "bonusMode": "percentage",
  "incentiveFrequency": "quarterly",
  "esppPercent": 0,
  "basicMonthly": 40000,
  "pfMode": "basic",
  "pfMonthly": 0,
  "professionalTaxMode": "karnataka",
  "professionalTax": 0,
  "insuranceMonthly": 0,
  "otherMonthly": 0,
  "hraExemption": 0,
  "other80C": 0,
  "otherExemptions": 0,
  "regime": "new",
  "age": "under60"
}
```

`gross` is annual salary and allowances excluding AIP and employer
contributions, not CTC or total target cash. Percentage AIP assumes annual base
pay equals that salary; use an amount when the plan's base differs. Annual
incentive targets assume full-year eligibility and 100% achievement; quarterly
means four equal payouts in the same tax year. The calculation response is
`{ success, message, data: { financialYear, currency, result, comparison } }`.
Each result contains the full tax breakdown, total target cash (`gross`),
regular monthly take-home, annual take-home, annual net incentive, and gross,
incremental tax and net per incentive payout. The example produces a quarterly
net incentive of ₹50,625 and regular monthly take-home of ₹94,991.67.

Both `result` and `comparison` include `slabs`, generated from the same
progressive bands used for base tax. Each row has `lowerBound`, `upperBound`
(`null` for the open-ended band), percentage `rate` (for example `5` for 5%),
`amount` of taxable income in the band, `tax`, and `afterTax` (`amount - tax`).
Unused bands contain zero amounts. Taxable income is rounded to the nearest
₹10 before allocation. Row tax totals equal `baseTax`, before rebates,
marginal relief, surcharge and cess; `afterTax` is not take-home salary.

Income tax includes standard deductions, resident rebates, marginal relief,
surcharge and 4% cess. Old-regime PF and other 80C investments share the
₹150,000 cap. PF supports `basic` (12% of supplied basic + DA), `capped`
(₹15,000 wage ceiling), `actual`, and `none`. Karnataka professional tax is
₹2,500/year for fixed monthly gross at least ₹25,000, or zero below that or
from age 60; `actual` permits an annual override up to ₹2,500.
Insurance and ESPP reduce cash but are not automatic income-tax deductions.
Incentive tax is annual tax with incentive minus tax on fixed salary alone.
Regular salary uses fixed-salary tax, so incentive tax is not counted twice.
For a specific payslip month, optional `monthlyTaxMode: "actual"` and
`monthlyTds` replace the estimated monthly withholding with actual TDS
(including cess). The result's `monthlyTds` is the applied monthly amount.
Only `monthlyTakeHome` changes: fixed monthly gross less payroll deductions
and actual TDS. Annual tax, annual take-home, annual monthly average and AIP
estimates remain unchanged; actual monthly cash is not annualized. Monthly
gross and professional tax still use annual amounts divided by 12. Omitted
fields and legacy saved preferences default to `"estimated"` and `0`.
No database migration is needed because preferences store inputs as JSON.
Negative net impacts remain visible. Actual payslip/TDS history is not stored,
and estimates do not claim to reproduce an employer's individual payslip.
Rules: [Income Tax Department](https://wm.incometaxindia.gov.in/w/%E2%80%8Btax-rates-2).

All three routes send `Cache-Control: no-store`. JWT ownership comes only from
the verified cookie; settings are not exposed through workspace permissions.
Calculation has no database writes. Settings are stored in `salary_preferences`
with a cascading user foreign key. RLS is enabled with no public policies; the
privileged backend role performs access checks. Before using persistence on an
existing production database, apply [salary-preferences.sql](src/database/salary-preferences.sql);
the script is rerunnable and does not seed personal data. Local non-production
TypeORM synchronization creates the table using the existing project policy.
Do not enable production synchronization. No deployment or production database
changes are performed by adding this module.

Run focused calculation, validation, authenticated HTTP and ownership tests:

```bash
npm test -- src/salary/
```

## Project setup

```bash
$ npm install
```

## Compile and run the project

The Nest CLI uses Rspack to bundle the application as ESM. TypeScript uses
`moduleResolution: "bundler"`. Use `.js` extensions for relative imports (for
example, `import { User } from './entities/user.entity.js'`): TypeScript resolves
them to the source `.ts` files, while Vercel's native ESM runtime requires the
emitted `.js` paths. Extensionless imports can pass the bundled local build but
fail on Vercel with `ERR_MODULE_NOT_FOUND`. Run through the Nest CLI rather than executing unbundled
TypeScript output directly; the bundle is written to `dist/main.js`.
Type checking is enabled for builds and watch mode.

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run build
$ npm run start:prod
```

## Supabase PostgreSQL on Vercel

The root [vercel.json](vercel.json) selects Vercel's native NestJS framework.
No legacy builders, catch-all rewrites, or static output directory are needed.
Use the repository root as Vercel's Root Directory. Do not add a
`functions["src/main.ts"]` rule: Vercel rejects it as an unmatched API function.
Configure the maximum function duration in Vercel's project settings instead.

The entrypoint starts `bootstrap()` without top-level `await`, following
[Vercel's NestJS entrypoint example](https://vercel.com/docs/frameworks/backend/nestjs).
Vercel intercepts `server.listen()` while importing the module and starts the
captured server afterward. Awaiting bootstrap at module scope can prevent the
import from completing while Nest waits for the listening callback. Startup
failures are logged and terminate the process with a nonzero exit code.

Production database connections time out after 10 seconds per connection
attempt, with at most three startup attempts separated by one second.
Connection failures are reported by Nest's TypeORM integration instead of
waiting indefinitely. These settings do not change local development.
This bounds connection attempts, not every initialization query, and does
not establish the cause of a Vercel runtime initialization hang.

Configure secrets in the backend Vercel project's Environment Variables, not in
source code. Only `NODE_ENV=production` uses hosted connections, preferring
`POSTGRES_URL` (the Supabase transaction
pooler), falling back to `POSTGRES_URL_NON_POOLING` only when it is absent.
Production startup fails if neither URL is set; it never falls back to local PostgreSQL.
The URL supplies the database username, password, host, port, and database;
`POSTGRES_HOST`, `POSTGRES_USER`, and the other individual integration variables
are not needed when a URL is available. No credentials are bundled into the code.

Hosted connections use verified TLS and a maximum of five connections per
application instance. URL SSL parameters are removed so they cannot override
certificate verification. If Node reports `SELF_SIGNED_CERT_IN_CHAIN`, download
the CA certificate from Supabase's Database Settings → SSL Configuration and
set `POSTGRES_SSL_CA` in Vercel's Production environment to the complete PEM
contents, including the `BEGIN CERTIFICATE` and `END CERTIFICATE` lines.
Actual newlines and escaped `\n` are supported. Redeploy after setting it.
An invalid configured certificate fails startup. This setting is ignored in
local development and tests; certificate verification remains enabled.
Alternatively, install the Supabase-provided CA through `NODE_EXTRA_CA_CERTS`
before starting Node. Never disable certificate verification.

Schema synchronization is always disabled for production hosted connections.
For a fresh database, open the connected Supabase project through Vercel's
Storage page using **Open in Supabase**, then use its SQL Editor to execute
these scripts against the `public` schema in order:

1. [Base schema](src/database/base.sql): users, workspace, and revoked tokens.
2. [Custom budget rules](src/database/custom-budget-rules.sql).
3. [Workspace members](src/database/workspace-members.sql).
4. [Finance schema](src/database/finance.sql).
5. [Recurring allotments](src/database/recurring-allotments.sql).
6. [Recurring template defaults](src/database/recurring-template-defaults.sql).
7. [Personal salary calculator settings](src/database/salary-preferences.sql).
8. [Finance categories](src/database/finance-categories.sql).
9. [Recurring category allocations](src/database/recurring-category-allocations.sql).
10. [Travel trips](src/database/travel-trips.sql).
11. [Travel category flag](src/database/finance-category-travel.sql).

Alternatively, apply them using the non-pooling database connection. Verify
the project matches the backend's configured connection before executing SQL.
The base script creates missing tables but does not upgrade existing tables;
apply the documented column/enum changes separately for older databases.
Run the finance script only once; it intentionally fails if its tables exist.
The scripts enable row-level security without public policies. The backend
connects using its privileged PostgreSQL role and enforces application
permissions itself; Supabase anon/authenticated REST clients cannot directly
access these tables. Do not add public policies for the backend's users table.
Do not enable `synchronize` in production to resolve missing tables.
An error such as `relation "users" does not exist` means the connected
database is missing that table or the connection's search path excludes its
schema. Check with `SELECT to_regclass('public.users');` and
`SHOW search_path;`. Retry registration after applying the schema; no code
redeployment is needed for database-only schema changes.

For an existing deployment reporting `relation "recurring_allotments" does not
exist`, apply the recurring allotments and recurring template defaults scripts
(steps 5 and 6 above). Both can be rerun safely. Do not rerun the initial finance
schema script or enable production synchronization.

Local development and tests use only `DB_HOST`, `DB_PORT` (defaults to 5432),
`DB_USERNAME`, `DB_PASSWORD`, and `DB_NAME`, ignoring hosted URLs even if set. Missing
local settings or invalid ports fail startup. Local synchronization retains
its existing non-production behavior.

The app uses TypeORM's PostgreSQL driver, not the Supabase HTTP API, so
`SUPABASE_*` and `NEST_SUPABASE_*` API keys are not required. Keep private
Supabase keys and database URLs out of the frontend, especially `VITE_*`
variables. Existing application JWT authentication still requires its own
`JWT_ACCESS_SECRET` and `JWT_ACCESS_EXPIRES_IN`; do not substitute the Supabase
JWT secret. Rotate credentials exposed outside your secret-management system,
update the Vercel environment variables, and redeploy.

Set `NODE_ENV=production`, `POSTGRES_URL`, `POSTGRES_SSL_CA` when required,
`JWT_ACCESS_SECRET`, and `JWT_ACCESS_EXPIRES_IN` (for example, `1h`) in the
backend project's Production environment. Commit and push the configuration
to trigger a deployment. After deployment, verify that an OPTIONS request
from the frontend origin succeeds and POST `/auth/register` with `{}` returns
an application validation error, not a platform error. A Ready deployment
alone does not establish API health.

## Authentication

Credentialed browser requests are allowed from `http://localhost:5173` and
`https://personal-audit.vijayrameshkumar.dev`. Origins do not include a trailing
slash. Redeploy the backend after changing the CORS allowlist.

Routes protected by `JwtGaurd` read the HttpOnly `accessToken` cookie set by login
and registration. Browser requests must include credentials.

`AuthModule` imports `TokenRevocationModule` once. Its exported revocation service
is global, so protected feature modules do not need to import that module.

`POST /auth/logout` returns HTTP 200 after storing the current token's SHA-256
fingerprint in PostgreSQL and clearing its cookie. Subsequent protected requests
using that token return HTTP 401, including replays from another client. Other
login sessions remain valid. New tokens have a unique `jti` per issuance.
Already-authorized requests are not cancelled.

Revocation survives restarts and is shared by application instances using the
same database. Database failures prevent access instead of bypassing revocation.
Before production deployment, apply this schema change (development
`synchronize` also creates it):

```sql
CREATE TABLE revoked_tokens (
    token_hash varchar(64) PRIMARY KEY,
    expires_at timestamptz NOT NULL
);
CREATE INDEX ON revoked_tokens (expires_at);
```

Expired revocations can be periodically removed with
`DELETE FROM revoked_tokens WHERE expires_at < NOW();`; JWT expiration is still
checked by the guard. No cleanup job is installed automatically.
Cookie-authenticated writes also need CSRF protection.

## Workspace fields

Custom rules use `budgetRule: "custom"` and `customBudgetPercentages`, for example
`{ "needs": 55, "wants": 15, "savings": 25, "debt": 5 }`. Needs, Wants, and
Savings are required; Debt is optional and defaults to no separate Debt group.
Percentages must be JSON numbers between 0 and 100 with at most two decimal
places, totaling exactly 100%. Financial Goals remains Savings-only.
Updates validate the merged workspace, so unrelated partial updates preserve
the custom split. Supply the entire percentages object when changing it.
Switching to a preset clears `customBudgetPercentages`.

Before deploying this feature, apply `src/database/custom-budget-rules.sql`.
It adds the enum value and nullable JSONB column without changing existing
preset workspaces. Development schema synchronization also includes them.

Workspace create and update requests accept `debtPartialPayment` as an optional,
nullable, non-negative amount with up to two decimal places. It is stored in
`workspace.debt_partial_payment`. Budget rules include the frontend's `50-30-20`,
`70-20-10`, `50-20-20-10`, and `30-20-40-10`; `60-20-20` remains supported for existing workspaces.
The existing `life_style_expense_target_per_month` column continues to back
`discretionaryExpenseTargetPerMonth`.

EMI is included in `essentialExpenseTargetPerMonth`; there is no separate
`emiPerMonth` request or response field. Before removing an existing
`emi_per_month` column, back up its values and reconcile them with essential
expense targets to avoid losing amounts or counting EMI twice. Development
schema synchronization also removes this column, so reconcile existing data
before starting the updated application.

Development schema synchronization applies these additions automatically. Before
production deployment, apply:

```sql
ALTER TABLE workspace ADD COLUMN debt_partial_payment numeric(10, 2);
ALTER TYPE budget_rule_enum ADD VALUE IF NOT EXISTS '70-20-10';
ALTER TYPE budget_rule_enum ADD VALUE IF NOT EXISTS '30-20-40-10';
```

After reconciling existing EMI values, remove the obsolete column:

```sql
ALTER TABLE workspace DROP COLUMN IF EXISTS emi_per_month;
```

Workspace allocations for groups present in the selected rule cannot exceed
monthly income. Partial updates validate the merged workspace without resetting
omitted currency, budget-rule, or cycle settings. `cycleStartDate` is an integer
from 1 through 28; `havingLiabilities` is a JSON boolean.

## Finance API

All routes below require the `accessToken` cookie and workspace ownership or
membership with the appropriate module permission. Responses use `{ success, message, data }`.
The base path is `/workspace/:workspaceId/finance`.

### Recurring allotments and paid submissions

`GET /balance?start=YYYY-MM-DD&end=YYYY-MM-DD` returns `start`, `end`,
`openingBalance`, `income`, `expenses`, `savings`, `netMovement`, and `closingBalance`.
Both dates are required and start must not exceed end. View access to all three
finance modules is required; partial-access members cannot retrieve combined balances.
Opening balance is all earlier recorded income minus expenses and savings.
Closing balance is opening plus net movement within the inclusive selected dates.
The frontend displays this closing amount directly as the month's recorded
balance, without a separate opening-balance amount. With no earlier records,
opening is zero; if only the immediately previous month is empty, older
accumulated balances still carry forward.
Positive and negative balances automatically carry across workspace cycles,
including empty months and year boundaries. Calculations use canonical records
and cents, exclude linked generated duplicates, and never create carry-forward
transactions. Backdated saves, edits, and deletions recalculate later balances.
Monthly income targets and bank balances are not part of this calculation.
No new database migration or scheduled rollover job is required for carry-forward.

`GET /recurring/history?cycleStart=YYYY-MM-DD` requires Recurring View and returns
per-template `id`, `name`, `kind`, `currentActual`, `totalActual`, `totalAllotted`,
`priorOutstanding`, and `outstandingCycles` (earlier snapshots with `remaining`).
Totals include saved cycles through the selected cycle, never future cycles.
Outstanding is summed independently per earlier cycle, so overpayment in another
cycle does not erase an unpaid plan. Earlier unpaid/partial snapshots remain
visible even after template deletion or before new allotments exist. Settle them
through the original cycle's status endpoint; never add them to the next month's
allotment or count unpaid amounts as spending. Historical updates recalculate
outstanding amounts and balances automatically.

Apply `src/database/recurring-allotments.sql` after the existing finance schema
and then `src/database/recurring-template-defaults.sql` before deploying this API.
The additive migrations are safe to rerun and leave existing template definitions
and finance entry amounts unchanged. Development synchronization also creates
the table and template default columns.

For existing deployments, rerun `src/database/recurring-allotments.sql` before
deploying this update. It replaces the old actual/applied maximum constraints
with nonnegative checks without changing stored amounts. Do not rerun the
initial finance schema or enable production synchronization.
The script removes both legacy PostgreSQL-generated names
(`recurring_allotments_check` and `recurring_allotments_check1`) and explicitly
named actual/applied constraints. Rerun it if an excess actual still fails with
one of these legacy constraint names.

Template creation and updates accept `defaultPaymentStatus` (`unpaid`, `partial`,
or `paid`) and `defaultPartialAmount`. New and migrated templates default to
`unpaid` and zero; omitted update fields preserve the saved configuration.
Partial defaults require a positive amount below the template maximum with
at most two decimal places. Non-partial defaults use a zero partial amount.
Changing a partial default to paid or unpaid clears its old partial amount when
no replacement is provided. Lowering the template maximum below a saved partial
amount is rejected rather than silently changing the status.

Creating allotments initializes every missing active template together: paid
uses its current maximum, partial its configured amount, and unpaid zero.
These defaults apply to every newly created cycle, not existing snapshots or
overridden statuses. Positive actuals appear in finance records immediately.
`appliedAmount` remains unset until optional paid-only batch confirmation; it
does not control whether an actual is included in totals.

| Method | Path | Contract / permission |
| --- | --- | --- |
| GET | `/recurring/allotments` | Optional valid date-only `cycleStart`; Recurring View |
| POST | `/recurring/allotments` | `{ cycleStart }`; Recurring Add |
| PATCH | `/recurring/allotments/:templateId` | `{ cycleStart, actualAmount }`; Recurring Edit |
| POST | `/recurring/allotments/apply` | `{ cycleStart }`; Recurring Edit |

Reads and creation return snapshots with `id` (the template ID), `name`, `kind`,
`budgetGroup`, `notes`, `allottedAmount`, `actualAmount`, optional `appliedAmount`,
and `cycleStart`. Actual updates return the updated cycle. Apply returns
`{ allotments, count }`, where count includes only newly confirmed fully paid items.
Creation reads active templates from the database, requires the current workspace
cycle's first day, and preserves existing snapshots and actuals. Editing,
pausing, or deleting a template does not change historical allotments.
Allotments are shared by workspace; authentication and membership determine
access, not a submitted account ID. Amounts are nonnegative with at most two
decimal places. Actuals above the snapshot maximum are retained in full and
classified as paid; the allotted maximum remains unchanged. Client-owned snapshot or
applied fields are rejected.

Status updates immediately change the canonical financial actual. Apply selects
only fully paid items (actuals at or above the allotment) for confirmation, never partial or unpaid items, and leaves
already-confirmed amounts alone. Confirmation does not add or remove records.
Workspace row locks and a unique workspace/template/cycle constraint serialize
concurrent writes. Snapshots remain independent of template deletion, and deleting
a workspace cascades its allotments.

`GET /entries` is the canonical finance view: ordinary entries plus positive
recurring actuals (paid or partial), dated at the cycle's first day. Actuals count
immediately, independent of `appliedAmount`. Matching legacy generated entries
are excluded, not deleted, so amounts cannot count twice. Recurring records
carry `isRecurringAllotment: true`, `recurringStatus` (`paid` or `partial`), and
`recurringAllottedAmount`. They must be edited through recurring status endpoints,
not ordinary entry CRUD. Finance-only viewers receive their permitted actuals
and status without needing Recurring View. Changing to partial replaces the
recorded amount; changing to unpaid removes it from records and totals. Planned
maximums and remaining balances are not counted as actuals.
The legacy `/recurring/generate` route remains for compatibility; the frontend
uses the new allotment/status/apply endpoints.

Previous frontend browser-only data is not automatically imported into shared
workspace records.

| Method | Path | Purpose |
| --- | --- | --- |
| GET / POST | `/entries` | List or create income, expense, or savings records |
| PATCH / DELETE | `/entries/:id` | Update or delete a record |
| GET | `/recurring` | Read `{ templates, applications }` |
| POST | `/recurring` | Create a monthly template |
| PATCH / DELETE | `/recurring/:id` | Edit, pause/resume, or delete a template |
| POST | `/recurring/generate` | Apply missing templates for `{ cycleStart: "YYYY-MM-DD" }` |

## Finance categories

### Split recurring contributions (manual payments)

Apply `src/database/recurring-category-allocations.sql` after finance categories
and recurring template defaults. It is rerunnable and adds empty JSON arrays to
legacy records without migrating or prorating any existing actuals.
Rerun this script when upgrading: it also replaces the legacy partial-default
constraint so split member overpayments are not capped by the parent allotment.

Template create/update accepts optional `categoryAllocations`:
`[{ categoryId: string, amount: number, defaultPartialAmount?: number }]`.
Responses additionally include server-resolved `categoryName: string | null`.
IDs are required, must be unique, and belong to the same
workspace and kind. Each amount is positive, supported, and precise to cents;
the server derives parent `amount` from their sum, ignoring a supplied parent
amount; parent amount may be omitted when a nonempty array is supplied.
Omitted arrays preserve existing
allocations on update; `[]` uses the single-category behavior and requires
a parent category.
Paid defaults initialize each full amount, unpaid defaults initialize zero.
Partial defaults require every row's explicit nonnegative supported amount, summing
exactly to parent `defaultPartialAmount`, which remains greater than zero and
supported to cents. At least one category must remain underpaid; defaults cannot
be all zero or have every category fully paid. A member's default partial amount
may exceed that member's allotment, and the combined actual may equal or exceed
the derived total while another member is underpaid. Ordinary unsplit partial
defaults still must be below their parent allotment.
No automatic splitting of partial amounts occurs.

Allotment responses add snapshot `categoryAllocations`:
`[{ categoryId, categoryName, allottedAmount, actualAmount }]`.
PATCH `/recurring/allotments/:templateId` accepts
`{ cycleStart, actualAmount, categoryPayments?: [{ categoryId, actualAmount }] }`.
Split snapshots require exactly one payment for every snapshot category;
duplicate, unknown, or missing IDs are rejected. Nonnegative, cent-precise,
supported payments must sum exactly to parent actuals; overpayments are retained.
Unsplit snapshots retain legacy total updates and accept only omitted/empty
category payments.

An existing unsplit or split snapshot may instead have its allocations explicitly
set or edited with PATCH
`{ cycleStart, actualAmount, categoryAllocations:
[{ categoryId: string, allottedAmount: number, actualAmount: number }] }`.
The nonempty array requires a category for each row and unique categories,
positive supported cent-precise allotted amounts, and nonnegative supported
actuals totaling the **current persisted**
parent actual amount. Body `actualAmount` must also equal that current amount,
including zero or excess. Stale totals return 409; reload before retrying.
Allocation edits and `categoryPayments` cannot appear together. The server derives
and updates parent `allottedAmount` from the category allotments, allowing increases
or decreases independently of the former parent allotment. Existing category IDs
retain their snapshot names, even after rename or deletion; newly added category
IDs must be live and match workspace/kind and use their current names.
Explicit edits support historical cycles with Recurring Edit permission, preserve
parent name/kind/date/budget group and actual money, and invalidate confirmation
when identities, allotted amounts, or category actuals change. Identical edits
(including row reordering) preserve confirmation. Edits are never inferred from
live templates and never update other cycles.

Canonical finance entries project one uniquely identified entry per positive
category actual, with category snapshot names, per-row `amount`,
`recurringAllottedAmount`, and `recurringStatus`; no aggregate entry is emitted.
Balances and history count actual money once. History outstanding sums each
category's positive remaining dues, so overpayment cannot hide another member's
dues. Apply requires every split allocation fully paid and tracks the confirmed
payment distribution as well as the total: redistribution at an unchanged total
can be confirmed once without creating entries or duplicating money.

Renames resolve live template names but do not rewrite snapshots. Deletion
merges the removed live allocation into a unique Uncategorized allocation,
retaining all allotted and default partial amounts; historical IDs, names,
actuals, and unsplit snapshots remain unchanged.

Before deploying, apply `src/database/finance-categories.sql` after the finance
and recurring allotments scripts. This exact additive SQL migration is safe to
rerun; existing records remain uncategorized (`categoryId: null`). Do not rerun
the initial finance schema or enable production synchronization. Development
synchronization creates the entity columns and foreign keys; apply this script
also to create the case-insensitive expression unique index.

All paths below are prefixed with `/workspace/:workspaceId/finance` and return
the existing `ApiResponse` envelope:

| Method | Path | Request / response data |
| --- | --- | --- |
| GET | `/categories` | Array of `{ id, name, kind, isTravel }` |
| POST | `/categories` | `{ name, kind, isTravel? }` → `{ id, name, kind, isTravel }` |
| PATCH | `/categories/:id` | `{ name?, isTravel? }` → `{ id, name, kind, isTravel }`; kind is immutable |
| DELETE | `/categories/:id` | `{ id }` |

`kind` is `income`, `expense`, or `savings`. Names are trimmed, nonempty, at most
100 characters, and unique case-insensitively within each workspace/kind
(duplicates return 409). Category mutations require the corresponding kind's
Add/Edit/Delete permission. Listing includes kinds with View permission; users
with Recurring View may list all three kinds for template selection. No new
permission module is introduced.

`isTravel` is a boolean classification of an **expense category**, defaulting
to `false` on create and for existing categories. PATCH may change just the
flag: omitting it preserves its current value, and `false` clears it. Omitted
names also remain unchanged. Strings, numbers and `null` are rejected. Setting
`isTravel: true` on income or savings categories returns 400 with
`Only expense categories can be travel categories`; the database enforces the
same expense-only invariant. Existing permission and workspace checks apply.
This flag does not require a trip ID on expense writes, link expenses to trips,
or retroactively alter entries, recurring templates or immutable snapshots.

**Before deploying this flag**, apply
[`src/database/finance-category-travel.sql`](src/database/finance-category-travel.sql)
after `finance-categories.sql`, using the existing manual SQL deployment process.
The transactional, rerunnable additive migration adds `isTravel` as non-null with
default `false` and an expense-only check. It performs no data updates or
snapshot rewrites. Apply it before running the updated backend against production;
production synchronization remains disabled. Development synchronization creates
the matching column and check. No migration is automatically run by this code.

Entry and recurring template create/update bodies accept optional nullable UUID
`categoryId`. Omission preserves an existing selection on updates; `null` clears
it. The category must belong to the same workspace and match the final record
kind (including kind changes), otherwise the API returns 400. Ordinary entries
may omit or clear their category. Recurring template create/update and new
allotment generation require a category, or a nonempty split with a category
for every allocation, for income, expense, and savings alike. Missing categories
return 400 with guidance to choose or create a category. Cycle allocation edits
also require category IDs; existing non-null snapshot IDs remain valid after
category deletion. Historical uncategorized records remain viewable, but live
templates must be categorized before editing or generating a new cycle.
Entries and templates return nullable
`categoryId` and `categoryName`, resolving the current category name. No category
relation object is exposed.

Recurring allotments snapshot both category fields when first created; template
edits and category renames never rewrite historical snapshots. Allotment lists,
history (including outstanding cycles), and projected canonical recurring actual
finance records include these fields. The legacy generation endpoint also copies
the template category ID to generated entries. Deleting a category sets category
foreign keys on ordinary entries and templates to null without deleting any
records. Allotment snapshot `categoryId` is intentionally not a foreign key:
historical allotments and canonical actual projections retain both their original
`categoryId` and `categoryName`, even after category deletion. Clients can display null names
as “Uncategorized”.

Focused tests: `npm test -- src/finance/finance.dto.spec.ts src/finance/finance.service.spec.ts`.
The opt-in PostgreSQL suite (`src/finance/finance.postgres.spec.ts`) additionally
tests migration reruns, category travel API persistence and its database check,
database uniqueness, and deletion retention; run it only
against an explicitly configured disposable `FINANCE_TEST_DATABASE_URL`.

## Workspace members (Phase 1)

Apply `src/database/workspace-members.sql` before deploying. It adds memberships
without changing existing owners or records. Development synchronization also
creates this table. Workspace listing now includes owned and shared workspaces,
each with `access: { isOwner, permissions }`.

Only owners can use `/workspace/:workspaceId/members`:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/` | Owner and current members (public identity fields only) |
| GET | `/search?email=member@example.com` | Exact, case-insensitive lookup of a registered user |
| POST | `/` | Grant immediate access with `{ userId, permissions }` |
| PATCH | `/:memberId` | Replace a member's complete `{ permissions }` |
| DELETE | `/:memberId` | Revoke access without deleting finance records |

`permissions` contains `income`, `expense`, `savings`, and `recurring`, each
with boolean `view`, `add`, `edit`, `delete`; `workspace` has boolean `view`
and `edit`. All modules/actions must be supplied, with no extra keys. At least
one module must allow View; other actions require that module's View permission.
Owners always retain full access. Only owners can delete workspaces or manage
members; settings Edit does not grant either right.

Entry reads filter out kinds without View access. Writes check the matching
module/action, including the original and new kind when moving records.
Recurring permissions cover all templates, regardless of destination kind;
generation additionally requires Add access to every pending destination module
and is all-or-nothing. Shared workspace configuration is returned to members
because finance budgets depend on it; settings View controls the settings page.
Membership changes and writes lock the workspace to serialize revocation.
Phase 1 sends no email and has no acceptance step; acceptance-based invitations
are deferred to Phase 2.

Entries accept `{ name, kind, amount, budgetGroup, date, notes? }`.
Templates use the same fields without `date`, plus optional `isActive`.
`kind` is `income`, `expense`, or `savings`; `budgetGroup` is `needs`, `wants`,
`savings`, or `debt`. Amounts must be positive with at most two decimals, no larger
than `Number.MAX_SAFE_INTEGER / 100`; dates must be valid date-only strings.
PATCH accepts partial fields. Workspace IDs and recurring provenance are
server-controlled. All entry dates are returned as `YYYY-MM-DD`.

Savings use only the Financial Goals (`savings`) group and are never duplicated
as expenses. Expenses use the current rule's non-savings groups; overspending is
allowed. EMI remains an essential/Needs expense. Lists include historical groups
so changing the workspace rule does not hide existing records.

Generation is explicit, not scheduled. The date must match the workspace cycle
start day. One database transaction validates all active pending templates,
locks the workspace, and saves entries plus unique per-template cycle
applications. Concurrent/repeated calls do not duplicate records. Applications
remain after a generated entry is edited/deleted or its template is removed;
template changes never modify existing entries. Generation returns `{ count }`.
Deleting a workspace cascades its records, templates, and application history.

Development schema synchronization creates the tables. Before a production
deployment, apply [the finance schema](src/database/finance.sql) once against the
existing workspace database, for example `psql "$DATABASE_URL" -v ON_ERROR_STOP=1
-f src/database/finance.sql`. This script does not reconcile or delete old EMI
values. Back up and reconcile those separately as described above.

## Travel trips and shared expenses

All routes use the existing cookie/JWT authentication and response envelope
`{ success: true, message, data }`. The prefix is
`/workspace/:workspaceId/finance`; path identifiers are UUIDs.

| Route | Expense permission | Data |
| --- | --- | --- |
| `GET /travelers` | View | `{ id, name, email }[]` |
| `GET /trips` | View | Trip records |
| `GET /trips/:id` | View | One trip |
| `POST /trips` | Add | Created trip |
| `PATCH /trips/:id` | Edit | Updated trip |
| `DELETE /trips/:id` | Delete | `{ id }` |

A trip record is
`{ id, name, destination, startDate: string | null, endDate: string | null, budget: number | null }`.
Creation requires a trimmed, nonempty `name` (maximum 100 characters) and
`destination` (maximum 200). Dates are optional `YYYY-MM-DD` values; start must
not follow end when both exist. Budget is optional, nonnegative, and uses the
workspace currency; there is no trip currency field. PATCH preserves omitted
fields and accepts `null` to clear dates or budget.

Travelers are the current workspace owner and members, deduplicated by **user
ID**, not membership ID. Expense readers can list these display names and
emails without workspace editing/member-management access. No unrelated users
are exposed; frontend selectors must use these IDs.

Ordinary finance entry POST/PATCH accepts these optional, nullable fields:

```ts
tripId?: string | null;
travelSplit?: {
  paidByUserId: string;
  shares: { userId: string; amount: number }[];
} | null;
```

Entry responses (including the entries list) contain `tripId` and `travelSplit`,
defaulting to `null`. Travel tags are restricted to ordinary **expenses**:
income, savings, recurring templates, and recurring actual entries cannot be
tagged. A split requires a trip in this workspace. The payer and each unique
share participant must be current workspace users. Shares use currency amounts
(not integer-cent API values), with at most two decimal places; zero shares are
allowed, but the nonempty share list must sum exactly in integer cents to the
positive full expense. The payer need not have a share.

Legacy PATCH requests omitting these fields preserve metadata. Changing the
amount with an existing split requires matching replacement shares or explicit
`travelSplit: null`; mismatches fail rather than silently discarding shares.
`tripId: null` clears the existing split as well. Sending a nonnull split with
no trip is rejected. Moving an expense to another trip preserves its split
unless explicitly changed.

Historical splits are retained when a participant leaves the workspace.
Unrelated edits (including full ordinary-field payloads with unchanged amount
and kind) preserve those splits whether travel metadata is omitted or supplied
unchanged. Changing the trip, amount, or kind, or supplying a changed nonnull
replacement split, revalidates current workspace participants. Clear the split
or replace departed travelers when
making such changes. Traveler selectors list only current users; frontend
historical displays should label unavailable IDs as former members rather than
silently dropping their shares.

Trip expenses remain ordinary finance records, counted **once at full amount**
in balances and budget totals. Shares are attribution only: frontend travel
reports must not add them to ordinary expense totals. Deleting a trip
transactionally detaches its expenses and clears their splits, without deleting
financial records or changing their amounts. A composite database foreign key
prevents cross-workspace trip links. The migration also installs a trigger to
detach expenses on direct SQL trip deletion; development synchronization alone
does not install this trigger (API deletion still detaches transactionally).

Before deploying this backend, an operator must apply the additive, rerunnable
[travel migration](src/database/travel-trips.sql) after the existing finance
schema and documented migrations. No production migrations are automatically
run by the application. The PostgreSQL integration suite applies it twice in a
disposable schema, checks HTTP contracts and database tenant constraints, and
verifies expense retention on API and direct SQL deletion.

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

PostgreSQL finance integration tests are opt-in. They create and remove a unique
isolated schema, never existing application records:

```bash
FINANCE_TEST_DATABASE_URL=postgresql://localhost/postgres npm test -- src/finance/ src/workspace/dto/workspace.dto.spec.ts
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

To add it to this project, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It installs `@nestjs/observe`, wires it into `AppModule` and `main.ts`, and writes the app key and secret into `.env`, which every `nest start` script (`start`, `start:dev`, `start:debug`) then loads. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Or do it by hand:

```bash
$ npm install @nestjs/observe
```

Then follow the [setup guide](https://docs.nestjs.com/observability/sdk) - it takes a single import and an app key.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
