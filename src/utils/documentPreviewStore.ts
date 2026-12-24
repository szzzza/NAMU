export interface DocumentPreviewItem {
  /** Human-readable original filename (with extension when known). */
  name?: string;
  /** Optional subtitle shown beside/under filename if helpful. */
  subtitle?: string;
  /** MIME type when known (e.g. 'application/pdf', 'image/jpeg'). */
  mimeType?: string;
  /** Google Drive file ID (loaded via Bearer-authenticated API as Blob). */
  driveFileId?: string;
  /** Protected API URL, Drive file URL, data: URL, blob: URL, or direct file URL. */
  url?: string;
  /** Local Blob or File object (e.g. generated PDF or uploaded file). */
  blob?: Blob;
  /** Optional fallback download/external URL if Drive ID fails. */
  fallbackUrl?: string;
  /** When true, shows non-previewable notice + download button only. */
  downloadOnly?: boolean;
  /** When false, hides download button (e.g. preview-only template). Defaults to true. */
  allowDownload?: boolean;
}

export interface DocumentPreviewState {
  isOpen: boolean;
  items: DocumentPreviewItem[];
  initialIndex: number;
}

type Listener = (state: DocumentPreviewState) => void;

const listeners = new Set<Listener>();

let currentState: DocumentPreviewState = {
  isOpen: false,
  items: [],
  initialIndex: 0,
};

function emit() {
  for (const listener of listeners) {
    listener(currentState);
  }
}

export function getDocumentPreviewState(): DocumentPreviewState {
  return currentState;
}

export function subscribeDocumentPreview(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openDocumentPreview(
  items: DocumentPreviewItem | DocumentPreviewItem[],
  initialIndex = 0
): void {
  const list = (Array.isArray(items) ? items : [items]).filter(Boolean);
  if (list.length === 0) return;
  const clampedIndex = Math.max(0, Math.min(initialIndex, list.length - 1));
  currentState = {
    isOpen: true,
    items: list,
    initialIndex: clampedIndex,
  };
  emit();
}

export function closeDocumentPreview(): void {
  if (!currentState.isOpen) return;
  currentState = {
    isOpen: false,
    items: [],
    initialIndex: 0,
  };
  emit();
}
