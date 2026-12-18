import type {Database} from 'sql.js';

export function snapshotBytes(value: unknown): Uint8Array | undefined {
 if (value === undefined || value instanceof Uint8Array) return value;
 if (value instanceof ArrayBuffer) return new Uint8Array(value);
 throw Error('Unexpected demo snapshot format');
}

export function sameSnapshot(a?: Uint8Array, b?: Uint8Array): boolean {
 if (!a || !b) return a === b;
 return a.byteLength === b.byteLength && a.every((byte, i) => byte === b[i]);
}

// Never promote an OPFS file without comparing it to this exact IndexedDB
// revision. A repair may have observed a newer commit while waiting for a lock.
export function verifiedDemoSnapshot(
 committed: Uint8Array | undefined, opfs: Uint8Array | undefined,
): Uint8Array | undefined {
 return committed && sameSnapshot(committed, opfs) ? opfs : committed;
}

export function validateLegacyDemoDatabase(db: Pick<Database, 'exec'>): void {
 const integrity=db.exec('PRAGMA quick_check')[0]?.values;
 if(integrity?.length!==1||integrity[0]?.[0]!=='ok')throw Error('Invalid demo SQLite snapshot');
 // A valid SQLite file is not necessarily one previously written by this app.
 // Never seed defaults over an unrelated or incomplete legacy database.
 const tables=db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users','channels','memberships')")[0]?.values;
 if(tables?.length!==3)throw Error('Unrecognized demo SQLite snapshot');
}

const fileName = 'schoolday-demo-active-v1.sqlite';

// IndexedDB remains the atomic commit record and complete fallback. A browser
// crash can leave OPFS behind that record; it must never win on a mismatch.
export async function syncDemoOpfs(
 loadCommitted: () => Promise<Uint8Array | undefined>,
 {repair = true}: {repair?: boolean} = {},
): Promise<Uint8Array | undefined> {
 if (!navigator.locks?.request || !navigator.storage?.getDirectory) return undefined;
 try {
  return await navigator.locks.request('schoolday-demo-active-v1', {ifAvailable: true}, async lock => {
   if (!lock) return undefined;
   const committed = await loadCommitted();
   if (!committed) return undefined;
   const root = await navigator.storage.getDirectory();
   let handle: FileSystemFileHandle;
   const read = async (handle: FileSystemFileHandle) => {
    const file = await handle.getFile();
    return file.size === committed.byteLength ? new Uint8Array(await file.arrayBuffer()) : undefined;
   };
   try {
    handle = await root.getFileHandle(fileName);
    const saved = await read(handle);
    if (sameSnapshot(saved, committed)) return saved;
   } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
    if (!repair) return undefined;
    handle = await root.getFileHandle(fileName, {create: true});
   }
   if (!repair) return undefined;
   const writer = await handle.createWritable();
   try {
    await writer.write(committed.slice().buffer);
    await writer.close();
   } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
   }
   const saved = await read(handle);
   return sameSnapshot(saved, committed) ? saved : undefined;
  });
 } catch {
  // The caller holds or can reload the committed IndexedDB snapshot. Don't
  // report an application write as failed after the canonical commit succeeded.
  return undefined;
 }
}
