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

## Checks

```
npm run lint
npm run typecheck
npm run build
```
