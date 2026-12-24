export const UPLOAD_REQUEST_TIMEOUT_MS = 90_000;
export const FOLDER_REQUEST_TIMEOUT_MS = 45_000;

/**
 * Tracks monotonic byte-weighted upload progress (0~100%) across ALL queued files
 * in a single save operation.
 *
 * - Never resets to 0 between files.
 * - Caps upload progress at 99% so 100% is ONLY emitted when markComplete() is
 *   called after Firestore record/metadata saving completes.
 */
export class ByteProgressTracker {
  private readonly weights: number[];
  private readonly loadedFractions: number[];
  private readonly totalWeight: number;
  private maxEmitted = 0;
  private readonly onUpdate?: (percent: number) => void;
  private readonly maxBeforeComplete: number;

  constructor(
    fileSizes: number[],
    onUpdate?: (percent: number) => void,
    options?: { maxBeforeComplete?: number }
  ) {
    this.weights = fileSizes.map((size) => (size > 0 ? size : 1));
    this.loadedFractions = fileSizes.map(() => 0);
    this.totalWeight = this.weights.reduce((acc, w) => acc + w, 0) || 1;
    this.onUpdate = onUpdate;
    this.maxBeforeComplete = options?.maxBeforeComplete ?? 99;
  }

  /**
   * Returns total count of tracked file slots.
   */
  get fileCount(): number {
    return this.weights.length;
  }

  /**
   * Dynamically registers an additional file slot and returns its index.
   * Useful when orchestrating multiple upload batches inside one Save action.
   */
  addSlot(fileSize: number): number {
    // Recompute is avoided if caller registers all slots upfront via constructor.
    const idx = this.weights.length;
    this.weights.push(fileSize > 0 ? fileSize : 1);
    this.loadedFractions.push(0);
    return idx;
  }

  /**
   * Update progress for a specific file slot (accepts 0~100 percentage).
   */
  updateFilePercent(fileIndex: number, percent0to100: number): number {
    if (fileIndex < 0 || fileIndex >= this.loadedFractions.length) {
      return this.maxEmitted;
    }
    const clampedFraction = Math.max(0, Math.min(1, percent0to100 / 100));
    if (clampedFraction > this.loadedFractions[fileIndex]) {
      this.loadedFractions[fileIndex] = clampedFraction;
    }
    const totalLoaded = this.weights.reduce(
      (sum, weight, idx) => sum + weight * this.loadedFractions[idx],
      0
    );
    const totalWeight = this.weights.reduce((sum, w) => sum + w, 0) || this.totalWeight;
    const rawPct = Math.round((totalLoaded / totalWeight) * this.maxBeforeComplete);
    const nextPct = Math.min(this.maxBeforeComplete, Math.max(this.maxEmitted, rawPct));
    if (nextPct !== this.maxEmitted) {
      this.maxEmitted = nextPct;
      this.onUpdate?.(nextPct);
    }
    return this.maxEmitted;
  }

  /**
   * Marks a specific file slot as 100% uploaded.
   */
  markFileUploaded(fileIndex: number): number {
    return this.updateFilePercent(fileIndex, 100);
  }

  /**
   * Returns current emitted percentage.
   */
  get currentPercent(): number {
    return this.maxEmitted;
  }

  /**
   * Marks the entire save + DB persistence operation complete and emits 100%.
   */
  markComplete(): void {
    this.maxEmitted = 100;
    this.onUpdate?.(100);
  }
}

/**
 * Wraps an async promise with a timeout so hung requests never permanently lock the UI.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage = "요청 시간이 초과되었습니다. 네트워크 상태를 확인하고 다시 시도해 주세요."
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(timeoutMessage));
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Creates a fetch AbortSignal that aborts automatically after timeoutMs,
 * optionally chained with an external AbortSignal.
 */
export function createTimeoutSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    },
    didTimeout: () => timedOut,
  };
}
