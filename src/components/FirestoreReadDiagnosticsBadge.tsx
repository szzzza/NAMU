import React, { useState, useEffect } from 'react';
import { 
  firestoreReadManager, 
  ReadDiagnosticsEntry, 
  SCREEN_READ_BUDGETS 
} from '../services/firestoreReadManager';
import { Activity, X, Database, ShieldAlert, CheckCircle, RefreshCw, Layers } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface FirestoreReadDiagnosticsBadgeProps {
  userEmail?: string | null;
}

export const FirestoreReadDiagnosticsBadge: React.FC<FirestoreReadDiagnosticsBadgeProps> = ({ userEmail }) => {
  const [totalReads, setTotalReads] = useState(() => firestoreReadManager.getEstimatedReads());
  const [isOpen, setIsOpen] = useState(false);
  const [logs, setLogs] = useState<ReadDiagnosticsEntry[]>([]);
  const [activeScreen, setActiveScreen] = useState(() => firestoreReadManager.getScreen());
  const [activeListeners, setActiveListeners] = useState<string[]>([]);

  // Only show in development or for primary admin
  const isDevOrAdmin = 
    process.env.NODE_ENV !== 'production' || 
    userEmail?.toLowerCase() === 'mp.sangyeon@gmail.com';

  useEffect(() => {
    if (!isDevOrAdmin) return;

    const unsub = firestoreReadManager.subscribeDiagnostics((count) => {
      setTotalReads(count);
      setLogs(firestoreReadManager.getDiagnosticsLog());
      setActiveScreen(firestoreReadManager.getScreen());
      setActiveListeners(firestoreReadManager.getActiveListenerKeys());
    });

    return () => unsub();
  }, [isDevOrAdmin]);

  if (!isDevOrAdmin) return null;

  const currentBudget = SCREEN_READ_BUDGETS[activeScreen] || SCREEN_READ_BUDGETS.General;
  const currentScreenReads = firestoreReadManager.getScreenReads(activeScreen);
  const isOverBudget = currentScreenReads > currentBudget;

  const cacheHits = logs.filter(l => l.cacheHit).length;
  const totalCalls = logs.length;
  const cacheHitRate = totalCalls > 0 ? Math.round((cacheHits / totalCalls) * 100) : 100;

  return (
    <>
      {/* Floating Mini Diagnostics Badge (Bottom Left) */}
      <div className="fixed bottom-4 left-4 z-[90] flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className={`px-3 py-1.5 rounded-full text-xs font-mono font-bold shadow-lg border backdrop-blur-md transition-all flex items-center gap-1.5 cursor-pointer ${
            isOverBudget
              ? 'bg-rose-900/90 text-rose-100 border-rose-500 animate-pulse'
              : totalReads > 1000
              ? 'bg-amber-900/90 text-amber-100 border-amber-500'
              : 'bg-neutral-900/85 text-emerald-300 border-neutral-700 hover:border-emerald-500'
          }`}
          title="클릭하여 Firestore Read Diagnostics 상세 보기"
        >
          <Database size={13} className="text-emerald-400" />
          <span>Estimated Reads:</span>
          <span className="font-extrabold underline text-white">{totalReads.toLocaleString()}</span>
          {cacheHitRate > 0 && (
            <span className="text-[10px] text-emerald-400 bg-emerald-950/80 px-1.5 py-0.2 rounded">
              Hit {cacheHitRate}%
            </span>
          )}
        </button>
      </div>

      {/* Detailed Diagnostics Modal */}
      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-3xl max-h-[85vh] rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden text-neutral-900 dark:text-neutral-100 font-sans"
            >
              {/* Header */}
              <div className="p-5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <Activity size={18} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base flex items-center gap-2">
                      Firestore Read Diagnostics
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-500 font-normal">
                        개발환경 전용
                      </span>
                    </h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      세션 메모리 캐시 및 쿼리 중복 제거 추적기
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => firestoreReadManager.resetEstimatedReads()}
                    className="px-2.5 py-1 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1 cursor-pointer"
                    title="세션 카운터 리셋"
                  >
                    <RefreshCw size={12} />
                    <span>카운터 초기화</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Summary Cards */}
              <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-neutral-50/50 dark:bg-neutral-950/30 border-b border-neutral-100 dark:border-neutral-800">
                <div className="p-3 bg-white dark:bg-neutral-800/70 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/80">
                  <span className="text-[11px] font-bold text-neutral-400 block mb-1">세션 예상 읽기</span>
                  <span className="text-xl font-mono font-black text-neutral-900 dark:text-white">
                    {totalReads.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-neutral-400 block mt-0.5">Estimated Reads</span>
                </div>

                <div className="p-3 bg-white dark:bg-neutral-800/70 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/80">
                  <span className="text-[11px] font-bold text-neutral-400 block mb-1">캐시 적중률</span>
                  <span className="text-xl font-mono font-black text-emerald-600 dark:text-emerald-400">
                    {cacheHitRate}%
                  </span>
                  <span className="text-[10px] text-neutral-400 block mt-0.5">{cacheHits} / {totalCalls} 건 절감</span>
                </div>

                <div className="p-3 bg-white dark:bg-neutral-800/70 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/80">
                  <span className="text-[11px] font-bold text-neutral-400 block mb-1">활성 리스너</span>
                  <span className="text-xl font-mono font-black text-blue-600 dark:text-blue-400">
                    {activeListeners.length}
                  </span>
                  <span className="text-[10px] text-neutral-400 block mt-0.5">Singleton Listeners</span>
                </div>

                <div className="p-3 bg-white dark:bg-neutral-800/70 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/80">
                  <span className="text-[11px] font-bold text-neutral-400 block mb-1">현재 화면 예산</span>
                  <div className="flex items-baseline gap-1">
                    <span className={`text-xl font-mono font-black ${isOverBudget ? 'text-rose-600' : 'text-neutral-900 dark:text-white'}`}>
                      {currentScreenReads}
                    </span>
                    <span className="text-xs font-mono text-neutral-400">/ {currentBudget}</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-0.5">{activeScreen}</span>
                </div>
              </div>

              {/* Active Listeners Strip */}
              {activeListeners.length > 0 && (
                <div className="px-5 py-2.5 bg-neutral-100/50 dark:bg-neutral-800/30 border-b border-neutral-100 dark:border-neutral-800 flex items-center gap-2 overflow-x-auto text-xs font-mono">
                  <Layers size={13} className="text-neutral-400 shrink-0" />
                  <span className="text-neutral-500 shrink-0 font-medium">Active:</span>
                  {activeListeners.map((key) => (
                    <span key={key} className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 shrink-0">
                      {key}
                    </span>
                  ))}
                </div>
              )}

              {/* Log List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2 max-h-[420px]">
                {logs.length === 0 ? (
                  <div className="py-12 text-center text-neutral-400 text-sm">
                    아직 기록된 Firestore 요청이 없습니다.
                  </div>
                ) : (
                  logs.map((entry) => {
                    const isZeroRead = entry.estimatedReads === 0;
                    return (
                      <div
                        key={entry.id}
                        className={`p-3 rounded-xl border text-xs font-mono flex items-start justify-between gap-3 ${
                          isZeroRead
                            ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200/50 dark:border-emerald-800/40'
                            : 'bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-neutral-900 dark:text-white truncate">
                              {entry.queryKey}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              entry.type === 'CACHE_HIT'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                                : entry.type === 'INFLIGHT_SHARED'
                                ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300'
                                : entry.type === 'LISTENER_ACTIVE'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                            }`}>
                              {entry.type}
                            </span>
                            <span className="text-neutral-400 text-[10px]">
                              {entry.source} ({entry.screen || 'General'})
                            </span>
                          </div>
                          {entry.details && (
                            <p className="text-neutral-500 dark:text-neutral-400 text-[11px]">
                              {entry.details}
                            </p>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <span className={`font-bold text-sm ${isZeroRead ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-900 dark:text-white'}`}>
                            +{entry.estimatedReads}
                          </span>
                          <span className="block text-[10px] text-neutral-400">
                            {new Date(entry.timestamp).toTimeString().slice(0, 8)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-neutral-100 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex items-center justify-between text-xs text-neutral-500">
                <span>※ 표시 수치는 개발 및 최적화용 예상 읽기 수치입니다.</span>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="px-4 py-1.5 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold hover:opacity-90"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
