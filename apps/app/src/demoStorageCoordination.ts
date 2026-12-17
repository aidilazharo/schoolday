const channelName = 'schoolday-demo-storage-v1';
const revisionKey = 'schoolday.demo.storage.revision.v1';
const signal = 'snapshot-committed';

export function notifyDemoSnapshotCommit(): void {
 try {
  if (typeof BroadcastChannel === 'function') {
   const channel = new BroadcastChannel(channelName);
   try { channel.postMessage(signal); } finally { channel.close(); }
   return;
  }
 } catch { /* Restricted context, use storage events if available. */ }
 try { localStorage.setItem(revisionKey, crypto.randomUUID()); }
 catch { /* The IndexedDB write is already committed. */ }
}

export function watchDemoSnapshotCommit(onCommit: () => void): () => void {
 let channel: BroadcastChannel | undefined;
 try {
  if (typeof BroadcastChannel === 'function') {
   channel = new BroadcastChannel(channelName);
   channel.onmessage = event => { if (event.data === signal) onCommit(); };
  }
 } catch { /* The storage listener remains available. */ }
 const onStorage = (event: StorageEvent) => {
  if (event.key === revisionKey && event.newValue !== null) onCommit();
 };
 window.addEventListener('storage', onStorage);
 return () => { channel?.close(); window.removeEventListener('storage', onStorage); };
}

export async function requestPersistentDemoStorage(): Promise<boolean> {
 try {
  return (await navigator.storage?.persisted?.()) === true ||
   (await navigator.storage?.persist?.()) === true;
 } catch { return false; }
}
