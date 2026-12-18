const channelName = 'schoolday-demo-storage-v1';
const revisionKey = 'schoolday.demo.storage.revision.v1';
const signal = 'snapshot-committed';
let watchedChannel: BroadcastChannel | undefined;
let subscribers = 0;

export function notifyDemoSnapshotCommit(): void {
 try {
  if (typeof BroadcastChannel === 'function') {
   // A BroadcastChannel does not receive its own message. Reuse the
   // watcher port to suppress self-invalidation without a protocol change.
   const channel = watchedChannel ?? new BroadcastChannel(channelName);
   try { channel.postMessage(signal); }
   finally { if (channel !== watchedChannel) channel.close(); }
   return;
  }
 } catch { /* Restricted context, use storage events if available. */ }
 try { localStorage.setItem(revisionKey, crypto.randomUUID()); }
 catch { /* The IndexedDB write is already committed. */ }
}

export function watchDemoSnapshotCommit(onCommit: () => void): () => void {
 let channel: BroadcastChannel | undefined;
 const onMessage = (event: MessageEvent) => { if (event.data === signal) onCommit(); };
 try {
  if (typeof BroadcastChannel === 'function') {
   const current = watchedChannel ?? new BroadcastChannel(channelName);
   current.addEventListener('message', onMessage);
   channel = watchedChannel = current;
   subscribers++;
  }
 } catch { /* The storage listener remains available. */ }
 const onStorage = (event: StorageEvent) => {
  if (event.key === revisionKey && event.newValue !== null) onCommit();
 };
 window.addEventListener('storage', onStorage);
 return () => {
  if (channel) {
   channel.removeEventListener('message', onMessage);
   if (--subscribers === 0) {
    channel.close();
    watchedChannel = undefined;
   }
   channel = undefined;
  }
  window.removeEventListener('storage', onStorage);
 };
}

export async function requestPersistentDemoStorage(): Promise<boolean> {
 try {
  return (await navigator.storage?.persisted?.()) === true ||
   (await navigator.storage?.persist?.()) === true;
 } catch { return false; }
}
