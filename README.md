# Job tracker

Shared job search tracker for a small household. Next.js on Vercel, Supabase for auth and data.

## Setup

1. Create a Supabase project.
2. In the SQL editor, run `supabase/migrations/0001_init.sql`.
3. Invite the people who can sign in (lowercase emails):
   ```sql
   insert into allowed_emails (email) values ('a@example.com'), ('b@example.com');
   ```
4. Authentication > URL Configuration:
   - Site URL: your Vercel URL (or `http://localhost:3000` while developing)
   - Redirect URLs: `http://localhost:3000/auth/callback` and `https://<your-vercel-domain>/auth/callback`
5. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key.
6. Run it:
   ```
   npm install
   npm run dev
   ```

## Deploy

Import the repo in Vercel and set the same env vars there. Set `NEXT_PUBLIC_SITE_URL` to the production URL.

## Daily fetch

Run migrations `0002` and `0003` first, and set `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET` in `.env.local` and Vercel.

- Vercel Cron calls `/api/cron/fetch` at 13:00 UTC (`vercel.json`).
  - Newly added companies get a board by slug guessing (Ashby, Greenhouse, Lever, Workable). If none is found, they're marked for Claude to crawl.
  - API companies with followers are fetched, oldest first, until about 4 minutes pass. The rest go first the next day.
- Only postings that match at least one follower's title and location rules are stored, and they're added to those followers' lists as `new`.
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

## Checks

```
npm run lint
npm run typecheck
npm run build
```
