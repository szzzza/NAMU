import React, { useState } from 'react';
import { PenTool, CheckCircle, QrCode, Eye, RefreshCw, X, ShieldCheck } from 'lucide-react';
import { Customer, CustomerActiveSignature } from '../types';
import { getDriveFileStreamUrl } from '../services/googleApiService';
import { CustomerSignatureModal } from './CustomerSignatureModal';
import { AuthDriveImage } from './common/AuthDriveImage';

interface CustomerSignatureSectionProps {
  customer: Customer;
  isReadOnly?: boolean;
  onSignatureUpdated?: (activeSignature: CustomerActiveSignature) => void;
}

export const CustomerSignatureSection: React.FC<CustomerSignatureSectionProps> = ({
  customer,
  isReadOnly = false,
  onSignatureUpdated,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const activeSig = customer.activeSignature;
  const hasSignature = !!activeSig && !!activeSig.fileId;

  const formatDate = (isoString?: string) => {
    if (!isoString) return '-';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return isoString;
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
    } catch {
      return isoString;
    }
  };

  const handleSignatureSuccess = (newSig: CustomerActiveSignature) => {
    if (onSignatureUpdated) {
      onSignatureUpdated(newSig);
    }
  };

  return (
    <div className="md:col-span-2 mt-4 pt-6 border-t border-neutral-200 dark:border-neutral-700">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <PenTool className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <h4 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            고객 전자서명 (Electronic Signature)
          </h4>
          <span
            className={`text-xs px-2 py-0.5 rounded-full font-bold border ${
              hasSignature
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400 border-neutral-200 dark:border-neutral-700'
            }`}
          >
            {hasSignature ? `서명 등록됨 (v${activeSig.version})` : '서명 없음'}
          </span>
        </div>

        {!isReadOnly && (
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-600 dark:text-blue-400 rounded-lg transition-colors cursor-pointer"
          >
            <QrCode size={13} />
            <span>{hasSignature ? '새로 받기' : '서명 받기'}</span>
          </button>
        )}
      </div>

      {/* Content */}
      {!hasSignature ? (
        <div className="py-6 px-4 text-center rounded-2xl bg-neutral-50 dark:bg-neutral-800/40 border border-dashed border-neutral-200 dark:border-neutral-700 space-y-3">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            등록된 고객 전자서명이 없습니다.
          </p>
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
            PC에서 서명 요청을 생성하고, 고객이 태블릿/휴대폰에서 직접 서명하면 Google Drive 공통서류에 자동 안전 보관됩니다.
          </p>
          {!isReadOnly && (
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm shadow-blue-500/20 cursor-pointer"
            >
              <PenTool size={13} />
              <span>서명 받기 (QR 코드 생성)</span>
            </button>
          )}
        </div>
      ) : (
        <div className="p-4 bg-neutral-50 dark:bg-neutral-800/60 rounded-2xl border border-neutral-200 dark:border-neutral-700 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-4 w-full sm:w-auto">
            {/* Signature Thumbnail */}
            <div
              onClick={() => setIsPreviewOpen(true)}
              className="w-32 h-16 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 flex items-center justify-center p-2 cursor-pointer hover:border-blue-400 dark:hover:border-blue-500 transition-colors shadow-2xs group relative shrink-0 bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:8px_8px] dark:bg-[radial-gradient(#374151_1px,transparent_1px)]"
              title="클릭하여 원본 서명 보기"
            >
              <AuthDriveImage
                src={getDriveFileStreamUrl(activeSig.fileId, false)}
                alt="고객 전자서명"
                className="max-h-full max-w-full object-contain filter drop-shadow-2xs group-hover:scale-105 transition-transform"
              />
              <div className="absolute inset-0 bg-black/5 opacity-0 group-hover:opacity-100 rounded-xl transition-opacity flex items-center justify-center">
                <Eye size={14} className="text-neutral-700 dark:text-neutral-200" />
              </div>
            </div>

            {/* Info */}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                  전자서명 (공통서류)
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                  버전: v{activeSig.version}
                </span>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                  <ShieldCheck size={11} />
                  <span>동의완료 ({activeSig.consentVersion || 'v1.0'})</span>
                </span>
              </div>
              <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
                등록일: {formatDate(activeSig.capturedAt || activeSig.updatedAt)}
              </p>
              {activeSig.fileName && (
                <p className="text-[10px] text-neutral-400 dark:text-neutral-500 font-mono truncate max-w-xs">
                  {activeSig.fileName}
                </p>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0">
            <button
              type="button"
              onClick={() => setIsPreviewOpen(true)}
              className="px-3 py-1.5 bg-white dark:bg-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-600 text-neutral-700 dark:text-neutral-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-neutral-200 dark:border-neutral-600 transition-colors shadow-2xs cursor-pointer"
            >
              <Eye size={13} />
              <span>서명 보기</span>
            </button>
            {!isReadOnly && (
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-600 dark:text-blue-400 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw size={13} />
                <span>새로 받기</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* PC QR Signature Modal */}
      <CustomerSignatureModal
        customer={customer}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={handleSignatureSuccess}
      />

      {/* High-res Zoom Modal */}
      {isPreviewOpen && activeSig && (
        <div
          onClick={() => setIsPreviewOpen(false)}
          className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-neutral-900 rounded-3xl p-6 max-w-lg w-full border border-neutral-200 dark:border-neutral-800 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <div>
                <h3 className="font-bold text-base text-neutral-900 dark:text-white">
                  {customer.name} 고객 전자서명 (v{activeSig.version})
                </h3>
                <p className="text-xs text-neutral-500">등록일: {formatDate(activeSig.capturedAt || activeSig.updatedAt)}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full text-neutral-400 hover:text-neutral-600 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-8 rounded-2xl bg-neutral-100 dark:bg-neutral-950 flex items-center justify-center min-h-[180px] bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:12px_12px] dark:bg-[radial-gradient(#374151_1px,transparent_1px)]">
              <AuthDriveImage
                src={getDriveFileStreamUrl(activeSig.fileId, false)}
                alt="고객 전자서명 원본"
                className="max-h-48 max-w-full object-contain filter drop-shadow-sm"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>투명 배경 PNG 형식 (원본 해상도)</span>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="px-4 py-2 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
