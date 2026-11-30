/// <reference types="jest" />
// TypeScript 6 no longer loads @types packages automatically; test files opt in
// here so app code doesn't see Jest or Node globals.
import type { SQLiteDatabase } from 'expo-sqlite';

import { syncNow } from '@/services/cloud/sync';
import { uploadImageToCloud } from '@/services/cloud/storage';
import { supabase } from '@/services/supabase';
import {
  deleteEntry,
  getAllEntries,
  getEntriesForSync,
  initDatabase,
  insertEntry,
  setDayCover,
  updateEntry,
} from '@/services/db';
import type { NewActivityEntry } from '@/types/activity';

import type { FakeSupabase } from './helpers/fake-supabase';
import { pgTimestamp } from './helpers/fake-supabase';
import { createTestDb } from './helpers/test-db';

jest.mock('@/services/supabase', () => {
  const { FakeSupabase } = jest.requireActual('./helpers/fake-supabase');
  return { supabase: new FakeSupabase(), isSupabaseConfigured: true };
});

jest.mock('@/services/cloud/storage', () => ({
  isRemoteImageUri: (uri?: string) => !!uri && /^https?:\/\//i.test(uri),
  uploadImageToCloud: jest.fn(async (uri: string) => `https://cdn.test/${uri.split('/').pop()}`),
}));

const server = supabase as unknown as FakeSupabase;
const uploadMock = uploadImageToCloud as jest.MockedFunction<typeof uploadImageToCloud>;

const USER = 'user-1';
const DAY = '2026-11-20';

/** Moves the (fake) clock forward so consecutive writes get distinct timestamps. */
function tick(ms = 1000): void {
  jest.setSystemTime(Date.now() + ms);
}

async function newDevice(): Promise<SQLiteDatabase> {
  const db = await createTestDb();
  await initDatabase(db);
  return db;
}

function addEntry(db: SQLiteDatabase, overrides: Partial<NewActivityEntry> = {}) {
  return insertEntry(db, {
    category: 'movie',
    title: 'Dune',
    loggedDate: DAY,
    isCover: false,
    ...overrides,
  });
}

async function coverTitles(db: SQLiteDatabase): Promise<string[]> {
  return (await getAllEntries(db)).filter((e) => e.isCover).map((e) => e.title);
}

