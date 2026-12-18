export type LiveStorageChange = 'catalogue' | 'join-queue';
const channelName = 'schoolday-live-storage-v1';
const signalPrefix = 'schoolday.live.storage.signal.';
const listeners = new Set<(kind: LiveStorageChange) => void>();
let channel: BroadcastChannel | undefined;

function valid(value: unknown): value is LiveStorageChange {
 return value === 'catalogue' || value === 'join-queue';
}

function dispatch(kind: LiveStorageChange): void {
 for (const listener of listeners) {
  try { listener(kind); } catch { /* Storage commit already succeeded. */ }
 }
}

function onStorage(event: StorageEvent): void {
 for (const kind of ['catalogue', 'join-queue'] as const) {
  if (event.key === signalPrefix+kind && event.newValue !== null) dispatch(kind);
 }
}

export function notifyLiveStorage(kind: LiveStorageChange): void {
 // The notification is a hint, never a source of account or storage data.
 // Notify other panels in this document, then other documents.
 dispatch(kind);
 try {
  const sender = channel ?? new BroadcastChannel(channelName);
  try { sender.postMessage(kind); }
  finally { if (sender !== channel) sender.close(); }
  return;
 } catch { /* Fall back to an origin-local storage event. */ }
 try { localStorage.setItem(signalPrefix+kind, crypto.randomUUID()); }
 catch { /* Writes remain committed in IndexedDB even without notifications. */ }
}

export function watchLiveStorage(listener: (kind: LiveStorageChange) => void): () => void {
 if (listeners.size === 0) {
  try {
   channel = new BroadcastChannel(channelName);
   channel.onmessage = ({data}) => { if (valid(data)) dispatch(data); };
  } catch { /* Storage listener remains available. */ }
  window.addEventListener('storage', onStorage);
 }
 listeners.add(listener);
 return () => {
  listeners.delete(listener);
  if (listeners.size === 0) {
   channel?.close();
   channel = undefined;
   window.removeEventListener('storage', onStorage);
  }
 };
}

export async function requestLiveStoragePersistence(): Promise<boolean> {
 try {
  if (await navigator.storage?.persisted?.()) return true;
  return (await navigator.storage?.persist?.()) === true;
 } catch { return false; }
}
