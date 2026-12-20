/** Keeps picked video files on the device (IndexedDB) so they can be reopened from the library. */

const DB_NAME = "linguatube";
const STORE = "videos";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("no indexedDB"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("tx failed"));
    });
  } finally {
    db.close();
  }
}

/** Returns false when the browser refuses (quota, private mode...). */
export async function saveVideo(id: string, file: File): Promise<boolean> {
  try {
    await (navigator.storage?.persist?.() ?? Promise.resolve());
  } catch {
    /* best effort */
  }
  try {
    await run("readwrite", (s) => s.put(file, id));
    return true;
  } catch {
    return false;
  }
}

export async function loadVideo(id: string): Promise<File | null> {
  try {
    const f = await run<any>("readonly", (s) => s.get(id));
    return f instanceof Blob ? (f as File) : null;
  } catch {
    return null;
  }
}

/** An extracted audio track (MP3) of a video, kept so it is not rebuilt every time. */
export async function saveAudio(id: string, track: number, blob: Blob): Promise<void> {
  try {
    await run("readwrite", (s) => s.put(blob, `${id}#a${track}`));
  } catch {
    /* best effort */
  }
}

export async function loadAudio(id: string, track: number): Promise<Blob | null> {
  try {
    const b = await run<any>("readonly", (s) => s.get(`${id}#a${track}`));
    return b instanceof Blob ? b : null;
  } catch {
    return null;
  }
}

export async function deleteVideo(id: string): Promise<void> {
  try {
    await run("readwrite", (s) => s.delete(IDBKeyRange.bound(`${id}#a`, `${id}#a\uffff`)));
  } catch {
    /* none */
  }
  try {
    await run("readwrite", (s) => s.delete(id));
  } catch {
    /* nothing stored */
  }
}