beforeAll(() => {
  // Fake only Date; real timers keep promises and setImmediate working.
  jest.useFakeTimers({
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
  server.reset();
  server.authUserId = USER;
  uploadMock.mockClear();
});

describe('syncNow', () => {
  it('pushes a new entry, links it to its cloud row, and is a no-op afterwards', async () => {
    const a = await newDevice();
    await addEntry(a);
    tick();

    const first = await syncNow(a, USER);
    expect(first).toMatchObject({ pushed: 1, pulled: 0, deleted: 0, error: null });
    expect(server.rows).toHaveLength(1);

    const [local] = await getAllEntries(a);
    expect(local.remoteId).toBe(server.rows[0].id);
    expect(await getEntriesForSync(a, USER)).toHaveLength(0);

    tick();
    // Nothing changed anywhere: nothing pushed, and the pull reports no changes,
    // so screens don't reload for nothing.
    expect(await syncNow(a, USER)).toMatchObject({ pushed: 0, pulled: 0, deleted: 0, error: null });
  });

  it('editing a pulled entry on another device updates the same cloud row (no duplicate)', async () => {
    const a = await newDevice();
    const b = await newDevice(); // a second phone, or the same phone after a reinstall

    await addEntry(a, { title: 'Dune' });
    tick();
    await syncNow(a, USER);
    tick();

    expect((await syncNow(b, USER)).pulled).toBe(1);
    tick();
    expect((await syncNow(b, USER)).pulled).toBe(0);

    const [onB] = await getAllEntries(b);
    tick();
    await updateEntry(b, onB.id, { title: 'Dune: Part Two' });
    tick();

    const pushFromB = await syncNow(b, USER);
    expect(pushFromB).toMatchObject({ pushed: 1, error: null });
    expect(server.rows).toHaveLength(1);
    expect(server.rows[0].title).toBe('Dune: Part Two');

    tick();
    expect((await syncNow(b, USER)).error).toBeNull();

    tick();
    expect((await syncNow(a, USER)).pulled).toBe(1);
    const onA = await getAllEntries(a);
    expect(onA).toHaveLength(1);
    expect(onA[0].title).toBe('Dune: Part Two');
  });

  it('keeps syncing on a device that already holds a duplicate from the old bug', async () => {
    const a = await newDevice();
    const b = await newDevice();

    await addEntry(a, { title: 'Dune' });
    tick();
    await syncNow(a, USER);
    tick();
    await syncNow(b, USER);

    // Recreate the state the old push-by-local_id bug left behind: the cloud
    // got a second row, and B's local row was re-pointed at it.
    const original = server.rows[0];
    const pulledLocalId = `entry_${original.id}`;
    const duplicate = {
      ...original,
      id: server.newId(),
      local_id: pulledLocalId,
      updated_at: pgTimestamp(new Date().toISOString()),
    };
    server.rows.push(duplicate);
    await b.runAsync(
      `UPDATE activity_entries SET remote_id = ?, synced_at = ?, updated_at = ? WHERE id = ?`,
      [duplicate.id, duplicate.updated_at, duplicate.updated_at, pulledLocalId]
    );

    tick();
    const result = await syncNow(b, USER);
    expect(result.error).toBeNull();
    // Both cloud rows are now on B (the user can delete the duplicate) and sync works again.
    expect(await getAllEntries(b)).toHaveLength(2);
    tick();
    expect((await syncNow(b, USER)).error).toBeNull();
  });

  it('a day cover change survives the next sync and reaches other devices', async () => {
    const a = await newDevice();
    const b = await newDevice();

    await addEntry(a, { title: 'Dune', isCover: true });
    tick();
    const ramen = await addEntry(a, { title: 'Ramen', category: 'restaurant' });
    tick();
    await syncNow(a, USER);
    tick();
    await syncNow(b, USER);
    expect(await coverTitles(b)).toEqual(['Dune']);

    tick();
    await setDayCover(a, DAY, ramen.id);
    tick();

    const result = await syncNow(a, USER);
    expect(result).toMatchObject({ pushed: 2, error: null });
    expect(await coverTitles(a)).toEqual(['Ramen']);

    tick();
    await syncNow(b, USER);
    expect(await coverTitles(b)).toEqual(['Ramen']);
  });

  it('runs one sync at a time, so overlapping calls never upload the same photo twice', async () => {
    const a = await newDevice();
    // No poster, so the cover falls back to the first photo (same file).
    await addEntry(a, { photos: ['file:///docs/entry-images/p1.jpg'] });
    tick();

    const [first, second] = await Promise.all([syncNow(a, USER), syncNow(a, USER)]);
    expect(first).toEqual(second);
    expect(first).toMatchObject({ pushed: 1, error: null });

    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(server.upsertCalls).toBe(1);
    expect(server.rows).toHaveLength(1);
    expect(server.rows[0].image_url).toBe('https://cdn.test/p1.jpg');
    expect(server.rows[0].photos).toEqual(['https://cdn.test/p1.jpg']);

    // The local row now points at the uploaded copies, so a later edit won't re-upload.
    const [local] = await getAllEntries(a);
    expect(local.imageUri).toBe('https://cdn.test/p1.jpg');
    expect(local.photos).toEqual(['https://cdn.test/p1.jpg']);
  });

  it('an edit saved while a push is in flight is not marked as synced', async () => {
    const a = await newDevice();
    const entry = await addEntry(a, { photos: ['file:///docs/entry-images/p1.jpg'] });
    tick();

    uploadMock.mockImplementationOnce(async () => {
      // The user saves an edit while the photo is still uploading.
      tick();
      await updateEntry(a, entry.id, { title: 'Edited mid-sync' });
      tick();
      return 'https://cdn.test/p1.jpg';
    });

    expect((await syncNow(a, USER)).error).toBeNull();
    expect(server.rows[0].title).toBe('Dune');

    const pending = await getEntriesForSync(a, USER);
    expect(pending.map((e) => e.title)).toEqual(['Edited mid-sync']);
    expect(pending[0].remoteId).toBe(server.rows[0].id);

    tick();
    await syncNow(a, USER);
    expect(server.rows).toHaveLength(1);
    expect(server.rows[0].title).toBe('Edited mid-sync');
  });

  it("never pushes entries owned by another account into the signed-in user's cloud", async () => {
    const a = await newDevice();
    await addEntry(a, { title: 'Mine' });
    tick();
    await syncNow(a, USER);

    // A different account signs in on the same phone and edits the old entry.
    server.authUserId = 'user-2';
    const [old] = await getAllEntries(a);
    tick();
    await updateEntry(a, old.id, { title: 'Edited after switching accounts' });
    tick();

    const result = await syncNow(a, 'user-2');
    expect(result).toMatchObject({ pushed: 0, error: null });
    expect(server.rows.filter((r) => r.user_id === 'user-2')).toHaveLength(0);
  });

  it('a local delete removes the cloud row', async () => {
    const a = await newDevice();
    const entry = await addEntry(a);
    tick();
    await syncNow(a, USER);
    tick();

    await deleteEntry(a, entry.id);
    tick();

    expect(await syncNow(a, USER)).toMatchObject({ deleted: 1, error: null });
    expect(server.rows).toHaveLength(0);
    expect(await getAllEntries(a)).toHaveLength(0);
  });

  it.todo('a delete on one device removes the entry on other devices (PR2: server-side soft deletes)');
});
