import { 
  DocumentReference, 
  Query, 
  getDoc, 
  getDocs, 
  onSnapshot, 
  DocumentSnapshot, 
  QuerySnapshot,
  Unsubscribe 
} from 'firebase/firestore';

export type ReadOperationType = 
  | 'CACHE_HIT'
  | 'INFLIGHT_SHARED'
  | 'LISTENER_ACTIVE'
  | 'DOC_FETCH'
  | 'QUERY_FETCH'
  | 'LISTENER_INITIAL'
  | 'LISTENER_UPDATE';

export interface ReadDiagnosticsEntry {
  id: string;
  queryKey: string;
  source: string;
  screen?: string;
  type: ReadOperationType;
  cacheHit: boolean;
  estimatedReads: number;
  timestamp: number;
  details?: string;
}

export interface CacheEntry<T = any> {
  data: T;
  timestamp: number;
  expiresAt: number; // 0 for session-permanent until invalidated
  docCount: number;
  queryKey: string;
}

interface ActiveListener {
  queryKey: string;
  unsubscribe: Unsubscribe;
  callbacks: Set<(data: any) => void>;
  errorCallbacks: Set<(err: any) => void>;
  refCount: number;
  startedAt: number;
  lastDocCount: number;
  isSessionPersistent: boolean;
}

export interface FetchOptions {
  source?: string;
  screen?: string;
  ttlMs?: number; // 0 = session permanent
  forceRefresh?: boolean;
}

export interface ListenerOptions {
  source?: string;
  screen?: string;
  isSessionPersistent?: boolean;
}

export const SCREEN_READ_BUDGETS: Record<string, number> = {
  Dashboard: 100,
  CustomerList: 30,
  TaskList: 30,
  Finance: 100,
  ForeignJobSeekers: 30,
  ImmigrationTasks: 50,
  General: 50,
};

class FirestoreReadManager {
  private cacheMap = new Map<string, CacheEntry>();
  private inflightMap = new Map<string, Promise<any>>();
  private listenerRegistry = new Map<string, ActiveListener>();
  private diagnosticsLog: ReadDiagnosticsEntry[] = [];
  private maxLogEntries = 300;

  private totalEstimatedReads = 0;
  private screenEstimatedReads: Record<string, number> = {};
  private currentScreen = 'General';
  private warnedScreens = new Set<string>();

  private diagnosticsListeners = new Set<(total: number, lastEntry?: ReadDiagnosticsEntry) => void>();

  constructor() {
    // Restore session count if available for diagnostics
    try {
      if (typeof sessionStorage !== 'undefined') {
        const savedCount = sessionStorage.getItem('namu_estimated_reads_count');
        if (savedCount) {
          this.totalEstimatedReads = Number(savedCount) || 0;
        }
      }
    } catch {}
  }

  /**
   * Sets current active screen for budget tracking and diagnostics tagging
   */
  public setScreen(screenName: string): void {
    if (!screenName) return;
    this.currentScreen = screenName;
    if (!this.screenEstimatedReads[screenName]) {
      this.screenEstimatedReads[screenName] = 0;
    }
  }

  public getScreen(): string {
    return this.currentScreen;
  }

  /**
   * Logs a diagnostic entry and updates estimated read counters
   */
  public recordDiagnostics(entry: Omit<ReadDiagnosticsEntry, 'id' | 'timestamp'>): void {
    const screen = entry.screen || this.currentScreen;
    const fullEntry: ReadDiagnosticsEntry = {
      ...entry,
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      screen,
      timestamp: Date.now(),
    };

    if (entry.estimatedReads > 0) {
      this.totalEstimatedReads += entry.estimatedReads;
      this.screenEstimatedReads[screen] = (this.screenEstimatedReads[screen] || 0) + entry.estimatedReads;

      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('namu_estimated_reads_count', String(this.totalEstimatedReads));
        }
      } catch {}

