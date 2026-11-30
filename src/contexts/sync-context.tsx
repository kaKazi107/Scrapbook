import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

import { useAuth } from '@/contexts/auth-context';
import { syncNow } from '@/services/cloud/sync';

/** Quiet period before a requested sync starts, so bursts of edits share one run. */
const SYNC_DEBOUNCE_MS = 1500;

interface SyncContextValue {
  /**
   * Increments whenever a sync changed local data. Screens include it in their
   * effect dependencies to reload from SQLite.
   */
  dataVersion: number;
  /** Asks for a sync soon (debounced). Safe to call after every write. */
  requestSync: () => void;
  syncing: boolean;
  lastError: string | null;
}

const SyncContext = createContext<SyncContextValue | undefined>(undefined);

/**
 * Owns *when* cloud sync runs: once on sign-in or app start, when the app
 * returns to the foreground, and shortly after local writes. Screens no longer
 * trigger sync themselves; they read local data and reload when `dataVersion`
 * changes.
 */
export function SyncProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const userId = user?.id;

  const [dataVersion, setDataVersion] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runSync = useCallback(async () => {
    if (!userId) return;
    setSyncing(true);
    try {
      const result = await syncNow(db, userId);
      if (result.skippedReason) return;
      setLastError(result.error);
      if (result.pushed > 0 || result.pulled > 0 || result.deleted > 0) {
        setDataVersion((v) => v + 1);
      }
    } finally {
      setSyncing(false);
    }
  }, [db, userId]);

  const requestSync = useCallback(() => {
    if (!userId) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void runSync();
    }, SYNC_DEBOUNCE_MS);
  }, [userId, runSync]);

  // Sync right away on app start and after signing in.
  useEffect(() => {
    if (userId) void runSync();
  }, [userId, runSync]);

  // Sync whenever the app comes back to the foreground.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') requestSync();
    });
    return () => subscription.remove();
  }, [requestSync]);

  // Drop a pending debounced sync on sign-out / unmount.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [userId]);

  const value = useMemo<SyncContextValue>(
    () => ({ dataVersion, requestSync, syncing, lastError }),
    [dataVersion, requestSync, syncing, lastError]
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) {
    throw new Error('useSync must be used inside <SyncProvider>');
  }
  return ctx;
}
