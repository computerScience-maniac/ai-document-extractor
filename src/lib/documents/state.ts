import type { Invoice } from "@/lib/invoice/schema";

/**
 * The list of documents on the page and what happens to each one.
 *
 * The list is also kept in this browser (see storage.ts), so a reload or a
 * closed tab loses nothing; "Clear all" empties it.
 */

export type DocumentStatus = "waiting" | "processing" | "ready" | "failed";

export interface DocumentEntry {
  id: string;
  fileName: string;
  /**
   * The name the reviewer gave the document; empty for the automatic one
   * (see documentName in names.ts).
   */
  name: string;
  /** Identifies the file's content, to spot the same file added twice. */
  fingerprint: string;
  /** The file itself, kept so a failed extraction can be retried. */
  file: Blob;
  /** Local `blob:` URL used to show the document next to its fields. */
  previewUrl: string;
  previewKind: "pdf" | "image";
  status: DocumentStatus;
  /** Why it failed, written for the visitor. Empty unless status is "failed". */
  error: string;
  /** Whether trying again could help (it cannot for an unsupported file). */
  canRetry: boolean;
  /** The values as the AI read them, kept so edits can be undone. */
  extracted: Invoice | null;
  /** The current values, including the reviewer's corrections. */
  invoice: Invoice | null;
  /**
   * While the AI is busy: which automatic try comes next, e.g. 2 of 3.
   * Null when the document is not waiting for an automatic retry.
   */
  retry: { attempt: number; of: number } | null;
}

export interface DocumentsState {
  documents: DocumentEntry[];
  /** The document shown in the review screen. */
  selectedId: string | null;
}

export type DocumentsAction =
  | { type: "added"; documents: DocumentEntry[] }
  | { type: "started"; id: string }
  | { type: "succeeded"; id: string; invoice: Invoice }
  | { type: "failed"; id: string; error: string; canRetry: boolean }
  | { type: "retried"; id: string }
  | { type: "edited"; id: string; invoice: Invoice }
  | { type: "reverted"; id: string }
  /** The reviewer renamed the document; an empty name goes back to the automatic one. */
  | { type: "renamed"; id: string; name: string }
  | { type: "selected"; id: string }
  | { type: "removed"; id: string }
  /** The AI was busy: wait, then try again automatically. */
  | { type: "retrying"; id: string; attempt: number; of: number }
  /** Documents kept in the browser from an earlier visit, put back in the list. */
  | { type: "restored"; documents: DocumentEntry[]; selectedId: string | null }
  | { type: "cleared" };

export const initialDocumentsState: DocumentsState = { documents: [], selectedId: null };

let lastId = 0;
/**
 * Ids stay unique across visits, since documents are kept between them.
 * (crypto.randomUUID would do, but it needs https, and the phone test page is http.)
 */
const session = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * A new list entry. A file that is already known to be unusable
 * (`error` given) starts as failed and is never sent to the server.
 */
export function createEntry(options: {
  file: Blob;
  fileName: string;
  fingerprint?: string;
  previewUrl: string;
  error?: string | null;
}): DocumentEntry {
  const { file, fileName, fingerprint = "", previewUrl, error } = options;
  lastId += 1;
  return {
    id: `doc-${session}-${lastId}`,
    fileName,
    name: "",
    fingerprint,
    file,
    previewUrl,
    previewKind: fileName.toLowerCase().endsWith(".pdf") ? "pdf" : "image",
    status: error ? "failed" : "waiting",
    error: error ?? "",
    canRetry: false,
    extracted: null,
    invoice: null,
    retry: null,
  };
}

export function documentsReducer(state: DocumentsState, action: DocumentsAction): DocumentsState {
  switch (action.type) {
    case "added":
      if (action.documents.length === 0) return state;
      return {
        documents: [...state.documents, ...action.documents],
        // Show what the visitor just added.
        selectedId: action.documents[0].id,
      };

    case "started":
      return update(state, action.id, () => ({ status: "processing", error: "" }));

    case "retrying":
      return update(state, action.id, () => ({
        status: "waiting",
        retry: { attempt: action.attempt, of: action.of },
      }));

    case "restored": {
      if (action.documents.length === 0) return state;
      const known = new Set(state.documents.map((doc) => doc.id));
      const documents = [...action.documents.filter((doc) => !known.has(doc.id)), ...state.documents];
      const selectedId =
        state.selectedId ??
        (documents.some((doc) => doc.id === action.selectedId) ? action.selectedId : documents[0]?.id ?? null);
      return { documents, selectedId };
    }

    case "cleared":
      return initialDocumentsState;

    case "succeeded":
      return update(state, action.id, () => ({
        status: "ready",
        extracted: action.invoice,
        invoice: action.invoice,
        retry: null,
      }));

    case "failed":
      return update(state, action.id, () => ({
        status: "failed",
        error: action.error,
        canRetry: action.canRetry,
        retry: null,
      }));

    case "retried":
      return update(state, action.id, () => ({ status: "waiting", error: "", retry: null }));

    case "edited":
      return update(state, action.id, () => ({ invoice: action.invoice }));

    case "reverted":
      return update(state, action.id, (doc) => ({ invoice: doc.extracted }));

    case "renamed":
      return update(state, action.id, () => ({ name: action.name.trim() }));

    case "selected":
      return { ...state, selectedId: action.id };

    case "removed": {
      const index = state.documents.findIndex((doc) => doc.id === action.id);
      if (index === -1) return state;
      const documents = state.documents.filter((doc) => doc.id !== action.id);
      if (state.selectedId !== action.id) return { ...state, documents };
      // Select the neighbour, so the review screen does not go blank.
      const neighbour = documents[Math.min(index, documents.length - 1)];
      return { documents, selectedId: neighbour?.id ?? null };
    }
  }
}

/** Changes one document. Actions about a removed document are ignored. */
function update(
  state: DocumentsState,
  id: string,
  change: (doc: DocumentEntry) => Partial<DocumentEntry>,
): DocumentsState {
  if (!state.documents.some((doc) => doc.id === id)) return state;
  return {
    ...state,
    documents: state.documents.map((doc) => (doc.id === id ? { ...doc, ...change(doc) } : doc)),
  };
}