      // Check Budget Warning in development
      const budget = SCREEN_READ_BUDGETS[screen] || SCREEN_READ_BUDGETS.General;
      if (
        this.screenEstimatedReads[screen] > budget &&
        !this.warnedScreens.has(screen)
      ) {
        this.warnedScreens.add(screen);
        console.warn(
          `%c[Firestore Read Warning] Screen: ${screen} | Estimated Reads: ${this.screenEstimatedReads[screen]} (Budget: ${budget})`,
          'background: #fee2e2; color: #b91c1c; font-weight: bold; padding: 2px 6px; border-radius: 4px;'
        );
      }
    }

    this.diagnosticsLog.unshift(fullEntry);
    if (this.diagnosticsLog.length > this.maxLogEntries) {
      this.diagnosticsLog.pop();
    }

    // Notify UI subscribers
    this.diagnosticsListeners.forEach(listener => {
      try {
        listener(this.totalEstimatedReads, fullEntry);
      } catch {}
    });

    // Development Console Log for non-cached reads
    if (process.env.NODE_ENV !== 'production' && entry.estimatedReads > 0) {
      console.debug(
        `[FirestoreReadManager] [${entry.type}] ${entry.queryKey} | Reads: +${entry.estimatedReads} (Total: ${this.totalEstimatedReads}) | Source: ${entry.source} (${screen})`
      );
    }
  }

  /**
   * Get single document with memory cache, in-flight deduplication, and read tracking
   */
  public async getDocOrFetch<T = any>(
    queryKey: string,
    docRef: DocumentReference,
    options?: FetchOptions
  ): Promise<T | null> {
    const source = options?.source || 'unknown';
    const screen = options?.screen || this.currentScreen;
    const now = Date.now();

    // 1. Check if an active collection listener already contains this document in memory
    const parts = queryKey.split(':');
    const colName = parts[0];
    const docId = parts.slice(1).join(':');

    if (colName && docId) {
      const parentListKey = `${colName}:list`;
      if (this.cacheMap.has(parentListKey)) {
        const listData = this.cacheMap.get(parentListKey)!.data;
        if (Array.isArray(listData)) {
          const matched = listData.find((item: any) => item?.id === docId);
          if (matched) {
            this.recordDiagnostics({
              queryKey,
              source,
              screen,
              type: 'CACHE_HIT',
              cacheHit: true,
              estimatedReads: 0,
              details: `Found in active live ${parentListKey} memory state`,
            });
            return matched as T;
          }
        }
      }
    }

    // 2. Check Memory Cache
    if (!options?.forceRefresh && this.cacheMap.has(queryKey)) {
      const cached = this.cacheMap.get(queryKey)!;
      if (cached.expiresAt === 0 || cached.expiresAt > now) {
        this.recordDiagnostics({
          queryKey,
          source,
          screen,
          type: 'CACHE_HIT',
          cacheHit: true,
          estimatedReads: 0,
          details: 'Retrieved from session memory cache',
        });
        return cached.data as T;
      } else {
        this.cacheMap.delete(queryKey);
      }
    }

    // 3. Check In-Flight Promise (deduplicate simultaneous requests)
    if (this.inflightMap.has(queryKey)) {
      this.recordDiagnostics({
        queryKey,
        source,
        screen,
        type: 'INFLIGHT_SHARED',
        cacheHit: true,
        estimatedReads: 0,
        details: 'Shared active in-flight fetch promise',
      });
      return await this.inflightMap.get(queryKey);
    }

    // 4. Perform Actual Firestore Read
    const fetchPromise = (async () => {
      try {
        const snap: DocumentSnapshot = await getDoc(docRef);
        const exists = snap.exists();
        const data = exists ? ({ id: snap.id, ...(snap.data() as any) } as T) : null;
        const reads = exists ? 1 : 0;

        // Default TTL 5 minutes for one-off doc fetches so it never stays stale
        const ttl = options?.ttlMs ?? 5 * 60 * 1000;
        const expiresAt = ttl > 0 ? Date.now() + ttl : 0;
        this.cacheMap.set(queryKey, {
          data,
          timestamp: Date.now(),
          expiresAt,
          docCount: reads,
          queryKey,
        });

        this.recordDiagnostics({
          queryKey,
          source,
          screen,
          type: 'DOC_FETCH',
          cacheHit: false,
          estimatedReads: reads,
          details: exists ? `Doc fetched: ${snap.id}` : 'Doc not found (0 read cost)',
        });

        return data;
      } finally {
        this.inflightMap.delete(queryKey);
      }
    })();

    this.inflightMap.set(queryKey, fetchPromise);
    return await fetchPromise;
  }

  /**
   * Get query documents with memory cache, in-flight deduplication, and read tracking
   */
  public async getQueryOrFetch<T = any>(
    queryKey: string,
    queryRef: Query,
    options?: FetchOptions
  ): Promise<T[]> {
    const source = options?.source || 'unknown';
    const screen = options?.screen || this.currentScreen;
    const now = Date.now();

    // 1. Check Memory Cache
    if (!options?.forceRefresh && this.cacheMap.has(queryKey)) {
      const cached = this.cacheMap.get(queryKey)!;
      if (cached.expiresAt === 0 || cached.expiresAt > now) {
        this.recordDiagnostics({
          queryKey,
          source,
          screen,
          type: 'CACHE_HIT',
          cacheHit: true,
          estimatedReads: 0,
          details: `Retrieved ${cached.docCount} docs from cache`,
        });
        return cached.data as T[];
      } else {
        this.cacheMap.delete(queryKey);
      }
    }

    // 2. Check In-Flight Promise
    if (this.inflightMap.has(queryKey)) {
      this.recordDiagnostics({
        queryKey,
        source,
        screen,
        type: 'INFLIGHT_SHARED',
        cacheHit: true,
        estimatedReads: 0,
        details: 'Shared active in-flight query promise',
      });
      return await this.inflightMap.get(queryKey);
    }

    // 3. Perform Actual Firestore Query Read
    const fetchPromise = (async () => {
      try {
        const snap: QuerySnapshot = await getDocs(queryRef);
        const docs = snap.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as T));
        const reads = snap.docs.length;

        const expiresAt = options?.ttlMs ? Date.now() + options.ttlMs : 0;
        this.cacheMap.set(queryKey, {
          data: docs,
          timestamp: Date.now(),
          expiresAt,
          docCount: reads,
          queryKey,
        });

        this.recordDiagnostics({
          queryKey,
          source,
          screen,
          type: 'QUERY_FETCH',
          cacheHit: false,
          estimatedReads: reads,
          details: `Query returned ${reads} docs`,
        });

        return docs;
      } finally {
        this.inflightMap.delete(queryKey);
      }
    })();

    this.inflightMap.set(queryKey, fetchPromise);
    return await fetchPromise;
  }

  /**
   * Real-time listener registration with singleton registry and listener reuse
   */
  public registerQueryListener<T = any>(
    queryKey: string,
    queryRef: Query,
    onData: (docs: T[]) => void,
    onError?: (err: any) => void,
    options?: ListenerOptions
  ): () => void {
    const source = options?.source || 'unknown';
    const screen = options?.screen || this.currentScreen;
    const isSessionPersistent = options?.isSessionPersistent ?? true;

    // 1. If Listener is already active in registry, reuse it!
    if (this.listenerRegistry.has(queryKey)) {
      const active = this.listenerRegistry.get(queryKey)!;
      active.refCount += 1;
      active.callbacks.add(onData);
      if (onError) active.errorCallbacks.add(onError);

      this.recordDiagnostics({
        queryKey,
        source,
        screen,
        type: 'LISTENER_ACTIVE',
        cacheHit: true,
        estimatedReads: 0,
        details: `Reused active listener (refCount: ${active.refCount})`,
      });

      // Immediately provide current cached data if present
      if (this.cacheMap.has(queryKey)) {
        try {
          onData(this.cacheMap.get(queryKey)!.data);
        } catch {}
      }

      return () => {
        active.refCount = Math.max(0, active.refCount - 1);
        active.callbacks.delete(onData);
        if (onError) active.errorCallbacks.delete(onError);
        if (!active.isSessionPersistent && active.refCount === 0) {
          if (this.listenerRegistry.get(queryKey) === active) {
            try { active.unsubscribe(); } catch {}
            this.listenerRegistry.delete(queryKey);
          }
        }
      };
    }

    // 2. Create new Singleton Firestore Listener
    let isInitialSnapshot = true;
    const callbacks = new Set<(data: any) => void>();
    callbacks.add(onData);
    const errorCallbacks = new Set<(err: any) => void>();
    if (onError) errorCallbacks.add(onError);

    let failedDuringInit = false;
    let unsub: Unsubscribe = () => {};

    unsub = onSnapshot(
      queryRef,
      (snap: QuerySnapshot) => {
        const docs = snap.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as T));
        const count = isInitialSnapshot ? snap.docs.length : snap.docChanges().length;

        this.cacheMap.set(queryKey, {
          data: docs,
          timestamp: Date.now(),
          expiresAt: 0,
          docCount: snap.docs.length,
          queryKey,
        });

        // Auto-sync individual document caches for live collection listeners
        const colPrefix = queryKey.split(':')[0];
        if (colPrefix && ['tasks', 'customers', 'jobseekers', 'users'].includes(colPrefix)) {
          docs.forEach((d: any) => {
            if (d?.id) {
              this.cacheMap.set(`${colPrefix}:${d.id}`, {
                data: d,
                timestamp: Date.now(),
                expiresAt: 0,
                docCount: 1,
                queryKey: `${colPrefix}:${d.id}`,
              });
            }
          });
        }

        this.recordDiagnostics({
          queryKey,
          source,
          screen,
          type: isInitialSnapshot ? 'LISTENER_INITIAL' : 'LISTENER_UPDATE',
          cacheHit: false,
          estimatedReads: count,
          details: isInitialSnapshot
            ? `Initial snapshot loaded ${snap.docs.length} docs`
            : `Snapshot update: ${count} doc changes`,
        });

        isInitialSnapshot = false;

        callbacks.forEach(cb => {
          try {
            cb(docs);
          } catch (e) {
            console.error('[FirestoreReadManager] Listener callback error:', e);
          }
        });
      },
      (error) => {
        console.error(`[FirestoreReadManager] Listener error on ${queryKey}:`, error);
        failedDuringInit = true;
        const current = this.listenerRegistry.get(queryKey);
        if (current && current.callbacks === callbacks) {
          this.listenerRegistry.delete(queryKey);
        }
        try {
          unsub();
        } catch (unsubErr) {
          console.warn(`[FirestoreReadManager] Failed to unsubscribe errored listener ${queryKey}:`, unsubErr);
        }
        errorCallbacks.forEach(errCb => {
          try { errCb(error); } catch {}
        });
      }
    );

    const activeListener: ActiveListener = {
      queryKey,
      unsubscribe: unsub,
      callbacks,
      errorCallbacks,
      refCount: 1,
      startedAt: Date.now(),
      lastDocCount: 0,
      isSessionPersistent,
    };

    if (!failedDuringInit) {
      this.listenerRegistry.set(queryKey, activeListener);
    }

    return () => {
      activeListener.refCount = Math.max(0, activeListener.refCount - 1);
      activeListener.callbacks.delete(onData);
      if (onError) activeListener.errorCallbacks.delete(onError);
      if (!activeListener.isSessionPersistent && activeListener.refCount === 0) {
        if (this.listenerRegistry.get(queryKey) === activeListener) {
          try { activeListener.unsubscribe(); } catch {}
          this.listenerRegistry.delete(queryKey);
        }
      }
    };
  }

  /**
   * Single document real-time listener registration
   */
  public registerDocListener<T = any>(
    queryKey: string,
    docRef: DocumentReference,
    onData: (data: T | null) => void,
    onError?: (err: any) => void,
    options?: ListenerOptions
  ): () => void {
    const source = options?.source || 'unknown';
    const screen = options?.screen || this.currentScreen;
    const isSessionPersistent = options?.isSessionPersistent ?? false;

    if (this.listenerRegistry.has(queryKey)) {
      const active = this.listenerRegistry.get(queryKey)!;
      active.refCount += 1;
      active.callbacks.add(onData);
      if (onError) active.errorCallbacks.add(onError);

      this.recordDiagnostics({
        queryKey,
        source,
        screen,
        type: 'LISTENER_ACTIVE',
        cacheHit: true,
        estimatedReads: 0,
        details: `Reused active doc listener (refCount: ${active.refCount})`,
      });

      if (this.cacheMap.has(queryKey)) {
        try {
          onData(this.cacheMap.get(queryKey)!.data);
        } catch {}
      }

      return () => {
        active.refCount = Math.max(0, active.refCount - 1);
        active.callbacks.delete(onData);
        if (onError) active.errorCallbacks.delete(onError);
        if (!active.isSessionPersistent && active.refCount === 0) {
          if (this.listenerRegistry.get(queryKey) === active) {
            try { active.unsubscribe(); } catch {}
            this.listenerRegistry.delete(queryKey);
          }
        }
      };
    }

    let isInitial = true;
    const callbacks = new Set<(data: any) => void>();
    callbacks.add(onData);
    const errorCallbacks = new Set<(err: any) => void>();
    if (onError) errorCallbacks.add(onError);

    let failedDuringInit = false;
    let unsub: Unsubscribe = () => {};

    unsub = onSnapshot(
      docRef,
      (snap: DocumentSnapshot) => {
        const exists = snap.exists();
        const data = exists ? ({ id: snap.id, ...(snap.data() as any) } as T) : null;
        const count = isInitial ? (exists ? 1 : 0) : 1;

        this.cacheMap.set(queryKey, {
          data,
          timestamp: Date.now(),
          expiresAt: 0,
          docCount: exists ? 1 : 0,
          queryKey,
        });

        this.recordDiagnostics({
          queryKey,
          source,
          screen,
          type: isInitial ? 'LISTENER_INITIAL' : 'LISTENER_UPDATE',
          cacheHit: false,
          estimatedReads: count,
          details: isInitial ? (exists ? 'Initial doc snapshot' : 'Doc not found') : 'Doc snapshot update',
        });

        isInitial = false;

        callbacks.forEach(cb => {
          try { cb(data); } catch {}
        });
      },
      (error) => {
        console.error(`[FirestoreReadManager] Doc listener error on ${queryKey}:`, error);
        failedDuringInit = true;
        const current = this.listenerRegistry.get(queryKey);
        if (current && current.callbacks === callbacks) {
          this.listenerRegistry.delete(queryKey);
        }
        try {
          unsub();
        } catch (unsubErr) {
          console.warn(`[FirestoreReadManager] Failed to unsubscribe errored doc listener ${queryKey}:`, unsubErr);
        }
        errorCallbacks.forEach(errCb => {
          try { errCb(error); } catch {}
        });
      }
    );

    const activeListener: ActiveListener = {
      queryKey,
      unsubscribe: unsub,
      callbacks,
      errorCallbacks,
      refCount: 1,
      startedAt: Date.now(),
      lastDocCount: 1,
      isSessionPersistent,
    };

    if (!failedDuringInit) {
      this.listenerRegistry.set(queryKey, activeListener);
    }

    return () => {
      activeListener.refCount = Math.max(0, activeListener.refCount - 1);
      activeListener.callbacks.delete(onData);
      if (onError) activeListener.errorCallbacks.delete(onError);
      if (!activeListener.isSessionPersistent && activeListener.refCount === 0) {
        if (this.listenerRegistry.get(queryKey) === activeListener) {
          try { activeListener.unsubscribe(); } catch {}
          this.listenerRegistry.delete(queryKey);
        }
      }
    };
  }

  /**
   * Invalidate memory cache by exact key or prefix
   */
  public invalidate(keyOrPrefix: string): void {
    if (!keyOrPrefix) return;
    const keysToDelete: string[] = [];
    this.cacheMap.forEach((_, key) => {
      if (key === keyOrPrefix || key.startsWith(keyOrPrefix)) {
        keysToDelete.push(key);
      }
    });
    keysToDelete.forEach(k => this.cacheMap.delete(k));
  }

  /**
   * Notify that a document has been created, updated, or deleted locally
   * Ensures instant cache freshness without waiting for round-trips
   */
  public notifyDocChanged(collectionName: string, docId: string, updatedData?: any): void {
    if (!collectionName || !docId) return;
    const docKey = `${collectionName}:${docId}`;

    if (updatedData) {
      this.cacheMap.set(docKey, {
        data: updatedData,
        timestamp: Date.now(),
        expiresAt: 0,
        docCount: 1,
        queryKey: docKey,
      });
    } else {
      this.cacheMap.delete(docKey);
    }
  }

  /**
   * Set cached data directly (e.g. from existing session collections)
   */
  public setCachedData<T = any>(queryKey: string, data: T, docCount: number = 1): void {
    this.cacheMap.set(queryKey, {
      data,
      timestamp: Date.now(),
      expiresAt: 0,
      docCount,
      queryKey,
    });
  }

  /**
   * Check if cache has key
   */
  public hasCachedData(queryKey: string): boolean {
    if (!this.cacheMap.has(queryKey)) return false;
    const item = this.cacheMap.get(queryKey)!;
    if (item.expiresAt > 0 && item.expiresAt <= Date.now()) {
      this.cacheMap.delete(queryKey);
      return false;
    }
    return true;
  }

  public getCachedData<T = any>(queryKey: string): T | null {
    if (!this.hasCachedData(queryKey)) return null;
    return this.cacheMap.get(queryKey)!.data as T;
  }

  public getCacheTimestamp(queryKey: string): number | null {
    if (!this.hasCachedData(queryKey)) return null;
    return this.cacheMap.get(queryKey)!.timestamp;
  }

  /**
   * Complete cleanup of all listeners on user logout
   */
  public cleanupSessionListeners(): void {
    this.listenerRegistry.forEach(active => {
      try {
        active.unsubscribe();
      } catch (e) {
        console.warn('[FirestoreReadManager] Listener cleanup error:', e);
      }
    });
    this.listenerRegistry.clear();
    this.cacheMap.clear();
    this.inflightMap.clear();
    this.screenEstimatedReads = {};
    this.warnedScreens.clear();
  }

  /**
   * Diagnostics accessors
   */
  public getEstimatedReads(): number {
    return this.totalEstimatedReads;
  }

  public getScreenReads(screen: string): number {
    return this.screenEstimatedReads[screen] || 0;
  }

  public getDiagnosticsLog(): ReadDiagnosticsEntry[] {
    return [...this.diagnosticsLog];
  }

  public getActiveListenerKeys(): string[] {
    return Array.from(this.listenerRegistry.keys());
  }

  public subscribeDiagnostics(
    callback: (total: number, lastEntry?: ReadDiagnosticsEntry) => void
  ): () => void {
    this.diagnosticsListeners.add(callback);
    callback(this.totalEstimatedReads);
    return () => {
      this.diagnosticsListeners.delete(callback);
    };
  }

  public resetEstimatedReads(): void {
    this.totalEstimatedReads = 0;
    this.screenEstimatedReads = {};
    this.warnedScreens.clear();
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('namu_estimated_reads_count');
      }
    } catch {}
    this.diagnosticsListeners.forEach(listener => {
      try { listener(0); } catch {}
    });
  }
}

// Singleton Instance
export const firestoreReadManager = new FirestoreReadManager();
