import { invoiceSchema } from "@/lib/invoice/schema";

import type { DocumentEntry, DocumentStatus } from "./state";

/**
 * Keeps the documents and the reviewer's corrections in this browser
 * (IndexedDB), so going back, reloading or closing the tab loses nothing.
 * Nothing leaves the device; "Clear all" deletes it.
 *
 * Files and details are stored apart: a correction rewrites only the small
 * details record, never the file (up to 4 MB) again. Files are stored as
 * bytes, not as Blob objects: Safari refuses Blobs in some sessions (e.g.
 * private browsing), and bytes work everywhere.
 */

/** A file as it is stored. */
interface StoredFile {
  bytes: ArrayBuffer;
  type: string;
}

const DB_NAME = "document-extractor";
const DB_VERSION = 1;
const FILES = "files";
const DETAILS = "details";
const SETTINGS = "settings";

/** What is saved for one document: everything except its file and preview URL. */
export type StoredDetails = Omit<DocumentEntry, "file" | "previewUrl" | "retry"> & {
  /** Position in the list. */
  order: number;
};

let opening: Promise<IDBDatabase | null> | null = null;

/** The database, or null where IndexedDB is unavailable (then nothing is kept). */
function database(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of [FILES, DETAILS, SETTINGS]) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        console.warn("[storage] IndexedDB unavailable, documents will not be kept:", request.error);
        resolve(null);
      };
      request.onblocked = () => resolve(null);
    } catch (err) {
      console.warn("[storage] IndexedDB unavailable, documents will not be kept:", err);
      resolve(null);
    }
  });
  return opening;
}

/** Runs `work` in one transaction and waits until it is written. Never throws. */
async function write(stores: string[], work: (tx: IDBTransaction) => void): Promise<void> {
  const db = await database();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(stores, "readwrite");
      work(tx);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => {
        // e.g. the device is out of storage: the page keeps working without it.
        console.warn("[storage] could not save:", tx.error);
        resolve();
      };
    } catch (err) {
      console.warn("[storage] could not save:", err);
      resolve();
    }
  });
}

function readAll<T>(tx: IDBTransaction, store: string): Promise<Map<string, T>> {
  return new Promise((resolve, reject) => {
    const result = new Map<string, T>();
    const request = tx.objectStore(store).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve(result);
      result.set(String(cursor.key), cursor.value as T);
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

export function toStoredDetails(doc: DocumentEntry, order: number): StoredDetails {
  const { file: _file, previewUrl: _previewUrl, retry: _retry, ...details } = doc;
  return { ...details, order };
}

/**
 * Turns saved records back into list entries. Documents that were being
 * read when the page closed are read again; saved values that no longer
 * match the current format are not trusted, and the document is read again.
 * Returns the entries (without preview URLs) and the ids to read again.
 */
export function fromStored(
  details: StoredDetails[],
  files: Map<string, Blob>,
): { documents: Omit<DocumentEntry, "previewUrl">[]; toRead: string[] } {
  const documents: Omit<DocumentEntry, "previewUrl">[] = [];
  const toRead: string[] = [];
  for (const saved of [...details].sort((a, b) => a.order - b.order)) {
    const file = files.get(saved.id);
    if (!file) continue; // the file was not saved (e.g. storage full): nothing to show
    const { order: _order, ...rest } = saved;
    let status: DocumentStatus = rest.status;
    let extracted = rest.extracted;
    let invoice = rest.invoice;
    if (status === "ready") {
      const extractedOk = invoiceSchema.safeParse(extracted);
      const invoiceOk = invoiceSchema.safeParse(invoice);
      if (extractedOk.success && invoiceOk.success) {
        extracted = extractedOk.data;
        invoice = invoiceOk.data;
      } else {
        status = "waiting";
        extracted = invoice = null;
      }
    }
    if (status === "waiting" || status === "processing") {
      status = "waiting";
      toRead.push(saved.id);
    }
    // Documents saved before names existed have none: they get the automatic one.
    const name = typeof rest.name === "string" ? rest.name : "";
    documents.push({ ...rest, name, file, status, extracted, invoice, error: status === "failed" ? rest.error : "", retry: null });
  }
  return { documents, toRead };
}

/** Everything kept from earlier visits, oldest first. */
export async function loadDocuments(): Promise<{
  documents: Omit<DocumentEntry, "previewUrl">[];
  toRead: string[];
  selectedId: string | null;
}> {
  const empty = { documents: [], toRead: [], selectedId: null };
  const db = await database();
  if (!db) return empty;
  try {
    const tx = db.transaction([FILES, DETAILS, SETTINGS], "readonly");
    const [files, details, settings] = await Promise.all([
      readAll<StoredFile>(tx, FILES),
      readAll<StoredDetails>(tx, DETAILS),
      readAll<unknown>(tx, SETTINGS),
    ]);
    const selected = settings.get("selectedId");
    const blobs = new Map([...files].map(([id, f]) => [id, new Blob([f.bytes], { type: f.type })]));
    return { ...fromStored([...details.values()], blobs), selectedId: typeof selected === "string" ? selected : null };
  } catch (err) {
    console.warn("[storage] could not load the saved documents:", err);
    return empty;
  }
}

/** Saves run one after the other, so a quick add-then-remove is saved in order. */
let queue: Promise<void> = Promise.resolve();

/**
 * Saves what changed between two versions of the list: new files once,
 * details of changed documents, and deletes removed ones.
 */
export function saveChanges(
  before: DocumentEntry[],
  after: DocumentEntry[],
  selectedId: string | null,
): Promise<void> {
  // A failed save must not stop the ones after it.
  queue = queue.then(() => save(before, after, selectedId)).catch((err) => console.warn("[storage] could not save:", err));
  return queue;
}

async function save(before: DocumentEntry[], after: DocumentEntry[], selectedId: string | null): Promise<void> {
  const previous = new Map(before.map((doc) => [doc.id, doc]));
  const kept = new Set(after.map((doc) => doc.id));
  // Read new files first: a transaction closes if it waits for anything else.
  const added = after.filter((doc) => !previous.has(doc.id));
  const files: [string, StoredFile][] = [];
  for (const doc of added) {
    try {
      files.push([doc.id, { bytes: await doc.file.arrayBuffer(), type: doc.file.type }]);
    } catch (err) {
      // e.g. Safari can't read a picked file while the page is closing: this
      // document stays on the page but is not kept; the others still are.
      console.warn("[storage] could not keep a file:", err);
    }
  }
  await write([FILES, DETAILS, SETTINGS], (tx) => {
    for (const [id, file] of files) tx.objectStore(FILES).put(file, id);
    after.forEach((doc, order) => {
      const old = previous.get(doc.id);
      if (old !== doc || before.indexOf(old) !== order) {
        tx.objectStore(DETAILS).put(toStoredDetails(doc, order), doc.id);
      }
    });
    for (const doc of before) {
      if (kept.has(doc.id)) continue;
      tx.objectStore(FILES).delete(doc.id);
      tx.objectStore(DETAILS).delete(doc.id);
    }
    tx.objectStore(SETTINGS).put(selectedId, "selectedId");
  });
}

/** Deletes every kept document ("Clear all"). */
export function clearDocuments(): Promise<void> {
  queue = queue
    .then(() =>
      write([FILES, DETAILS, SETTINGS], (tx) => {
        tx.objectStore(FILES).clear();
        tx.objectStore(DETAILS).clear();
        tx.objectStore(SETTINGS).clear();
      }),
    )
    .catch((err) => console.warn("[storage] could not clear:", err));
  return queue;
}
