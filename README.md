# Job tracker

Shared job search tracker for a small household. Next.js on Vercel, Supabase for auth and data.

## Setup

1. Create a Supabase project.
2. In the SQL editor, run each file in `supabase/migrations` in order (`0001` to `0005`). `0005` grants table access to the API roles, which projects created without "automatically expose new tables" need.
3. Invite the people who can sign in (lowercase emails):
   ```sql
   insert into allowed_emails (email) values ('a@example.com'), ('b@example.com');
   ```
4. Authentication > Sign In / Providers > Email: keep it on, and turn **Confirm email** off. Sign-in is email and password only, with no emails sent.
5. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key.
6. Run it:
   ```
   npm install
   npm run dev
   ```

## Sign in

- Sign in with email and password on `/login`.
- First time: use "Create account" (`/register`) with an invited email and a new password (8+ characters, typed twice). You're signed in right after.
- Only emails in `allowed_emails` can create an account.
- Change your password on the Profile page.
- Forgot it, or the account was made when sign-in used emailed links: run `npm run set-password -- <email>` and type the new password at the prompt.

## Deploy

Import the repo in Vercel and set the same env vars there.

## Daily fetch

Run migrations `0002` and `0003` first, and set `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET` in `.env.local` and Vercel.

- Vercel Cron calls `/api/cron/fetch` at 13:00 UTC (`vercel.json`).
  - Newly added companies get a board by slug guessing (Ashby, Greenhouse, Lever, Workable). If none is found, they're marked for Claude to crawl.
  - API companies with followers are fetched, oldest first, until about 4 minutes pass. The rest go first the next day.
- Only postings that match at least one follower's title and location rules are stored, and they're added to those followers' lists as `new`.
- "Location is required" on the Profile page (on by default) skips jobs outside your cities that aren't remote. Turn it off to keep them; they're flagged as outside your area.
- Existing statuses are never changed. Jobs that drop off a board get `closed_at`, but only after a full listing was read.

Companies with no API board are crawled by a Claude session using the CLI:

```
npm run crawl -- pending
npm run crawl -- save <id> jobs.json [--partial]
npm run crawl -- set-board <id> <ats> <token>
npm run crawl -- set-board <id> workday <tenant> <wd> <site>
npm run crawl -- set-careers <id> <url>
npm run crawl -- fetch [id ...]
npm run crawl -- resolve
```

- `jobs.json` is an array of `{title, url, location?, remote?, description?, posted_at?, compensation?, external_id?}`. `external_id` defaults to the URL.
- Pass `--partial` when the crawl didn't see every listing, so nothing gets closed.

## Fit scoring

Run migration `0004` first. A Claude session scores each new job against each person's profile, fit notes and resume, using the CLI:

```
npm run score -- pending [--user <id>] [--limit <n>] [--rescore]
npm run score -- save scores.json
```

- `pending` prints one JSON line per person: their profile, a scoring rubric, and up to `--limit` (default 100) open, unscored jobs. Jobs marked `not-interested`, `rejected` or `archived` are skipped.
- `--rescore` also lists jobs scored before that person's profile last changed.
- The rubric follows the profile's "Location is required" setting: on, jobs elsewhere score 0-10; off, they lose points but aren't ruled out.
- If a resume PDF hasn't been parsed yet, it says so. Run `npm run resume-cache -- pending` first.
- `scores.json` is an array of `{user_id, job_id, fit_score, fit_reason}`. `fit_score` is a whole number 0 to 100, `fit_reason` a sentence or two (cut at 500 characters).
- `save` only updates the score fields on existing rows. It never adds jobs or changes a status.

## Tracker

The home page lists your jobs.

- Filter by status (open by default), company, minimum score, and whether to include closed postings. Sort by best fit or newest. Filters apply as soon as you change them.
- Change a job's status and notes in place. A status saves as soon as you pick it. Notes save when you click away (Ctrl/Cmd+Enter also saves, Esc reverts). Scores and reasons come from the fit scoring step and can't be edited here.
- Daily goals show jobs reviewed (moved out of `new`) and applied today, counted from local midnight in `TIME_ZONE` (defaults to UTC).
- People who leave "Let others in the household see my job statuses and goals" on in their profile show up in the goals summary for everyone.

## Import old jobs

One-off import from the old tracker. Export its jobs as one JSON file each into a folder, then:

```
npm run import-legacy -- <dir> --user <email|id> --dry-run
npm run import-legacy -- <dir> --user <email|id>
```

- Companies are matched by name, then by board. New ones get their Ashby, Greenhouse, Lever, Workable, SmartRecruiters or Workday board from the job URLs, or are left for the resolver.
- Jobs use the same ids as the daily fetch, so later fetches update them instead of adding copies.
- Jobs found in email get `legacy:<file>` ids and link to the email. The daily fetch never closes them.
- Status, score, notes and the applied, reviewed and status-changed dates are kept. Jobs already in the person's list are left alone, and any whose status differs are printed.
- Safe to run again.

## Checks

```
npm run lint
npm run typecheck
npm run build
```
