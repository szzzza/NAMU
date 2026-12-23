import React, { useState, useRef } from "react";
import { Sparkles, Eye, RefreshCw, AlertTriangle } from "lucide-react";
import { OcrProgressModal } from "./OcrProgressModal";
import { OcrReviewModal } from "./OcrReviewModal";
import { processPassportOcr } from "../../services/ocr/passportOcrService";
import { OcrStatus } from "../../types/ocr";

interface DocumentOcrButtonProps {
  isAdmin?: boolean;
  documentId: string;
  ocrDiagnostic?: any;
  documentType: "passport" | "alien_registration_card" | "profile_image";
  driveFileId: string;
  mimeType: string;
  file?: File; // Optional original file object
  ocrStatus: string | null;
  ocrData: any;
  customerData: any;
  variant?: "default" | "primary";
  onOcrComplete: (
    ocrStatus: OcrStatus,
    ocrData: any,
    ocrConfidence: number,
    validationErrors: string[],
    ocrDiagnostic?: any
  ) => Promise<void>;
  onApplyToCustomer: (selectedFields: Record<string, any>, saveOnlyOcr: boolean) => Promise<void>;
}

export const DocumentOcrButton: React.FC<DocumentOcrButtonProps> = ({
  isAdmin = false,
  documentId,
  documentType,
  driveFileId,
  mimeType,
  file,
  ocrStatus,
  ocrData,
  customerData,
  variant = "default",
  ocrDiagnostic,
  onOcrComplete,
  onApplyToCustomer,
}) => {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [step, setStep] = useState("");
  const [progress, setProgress] = useState(0);
  const [showReview, setShowReview] = useState(false);
  const [localDiagnostic, setLocalDiagnostic] = useState<any>(null);
  const [abortController, setAbortController] = useState<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runOcrOnFile = async (sourceFile: File) => {
    if (documentType !== "passport") {
      alert("현재 이 버튼에서는 여권(Passport)만 자동 인식이 지원됩니다.");
      return;
    }

    const controller = new AbortController();
    setAbortController(controller);
    setIsAnalyzing(true);
    setProgress(0.05);
    setStep("문서 원본 준비 중...");

    try {
      const result = await processPassportOcr(sourceFile, (stepText, progressVal) => {
        setStep(stepText);
        setProgress(progressVal);
      }, controller.signal);

      setIsAnalyzing(false);
      setAbortController(null);

      if (result.ocrStatus === "failed") {
        alert(
          result.validationErrors[0] ||
            "여권 정보를 정확히 인식하지 못했습니다. 원본 문서를 확인하거나 직접 입력해 주세요."
        );
        return;
      }

      await onOcrComplete(
        result.ocrStatus,
        result.ocrData,
        result.ocrConfidence,
        result.validationErrors,
        result.ocrDiagnostic
      );
      setLocalDiagnostic(result.ocrDiagnostic);

      setShowReview(true);
    } catch (err) {
      if (err instanceof Error && err.message === "OCR cancelled") {
        return;
      }
      setIsAnalyzing(false);
      setAbortController(null);
      alert(
        err instanceof Error
          ? err.message
          : "여권 정보를 정확히 인식하지 못했습니다. 원본 문서를 확인하거나 직접 입력해 주세요."
      );
    }
  };

  const handleStartOcr = async () => {
    if (file) {
      await runOcrOnFile(file);
    } else {
      const wantsToReselect = window.confirm(
        "기존 문서는 원본 파일이 브라우저에 남아 있지 않아 바로 분석할 수 없습니다. 자동 인식을 실행하려면 여권 이미지 또는 PDF 파일을 다시 선택해 주세요. 기존에 저장된 문서는 변경되거나 삭제되지 않습니다."
      );
      if (wantsToReselect && fileInputRef.current) {
        fileInputRef.current.click();
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    
    // Clear input so same file can be selected again if needed
    e.target.value = "";
    
    await runOcrOnFile(selectedFile);
  };

  const handleApply = async (selectedFields: Record<string, any>, saveOnlyOcr: boolean) => {
    try {
      await onApplyToCustomer(selectedFields, saveOnlyOcr);
      setShowReview(false);
    } catch (err) {
      console.error("Failed to apply OCR data:", err);
      alert("고객정보 반영 중 오류가 발생했습니다.");
    }
  };

  const hasOcr = ocrStatus === "completed" || ocrStatus === "needs_review";
  const isFailed = ocrStatus === "failed";

  return (
    <div className={variant === "primary" ? "w-full" : "inline-flex items-center gap-2"}>
      <input 
        type="file" 
        accept="image/*,application/pdf" 
        className="hidden" 
        ref={fileInputRef} 
        onChange={handleFileChange} 
      />
      {variant === "primary" ? (
        <>
          <button
            onClick={handleStartOcr}
            disabled={isAnalyzing}
            className="w-full py-2.5 px-4 font-sans text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
            title="자동 분석을 시작합니다"
          >
            <Sparkles size={14} className={isAnalyzing ? "animate-spin" : ""} />
            자동인식 시작
          </button>
        </>
      ) : (
        <>
          {hasOcr ? (
            <div className="flex gap-1.5">
              <button
                onClick={() => setShowReview(true)}
                className="px-3 py-1.5 flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 dark:text-blue-300 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 rounded-lg transition-colors border border-blue-200/50 dark:border-blue-800/50"
                title="인식된 결과 보기"
              >
                <Eye size={13} />
                인식 결과 보기
              </button>
              <button
                onClick={handleStartOcr}
                disabled={isAnalyzing}
                className="px-2.5 py-1.5 flex items-center gap-1 text-xs font-medium text-gray-700 hover:text-gray-800 bg-white hover:bg-gray-50 dark:text-gray-300 dark:bg-gray-800 dark:hover:bg-gray-700 rounded-lg border border-gray-200 dark:border-gray-700 transition-colors"
                title="다시 자동 분석 실행"
              >
                <RefreshCw size={13} className={isAnalyzing ? "animate-spin" : ""} />
                다시 분석
              </button>
            </div>
          ) : isFailed ? (
            <button
              onClick={handleStartOcr}
              disabled={isAnalyzing}
              className="px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-600 rounded-lg transition-colors shadow-sm disabled:opacity-50"
            >
              <AlertTriangle size={13} />
              다시 시도
            </button>
          ) : isAnalyzing ? (
            <button
              disabled
              className="px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium text-white bg-blue-600/50 rounded-lg transition-colors shadow-sm cursor-not-allowed"
            >
              <Sparkles size={13} className="animate-spin" />
              분석 중
            </button>
          ) : (
            <button
              onClick={handleStartOcr}
              disabled={isAnalyzing}
              className="px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors shadow-sm disabled:opacity-50"
              title="문서 정보를 자동 인식 및 분석합니다"
            >
              <Sparkles size={13} />
              정보 자동인식
            </button>
          )}
        </>
      )}

      {/* Progress modal (not used in 5-1 since we show placeholder instead) */}
      <OcrProgressModal
        isOpen={isAnalyzing}
        step={step}
        progress={progress}
        onCancel={() => {
          if (abortController) abortController.abort();
          setIsAnalyzing(false);
          setAbortController(null);
        }}
        documentType={documentType as any}
      />

      {/* Review/comparison modal */}
      {showReview && (
        <OcrReviewModal
          isAdmin={isAdmin}
          isOpen={showReview}
          onClose={() => setShowReview(false)}
          documentType={documentType as any}
          ocrStatus={ocrStatus || ""}
          ocrData={ocrData}
          diagnostic={localDiagnostic || ocrDiagnostic}
          customerData={customerData}
          sourceFile={file}
          onApply={handleApply}
          onReRecognize={handleStartOcr}
          isRecognizing={isAnalyzing}
        />
      )}
    </div>
  );
};
