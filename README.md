# Primap

Primap is a web-based survey platform for the Raffles' Banded Langur Working Group (RBLWG).

## Environment

This project runs against a preconfigured shared Supabase backend.

Use the following Supabase values provided separately with the submission:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Demo account credentials are also provided separately.

## Prerequisites

- `Node.js 20+`
- `npm`
- Optional: `Resend` API key for email delivery

## Setup

### 1. Clone the repository and install dependencies

```bash
git clone https://github.com/seanlim/primap.git
cd primap
npm install
```

### 2. Create `.env.local`

Copy `.env.example` to `.env.local`, then fill in the values below.

Use the Supabase values provided with the submission for:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Additional setup notes:

- Map features use OneMap tiles and require no access token.
- If email delivery is not being tested, `RESEND_API_KEY` can be left blank.
- Set `NEXT_PUBLIC_APP_URL` to `http://localhost:3000`.
- `CRON_SECRET` is required by both reminder endpoints; requests must include `Authorization: Bearer <CRON_SECRET>`.
- For scheduled reminders, deploy the reminder endpoints before applying `supabase/migrations/20261026090000_schedule_report_reminders.sql`. It registers an hourly Supabase Cron check and rounds existing reminder send times down to whole hours. In Supabase Vault, configure `primap_app_url` as the production app's base URL and `primap_cron_secret` with the same value as the deployed `CRON_SECRET`. The job makes no HTTP requests until both Vault values exist.
- The hourly check uses Singapore time: upcoming-walk batches require the admin's configured weekday and hour; pending report reminders run at that hour on days 3 and 7 after a walk. Successful report reminders are recorded per participant to prevent repeat sends.

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
RESEND_API_KEY=
RESEND_FROM_EMAIL=Primap <no-reply@primap.app>
NEXT_PUBLIC_APP_URL=http://localhost:3000
CRON_SECRET=
```

### 3. Start the application

```bash
npm run dev
```

Then open `http://localhost:3000`.

Optional checks:

```bash
npm run lint
npm test
npm run test:coverage
```

## Local Development

### Prerequisites

- Docker Desktop (must be running)

### 1. Link to remote Supabase

Link local Supabase CLI to Supabase account
```bash
npx supabase login
```

Link local Supabase project to remote Supabase project
```bash
npx supabase link
```

### 2. Start a local Supabase instance


```bash
npx supabase start
```

This starts the local Supabase stack in Docker, applies all migrations in `supabase/migrations`, and loads seed data from `supabase/seed.sql` if that file exists.

#### Seed data

`supabase/seed.sql` is local only. It is listed in `.gitignore`, so each developer keeps their own copy and it is never pushed. Without it, the local database starts with the schema and no rows.

- **Getting one:** ask the team for the current demo seed, or write your own. `supabase/config.toml` loads it through `[db.seed] sql_paths`.
- **What it may contain:** fictional data only, such as the `@primap.demo` accounts below. Never seed from a dump of a real database: dumps carry real emails, phone numbers, password hashes and sign-in tokens.
- **When it runs:** on the first `npx supabase start` against a new local database, and on every `npx supabase db reset`. Skip it with `npx supabase db reset --no-seed`.

`db push` never runs the seed. Seeding a remote project is a deliberate step, for example a new, empty demo project. Handle it with care:

| Command | Effect on the remote project |
|---|---|
| `npx supabase db push --remote --include-seed` | Applies pending migrations, then runs the seed against existing data. |
| `npx supabase db reset --remote` | **Erases the remote database**, then reapplies every migration and the seed. |

Never run either command against production.

### 3. Modify `.env.local` to connect to local Supabase instance

`NEXT_PUBLIC_SUPABASE_URL`,  `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Go to [Studio](http://localhost:54323/project/default?showConnect=true) -> App Frameworks -> Next.js

`SUPABASE_SERVICE_ROLE_KEY`: In the output that appears after `npx supabase start`, copy the key under `Authentication Keys` -> `Secret`

### 4. Making DB changes

> For more details: [Local development with schema migrations | Supabase Docs](https://supabase.com/docs/guides/local-development/overview)

You can make changes to your local Supabase instance directly using the table editor, then run this to capture the changes in a new migration file

```bash
npx supabase db diff -f <migration_name>
```

### 5. Deploying migrations to production

We use the Supabase CLI migration workflow. Migrations are the SQL files in `supabase/migrations` and must be committed with the code change that depends on them.

#### One-time setup

Authenticate the CLI and link this repository to the production project:

```bash
npx supabase login
npx supabase link --project-ref <production-project-ref>
```

The project ref is the subdomain in the Supabase dashboard URL (`https://supabase.com/dashboard/project/<project-ref>`). Linking prompts for the database password. Do not commit credentials.

The CLI (v3) targets the local database by default. Every command below passes `--remote` to target the linked project instead.

#### Before deploying

Confirm the local migration history and see what is still pending on production:

```bash
npx supabase migration list --remote
```

`Local` shows committed migrations; `Remote` shows migrations already applied. Review the pending SQL, then do a dry run:

```bash
npx supabase db push --remote --dry-run
```

#### Deploy

```bash
npx supabase db push --remote
```

`db push` applies every migration whose timestamp is newer than the last applied remote migration. It runs in timestamp order and stops on the first failure.

If a migration was committed out of order (for example a hotfix with an earlier timestamp landed after production was already ahead), use `--include-all` only after reviewing exactly which migrations will run:

