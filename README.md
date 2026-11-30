# Scrapbook

An all-in-one personal media & memory diary for Android (and iOS where supported).
Log the movies, TV shows, music, restaurants, and places that make up your days and
see them come alive on a clean, visual calendar.

This is a **local-first** app: all entries and photos live on-device (SQLite +
app document storage). Signing in is optional — when configured, it also syncs your
scrapbook to the cloud across devices.

## Tech stack

- **React Native + Expo (SDK 58)** with **TypeScript**
- **expo-router** for file-based navigation with native tabs
- **expo-sqlite** for local persistence
- **expo-file-system** for permanent on-device photo storage
- **expo-image-picker** for camera / gallery
- **expo-haptics** for tactile feedback
- **Supabase** (Postgres + Auth + Storage) for optional cloud sync

## Features (Phase 1–4)

- Visual month calendar where each day shows the poster/photo of the day
  (plus a `+N` badge when multiple memories share a day)
- Category filters: movies, TV, music, food & dining, places & travel
- Quick log / edit flow with rating, notes, photo, date, and category-specific extras
  (director, season/episode, artist, cuisine, city, etc.)
- **Metadata auto-fill**: search iTunes (movies/music), TVMaze (TV), and
  OpenStreetMap (food & places) to pull in titles, posters, credits, and locations
  with one tap
- Day detail sheet with "set as day cover" when several entries share a date
- Timeline feed view toggle
- Search and insights on the Explore tab (search, category + rating filters,
  category breakdown, stats)
- **Optional cloud accounts** (email/password) with automatic two-way sync of
  entries and photos across devices; the app still works fully offline
- Light & dark mode

## Project structure

```
src/
  app/
    _layout.tsx        # SQLite provider, auth provider, theme, auth gate
    (auth)/
      _layout.tsx
      sign-in.tsx      # Email/password sign in
      sign-up.tsx      # Create account
    (tabs)/
      _layout.tsx      # Native bottom tabs
      index.tsx        # Calendar + timeline home screen
      explore.tsx      # Search, filters, insights, account
  components/
    CalendarGrid.tsx
    CategoryFilter.tsx
    EntryCard.tsx
    RatingStars.tsx
    AddEditModal.tsx
    DayDetailModal.tsx
    MetadataSearchSheet.tsx
    PhotoViewer.tsx
    auth/AuthForm.tsx
  config/
    env.ts             # Supabase env validation
  constants/
    categories.ts      # Category definitions, colors, extra fields
    theme.ts           # Colors, spacing, fonts
  contexts/
    auth-context.tsx   # Session state + sign out
    sync-context.tsx   # When cloud sync runs (start, foreground, after writes)
  services/
    db.ts              # Schema + CRUD + search + sync helpers
    storage.ts         # Copies picked images into app document storage
    auth.ts            # Sign up / in / out wrappers
    supabase.ts        # Shared Supabase client
    metadata/
      index.ts         # Unified search entrypoint (timeout + routing)
      itunes.ts        # Movies & music search
      tvmaze.ts        # TV shows search
      osm.ts           # Places & restaurants search (Nominatim)
    cloud/
      sync.ts          # Push/pull local <-> Postgres (one run at a time)
      storage.ts       # Photo upload/delete to Supabase Storage
    __tests__/         # Sync tests (in-memory SQLite + fake Supabase)
  types/
    activity.ts        # Shared entry model
    metadata.ts        # Auto-fill result contract
  utils/
    date.ts            # Local-date helpers (YYYY-MM-DD formatting/validation)
supabase/
  migrations/0001_init.sql   # Tables, RLS, trigger, storage bucket
  README.md                  # Step-by-step Supabase setup
```

## Enable cloud sync (optional)

Cloud sync is off until you connect a Supabase project; without it the app runs
fully local.

1. Create a Supabase project and run the files in `supabase/migrations/` in order
   (`0001`, `0002`, `0003`) in the SQL editor. Full walkthrough:
   [`supabase/README.md`](./supabase/README.md).
2. Copy `.env.example` to `.env.local` and fill in your **Project URL** and
   **anon public** key.
3. Restart Metro (`Ctrl+C`, then `npm start`). The app will now show the sign-in
   screen and sync entries + photos after you log in.

## Run it on a physical Android phone

1. Install **Expo Go** from the Play Store.
2. Make sure your phone and PC are on the same Wi-Fi network.
3. Start the dev server:

   ```bash
   npm start
   ```

4. Scan the QR code with Expo Go (Android), or press `a` to open on a USB-connected
   device / emulator.

> If the QR code can't connect over LAN, run `npx expo start --tunnel`.

## Useful commands

```bash
npm start          # Start Metro / Expo dev server
npm run android    # Start and open on Android
npm run typecheck  # Type-check the project
npm test           # Run the sync test suite
npm run lint       # Lint (first run configures ESLint)
```

## Roadmap

The full, current roadmap lives in [`PROJECT_OVERVIEW.md` §8](./PROJECT_OVERVIEW.md#8-roadmap-revised-dec-1-2026).
In short:

- **Done:** local-first diary (Phases 1–3), metadata auto-fill (Phase 4), Supabase
  auth + sync + photo storage (Stage B), sync reliability fixes + tests (Stage B.1).
- **Phase 5, trust:** sync v2 (shared UUIDs, server soft deletes, incremental pull,
  private photos), backup & export, sign-in that is truly optional.
- **Phase 6, give memories back:** On This Day, monthly / yearly recap cards, map
  view, TMDB metadata, an installable APK.
- **Phase 7:** watchlist / want-to-go list, logging from the share sheet.
