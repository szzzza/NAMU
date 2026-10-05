import React from 'react';
import { PenTool, CheckCircle2, AlertCircle, ShieldCheck } from 'lucide-react';
import { CustomerActiveSignature } from '../types';

interface PdfSignatureOptionBannerProps {
  hasSignatureField: boolean;
  activeSignature?: CustomerActiveSignature | null;
  useSignature: boolean;
  onToggleUseSignature: (val: boolean) => void;
  className?: string;
}

export const PdfSignatureOptionBanner: React.FC<PdfSignatureOptionBannerProps> = ({
  hasSignatureField,
  activeSignature,
  useSignature,
  onToggleUseSignature,
  className = '',
}) => {
  if (!hasSignatureField) return null;

  const hasRegistered = !!activeSignature && !!activeSignature.fileId;

  const formatDate = (isoString?: string) => {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return isoString;
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}.${mm}.${dd}`;
    } catch {
      return isoString;
    }
  };

  return (
    <div
      className={`p-3.5 rounded-xl border text-xs transition-all ${
        hasRegistered
          ? useSignature
            ? 'bg-blue-50/80 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/50 text-blue-900 dark:text-blue-200'
            : 'bg-neutral-50 dark:bg-neutral-800/50 border-neutral-200 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400'
          : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
              hasRegistered
                ? useSignature
                  ? 'bg-blue-600 text-white'
                  : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-500'
                : 'bg-amber-100 dark:bg-amber-900/50 text-amber-600'
            }`}
          >
            <PenTool size={14} />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-xs">전자서명</span>
              {hasRegistered ? (
                useSignature ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={13} />
                    <span>등록된 서명 사용</span>
                  </span>
                ) : (
                  <span className="text-[11px] text-neutral-400">
                    (서명 미출력 · 빈칸)
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  <AlertCircle size={13} />
                  <span>등록된 전자서명이 없습니다.</span>
                </span>
              )}
            </div>

            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
              {hasRegistered ? (
                <>
                  <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                    v{activeSignature.version}
                  </span>
                  {' · '}
                  <span>
                    {formatDate(activeSignature.capturedAt || activeSignature.updatedAt)} 등록
                  </span>
                  {activeSignature.consentVersion && (
                    <span className="ml-1.5 opacity-75">
                      (동의 {activeSignature.consentVersion})
                    </span>
                  )}
                </>
              ) : (
                '서식의 서명 위치는 빈칸으로 유지됩니다.'
              )}
            </p>
          </div>
        </div>

        {hasRegistered && (
          <label className="flex items-center gap-1.5 cursor-pointer shrink-0 select-none bg-white dark:bg-neutral-800 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 shadow-2xs">
            <input
              type="checkbox"
              checked={useSignature}
              onChange={(e) => onToggleUseSignature(e.target.checked)}
              className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
            />
            <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
              전자서명 사용
            </span>
          </label>
        )}
      </div>
    </div>
  );
};
