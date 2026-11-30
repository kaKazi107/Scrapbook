# Stage B — Supabase setup

This folder holds the cloud schema for Stage B (auth + sync + photo storage).

## 1. Create a Supabase project

1. Go to <https://supabase.com> and sign in.
2. **New project** → pick a name (e.g. `scrapbook`), a strong database password, and a region close to you.
3. Wait for provisioning to finish (~1–2 min).

## 2. Run the schema

1. In the Supabase dashboard open **SQL Editor**.
2. Paste the entire contents of [`migrations/0001_init.sql`](./migrations/0001_init.sql) and click **Run**.
3. Then paste [`migrations/0002_photos.sql`](./migrations/0002_photos.sql) and click **Run** (adds the
   `photos` column for personal photos).
4. Then paste [`migrations/0003_keepalive.sql`](./migrations/0003_keepalive.sql) and click **Run**
   (adds the heartbeat used by the keep-alive job, see section 5).
5. Together these create `profiles`, `catalog_items`, `activity_entries`, row-level-security
   policies, the signup trigger, and the public `entry-images` storage bucket.

## 3. Enable email auth

**Authentication → Providers → Email** is enabled by default.

- For quick local testing you can turn **Confirm email** off
  (Authentication → Providers → Email → toggle "Confirm email").
- If you leave it on, new users must click the link in their inbox before signing in.

## 4. Wire the app

1. **Project Settings → API** → copy:
   - **Project URL** → `EXPO_PUBLIC_SUPABASE_URL`
   - **anon public** key → `EXPO_PUBLIC_SUPABASE_ANON_KEY`
2. Create `.env.local` in the project root (see `.env.example`) and paste them in.
3. Restart the dev server (`Ctrl+C`, then `npm start`) so Expo picks up the new env vars.

> `.env.local` is git-ignored. Never commit real keys.

## 5. Keep the project awake (free plan)

Supabase pauses free-plan projects after about a week of low database activity.
When that happens, the project's hostname stops resolving and sign-in and sync fail.
Entries stay safe on the phone because the app is local-first.

**If it is already paused:** open the project in the
[Supabase dashboard](https://supabase.com/dashboard/projects) and click **Restore project**.
It takes a few minutes. Data and settings come back as they were.

**To stop it from happening again**, the repo has a scheduled GitHub Actions job,
[`.github/workflows/supabase-keepalive.yml`](../.github/workflows/supabase-keepalive.yml),
which writes a heartbeat row every other day:

1. Run `migrations/0003_keepalive.sql` (step 2.4 above).
2. GitHub repo → **Settings → Secrets and variables → Actions** → add two repository secrets:
   - `SUPABASE_URL`: same value as `EXPO_PUBLIC_SUPABASE_URL`
   - `SUPABASE_ANON_KEY`: same value as `EXPO_PUBLIC_SUPABASE_ANON_KEY`
3. **Actions → Supabase keep-alive → Run workflow** once to check that it succeeds.

Caveats:
- Scheduled workflows only run from the default branch (`main`).
- In a **public** repo, GitHub disables scheduled workflows after 60 days without
  repository activity. It emails you first, and one click re-enables it.
- Upgrading to a paid Supabase plan removes inactivity pausing entirely.

## Data model

| Table | Purpose |
| --- | --- |
| `profiles` | One row per auth user (auto-created on signup) |
| `catalog_items` | Shared, deduplicated metadata (future edge-function proxy) |
| `activity_entries` | Per-user memories; `local_id` maps back to the phone row |
| `heartbeat` | Single row touched by the keep-alive job (no client access) |
| `storage.entry-images` | Public-read photo bucket; writes scoped to the owner's folder |

## How sync works (current)

- **Push**: local rows with `synced_at IS NULL OR updated_at > synced_at` are upserted
  on `(user_id, local_id)`. Local photos are uploaded to storage once and referenced
  by public URL.
- **Pull**: the user's remote rows are merged locally; newer local edits win
  (last-write-wins).
- **Trigger**: on tab focus and after create / edit / delete.

This is a pragmatic first pass. Dedicated conflict resolution and an edge-function
search proxy come later.
