import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { OutboxEntry } from '../types';

interface ChatFlowDB extends DBSchema {
  blobs: {
    key: string;
    value: {
      id: string;
      blob: Blob;
      name: string;
      mime: string;
      createdAt: number;
    };
  };
  outbox: {
    key: string;
    value: OutboxEntry;
  };
}

let dbPromise: Promise<IDBPDatabase<ChatFlowDB>> | null = null;

function getLocalDB(): Promise<IDBPDatabase<ChatFlowDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ChatFlowDB>('chatflow-offline-v1', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('blobs')) {
          db.createObjectStore('blobs', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveLocalBlob(id: string, blob: Blob, name: string, mime: string): Promise<void> {
  const db = await getLocalDB();
  await db.put('blobs', { id, blob, name, mime, createdAt: Date.now() });
}

export async function getLocalBlob(id: string): Promise<Blob | null> {
  try {
    const db = await getLocalDB();
    const row = await db.get('blobs', id);
    return row ? row.blob : null;
  } catch {
    return null;
  }
}

export async function deleteLocalBlob(id: string): Promise<void> {
  const db = await getLocalDB();
  await db.delete('blobs', id);
}

export async function enqueueOutbox(entry: OutboxEntry): Promise<void> {
  const db = await getLocalDB();
  await db.put('outbox', entry);
}

export async function getOutboxItems(): Promise<OutboxEntry[]> {
  try {
    const db = await getLocalDB();
    const all = await db.getAll('outbox');
    return all.sort((a, b) => a.createdAtMs - b.createdAtMs);
  } catch {
    return [];
  }
}

export async function removeOutboxItem(id: string): Promise<void> {
  const db = await getLocalDB();
  await db.delete('outbox', id);
}

export async function getOfflineCacheStats(): Promise<{ blobs: number; outbox: number; approxBytes: number }> {
  try {
    const db = await getLocalDB();
    const blobs = await db.getAll('blobs');
    const outbox = await db.getAll('outbox');
    const approxBytes = blobs.reduce((acc, item) => acc + (item.blob?.size || 0), 0);
    return { blobs: blobs.length, outbox: outbox.length, approxBytes };
  } catch {
    return { blobs: 0, outbox: 0, approxBytes: 0 };
  }
}

export async function clearLocalMediaCache(): Promise<void> {
  const db = await getLocalDB();
  await db.clear('blobs');
}
