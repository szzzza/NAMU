import React, { useState } from "react";
import {
  X,
  CheckCircle2,
  Download,
  Printer,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Sparkles,
  ShieldCheck,
  AlertCircle,
  FileText,
} from "lucide-react";
import { Document, Page } from "react-pdf";
import { cn } from "../../lib/utils";
import { PdfFieldMapping } from "../../types/pdfMapping";
import { openDocumentPreview } from "../../utils/documentPreviewStore";

interface PdfCompletionModalProps {
  isOpen: boolean;
  onClose: () => void;
  templateDisplayName: string;
  versionNumber?: number;
  pdfBlobUrl: string | null;
  placedFields: PdfFieldMapping[];
  onConfirmAndActivate: () => Promise<void>;
  isActivating: boolean;
  errorMsg: string | null;
}

export default function PdfCompletionModal({
  isOpen,
  onClose,
  templateDisplayName,
  versionNumber,
  pdfBlobUrl,
  placedFields,
  onConfirmAndActivate,
  isActivating,
  errorMsg,
}: PdfCompletionModalProps) {
  const [numPages, setNumPages] = useState<number>(1);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1.1);

  if (!isOpen) return null;

  const handleDownload = () => {
    if (!pdfBlobUrl) return;
    const a = document.createElement("a");
    a.href = pdfBlobUrl;
    a.download = `[미리보기]_${templateDisplayName}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrint = () => {
    if (!pdfBlobUrl) return;
    openDocumentPreview({
      url: pdfBlobUrl,
      name: `[미리보기]_${templateDisplayName}.pdf`,
      mimeType: "application/pdf",
    });
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 sm:p-6 animate-fade-in">
      <div className="bg-white dark:bg-neutral-900 w-full max-w-6xl h-[92vh] rounded-2xl shadow-2xl flex flex-col border border-neutral-200 dark:border-neutral-800 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-blue-600 to-indigo-700 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shadow-inner">
              <Sparkles size={20} className="text-blue-200" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold">서식 설정 완료 및 최종 출력 확인</h2>
              </div>
              <p className="text-xs text-blue-100 mt-0.5">
                {templateDisplayName} 서식의 필드 배치 결과를 최종 검토합니다.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-neutral-100 dark:bg-neutral-950">
          {/* Left / Center: PDF Viewer */}
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            {/* Toolbar */}
            <div className="px-4 py-2 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-xs">
              {/* Pagination */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                  disabled={pageNumber <= 1}
                  className="p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-30 transition-colors"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="font-bold">
                  {pageNumber} / {numPages} 페이지
                </span>
                <button
                  onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
                  disabled={pageNumber >= numPages}
                  className="p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-30 transition-colors"
                >
                  <ChevronRight size={16} />
                </button>
              </div>

              {/* Zoom & Download Tools */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))}
                  className="p-1.5 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
                  title="축소"
                >
                  <ZoomOut size={16} />
                </button>
                <span className="font-mono text-[11px] font-bold text-neutral-500 min-w-[45px] text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(2.0, z + 0.15))}
                  className="p-1.5 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
                  title="확대"
                >
                  <ZoomIn size={16} />
                </button>

                <div className="h-4 w-[1px] bg-neutral-200 dark:bg-neutral-700 mx-1" />

                <button
                  type="button"
                  onClick={handleDownload}
                  title="PDF 다운로드"
                  aria-label="PDF 다운로드"
                  className="flex items-center justify-center p-1.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
                >
                  <Download size={15} />
                </button>
                <button
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                >
                  <Printer size={13} />
                  인쇄
                </button>
              </div>
            </div>

            {/* Document Canvas Container */}
            <div className="flex-1 overflow-auto p-4 flex bg-neutral-200/60 dark:bg-neutral-950">
              {pdfBlobUrl ? (
                <div className="m-auto shrink-0 shadow-2xl rounded-sm overflow-hidden bg-white border border-neutral-300 dark:border-neutral-800">
                  <Document
                    file={pdfBlobUrl}
                    onLoadSuccess={({ numPages }) => setNumPages(numPages)}
                    loading={
                      <div className="p-16 flex flex-col items-center justify-center gap-3 text-neutral-500 text-xs font-semibold">
                        <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
                        PDF 출력물을 생성하여 렌더링 중입니다...
                      </div>
                    }
                  >
                    <Page
                      pageNumber={pageNumber}
                      scale={zoom}
                      renderTextLayer={false}
                      renderAnnotationLayer={false}
                    />
                  </Document>
                </div>
              ) : (
                <div className="m-auto p-12 text-center text-xs text-neutral-400">
                  출력용 미리보기 PDF를 생성하는 중입니다...
                </div>
              )}
            </div>
          </div>

          {/* Right: Confirmation & Activation Panel */}
          <div className="w-full lg:w-80 bg-white dark:bg-neutral-900 border-t lg:border-t-0 lg:border-l border-neutral-200 dark:border-neutral-800 p-5 flex flex-col justify-between shrink-0">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
                <CheckCircle2 size={18} />
                매핑 준비 완료
              </div>

              {/* Status Box */}
              <div className="p-3.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-xl border border-neutral-200 dark:border-neutral-700/80 text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-neutral-500">배치된 필드 수:</span>
                  <span className="font-bold font-mono text-neutral-900 dark:text-white">
                    {placedFields.length}개
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">서식 종류:</span>
                  <span className="font-medium text-neutral-800 dark:text-neutral-200">
                    {templateDisplayName}
                  </span>
                </div>
              </div>

              {/* Low-Confidence AI Review Reminder */}
              {placedFields.some((f) => f.aiConfidence === "low") && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl text-xs text-amber-900 dark:text-amber-200 leading-relaxed space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-300">
                    <AlertCircle size={15} />
                    AI 확인 필요 항목 ({placedFields.filter((f) => f.aiConfidence === "low").length}개)
                  </div>
                  <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                    확신이 낮게 표시된 AI 제안 칸이 남아 있습니다. 미리보기에서 위치와 항목이 올바른지 확인한 뒤 활성화해 주세요.
                  </p>
                </div>
              )}

              {/* Security & Activation Notice */}
              <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 rounded-xl text-xs text-blue-900 dark:text-blue-200 leading-relaxed space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-blue-700 dark:text-blue-300">
                  <ShieldCheck size={16} />
                  안전 활성화 안내
                </div>
                <p className="text-[11px] text-blue-800/90 dark:text-blue-300/90">
                  미리보기에서 한글 및 글자 위치가 알맞게 출력되는지 확인해 주세요.
                  <b>[확인하고 사용하기]</b>를 클릭하시면 즉시 실제 직원 및 구직자 출력 서식으로 활성화됩니다.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-600 flex items-start gap-1.5">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
              <button
                onClick={onConfirmAndActivate}
                disabled={isActivating}
                className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold rounded-xl text-xs shadow-lg shadow-blue-500/25 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isActivating ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    검증 및 활성화 진행 중...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} />
                    확인하고 사용하기
                  </>
                )}
              </button>

              <button
                onClick={onClose}
                disabled={isActivating}
                className="w-full py-2.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 font-bold rounded-xl text-xs transition-colors text-center"
              >
                계속 수정하기
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
