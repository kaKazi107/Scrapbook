/// <reference types="node" />
/**
 * In-memory stand-in for the parts of the Supabase client that sync.ts uses,
 * modelled on `public.activity_entries` from supabase/migrations:
 *
 * - primary key `id` and unique `(user_id, local_id)` are enforced
 * - row-level security: a client only sees and writes its own user's rows
 * - timestamps come back in PostgREST's format ("...+00:00", trailing zeros
 *   trimmed), not JavaScript's ("...Z"), like the real server
 * - every query resolves asynchronously, like a network round trip
 */

type Row = Record<string, any>;
type QueryResult = { data: any; error: { message: string } | null };

/** Formats a timestamp the way PostgREST returns `timestamptz`. */
export function pgTimestamp(value: string): string {
  const iso = new Date(value).toISOString(); // 2026-12-01T10:00:00.120Z
  const [base, fraction] = iso.slice(0, -1).split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return `${base}${trimmed ? `.${trimmed}` : ''}+00:00`;
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function fail(message: string): QueryResult {
  return { data: null, error: { message } };
}

export class FakeSupabase {
  /** Every row in the table, across all users. */
  rows: Row[] = [];
  /** The signed-in user that row-level security checks against. */
  authUserId: string | null = null;
  upsertCalls = 0;
  private nextId = 1;

  reset(): void {
    this.rows = [];
    this.authUserId = null;
    this.upsertCalls = 0;
    this.nextId = 1;
  }

  newId(): string {
    const n = this.nextId++;
    return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  }

  from(table: string): FakeQuery {
    if (table !== 'activity_entries') {
      throw new Error(`FakeSupabase: unexpected table "${table}"`);
    }
    return new FakeQuery(this);
  }

  private visible(): Row[] {
    return this.rows.filter((r) => r.user_id === this.authUserId);
  }

  private violatesUnique(candidate: Row, self: Row | null): boolean {
    return this.rows.some(
      (r) =>
        r !== self &&
        (r.id === candidate.id ||
          (r.user_id === candidate.user_id && r.local_id === candidate.local_id))
    );
  }

  /** INSERT ... ON CONFLICT (<onConflict>) DO UPDATE, returning the row. */
  upsert(payload: Row, onConflict: string): QueryResult {
    this.upsertCalls += 1;
    if (!this.authUserId || payload.user_id !== this.authUserId) {
      return fail('new row violates row-level security policy for table "activity_entries"');
    }

    const values: Row = {
      ...payload,
      updated_at: pgTimestamp(payload.updated_at ?? new Date().toISOString()),
    };
    const conflictColumns = onConflict.split(',').map((c) => c.trim());
    const existing = this.rows.find((r) => conflictColumns.every((c) => r[c] === values[c]));

    if (existing) {
      if (existing.user_id !== this.authUserId) {
        return fail('new row violates row-level security policy for table "activity_entries"');
      }
      if (this.violatesUnique({ ...existing, ...values }, existing)) {
        return fail('duplicate key value violates unique constraint');
      }
      Object.assign(existing, values);
      return { data: copy(existing), error: null };
    }

    const row: Row = {
      id: values.id ?? this.newId(),
      created_at: pgTimestamp(new Date().toISOString()),
      ...values,
    };
    if (this.violatesUnique(row, null)) {
      return fail('duplicate key value violates unique constraint');
    }
    this.rows.push(row);
    return { data: copy(row), error: null };
  }

  deleteWhere(filters: [string, unknown][]): QueryResult {
    const doomed = this.visible().filter((r) => filters.every(([c, v]) => r[c] === v));
    this.rows = this.rows.filter((r) => !doomed.includes(r));
    return { data: null, error: null };
  }

  selectWhere(
    filters: [string, unknown][],
    order: { column: string; ascending: boolean } | null
  ): QueryResult {
    const rows = this.visible().filter((r) => filters.every(([c, v]) => r[c] === v));
    if (order) {
      rows.sort((a, b) => {
        const cmp = String(a[order.column]).localeCompare(String(b[order.column]));
        return order.ascending ? cmp : -cmp;
      });
    }
    return { data: copy(rows), error: null };
  }
}

/** Chainable, awaitable query builder mirroring the supabase-js calls in sync.ts. */
class FakeQuery implements PromiseLike<QueryResult> {
  private operation: 'select' | 'upsert' | 'delete' = 'select';
  private payload: Row | null = null;
  private onConflict = 'id';
  private filters: [string, unknown][] = [];
  private ordering: { column: string; ascending: boolean } | null = null;
  private expectSingle = false;

  constructor(private readonly server: FakeSupabase) {}

  upsert(payload: Row, options?: { onConflict?: string }): this {
    this.operation = 'upsert';
    this.payload = payload;
    this.onConflict = options?.onConflict ?? 'id';
    return this;
  }

  delete(): this {
    this.operation = 'delete';
    return this;
  }

  /** Column selection is ignored; whole rows are returned. */
  select(_columns?: string): this {
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push([column, value]);
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.ordering = { column, ascending: options?.ascending ?? true };
    return this;
  }

  single(): this {
    this.expectSingle = true;
    return this;
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    // Resolve on a later tick, like a network call, so concurrent syncs interleave.
    return new Promise<QueryResult>((resolve) => setImmediate(() => resolve(this.execute()))).then(
      onFulfilled,
      onRejected
    );
  }

  private execute(): QueryResult {
    switch (this.operation) {
      case 'upsert':
        return this.server.upsert(this.payload ?? {}, this.onConflict);
      case 'delete':
        return this.server.deleteWhere(this.filters);
      default: {
        const result = this.server.selectWhere(this.filters, this.ordering);
        if (!this.expectSingle) return result;
        return result.data.length === 1
          ? { data: result.data[0], error: null }
          : fail('JSON object requested, multiple (or no) rows returned');
      }
    }
  }
}
