import { accessSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@libsql/client/http";
import type { DatabaseTarget, HostedDatabaseTarget } from "./types";

export type Value = string | number | null;
export type Row = Record<string, Value>;

export interface Session {
  query(sql: string, args?: Value[]): Promise<Row[]>;
  run(sql: string, args?: Value[]): Promise<number>;
  script(sql: string): Promise<void>;
}

export interface Connection {
  read<T>(work: (session: Session) => Promise<T>): Promise<T>;
  write<T>(work: (session: Session) => Promise<T>): Promise<T>;
  close(): void;
}

const writerQueues = new Map<string, Promise<unknown>>();

export function openLocalFile(filename: string, readOnly: boolean) {
  const db = new DatabaseSync(filename, {
    readOnly, enableForeignKeyConstraints: true, timeout: 5000,
  });
  try {
    db.exec(readOnly ? "PRAGMA query_only = ON" : "PRAGMA journal_mode = WAL");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function openLocal(filename: string, role: "reader" | "writer" | "migrator"): Connection {
  const path = resolve(filename);
  if (role === "migrator") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  else accessSync(path);
  const readOnly = role === "reader";
  const db = openLocalFile(path, readOnly);
  const session: Session = {
    async query(sql, args = []) { return db.prepare(sql).all(...args) as Row[]; },
    async run(sql, args = []) { return Number(db.prepare(sql).run(...args).changes); },
    async script(sql) { db.exec(sql); },
  };
  let queue: Promise<unknown> = Promise.resolve();

  function transaction<T>(write: boolean, work: (tx: Session) => Promise<T>): Promise<T> {
    if (write && readOnly) return Promise.reject(new Error("Read-only connection"));
    // A synchronous SQLite wait must never block the same event loop holding this write lock.
    const previous = write ? writerQueues.get(path) : undefined;
    const pending = Promise.allSettled([queue, previous]).then(async () => {
      db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
      try {
        const result = await work(session);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    });
    queue = pending;
    if (write) {
      writerQueues.set(path, pending);
      const cleanup = () => {
        if (writerQueues.get(path) === pending) writerQueues.delete(path);
      };
      void pending.then(cleanup, cleanup);
    }
    return pending;
  }
  return {
    read: work => transaction(false, work),
    write: work => transaction(true, work),
    close: () => db.close(),
  };
}

function openHosted(target: HostedDatabaseTarget, readOnly: boolean): Connection {
  const url = new URL(target.primaryUrl);
  if (!["libsql:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || (url.pathname !== "/" && url.pathname !== "") ||
      (url.port !== "" && url.port !== "443") || !target.token.trim()) {
    throw new Error("A TLS libSQL primary endpoint and token are required");
  }
  const client = createClient({ url: url.toString(), authToken: target.token, intMode: "number" });

  async function transaction<T>(mode: "read" | "write", work: (tx: Session) => Promise<T>) {
    if (mode === "write" && readOnly) throw new Error("Read-only connection");
    const tx = await client.transaction(mode);
    const session: Session = {
      async query(sql, args = []) { return (await tx.execute({ sql, args })).rows as Row[]; },
      async run(sql, args = []) { return (await tx.execute({ sql, args })).rowsAffected; },
      async script(sql) { await tx.executeMultiple(sql); },
    };
    try {
      if (mode === "write" && (await session.query("PRAGMA foreign_keys"))[0]?.foreign_keys !== 1) {
        throw new Error("The hosted writer session must enforce foreign keys");
      }
      const result = await work(session);
      await tx.commit();
      return result;
    } catch (error) {
      if (!tx.closed) await tx.rollback().catch(() => undefined);
      throw error;
    } finally {
      tx.close();
    }
  }
  return {
    read: work => transaction("read", work),
    write: work => transaction("write", work),
    close: () => client.close(),
  };
}

export function connect(target: DatabaseTarget, role: "reader" | "writer" | "migrator"): Connection {
  return target.kind === "local" ? openLocal(target.filename, role) : openHosted(target, role === "reader");
}
