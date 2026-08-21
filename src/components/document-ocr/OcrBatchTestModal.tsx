import React, { useState } from "react";
import {
  X,
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Copy,
  Check,
  RotateCw,
  Clock,
  Layers,
  ArrowRight,
  Sparkles,
  Search,
} from "lucide-react";
import { OcrTestFieldResult } from "../../utils/ocrRegionTester";

interface OcrBatchTestModalProps {
  isOpen: boolean;
  onClose: () => void;
  isRunning: boolean;
  progress: number;
  currentFieldLabel: string;
  results: OcrTestFieldResult[];
  onRerun: () => void;
  onSelectField: (fieldKey: string) => void;
}

export const OcrBatchTestModal: React.FC<OcrBatchTestModalProps> = ({
  isOpen,
  onClose,
  isRunning,
  progress,
  currentFieldLabel,
  results,
  onRerun,
  onSelectField,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; label: string } | null>(null);

  if (!isOpen) return null;

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleFieldClick = (fieldKey: string) => {
    onSelectField(fieldKey);
    onClose();
  };

  const totalCount = results.length;
  const successCount = results.filter((r) => r.status === "success").length;
  const warningCount = results.filter((r) => r.status === "warning").length;
  const errorCount = results.filter((r) => r.status === "error").length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50/50 dark:bg-neutral-900/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <Sparkles size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                  지정 영역 OCR 인식 테스트
                </h3>
                <span className="px-2 py-0.5 text-xs font-black bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 rounded-full">
                  실시간 분석
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                지정된 좌표에서 이미지를 고해상도로 잘라내어 문자 및 마킹을 자동 인식한 결과입니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRerun}
              disabled={isRunning}
              className="px-3.5 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 disabled:opacity-50 text-neutral-800 dark:text-neutral-200 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCw size={14} className={isRunning ? "animate-spin" : ""} />
              {isRunning ? "분석 진행 중..." : "전체 재테스트"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Progress Bar (when running) */}
        {isRunning && (
          <div className="bg-blue-50 dark:bg-blue-950/40 p-4 border-b border-blue-100 dark:border-blue-900/50 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-blue-900 dark:text-blue-200">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping" />
                [{currentFieldLabel || "필드"}] 영역 분석 중...
              </span>
              <span>{Math.round(progress * 100)}%</span>
            </div>
            <div className="w-full bg-blue-200/60 dark:bg-blue-900/60 h-2 rounded-full overflow-hidden">
              <div
                className="bg-blue-600 h-full transition-all duration-300 rounded-full"
                style={{ width: `${Math.max(5, progress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Summary Stats (when finished) */}
        {!isRunning && results.length > 0 && (
          <div className="px-6 py-3 bg-neutral-50 dark:bg-neutral-800/40 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-4">
              <span className="font-bold text-neutral-700 dark:text-neutral-300">
                총 {totalCount}개 필드
              </span>
              <span className="flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 size={14} /> 성공 {successCount}
              </span>
              {warningCount > 0 && (
                <span className="flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400">
                  <AlertTriangle size={14} /> 확인 필요/공란 {warningCount}
                </span>
              )}
              {errorCount > 0 && (
                <span className="flex items-center gap-1 font-bold text-rose-600 dark:text-rose-400">
                  <XCircle size={14} /> 실패 {errorCount}
                </span>
              )}
            </div>
            <p className="text-[11px] text-neutral-400">
              💡 행을 클릭하면 해당 필드의 좌표 설정으로 바로 이동합니다.
            </p>
          </div>
        )}

        {/* Results List */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {results.length === 0 && !isRunning ? (
            <div className="py-16 text-center text-neutral-400 space-y-3">
              <Layers size={40} className="mx-auto text-neutral-300 dark:text-neutral-700" />
              <p className="text-sm font-medium">설정된 영역의 인식 결과가 없습니다.</p>
              <button
                type="button"
                onClick={onRerun}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                테스트 시작하기
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {results.map((res) => {
                const isCopied = copiedKey === res.fieldKey;
                return (
                  <div
                    key={res.fieldKey}
                    className="p-4 bg-white dark:bg-neutral-800/60 border border-neutral-200/80 dark:border-neutral-700/60 hover:border-blue-400 dark:hover:border-blue-500 rounded-2xl transition duration-150 shadow-xs hover:shadow-md flex flex-col md:flex-row items-start md:items-center gap-4 group"
                  >
                    {/* 1. Field Info */}
                    <div className="w-full md:w-36 shrink-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-neutral-900 dark:text-white">
                          {res.label}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-neutral-400 block truncate">
                        {res.fieldKey}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          res.status === "success"
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                            : res.status === "warning"
                            ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50"
                            : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50"
                        }`}
                      >
                        {res.status === "success" && <CheckCircle2 size={11} />}
                        {res.status === "warning" && <AlertTriangle size={11} />}
                        {res.status === "error" && <XCircle size={11} />}
                        {res.status === "success" ? "인식 완료" : res.status === "warning" ? "확인 필요" : "오류"}
                      </span>
                    </div>

                    {/* 2. Cropped Preview */}
                    <div className="shrink-0 flex items-center gap-2">
                      <div
                        onClick={() => setPreviewImage({ url: res.cropDataUrl, label: res.label })}
                        className="relative group/thumb cursor-pointer w-28 h-12 bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl overflow-hidden flex items-center justify-center p-0.5 shadow-2xs"
                        title="클릭하여 원본 크기로 확대"
                      >
                        {res.cropDataUrl ? (
                          <img
                            src={res.cropDataUrl}
                            alt={res.label}
                            className="max-w-full max-h-full object-contain"
                          />
                        ) : (
                          <span className="text-[10px] text-neutral-400">이미지 없음</span>
                        )}
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition flex items-center justify-center text-white">
                          <Search size={14} />
                        </div>
                      </div>
                    </div>

                    {/* 3. OCR Text & Parsed Value */}
                    <div className="flex-1 min-w-0 space-y-1 w-full">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                          인식 결과 값:
                        </span>
                        <div className="flex items-center gap-2 text-[10px] text-neutral-400">
                          <span className="flex items-center gap-1 font-mono">
                            <Clock size={10} />
                            {res.executionTimeMs}ms
                          </span>
                          <span>•</span>
                          <span>{res.engine}</span>
                        </div>
                      </div>
                      <div className="p-2.5 bg-neutral-50 dark:bg-neutral-900/80 rounded-xl border border-neutral-200/60 dark:border-neutral-800 flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-black text-neutral-900 dark:text-white break-all select-all">
                          {res.parsedValue || res.recognizedText || "(인식된 내용 없음)"}
                        </span>
                        {res.parsedValue && (
                          <button
                            type="button"
                            onClick={() => handleCopy(res.fieldKey, res.parsedValue)}
                            className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-white transition shrink-0 cursor-pointer"
                            title="복사"
                          >
                            {isCopied ? (
                              <Check size={14} className="text-emerald-600" />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                        )}
                      </div>
                      {res.recognizedText && res.recognizedText !== res.parsedValue && (
                        <div className="text-[10px] text-neutral-400 dark:text-neutral-500 truncate">
                          원문: {res.recognizedText}
                        </div>
                      )}
                      {res.error && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          오류: {res.error}
                        </div>
                      )}
                    </div>

                    {/* 4. Action: Jump to Edit */}
                    <div className="shrink-0 flex items-center">
                      <button
                        type="button"
                        onClick={() => handleFieldClick(res.fieldKey)}
                        className="px-3 py-1.5 bg-neutral-100 hover:bg-blue-50 hover:text-blue-600 dark:bg-neutral-800 dark:hover:bg-blue-950/50 dark:hover:text-blue-400 text-neutral-700 dark:text-neutral-300 text-xs font-bold rounded-xl transition flex items-center gap-1 cursor-pointer"
                      >
                        <span>영역 수정</span>
                        <ArrowRight size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50/50 dark:bg-neutral-900/50">
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            문서 양식 이미지에 따라 영역 박스의 여백(W, H)을 1~2mm 정도 여유 있게 설정하면 인식률이 향상됩니다.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-100 text-xs font-bold rounded-xl transition cursor-pointer"
          >
            닫기
          </button>
        </div>
      </div>

      {/* Image Zoom Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-60 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-white dark:bg-neutral-900 p-4 rounded-3xl max-w-xl max-h-[80vh] flex flex-col items-center gap-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between border-b pb-2 dark:border-neutral-800">
              <span className="font-bold text-sm text-neutral-900 dark:text-white">
                [{previewImage.label}] 잘라낸 영역 원본
              </span>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-2 bg-neutral-100 dark:bg-neutral-950 rounded-2xl border flex items-center justify-center">
              <img
                src={previewImage.url}
                alt="확대"
                className="max-h-[60vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
