// Staging only: the legacy demo remains the source of truth. This module is
// intentionally not part of LiveApp or the production IndexedDB repository.
export type SnapshotStage = 'staged' | 'already-staged' | 'no-snapshot' | 'legacy-fallback';
export interface SnapshotStageIO {
 legacy(): Promise<Uint8Array | undefined>;
 read(): Promise<Uint8Array | undefined>;
 commit(data: Uint8Array): Promise<void>;
 validate(data: Uint8Array): Promise<void>;
}

export async function stageDemoSnapshot(io: SnapshotStageIO): Promise<SnapshotStage> {
 const source = await io.legacy();
 if (!source) return 'no-snapshot';
 await io.validate(source);
 const sameAsSource = (data: Uint8Array) =>
  data.byteLength === source.byteLength && data.every((value, i) => value === source[i]);
 const existing = await io.read();
 if (existing?.byteLength) {
  if (!sameAsSource(existing)) throw Error('Existing staged snapshot differs; legacy snapshot retained');
  return 'already-staged';
 }
 await io.commit(source);
 const saved = await io.read();
 if (!saved || !sameAsSource(saved)) throw Error('Staged snapshot could not be verified; legacy snapshot retained');
 await io.validate(saved);
 return 'staged';
}

function readLegacy(): Promise<Uint8Array | undefined> {
 return new Promise((resolve, reject) => {
  const open = indexedDB.open('schoolday-sqlite');
  let missing = false;
  let blocked = false;
  open.onupgradeneeded = event => {
   if (event.oldVersion === 0) {
    // Do not create a new database just by looking for a legacy snapshot.
    missing = true;
    open.transaction?.abort();
   }
  };
  open.onblocked = () => { blocked = true; reject(Error('Legacy demo database is busy')); };
  open.onerror = () => missing ? resolve(undefined) : reject(open.error);
  open.onsuccess = () => {
   const db = open.result;
   if (blocked) { db.close(); return; }
   try {
    const tx = db.transaction('database', 'readonly');
    const stored = tx.objectStore('database').get('main');
    tx.onabort = () => { db.close(); reject(tx.error ?? Error('Legacy snapshot read aborted')); };
    tx.oncomplete = () => {
     db.close();
     const value: unknown = stored.result;
     if (value === undefined || value instanceof Uint8Array) resolve(value);
     else if (value instanceof ArrayBuffer) resolve(new Uint8Array(value));
     else reject(Error('Unexpected legacy snapshot format'));
    };
   } catch (error) { db.close(); reject(error); }
  };
 });
}

const stagedName = 'schoolday-demo-staged-v1.sqlite';

export async function stageBrowserDemoSnapshot(validate: SnapshotStageIO['validate']): Promise<SnapshotStage> {
 if (!navigator.locks?.request || !navigator.storage?.getDirectory) return 'legacy-fallback';
 return navigator.locks.request('schoolday-demo-snapshot-stage-v1', async () => {
  let root: FileSystemDirectoryHandle;
  try { root = await navigator.storage.getDirectory(); }
  catch (error) {
   if (error instanceof DOMException && ['NotSupportedError','SecurityError','NotAllowedError'].includes(error.name)) {
    return 'legacy-fallback';
   }
   throw error;
  }
  return stageDemoSnapshot({
   legacy: readLegacy,
   async read() {
    try {
     const file = await (await root.getFileHandle(stagedName)).getFile();
     return new Uint8Array(await file.arrayBuffer());
    } catch (error) {
     if (error instanceof DOMException && error.name === 'NotFoundError') return undefined;
     throw error;
    }
   },
   async commit(data) {
    const handle = await root.getFileHandle(stagedName, {create: true});
    const writer = await handle.createWritable();
    try {
     await writer.write(data.slice().buffer);
     await writer.close(); // OPFS publishes the replacement on close.
    } catch (error) {
     await writer.abort().catch(() => {});
     throw error;
    }
   },
   validate,
  });
 });
}
