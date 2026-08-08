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
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if ((this as any).state.hasError) {
      let errorDetails = null;
      try {
        if ((this as any).state.error?.message) {
          errorDetails = JSON.parse((this as any).state.error.message);
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-neutral-950 p-4">
          <div className="max-w-md w-full bg-white dark:bg-neutral-900 rounded-2xl shadow-xl p-8 border border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center justify-center w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full mb-6 mx-auto">
              <svg className="w-8 h-8 text-red-600 dark:text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h1 className="text-2xl font-bold text-neutral-900 dark:text-white text-center mb-4">문제가 발생했습니다</h1>
            <p className="text-neutral-600 dark:text-neutral-400 text-center mb-6">
              데이터를 불러오는 중 오류가 발생했습니다. Firebase 설정이 올바르지 않거나 권한이 없을 수 있습니다.
            </p>
            
            {errorDetails ? (
              <div className="bg-neutral-100 dark:bg-neutral-800 rounded-xl p-4 mb-6 overflow-auto max-h-48 text-left">
                <pre className="text-xs text-neutral-700 dark:text-neutral-300 font-mono">
                  {JSON.stringify(errorDetails, null, 2)}
                </pre>
              </div>
            ) : (
              <div className="bg-neutral-100 dark:bg-neutral-800 rounded-xl p-4 mb-6 text-left">
                <p className="text-xs text-neutral-700 dark:text-neutral-300 font-mono break-all">
                  {(this as any).state.error?.message}
                </p>
              </div>
            )}

            <button
              onClick={() => window.location.reload()}
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl transition-colors shadow-lg shadow-blue-500/20"
            >
              페이지 새로고침
            </button>
            <p className="mt-4 text-xs text-neutral-500 text-center">
              문제가 지속되면 Firebase 설정을 다시 확인해 주세요.
            </p>
          </div>
        </div>
      );
    }

    return (this as any).props.children;
  }
}
