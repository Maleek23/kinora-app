/**
 * One shared connection per on-device database. Opening a new one for every read
 * piled up hundreds of connections in a session, and iOS drops a connection when
 * the app has been in the background: the next read must open a fresh one instead
 * of failing or waiting for ever.
 */
export interface DbHandle {
  /** Run `fn` with an open connection; reopens once if iOS dropped the old one. */
  use<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T>;
}

/** Errors that mean "this connection is gone", not "this read is wrong". */
const LOST = /InvalidStateError|UnknownError|connection.*(lost|clos)/i;
export const connectionLost = (e: unknown) => LOST.test(`${(e as Error)?.name ?? ""} ${(e as Error)?.message ?? ""}`);

export function sharedDb(name: string, version: number, upgrade: (db: IDBDatabase) => void, openMs = 8000): DbHandle {
  let current: Promise<IDBDatabase> | null = null;
  const open = () => {
    if (current) return current;
    const p: Promise<IDBDatabase> = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, version);
      let late = false;
      const t = setTimeout(() => { late = true; reject(new Error("Storage on this device isn't answering. Close Kinora's other tabs, or reopen the app.")); }, openMs);
      req.onupgradeneeded = () => upgrade(req.result);
      req.onsuccess = () => {
        clearTimeout(t);
        const db = req.result, forget = () => { if (current === p) current = null; };
        if (late) { db.close(); return; }
        db.onclose = forget;
        // Another tab needs a newer version: let go, or it waits on this one for ever
        db.onversionchange = () => { forget(); db.close(); };
        resolve(db);
      };
      req.onerror = () => { clearTimeout(t); reject(req.error); };
    });
    current = p;
    p.catch(() => { if (current === p) current = null; });
    return p;
  };
  return {
    async use(fn) {
      const p = open();
      try { return await fn(await p); }
      catch (e) {
        if (!connectionLost(e)) throw e;
        if (current === p) current = null;
        return fn(await open());
      }
    },
  };
}
