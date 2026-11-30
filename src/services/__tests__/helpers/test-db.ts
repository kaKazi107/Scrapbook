/// <reference types="node" />
import { readFileSync } from 'fs';
import initSqlJs, { type SqlJsStatic, type SqlValue } from 'sql.js';
import type { SQLiteDatabase } from 'expo-sqlite';

type Param = string | number | boolean | null | undefined;

let sqlJs: Promise<SqlJsStatic> | null = null;

function loadSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJs) {
    // Hand the WebAssembly binary over directly so loading works the same in
    // any Jest environment (no fetch / file lookup by sql.js itself).
    const wasm = readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
    sqlJs = initSqlJs({
      wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer,
    });
  }
  return sqlJs;
}

function toSqlValues(params: Param[] = []): SqlValue[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

/**
 * A fresh in-memory SQLite database (sql.js) exposing the subset of the
 * expo-sqlite async API that the services use: execAsync, runAsync and
 * getAllAsync. Each call is a separate "device".
 */
export async function createTestDb(): Promise<SQLiteDatabase> {
  const SQL = await loadSqlJs();
  const raw = new SQL.Database();

  const db = {
    async execAsync(source: string): Promise<void> {
      raw.exec(source);
    },
    async runAsync(source: string, params?: Param[]) {
      raw.run(source, toSqlValues(params));
      return { changes: raw.getRowsModified(), lastInsertRowId: 0 };
    },
    async getAllAsync<T>(source: string, params?: Param[]): Promise<T[]> {
      const statement = raw.prepare(source);
      try {
        statement.bind(toSqlValues(params));
        const rows: T[] = [];
        while (statement.step()) rows.push(statement.getAsObject() as T);
        return rows;
      } finally {
        statement.free();
      }
    },
  };

  return db as unknown as SQLiteDatabase;
}
