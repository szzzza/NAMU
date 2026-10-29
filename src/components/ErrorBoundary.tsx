import * as React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    (this as any).state = {
      hasError: false,
      error: null
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    const rawMsg = error?.message || String(error || '');
    if (
      rawMsg.includes('INTERNAL ASSERTION FAILED') ||
      rawMsg.includes('Unexpected state') ||
      rawMsg.includes('ca9') ||
      rawMsg.includes('b815') ||
      rawMsg.includes('FIRESTORE')
    ) {
      // Suppress Firestore SDK watch stream assertion crashes
      return { hasError: false, error: null };
    }
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    const msg = error?.message || String(error || '');
    if (
      msg.includes('INTERNAL ASSERTION FAILED') ||
      msg.includes('Unexpected state') ||
      msg.includes('ca9') ||
      msg.includes('b815') ||
      msg.includes('FIRESTORE')
    ) {
      console.warn('[ErrorBoundary] Intercepted Firestore internal assertion error:', msg);
      return;
    }
    console.error('Uncaught error:', error, errorInfo);
    if (
      msg.includes("reading 'useState'") ||
      msg.includes("reading 'useEffect'") ||
      msg.includes("reading 'useContext'") ||
      msg.includes('Invalid hook call') ||
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('error loading dynamically imported module') ||
      msg.includes('Importing a module script failed')
    ) {
      const key = 'last_stale_chunk_reload';
      const lastReload = sessionStorage.getItem(key);
      const now = Date.now();
      if (!lastReload || now - parseInt(lastReload, 10) > 4000) {
        sessionStorage.setItem(key, String(now));
        window.location.reload();
      }
    }
  }

  public render() {
    if ((this as any).state.hasError) {
      let errorDetails = null;
      const rawMsg = (this as any).state.error?.message || '';
      const isQuota = rawMsg.includes('Quota limit exceeded') || rawMsg.includes('RESOURCE_EXHAUSTED');

      try {
        if (rawMsg) {
          errorDetails = JSON.parse(rawMsg);
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-neutral-950 p-4">
          <div className="max-w-md w-full bg-white dark:bg-neutral-900 rounded-2xl shadow-xl p-8 border border-neutral-200 dark:border-neutral-800 text-center">
            <div className={`flex items-center justify-center w-16 h-16 ${isQuota ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400' : 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400'} rounded-full mb-6 mx-auto`}>
              <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h1 className="text-xl font-bold text-neutral-900 dark:text-white mb-3">
              {isQuota ? 'Firestore 일일 무료 할당량 초과' : '오류가 발생했습니다'}
            </h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 mb-6 leading-relaxed">
              {isQuota 
                ? 'Firebase Firestore 무료 등급의 일일 읽기 한도(50,000건)가 일시적으로 소진되었습니다. 태평양 자정(한국 오후 4~5시) 자동 초기화되거나 Firebase Console에서 Blaze(종량제) 플랜으로 전환 시 즉시 해제됩니다.' 
                : '데이터를 불러오는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'}
            </p>
            
            {errorDetails ? (
              <div className="bg-neutral-100 dark:bg-neutral-800 rounded-xl p-4 mb-6 overflow-auto max-h-40 text-left">
                <pre className="text-xs text-neutral-700 dark:text-neutral-300 font-mono">
                  {JSON.stringify(errorDetails, null, 2)}
                </pre>
              </div>
            ) : !isQuota && rawMsg ? (
              <div className="bg-neutral-100 dark:bg-neutral-800 rounded-xl p-4 mb-6 text-left">
                <p className="text-xs text-neutral-700 dark:text-neutral-300 font-mono break-all">
                  {rawMsg}
                </p>
              </div>
            ) : null}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, error: null })}
                className="flex-1 py-2.5 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 font-semibold rounded-xl text-sm transition-colors cursor-pointer"
              >
                다시 시도
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-sm transition-colors shadow-md shadow-blue-500/20 cursor-pointer"
              >
                페이지 새로고침
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (this as any).props.children;
  }
}
