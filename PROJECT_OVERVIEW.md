# Scrapbook — Project Handoff & Architecture Overview

> **Target Audience:** AI Coding Assistants / Developers picking up this codebase.
> **Last Updated:** Tue Dec 1 2026
> **Repository:** `https://github.com/kaKazi107/Scrapbook` (branch `main`)

---

## 0. Current Status & Next Session (read this first)

**Where things stand (end of Dec 1 2026):**

| Item | State |
|---|---|
| Keep-alive (`chore/supabase-keepalive`) | ✅ **Merged** into `main` (kaKazi107/Scrapbook#1). |
| Supabase project | ✅ **Restored.** Migration `0003` has been run and the repo secrets are set. A manual `rpc/keepalive` call returned a fresh timestamp. |
| PR1: sync reliability (`fix/sync-reliability`) | 🟡 **Pushed but not merged; no PR opened yet.** Contains the sync fixes, `SyncProvider`, Jest suite + CI, and this doc. The typecheck, all 8 tests, and the Android bundle pass locally. **Not yet tested on a phone.** |
| PR2: sync v2 (migration `0004`) | ⏳ **Not started.** Planned for the next session (see §8, Phase 5, 5a-2). |

**Start of next session, in order:**
1. Open the PR for `fix/sync-reliability` → `main` (https://github.com/kaKazi107/Scrapbook/pull/new/fix/sync-reliability). Wait for CI to go green.
2. Test it on a phone (Expo Go, `npm start`):
   - Edit an existing entry, then check that Supabase still has **one** row for it.
   - Change a day cover, close and reopen the app, and check that the cover sticks.
   - Explore search should feel instant (no network per keystroke).
   - Food/Place auto-fill only searches when you press the keyboard's search key.
   - With the network off, Explore should show "Cloud Sync Failing" and saving should still work locally.
3. Merge PR1, then `git checkout main; git pull`.
4. Branch `feat/sync-v2` from the updated `main` and start PR2 (§8, Phase 5, 5a-2).
   - Begin by turning the `it.todo` in `src/services/__tests__/sync.test.ts` (delete propagation) into a failing test.

**Ground rules that keep this solid:**
- Every change to sync (`src/services/db.ts` sync helpers, `src/services/cloud/sync.ts`) gets a scenario in `sync.test.ts`. Confirm that scenario fails on the old code before you fix it.
- `npm run typecheck` and `npm test` must pass before you push; CI enforces both on PRs.
- Supabase migrations are run by hand in the SQL Editor, in numeric order. Record each one in `supabase/README.md`.

---

## 1. Executive Summary & Core Identity

**Scrapbook** is an all-in-one personal media and memory-logging mobile app designed primarily for **Android** (with Expo/iOS compatibility). It operates as a visual calendar diary for logging five distinct activity categories:
- 🎬 **Movies** (poster, director, release year, runtime)
- 📺 **TV Shows** (poster, season/episode, network)
- 🎵 **Music** (album art, artist, album name, track)
- 🍽️ **Restaurants / Food** (cuisine, location/city, price level)
- 📍 **Places / Travel** (city, country, spot type)

### Core Architectural Philosophy
- **Local-First with Cloud Sync (Path A):** The app functions 100% offline without an account using an on-device SQLite database (`expo-sqlite`) and permanent local file storage (`expo-file-system`).
- **Optional Cloud Accounts (Stage B):** When Supabase credentials (`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`) are present in `.env.local`, the app enables email/password authentication, two-way SQLite ↔ Postgres sync, and uploads local camera/gallery photos to Supabase Storage.
- **Graceful Fallback:** Without env variables, the app bypasses authentication entirely and operates in local-only mode without crashing.
- **Keyless Metadata Search (Phase 4):** External API search for metadata auto-fill uses free, public endpoints (iTunes API for movies/music, TVMaze for TV, OpenStreetMap/Nominatim for places/food) with keyless HTTPS poster URLs cached on-disk via `expo-image`.

---

## 2. Tech Stack & Environment

| Layer | Technology | Usage |
|---|---|---|
| **Framework** | React Native + Expo (SDK 58) | Android-first cross-platform framework |
| **Language** | TypeScript | Strict typing across components, services, and models |
| **Navigation** | `expo-router` (SDK 58) | File-based routing with native bottom tabs (`(tabs)` group) and auth modal stack (`(auth)` group) |
| **Local DB** | `expo-sqlite` (v15+) | On-device persistent cache, full CRUD, search queries, tombstones |
| **Local Storage** | `expo-file-system` | Permanent document storage for camera/gallery photos (`entry-images/`) |
| **Image Component**| `expo-image` | Disk-cached remote posters and local photo previews |
| **Media Picker** | `expo-image-picker` | Camera capture and gallery photo selection (multiple supported) |
| **Tactile** | `expo-haptics` | Feedback on save, delete, and calendar selection |
| **Cloud Auth & DB**| Supabase JS Client (`@supabase/supabase-js`) | Postgres DB, Row-Level Security (RLS), GoTrue Auth |
| **Cloud Storage** | Supabase Storage (`entry-images` bucket) | Public read, owner-scoped write photo storage |
| **State Storage** | `@react-native-async-storage/async-storage` | Session persistence for Supabase Auth |
| **URL Polyfill** | `react-native-url-polyfill` | Required for Supabase Client in React Native |
| **Tests** | Jest (`jest-expo`) + `sql.js` | Sync engine tests against in-memory SQLite and a fake Supabase server |
| **CI** | GitHub Actions | `ci.yml` (typecheck + tests on every PR), `supabase-keepalive.yml` (heartbeat every other day) |

---

## 3. Project Directory Structure

```
E:\project\opencode-project-folder\
├── .env.example               # Template for cloud environment variables
├── .env.local                 # Local environment overrides (git-ignored)
├── app.json                   # Expo configuration (scheme: scrapbook, package: com.scrapbook.app)
├── tsconfig.json              # TypeScript configuration with @/* path aliases
├── PROJECT_OVERVIEW.md        # This AI Handoff Document
├── README.md                  # Human-facing user and setup guide
│
├── .github/workflows/
│   ├── ci.yml                 # Typecheck + Jest on every PR and push to main
│   └── supabase-keepalive.yml # Calls rpc/keepalive every other day so the free project never pauses
│
├── supabase/
│   ├── README.md              # Walkthrough for setting up Supabase backend (incl. restore + keep-alive)
│   └── migrations/
│       ├── 0001_init.sql      # Core tables (profiles, catalog_items, activity_entries), RLS, trigger, bucket
│       ├── 0002_photos.sql    # Migration adding `photos jsonb` array column to activity_entries
│       └── 0003_keepalive.sql # Single-row heartbeat table + keepalive() function for the keep-alive job
│
└── src/
    ├── app/
    │   ├── _layout.tsx        # SQLiteProvider, AuthProvider, ThemeProvider, auth gate
    │   ├── (auth)/
    │   │   ├── _layout.tsx    # Stack screen options for auth screens
    │   │   ├── sign-in.tsx    # Email/Password sign in screen
    │   │   └── sign-up.tsx    # Create account screen
    │   └── (tabs)/
    │       ├── _layout.tsx    # Native bottom tabs layout (AppTabs)
    │       ├── index.tsx      # Home screen: Calendar grid + Timeline view toggle
    │       └── explore.tsx    # Explore screen: Search, category/rating filters, insights, account status
    │
    ├── components/
    │   ├── AddEditModal.tsx          # Full entry form: category, metadata auto-fill, poster/cover, photos
    │   ├── DayDetailModal.tsx        # Day sheet showing entries logged for a date, day cover selector, photo thumbnails
    │   ├── CalendarGrid.tsx          # Monthly grid showing day cover posters, entry count badges
    │   ├── CategoryFilter.tsx        # Category selector pills
    │   ├── EntryCard.tsx             # Card item for timeline and explore results; photo count badge
    │   ├── MetadataSearchSheet.tsx   # Search bottom sheet for iTunes/TVMaze/OSM
    │   ├── PhotoViewer.tsx           # Full-screen swipeable modal gallery for personal photos
    │   ├── RatingStars.tsx           # Interactive & read-only star rating component (0.5 to 5.0)
    │   ├── animated-icon.tsx         # Animated splash screen overlay
    │   ├── app-tabs.tsx              # NativeTabs configuration for Expo Router
    │   └── auth/
    │       └── AuthForm.tsx          # Shared Sign In / Sign Up form component
    │
    ├── config/
    │   └── env.ts                    # EXPO_PUBLIC_SUPABASE_* environment variable resolution
    │
    ├── constants/
    │   ├── categories.ts             # Category definitions, icons, colors, metadata field specs
    │   └── theme.ts                  # Light/Dark theme palettes and BottomTabInset
    │
    ├── contexts/
    │   ├── auth-context.tsx          # React Context providing session, user, loading, cloudEnabled, signOut
    │   └── sync-context.tsx          # SyncProvider: decides when sync runs; exposes dataVersion, requestSync, lastError
    │
    ├── services/
    │   ├── auth.ts                   # signUpWithEmail, signInWithEmail, signOut, error formatting
    │   ├── db.ts                     # SQLite init, migrations, CRUD, search, tombstones, remote upsert
    │   ├── storage.ts                # Copying temporary image picker URIs to permanent app storage
    │   ├── supabase.ts               # Supabase JS client instantiation (null if unconfigured)
    │   │
    │   ├── cloud/
    │   │   ├── storage.ts            # Upload/delete photos in Supabase `entry-images` bucket
    │   │   └── sync.ts               # Single-flight push/pull sync engine + tombstone deletion push
    │   │
    │   ├── __tests__/
    │   │   ├── sync.test.ts          # Multi-device sync scenarios (run: npm test)
    │   │   └── helpers/              # test-db.ts (sql.js SQLite), fake-supabase.ts (RLS + unique keys)
    │   │
    │   └── metadata/
    │       ├── index.ts              # Unified metadata search interface (timeout + routing)
    │       ├── itunes.ts             # iTunes API service (Movies & Music)
    │       ├── tvmaze.ts             # TVMaze API service (TV Shows)
    │       └── osm.ts                # OpenStreetMap / Nominatim API service (Places & Food)
    │
    ├── types/
    │   ├── activity.ts               # ActivityEntry, NewActivityEntry, CategoryId, CategoryDef
    │   └── metadata.ts               # MetadataSearchResult, MetadataSearchQuery, ExternalSource
    │
    └── utils/
        └── date.ts                   # YYYY-MM-DD formatting, validation, month bounds helpers
```

---

## 4. Detailed Feature History & Accomplishments

### Phase 1–3: Core Local Experience
- **Calendar Visual Grid:** Interactive month calendar showing the "Day Cover" poster/photo for logged dates, with `+N` badges when multiple memories share a single date.
- **Category System:** Movies, TV, Music, Restaurant, Place — each with distinct colors, Ionicons, and specific metadata fields (e.g. Director, Season/Episode, Artist, Cuisine, City).
- **Day Detail Sheet:** Bottom sheet listing all memories for a selected calendar date, allowing users to toggle which memory serves as the "Day Cover".
- **Timeline View:** Toggle on the Home screen to view entries as a chronological feed.
- **Explore & Insights:** Search by title, note, or metadata; filter by category and minimum rating; view total memory counts and category breakdown bars.
- **Local Persistence:** SQLite database (`activity_scrapbook.db`) storing all entries; camera photos copied to `entry-images/` directory in permanent document storage.

### Phase 4: Keyless Metadata Auto-Fill
- **UI Sheet:** Clean search sheet invoked via an "Auto-fill from iTunes/TVMaze/OpenStreetMap" button.
- **iTunes API (Movies & Music):** Solved iTunes `media=movie` returning 0 results by searching unfiltered and applying client-side filtering for `kind === 'feature-movie'`.
- **TVMaze API (TV Shows):** Fetches show name, network, premiered year, poster art.
- **OpenStreetMap / Nominatim (Places & Food):** Searches geocoded amenities, places, and restaurants to auto-populate city, country, and cuisine type.
- **Remote Poster Caching:** External poster HTTPS URLs stored directly in `imageUri`; rendered via `expo-image` with disk caching to prevent local storage bloat.

### Stage B: Cloud Multi-User System
- **Supabase Authentication:** Email/password authentication via `(auth)/sign-in` and `(auth)/sign-up` routes. Email confirmation turned OFF in Supabase dashboard settings.
- **Auth Gate:** Root layout (`src/app/_layout.tsx`) guards routes — unauthenticated users with active cloud credentials are directed to sign-in; local-only users bypass auth.
- **SQLite Schema Evolution:** Added `remote_id` (TEXT), `user_id` (TEXT), `synced_at` (TEXT), `photos` (TEXT JSON array), and a `sync_deletions` tombstone table for local deletion tracking.
- **Bidirectional Sync (`src/services/cloud/sync.ts`):**
  - **Push:** Local unsynced entries (`synced_at IS NULL OR updated_at > synced_at`) are pushed via `upsert`: on the cloud `id` once the entry has one, otherwise on `(user_id, local_id)` (see Stage B.1).
  - **Photo Upload:** Local camera photos are automatically uploaded to the `entry-images` Supabase storage bucket (`/{user_id}/{timestamp}_{rand}.jpg`) and replaced with public HTTPS URLs in cloud payloads.
  - **Pull:** Remote entries fetched and merged into local SQLite via `upsertEntryFromRemote`.
  - **Tombstones:** Local deletions write to `sync_deletions`; the sync engine pushes cloud `DELETE` calls before syncing edits, preventing deleted rows from resurrecting during pull.
  - **Clock Skew Protection:** `markEntrySynced` updates local `updated_at` to match the server `synced_at` timestamp, preventing perpetual "dirty" loops.
- **Multi-Photo Support & Cover Separation:**
  - `imageUri` holds the primary Cover/Poster (from metadata auto-fill or first photo fallback).
  - `photos` array holds additional personal photos.
  - `AddEditModal` features separate Cover (Replace/Camera) and Photos (Add photos/Shoot) controls.
  - `DayDetailModal` and `EntryCard` display thumbnail strips and photo count badges.
  - `PhotoViewer` component provides a full-screen, swipeable modal gallery.

### Stage B.1: Sync Reliability + Keep-Alive (Dec 2026, branches `fix/sync-reliability` and `chore/supabase-keepalive`)
A code review (Dec 1 2026) found that the sync layer could duplicate, revert, or resurrect memories. PR1 fixes the ones that need no server change:
- **Duplicate-on-edit (critical):** entries pulled onto another device (or after a reinstall) got the local id `entry_<remoteId>`. Pushing an edit matched on `(user_id, local_id)`, found nothing, and inserted a duplicate cloud row. The next pull then hit a primary-key collision and sync failed on every run after that. Now pushes address the row by cloud `id` once known. Pulls pick a free local id if a device already holds that id from the old bug.
- **Day cover reverted:** `setDayCover` and the cover reset in insert/update didn't bump `updated_at`, so the change was never pushed and the next pull restored the old cover. Every cover flip now bumps `updated_at` on the rows that actually change.
- **Sync storms:** `useFocusEffect` re-runs whenever its callback identity changes. Explore synced on every search keystroke; Home reloaded (spinner flash) and synced on every day tap. Sync is now owned by `SyncProvider` (`src/contexts/sync-context.tsx`). It runs on sign-in/app start, on return to foreground, and ~1.5 s after writes. `syncNow` is single-flight: overlapping calls share a run and queue one more pass. Screens only read SQLite: they reload on focus and when `dataVersion` changes. The Home day sheet is derived from the loaded entries.
- **Edits made during a push:** `markEntrySynced` only marks a row clean if `updated_at` still matches what was pushed. The pull skips rows whose server version this same sync just wrote, so an in-flight edit is neither lost nor marked synced.
- **Pull reports real changes only:** rows not newer than the local `synced_at` are skipped, so screens no longer reload after every sync.
- **Shared device:** entries owned by another account are never pushed into the signed-in user's cloud.
- **Photos:** each local file uploads once per entry (the cover often equals photo #1). The uploaded URLs are written back locally after push (same end state as before, without relying on the pull). Removing a cover no longer deletes the file when it is still one of the entry's photos.
- **Nominatim policy:** Food & Places search runs on submit, not as-you-type (OSM forbids client-side autocomplete).
- **Visible failures:** Explore's cloud card shows "Cloud Sync Failing" when the last sync errored (e.g. Supabase paused).
- **Tests + CI:** `src/services/__tests__/sync.test.ts` covers these scenarios with an in-memory SQLite and a fake Supabase that enforces the real unique keys and RLS. 7 of the 8 tests fail on the pre-fix code. `ci.yml` runs typecheck + tests on every PR.
- **Keep-alive (separate branch):** free Supabase projects pause after ~1 week without database activity, and the hostname then stops resolving (this happened late Nov 2026). `0003_keepalive.sql` + `supabase-keepalive.yml` write a heartbeat row every other day. Setup steps are in `supabase/README.md` §5.

---

## 5. Data Model & Database Schemas

### Local SQLite Schema (`activity_entries`)

```sql
CREATE TABLE IF NOT EXISTS activity_entries (
  id TEXT PRIMARY KEY NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  logged_date TEXT NOT NULL,
  logged_time TEXT,
  rating REAL,
  note TEXT,
  image_uri TEXT,              -- Cover/Poster image URL or local path
  photos TEXT,                 -- JSON array of personal photo URIs ["path1", "path2"]
  is_cover INTEGER DEFAULT 0,
  external_id TEXT,
  external_source TEXT,
  metadata TEXT,               -- JSON string of category metadata
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  remote_id TEXT,              -- Supabase UUID (populated after sync)
  user_id TEXT,                -- Supabase user UUID
  synced_at TEXT               -- Timestamp of last successful sync
);

CREATE TABLE IF NOT EXISTS sync_deletions (
  remote_id TEXT PRIMARY KEY NOT NULL,
  deleted_at TEXT NOT NULL
);
```

### Remote Postgres Schema (`supabase/migrations/`)

**`0001_init.sql` & `0002_photos.sql`:**

```sql
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  external_source text not null,
  external_id text not null,
  category text not null,
  title text not null,
  subtitle text,
  image_url text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (external_source, external_id)
);

create table if not exists public.activity_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  local_id text not null,
  category text not null,
  title text not null,
  subtitle text,
  logged_date date not null,
  logged_time text,
  rating real,
  note text,
  image_url text,
  photos jsonb not null default '[]'::jsonb,
  is_cover boolean not null default false,
  external_id text,
  external_source text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, local_id)
);

-- RLS: Owner-scoped activity_entries policies for select, insert, update, delete
-- Storage Bucket: `entry-images` (public read, owner-folder scoped insert/update/delete)
```

**`0003_keepalive.sql`:** `public.heartbeat` (single row, RLS on, no policies) plus `public.keepalive()` (security definer, executable by `anon`), which updates `pinged_at`. It is only called by the keep-alive workflow.

---

## 6. How to Run & Test the Project

### Environment Setup
1. Copy `.env.example` to `.env.local`:
   ```ini
   EXPO_PUBLIC_SUPABASE_URL=https://fmxotvuevqyenohumfyz.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_w6NMJGLC0n2qVJHeHBWoig_Qbqx6BWg
   ```
2. Git identity is configured as:
   - Name: `kazi107`
   - Email: `kaziwalid107@gmail.com`

### Development Commands
```powershell
# Install dependencies
npm install

# Typecheck codebase
npm run typecheck

# Run the sync test suite (Jest + in-memory SQLite + fake Supabase)
npm test

# Run Expo Doctor health check
npx expo-doctor

# Start Metro Bundler
npm start

# Bundle test (Android)
npx expo export --platform android
```

### Connected Physical Device Testing
- **Expo Go URL:** `exp://192.168.0.247:8081` (verify PC and phone are on the same Wi-Fi subnet).
- **Clearing Cache Note:** Avoid creating temporary directories inside `.expo/export-check` while Metro is running, as Metro's `FallbackWatcher` on Windows may crash on malformed path resolution. Clean up using `Remove-Item -Recurse -Force .expo/export-check`.

### Supabase Paused?
Free-plan projects pause after ~1 week of low database activity. Symptoms: the project hostname no longer resolves, sign-in fails, and Explore shows "Cloud Sync Failing". Entries stay safe on the device. Fix: Supabase dashboard → project → **Restore project**. The keep-alive workflow prevents a repeat once its secrets are set (`supabase/README.md` §5).

---

## 7. Key Engineering Conventions & Decisions

1. **Date Standard:** All logged dates strictly use `YYYY-MM-DD` strings formatted via `toLocalDateString()` from `src/utils/date.ts` to prevent UTC offset shifting issues across timezones.
2. **Path Aliasing:** Use `@/` prefix pointing to `src/` (configured in `tsconfig.json`).
3. **Photo Storage Lifecycle:**
   - Temporary URIs from `ImagePicker` are passed to `saveImageToLocalStorage()` before SQLite insertion to persist them inside `entry-images/` in the document directory.
   - On sync, local URIs are uploaded to Supabase Storage and replaced with remote HTTPS URLs.
   - When deleting an entry, local image files are cleaned up via `deleteImageFromLocalStorage()`.
4. **Metadata Auto-Fill:** Designed behind a clean `MetadataSearchSheet` button trigger rather than inline dropdowns. Unified search response contract (`MetadataSearchResult`) maps provider-specific data into the shared model.
5. **No Shell Chaining:** On Windows PowerShell, avoid `&&` operators in shell commands; run commands separately or separate with semicolons.
6. **Sync Triggers Live in `SyncProvider`:** Screens never call `syncNow` directly. After a local write they call `requestSync()` (debounced). To pick up synced changes they include `dataVersion` in an effect's dependencies. Callbacks passed to `useFocusEffect` must stay stable: anything that changes per keystroke or per tap in their deps re-runs the effect.
7. **Every Synced Field Change Bumps `updated_at`:** Any write that should reach other devices (including `is_cover` flips on *other* rows) must bump `updated_at`. Otherwise it never gets pushed and the next pull reverts it.
8. **Sync Changes Need a Test:** Add a scenario to `src/services/__tests__/sync.test.ts` for any change to `db.ts` sync helpers or `cloud/sync.ts`. Run it against the old code to confirm it fails there.
9. **TypeScript 6 Types:** `@types/*` packages are not loaded automatically. Test files opt in with `/// <reference types="jest" />` (and `node` for helpers) so app code doesn't see Node globals.

---

## 8. Roadmap (revised Dec 1 2026)

**Guiding principle:** a memory diary's core promise is *"I will never lose this."* Trust comes before features. Once memories are safe, build the features that **give memories back** to the user.

### Known Issues (still open after PR1)
- **Deletes don't reach other devices.** Tombstones only push deletes from the phone to the cloud. A pull never removes local rows whose cloud row is gone. → PR2.
- **Every sync downloads every cloud row.** No incremental cursor. → PR2.
- **Device clocks decide last-write-wins.** `updated_at` is set by the client at push time. → PR2 (server trigger).
- **Photos:**
  - After sync, local photo paths are replaced by cloud URLs. Local files are left on disk unused and the photo needs the network (or the image cache) to show.
  - Deleting an entry never deletes its cloud objects (`deleteImageFromCloud` is unused).
  - Uploads that fail leave a device-local path in the cloud row.
  - The bucket is public. → PR2.
- **Sign-in is mandatory when Supabase is configured** (auth gate in `src/app/_layout.tsx`). If the backend is paused or unreachable and the user is signed out, they cannot reach their own local diary. → Phase 5c.
- **Signing out leaves the previous account's entries on the device** (they are no longer pushed into the new account, but they are still visible). → Phase 5c.
- **Every new entry takes the day cover** (`AddEditModal` defaults `isCover` to true, not only for the first entry of the day).
- **Clean-up:**
  - Save/delete handlers are duplicated in `index.tsx` and `explore.tsx`.
  - Colors are hard-coded instead of coming from `constants/theme.ts`.
  - Starter-template leftovers remain (`web-badge`, `hint-row`, `collapsible`, react/expo logos, `tutorial-web.png`).
  - Every screen loads all entries (`getEntriesForMonth` is unused).

### Phase 5: Trust (sync v2 + backup)
- [x] **5a-1 / PR1, no server change** (`fix/sync-reliability`; pushed, awaiting phone test + merge): duplicate-on-edit, cover revert, sync storms + single-flight, in-flight edits, account isolation, OSM submit-only search, Jest harness + CI. Details in §4 Stage B.1.
- [x] **Keep-alive** (`chore/supabase-keepalive`): heartbeat migration `0003` + scheduled workflow. Merged (#1). The project has been restored, `0003` run, repo secrets set, and the heartbeat verified on Dec 1 2026.
- [ ] **5a-2 / PR2, migration `0004`:**
  - One UUID per entry, generated on the device (`expo-crypto`), used as both the local id and the cloud `id`. This retires the `local_id` mapping. Existing rows keep their ids; the cloud id comes from `remote_id`.
  - Server soft deletes (`deleted_at`) and a trigger that sets `updated_at = now()`. Pull only rows changed since a stored cursor (`updated_at > last_pulled_at`). This propagates deletes and removes the full-table pull.
  - Photo lifecycle: the local file stays the source of truth on the device it was taken on, with the cloud path stored alongside it. Never write device-local paths to the cloud. Delete cloud objects with the entry. Private bucket + signed URLs.
  - Tests: turn the `it.todo` (delete propagation) into a real test; add tests for the cursor and offline retry.
- [ ] **5b Backup & export:** zip of JSON + photos via the share sheet / Files, and import with merge. This is the only safety net for local-only users (phone lost = diary lost today).
- [ ] **5c Truly optional account:**
  - "Continue without account" on sign-in, and "Back up to cloud" from Explore later.
  - On first sign-in, ask before merging this device's entries into the account.
  - On sign-out, offer to keep or remove local data.
  - Local mode keeps working when the backend is down.

### Phase 6: Give Memories Back (delight)
- [ ] **On This Day:** Home card resurfacing entries from the same date in past years. Cheap to build, high emotional value.
- [ ] **Monthly / Year-in-Review recap cards:** shareable images (e.g. "Nov 2026: 12 movies, avg 4.2★, 5 new places").
- [ ] **Map view:** places and restaurants filled from OpenStreetMap already store `lat` / `lon` in `metadata`.
- [ ] **Better movie/TV metadata:** TMDB through a Supabase Edge Function proxy with a server-side key. It must work without sign-in, or local-only users lose auto-fill.
- [ ] **Installable build:** EAS preview APK, so testing no longer depends on Expo Go.

### Phase 7: Expand
- [ ] **Watchlist / Want-to-go list:** planning mode, separate from the diary.
- [ ] **Share-sheet logging:** share a Spotify / IMDb / Google Maps link into Scrapbook to pre-fill an entry. Lower logging friction drives retention.
- [ ] Home-screen widget; more categories (books, games) if wanted.

### Hygiene (alongside the phases)
- [ ] ESLint config (`npx expo lint` once) + add it to CI.
- [ ] Extract a shared `useEntries` data hook and replace hard-coded colors with theme tokens.
- [ ] Remove starter-template leftovers.
