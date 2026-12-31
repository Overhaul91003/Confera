import { mkdir, readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

type Row = Record<string, unknown>;

export interface Queryable {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs one or more statements without parameters. */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function connectPostgres(connectionString: string, onError: (error: Error) => void): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on('error', onError);
  const wrap = (client: pg.Pool | pg.PoolClient): Queryable => ({
    query: async <T>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as T[],
    exec: async (sql) => void (await client.query(sql)),
  });
  return {
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await fn(wrap(client));
        await client.query('commit');
        return result;
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Postgres compiled to WASM: used by tests and by local development without a database server. */
async function connectEmbedded(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const lite = await PGlite.create(dataDir);
  const wrap = (client: Pick<typeof lite, 'query' | 'exec'>): Queryable => ({
    query: async <T>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows,
    exec: async (sql) => void (await client.exec(sql)),
  });
  return {
    ...wrap(lite),
    transaction: (fn) => lite.transaction((tx) => fn(wrap(tx))),
    close: () => lite.close(),
  };
}

export async function openDb(
  options: { url?: string; dataDir?: string; onError?: (error: Error) => void } = {},
): Promise<Db> {
  const db = options.url
    ? connectPostgres(options.url, options.onError ?? (() => {}))
    : await connectEmbedded(options.dataDir);
  await migrate(db);
  return db;
}

async function migrate(db: Db) {
  const dir = new URL('../migrations/', import.meta.url);
  const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  await db.transaction(async (tx) => {
    // Several instances may start at once; only one may migrate at a time.
    await tx.query('select pg_advisory_xact_lock(7266733)');
    await tx.exec('create table if not exists schema_migrations (name text primary key)');
    const applied = new Set((await tx.query<{ name: string }>('select name from schema_migrations')).map((r) => r.name));
    for (const name of files.filter((file) => !applied.has(file))) {
      await tx.exec(await readFile(new URL(name, dir), 'utf8'));
      await tx.query('insert into schema_migrations (name) values ($1)', [name]);
    }
  });
}
