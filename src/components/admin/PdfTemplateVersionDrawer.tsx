import React, { useState } from "react";
import {
  X,
  History,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  FileText,
  Clock,
  User,
  ShieldCheck,
  ChevronRight,
  Layers,
  ArrowRight,
  Info,
  Upload
} from "lucide-react";
import { PdfTemplateVersion } from "../../types/pdfMapping";
import { cn } from "../../lib/utils";

interface PdfTemplateVersionDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  versions: PdfTemplateVersion[];
  selectedVersionId: string | null;
  activeVersionId: string | null;
  onSelectVersion: (version: PdfTemplateVersion) => void;
  onReactivateVersion: (version: PdfTemplateVersion) => Promise<void>;
  onOpenUploadNewVersion: () => void;
  isLoading: boolean;
}

export default function PdfTemplateVersionDrawer({
  isOpen,
  onClose,
  versions,
  selectedVersionId,
  activeVersionId,
  onSelectVersion,
  onReactivateVersion,
  onOpenUploadNewVersion,
  isLoading,
}: PdfTemplateVersionDrawerProps) {
  const [confirmRollbackVersion, setConfirmRollbackVersion] = useState<PdfTemplateVersion | null>(null);
  const [isRollbacking, setIsRollbacking] = useState<boolean>(false);

  if (!isOpen) return null;

  const handleConfirmRollback = async () => {
    if (!confirmRollbackVersion) return;
    setIsRollbacking(true);
    try {
      await onReactivateVersion(confirmRollbackVersion);
      setConfirmRollbackVersion(null);
    } finally {
      setIsRollbacking(false);
    }
  };

  const getStatusBadge = (ver: PdfTemplateVersion) => {
    if (ver.status === "active" || ver.id === activeVersionId) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800">
          <CheckCircle2 size={12} />
          현재 활성
        </span>
      );
    }
    if (ver.isMappingConfirmed) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 border border-blue-300 dark:border-blue-800">
          <ShieldCheck size={12} />
          확인 완료
        </span>
      );
    }
    if (ver.status === "needs_review") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-800 animate-pulse">
          <AlertTriangle size={12} />
          매핑 확인 필요
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-300 dark:border-neutral-700">
        <Clock size={12} />
        보관됨 (이전 버전)
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div className="w-full max-w-md h-full bg-white dark:bg-neutral-900 shadow-2xl border-l border-neutral-200 dark:border-neutral-800 flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50 dark:bg-neutral-900/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-blue-100 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-xl">
              <History size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">서식 버전 이력 및 관리</h3>
              <p className="text-xs text-neutral-500">총 {versions.length}개의 등록된 서식 버전</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-200/50 dark:hover:bg-neutral-800 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Action Button: Upload New Version */}
        <div className="p-4 border-b border-neutral-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex justify-end">
          <button
            type="button"
            onClick={onOpenUploadNewVersion}
            title="새 PDF 서식 버전 업로드"
            aria-label="새 PDF 서식 버전 업로드"
            className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
          >
            <Upload size={20} />
          </button>
        </div>

        {/* Version List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {versions.length === 0 ? (
            <div className="text-center py-12 text-xs text-neutral-400">
              <History size={32} className="mx-auto mb-2 opacity-40" />
              <p>등록된 서식 버전 이력이 없습니다.</p>
              <p className="mt-1 text-[11px]">기본 서식(v1)으로 버전 관리를 활성화할 수 있습니다.</p>
            </div>
          ) : (
            versions.map((ver) => {
              const isSelected = ver.id === selectedVersionId;
              const isActive = ver.status === "active" || ver.id === activeVersionId;
              const isArchived = ver.status === "archived";

              return (
                <div
                  key={ver.id}
                  className={cn(
                    "p-4 rounded-xl border transition-all text-xs space-y-3",
                    isSelected
                      ? "bg-blue-50/50 dark:bg-blue-950/20 border-blue-400 dark:border-blue-600 shadow-xs"
                      : "bg-white dark:bg-neutral-850 border-neutral-200 dark:border-neutral-750 hover:border-neutral-300 dark:hover:border-neutral-700"
                  )}
                >
                  {/* Top: Version identifier + Status badge */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-neutral-900 dark:text-neutral-100">
                        v{ver.versionNumber} ({ver.id})
                      </span>
                      {isSelected && (
                        <span className="text-[10px] px-1.5 py-0.5 bg-blue-600 text-white font-bold rounded">
                          현재 선택됨
                        </span>
                      )}
                    </div>
                    {getStatusBadge(ver)}
                  </div>

                  {/* Metadata Info */}
                  <div className="space-y-1.5 text-[11px] text-neutral-500 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-900/60 p-2.5 rounded-lg border border-neutral-100 dark:border-neutral-800">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1 font-medium">
                        <FileText size={12} />
                        원본 파일
                      </span>
                      <span className="font-mono text-neutral-700 dark:text-neutral-300 truncate max-w-[180px]">
                        {ver.pdfSource?.fileName || "기본 PDF 서식"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <Layers size={12} />
                        페이지 수
                      </span>
                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                        {ver.pageCount || 1} 페이지
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <User size={12} />
                        업로드 / 작성
                      </span>
                      <span className="text-neutral-700 dark:text-neutral-300">
                        {ver.createdByName || ver.createdBy || "관리자"} ({new Date(ver.createdAt).toLocaleDateString("ko-KR")})
                      </span>
                    </div>

                    {ver.isMappingConfirmed && ver.confirmedAt && (
                      <div className="flex items-center justify-between text-blue-600 dark:text-blue-400">
                        <span className="flex items-center gap-1 font-medium">
                          <ShieldCheck size={12} />
                          확인 완료
                        </span>
                        <span>
                          {ver.confirmedByName || "관리자"} ({new Date(ver.confirmedAt).toLocaleDateString("ko-KR")})
                        </span>
                      </div>
                    )}

                    {ver.activatedAt && (
                      <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 font-medium">
                        <span className="flex items-center gap-1">
                          <CheckCircle2 size={12} />
                          활성화 적용
                        </span>
                        <span>
                          {new Date(ver.activatedAt).toLocaleDateString("ko-KR")}
                        </span>
                      </div>
                    )}
                  </div>

                  {ver.memo && (
                    <p className="text-[11px] text-neutral-600 dark:text-neutral-300 italic bg-amber-50/50 dark:bg-amber-950/20 p-2 rounded border border-amber-200/30 dark:border-amber-900/20">
                      📝 {ver.memo}
                    </p>
                  )}

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => {
                        onSelectVersion(ver);
                        onClose();
                      }}
                      className={cn(
                        "flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold transition-colors",
                        isSelected
                          ? "bg-blue-600 text-white"
                          : "bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200"
                      )}
                    >
                      <ChevronRight size={13} />
                      {isSelected ? "편집 중인 버전" : "이 버전 편집하기"}
                    </button>

                    {isArchived && (
                      <button
                        onClick={() => setConfirmRollbackVersion(ver)}
                        className="flex items-center gap-1 py-1.5 px-3 bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 rounded-lg text-xs font-bold border border-red-200/50 dark:border-red-900/30 transition-colors"
                        title="이 보관된 버전으로 실제 출력을 복원(롤백)합니다."
                      >
                        <RotateCcw size={13} />
                        롤백 활성화
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Confirmation Modal for Rollback */}
        {confirmRollbackVersion && (
          <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-red-50/80 dark:bg-red-950/40 space-y-2.5 animate-in slide-in-from-bottom duration-150">
            <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-bold text-xs">
              <AlertTriangle size={16} />
              <span>v{confirmRollbackVersion.versionNumber} 버전으로 롤백하시겠습니까?</span>
            </div>
            <p className="text-[11px] text-neutral-600 dark:text-neutral-300">
              이전 버전으로 활성화하면 즉시 모든 사용자의 실제 PDF 출력 서식이 해당 버전으로 전환됩니다.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                onClick={() => setConfirmRollbackVersion(null)}
                disabled={isRollbacking}
                className="px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 rounded-lg"
              >
                취소
              </button>
              <button
                onClick={handleConfirmRollback}
                disabled={isRollbacking}
                className="px-3 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm"
              >
                {isRollbacking ? "활성화 중..." : "확인 및 롤백"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
