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

/* Besides (or instead of) a copy, a "handle" can be kept: a pointer to the original file on the phone.
   It takes no space, so a film can be opened again even when the browser has no room for a copy. */

export const canPickHandles = () => typeof window !== "undefined" && "showOpenFilePicker" in window;

export interface Picked {
  file: File;
  handle: any;
}

/** The phone's file picker that lets us reopen the file later. [] = closed by the user, null = not usable here. */
export async function pickWithHandles(multiple: boolean): Promise<Picked[] | null> {
  try {
    const handles: any[] = await (window as any).showOpenFilePicker({
      multiple,
      types: [
        {
          description: "Video",
          accept: {
            "video/*": [".mp4", ".mkv", ".webm", ".mov", ".m4v", ".avi", ".3gp", ".ts"],
            "audio/*": [".mp3", ".m4a", ".aac", ".wav", ".ogg", ".opus", ".flac"],
          },
        },
      ],
    });
    return await Promise.all(handles.map(async (handle) => ({ handle, file: (await handle.getFile()) as File })));
  } catch (e) {
    return (e as Error)?.name === "AbortError" ? [] : null;
  }
}

export async function saveHandle(id: string, handle: unknown): Promise<boolean> {
  try {
    await run("readwrite", (s) => s.put(handle, `${id}#h`));
    return true;
  } catch {
    return false;
  }
}

export type Stored = { file: File } | { file: null; why: "denied" | "gone" };

/**
 * The copy kept in the app, or else the original through its handle. After the app was closed the phone
 * asks once for permission; `ask` must only be true when this runs straight from a tap.
 */
export async function openStored(id: string, ask: boolean): Promise<Stored> {
  try {
    const f = await run<any>("readonly", (s) => s.get(id));
    if (f instanceof Blob) return { file: f as File };
    const handle = await run<any>("readonly", (s) => s.get(`${id}#h`));
    if (!handle) return { file: null, why: "gone" };
    let allowed = (await handle.queryPermission?.({ mode: "read" })) ?? "granted";
    if (allowed !== "granted" && ask) allowed = await handle.requestPermission({ mode: "read" });
    if (allowed !== "granted") return { file: null, why: "denied" };
    return { file: await handle.getFile() };
  } catch {
    return { file: null, why: "gone" };
  }
}

export async function loadVideo(id: string, ask = false): Promise<File | null> {
  return (await openStored(id, ask)).file;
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
    await run("readwrite", (s) => s.delete(`${id}#h`));
    await run("readwrite", (s) => s.delete(id));
  } catch {
    /* nothing stored */
  }
}