```bash
npx supabase db push --remote --include-all --dry-run
```

#### After deploying

```bash
npx supabase migration list --remote
```

The `Local` and `Remote` columns should match. Then smoke-test the affected flow against production and watch the app logs.

For destructive or data-backfill migrations:

1. Take a database backup (Supabase dashboard → Database → Backups) before pushing.
2. Apply the backfill first, verify it, then deploy the constraint/enforcement migration in a separate push.
3. Never edit a migration that has already been applied to production — add a new corrective migration instead.

> Production deploys use the `seanlim` Supabase account. Confirm access before linking.

### 6. Configuring Google sign-in provider for local Supabase instance

Go to [Google Auth Platform console](https://console.cloud.google.com/auth/overview). 

If you have not already created a project, click `Create project`. After creating project, click `Get started` and complete the configuration.

In the Auth Platform, go to `Clients` -> `Create client`.
- Under `Application type`, select `Web application`
- Change the name of the application
- Under `Authorized JavaScript origins`, include the following URIs:
  - `http://localhost:3000`
  - `http://127.0.0.1:3000`
- Under `Authorized redirect URIs`, include the following URIs:
  - `http://localhost:54321/auth/v1/callback`
  - `http://127.0.0.1:54321/auth/v1/callback`

Upon client creation, you will receive a client ID and client secret. Use them to configure `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` in `.env.local` respectively.

## Demo Accounts

Use the provided demo credentials for the following accounts:

- `admin@primap.demo`
- `alice@primap.demo`
- `bob@primap.demo`
- `emily@primap.demo`

Account roles:

- `admin@primap.demo` is the administrator account
- `emily@primap.demo` is the pending-user account for the approval flow

## Minimal User Flows

These steps assume the shared backend and demo credentials provided with the submission. Against a local Supabase instance, they need a local seed (see [Seed data](#seed-data)) that creates these accounts and their data.

### Volunteer flow

1. Open the login page (`/login`).
2. Sign in as `alice@primap.demo`.
3. Open the volunteer walk page (`/walk`) and view the available walk slots.
4. Open the reporting page (`/report`) and access the existing seeded report data for the demo account.
5. Edit a draft report, then save or submit it.
6. Open a submitted group report and review the seeded sightings.
7. Optionally create a new incident from the walk report page.

### Admin flow

1. Open the login page (`/login`) and sign in as `admin@primap.demo`.
2. Open the admin dashboard (`/admin`).
3. Open the admin users page (`/admin/users`) and verify that `emily@primap.demo` appears as `PENDING`.
4. Open the admin reports page (`/admin/reports`) to review the seeded submitted reports.
5. Open the admin incidents page (`/admin/incidents`) to review the seeded incident.
6. Open the survey rounds page (`/admin/rounds`) and walk management page and select round to inspect the seeded schedule data for the round.
7. Open the data management page (`/admin/data`) to access export and import features.

### Pending-user flow

1. Open the login page (`/login`) and sign in as `emily@primap.demo`.
2. Confirm that the application routes the user to the pending-access flow.
3. While signed in as `admin@primap.demo`, open the admin users page (`/admin/users`) and approve `emily@primap.demo`.
4. Sign in again as `emily@primap.demo` and verify that access is granted after approval.

## Key Routes

- `/login` for authentication
- `/walk` for volunteer walk sign-up
- `/report` for volunteer reporting
- `/admin` for admin features
- `/admin/users` for user approval and role management
- `/admin/rounds` for survey-round management and walk management
- `/admin/reports` for report review
- `/admin/incidents` for incident review
- `/admin/data` for data export and import

## Verification

After setup, use these quick checks to confirm that the project is working:

- Open `http://localhost:3000` and confirm that the login page loads.
- Sign in as `admin@primap.demo` and confirm that the admin dashboard (`/admin`) is accessible.
- Sign in as `alice@primap.demo` and confirm that walk slots are visible on the volunteer walk page (`/walk`).
- Open the reporting page (`/report`) as `alice@primap.demo` and confirm that seeded report data is available.
- Open the admin reports page (`/admin/reports`) and confirm that the seeded submitted reports are visible.
- Open the admin incidents page (`/admin/incidents`) and confirm that the seeded incident is visible.
- Open the admin users page (`/admin/users`) and confirm that `emily@primap.demo` appears as a pending user.

Optional additional checks:

- Edit and save or submit a volunteer draft report.
- Upload fresh media to verify media upload flows.
- Approve `emily@primap.demo` from `/admin/users` and verify access after approval.
- Run `npm run lint`, `npm test`, or `npm run test:coverage`.

## Notes

- This project is intended to run against a pre-seeded shared Supabase backend.
- The required Supabase environment values and demo credentials are provided separately in the handoff note.
- The shared backend already contains the required schema, seeded data, and deployed backend functionality used by the application.
- The shared backend already includes report, incident, and media data. Fresh uploads may also be performed during testing if media upload flows are being evaluated directly.
- Map features use OneMap tiles and require no access token.
- Email features require `RESEND_API_KEY` only if email delivery itself is being evaluated.
- `vercel.json` pins Vercel Functions to `bom1` (Mumbai, `ap-south-1`), matching the production Supabase database region. The default `iad1` added ~500 ms of round-trip time to every Supabase call. On a deployed dynamic route, the `x-vercel-id` response header should start with `bom1::`.

## License

The project's source code is licensed under the MIT License; see [LICENSE](LICENSE). Third-party assets and data remain subject to their own license terms.
