import type { SQLiteDatabase } from 'expo-sqlite';

import { supabase } from '@/services/supabase';
import {
  getEntriesForSync,
  getPendingDeletions,
  clearPendingDeletion,
  markEntrySynced,
  upsertEntryFromRemote,
  type RemoteEntryInput,
} from '@/services/db';
import { uploadImageToCloud, isRemoteImageUri } from '@/services/cloud/storage';
import type { ActivityEntry } from '@/types/activity';

export interface SyncSummary {
  /** Local entries pushed to the cloud. */
  pushed: number;
  /** Remote entries that were inserted or changed locally (unchanged rows don't count). */
  pulled: number;
  /** Cloud rows deleted for local deletions. */
  deleted: number;
  error: string | null;
  skippedReason?: string;
}

function isCloudReady(): boolean {
  return supabase !== null;
}

function toRemotePayload(
  entry: ActivityEntry,
  userId: string,
  imageUrl: string | null,
  photoUrls: string[]
) {
  return {
    // Once an entry has a cloud row, always address that row by its id. Matching
    // on local_id alone breaks for entries pulled onto another device (their
    // local id differs from the one stored in the cloud) and created duplicates.
    ...(entry.remoteId ? { id: entry.remoteId } : {}),
    user_id: userId,
    local_id: entry.id,
    category: entry.category,
    title: entry.title,
    subtitle: entry.subtitle ?? null,
    logged_date: entry.loggedDate,
    logged_time: entry.loggedTime ?? null,
    rating: entry.rating ?? null,
    note: entry.note ?? null,
    image_url: imageUrl,
    photos: photoUrls,
    is_cover: entry.isCover ?? false,
    external_id: entry.externalId ?? null,
    external_source: entry.externalSource ?? null,
    metadata: entry.metadata ?? {},
    updated_at: new Date().toISOString(),
  };
}

function fromRemoteRow(row: any): RemoteEntryInput {
  return {
    remoteId: row.id as string,
    userId: row.user_id as string,
    category: row.category as string,
    title: row.title as string,
    subtitle: row.subtitle ?? undefined,
    loggedDate: row.logged_date as string,
    loggedTime: row.logged_time ?? undefined,
    rating: row.rating ?? undefined,
    note: row.note ?? undefined,
    imageUri: row.image_url ?? undefined,
    photos: Array.isArray(row.photos) ? (row.photos as string[]) : undefined,
    isCover: row.is_cover ?? false,
    externalId: row.external_id ?? undefined,
    externalSource: row.external_source ?? undefined,
    metadata: row.metadata ?? undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

/** Cloud row id → the server `updated_at` of the version this sync just wrote. */
type PushedVersions = Map<string, string>;

/** Pushes local unsynced entries to Supabase. */
async function pushLocalEntries(
  db: SQLiteDatabase,
  userId: string,
  pushedVersions: PushedVersions
): Promise<number> {
  if (!supabase) return 0;

  const pending = await getEntriesForSync(db, userId);
  let pushed = 0;

  for (const entry of pending) {
    // Upload each local file once per entry (the cover often is the first photo).
    const uploads = new Map<string, string | null>();
    const toCloudUrl = async (uri: string): Promise<string | null> => {
      if (isRemoteImageUri(uri)) return uri;
      if (!uploads.has(uri)) uploads.set(uri, await uploadImageToCloud(uri, userId));
      return uploads.get(uri) ?? null;
    };

    let imageUrl: string | null = entry.imageUri ?? null;
    if (entry.imageUri) {
      imageUrl = (await toCloudUrl(entry.imageUri)) ?? entry.imageUri;
    }

    const photoUrls: string[] = [];
    for (const photo of entry.photos ?? []) {
      // Keep the local path as-is if the upload failed; it retries next sync.
      photoUrls.push((await toCloudUrl(photo)) ?? photo);
    }

    const payload = toRemotePayload(entry, userId, imageUrl, photoUrls);

    const { data, error } = await supabase
      .from('activity_entries')
      .upsert(payload, { onConflict: entry.remoteId ? 'id' : 'user_id,local_id' })
      .select('id, updated_at')
      .single();

    if (error) {
      // Abort the batch on the first failure; entries stay marked unsynced.
      throw new Error(`Push failed for "${entry.title}": ${error.message}`);
    }

    await markEntrySynced(db, entry.id, data.id, userId, data.updated_at, entry.updatedAt, {
      imageUri: imageUrl,
      photos: photoUrls,
    });
    pushedVersions.set(data.id, data.updated_at);
    pushed += 1;
  }

  return pushed;
}

/** Deletes cloud rows for locally-deleted entries (tombstones). */
async function pushDeletions(db: SQLiteDatabase): Promise<number> {
  if (!supabase) return 0;

  const tombstones = await getPendingDeletions(db);
  let deleted = 0;

  for (const tombstone of tombstones) {
    const { error } = await supabase
      .from('activity_entries')
      .delete()
      .eq('id', tombstone.remoteId);

    if (error) {
      throw new Error(`Delete failed: ${error.message}`);
    }

    await clearPendingDeletion(db, tombstone.remoteId);
    deleted += 1;
  }

  return deleted;
}

/** Pulls the user's remote entries and merges them into local SQLite. */
async function pullRemoteEntries(
  db: SQLiteDatabase,
  pushedVersions: PushedVersions
): Promise<number> {
  if (!supabase) return 0;

  const { data, error } = await supabase
    .from('activity_entries')
    .select('*')
    .order('updated_at', { ascending: true });

  if (error) {
    throw new Error(`Pull failed: ${error.message}`);
  }

  // Skip rows that are queued for local deletion (they're about to be removed).
  const tombstoned = new Set(
    (await getPendingDeletions(db)).map((d) => d.remoteId)
  );

  let changed = 0;
  for (const row of data ?? []) {
    if (tombstoned.has(row.id)) continue;
    // Our own write from this sync: local is the same or newer (edited while the
    // push was in flight). Applying it would overwrite that newer local edit.
    if (pushedVersions.get(row.id) === row.updated_at) continue;
    const result = await upsertEntryFromRemote(db, fromRemoteRow(row));
    if (result !== 'unchanged') changed += 1;
  }

  return changed;
}

async function runSyncOnce(db: SQLiteDatabase, userId: string): Promise<SyncSummary> {
  try {
    const pushedVersions: PushedVersions = new Map();
    const deleted = await pushDeletions(db);
    const pushed = await pushLocalEntries(db, userId, pushedVersions);
    const pulled = await pullRemoteEntries(db, pushedVersions);
    if (__DEV__ && (pushed || pulled || deleted)) {
      console.log(`[sync] pushed=${pushed} pulled=${pulled} deleted=${deleted}`);
    }
    return { pushed, pulled, deleted, error: null };
  } catch (err: any) {
    const message = err?.message ?? 'Sync failed';
    console.warn('[sync] failed:', message);
    return { pushed: 0, pulled: 0, deleted: 0, error: message };
  }
}

// Only one sync runs at a time. Calls made while one is running don't start a
// parallel run (which would upload the same photos twice); they schedule one
// more pass after the current one and share its result.
let inFlight: Promise<SyncSummary> | null = null;
let rerunRequested = false;

/**
 * Bidirectional sync: push local deletions and changes first (so local edits
 * win), then pull remote entries and merge. Safe to call often.
 */
export function syncNow(
  db: SQLiteDatabase,
  userId: string | undefined
): Promise<SyncSummary> {
  if (!isCloudReady()) {
    return Promise.resolve({
      pushed: 0,
      pulled: 0,
      deleted: 0,
      error: null,
      skippedReason: 'Cloud not configured',
    });
  }
  if (!userId) {
    return Promise.resolve({
      pushed: 0,
      pulled: 0,
      deleted: 0,
      error: null,
      skippedReason: 'Not signed in',
    });
  }

  if (inFlight) {
    rerunRequested = true;
    return inFlight;
  }

  inFlight = (async () => {
    const total: SyncSummary = { pushed: 0, pulled: 0, deleted: 0, error: null };
    try {
      do {
        rerunRequested = false;
        const pass = await runSyncOnce(db, userId);
        total.pushed += pass.pushed;
        total.pulled += pass.pulled;
        total.deleted += pass.deleted;
        if (pass.error) {
          // Don't retry in a loop against a failing server; the next trigger will.
          total.error = pass.error;
          break;
        }
      } while (rerunRequested);
      return total;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}
