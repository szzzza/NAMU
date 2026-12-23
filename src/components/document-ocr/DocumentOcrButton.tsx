import React, { useState, useRef, useEffect, useCallback } from "react";
import { Sparkles, Eye, AlertTriangle } from "lucide-react";
import { OcrProgressModal } from "./OcrProgressModal";
import { OcrReviewModal } from "./OcrReviewModal";
import { processPassportOcr } from "../../services/ocr/passportOcrService";
import { OcrStatus } from "../../types/ocr";
import { OcrFieldReview, compareCustomerAndOcr } from "../../utils/ocrFieldNormalizer";

interface DocumentOcrButtonProps {
  isAdmin?: boolean;
  documentId: string;
  ocrDiagnostic?: any;
  documentType: "passport" | "alien_registration_card" | "profile_image";
  driveFileId: string;
  mimeType: string;
  file?: File; // Optional original file object (when newly selected/uploaded)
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

const getFileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}:${f.type}`;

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
  const [localOcrStatus, setLocalOcrStatus] = useState<string | null>(ocrStatus);
  const [localOcrData, setLocalOcrData] = useState<any>(ocrData);
  const [selectedSourceFile, setSelectedSourceFile] = useState<File | null>(file || null);

  const [reviewFields, setReviewFields] = useState<OcrFieldReview[]>([]);
  const [reviewEditedValues, setReviewEditedValues] = useState<Record<string, string>>({});
  const reviewEditedValuesRef = useRef<Record<string, string>>({});
  const baselineValuesRef = useRef<Record<string, string>>({});

  const abortControllerRef = useRef<AbortController | null>(null);
  const lastStartedFileKeyRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    reviewEditedValuesRef.current = reviewEditedValues;
  }, [reviewEditedValues]);

  useEffect(() => {
    setLocalOcrStatus(ocrStatus);
  }, [ocrStatus]);

  useEffect(() => {
    setLocalOcrData(ocrData);
  }, [ocrData]);

  const cancelInFlight = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsAnalyzing(false);
  }, []);

  // Cancel in-flight OCR when component unmounts
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  const runOcrOnFile = useCallback(
    async (sourceFile: File, preserveUserEdits: boolean = false) => {
      if (documentType !== "passport") {
        alert("현재 이 버튼에서는 여권(Passport)만 자동 인식이 지원됩니다.");
        return;
      }

      const fileKey = getFileKey(sourceFile);

      // Avoid duplicate concurrent calls for the exact same file unless explicitly re-recognizing
      if (!preserveUserEdits && lastStartedFileKeyRef.current === fileKey && abortControllerRef.current) {
        return;
      }

      // Cancel any previous in-flight request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      lastStartedFileKeyRef.current = fileKey;
      setSelectedSourceFile(sourceFile);
      setIsAnalyzing(true);
      setProgress(0.05);
      setStep("문서 원본 준비 중...");

      const mergeFieldsWithEdits = (nextOcrData: any) => {
        const reviews = compareCustomerAndOcr(customerData || {}, nextOcrData || {}, true);
        const prevEdited = preserveUserEdits ? reviewEditedValuesRef.current : {};
        const prevBaseline = preserveUserEdits ? baselineValuesRef.current : {};
        const mergedEdits: Record<string, string> = {};
        const nextBaseline: Record<string, string> = {};

        const mergedReviews = reviews.map((f) => {
          const wasUserEdited =
            preserveUserEdits &&
            f.key in prevEdited &&
            prevEdited[f.key] !== prevBaseline[f.key];
          if (wasUserEdited) {
            const preservedVal = prevEdited[f.key];
            mergedEdits[f.key] = preservedVal;
            nextBaseline[f.key] = prevBaseline[f.key] ?? f.ocrValue;
            return {
              ...f,
              ocrValue: preservedVal,
              shouldApply: Boolean(preservedVal) && f.currentValue !== preservedVal,
            };
          }
          mergedEdits[f.key] = f.ocrValue;
          nextBaseline[f.key] = f.ocrValue;
          return f;
        });

        baselineValuesRef.current = nextBaseline;
        setReviewFields(mergedReviews);
        setReviewEditedValues(mergedEdits);
      };

      try {
        const result = await processPassportOcr(
          sourceFile,
          (stepText, progressVal) => {
            if (controller.signal.aborted) return;
            setStep(stepText);
            setProgress(progressVal);
          },
          controller.signal
        );

        if (controller.signal.aborted) return;

        abortControllerRef.current = null;
        setIsAnalyzing(false);
        setLocalOcrStatus(result.ocrStatus);
        setLocalOcrData(result.ocrData || { failureReason: "mrz_not_found" });
        setLocalDiagnostic(result.ocrDiagnostic);
        mergeFieldsWithEdits(result.ocrData || {});

        if (result.ocrStatus !== "failed") {
          await onOcrComplete(
            result.ocrStatus,
            result.ocrData,
            result.ocrConfidence,
            result.validationErrors,
            result.ocrDiagnostic
          );
        } else {
          await onOcrComplete(
            "failed",
            result.ocrData || { failureReason: "mrz_not_found" },
            result.ocrConfidence,
            result.validationErrors,
            result.ocrDiagnostic
          ).catch(() => {});
        }

        if (!controller.signal.aborted) {
          setShowReview(true);
        }
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.message === "OCR cancelled")) {
          return;
        }
        abortControllerRef.current = null;
        setIsAnalyzing(false);
        const errorMsg =
          err instanceof Error
            ? err.message
            : "여권 정보를 정확히 인식하지 못했습니다. 원본 문서를 확인하거나 직접 입력해 주세요.";
        const fallbackData = { failureReason: "ocr_error", aiErrorMessage: errorMsg };
        setLocalOcrStatus("failed");
        setLocalOcrData(fallbackData);
        mergeFieldsWithEdits(fallbackData);
        setShowReview(true);
      }
    },
    [documentType, customerData, onOcrComplete]
  );

  // Sync incoming file prop; ONLY auto-start in primary (newly uploaded file) mode,
  // never when merely viewing already-saved attachments.
  useEffect(() => {
    if (!file) {
      return;
    }
    setSelectedSourceFile(file);
    if (variant === "primary" && documentType === "passport") {
      const fileKey = getFileKey(file);
      if (lastStartedFileKeyRef.current !== fileKey) {
        runOcrOnFile(file, false);
      }
    }
  }, [file, variant, documentType, runOcrOnFile]);

  const handleStartOcr = async (preserveUserEdits: boolean = false) => {
    const activeFile = selectedSourceFile || file;
    if (activeFile) {
      await runOcrOnFile(activeFile, preserveUserEdits);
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

    const fileKey = getFileKey(selectedFile);
    if (lastStartedFileKeyRef.current === fileKey && isAnalyzing) {
      return;
    }
    // Selecting a new file cancels any prior in-flight OCR and starts immediately
    await runOcrOnFile(selectedFile, false);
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

  const effectiveStatus = localOcrStatus;
  const effectiveData = localOcrData;
  const hasOcr = effectiveStatus === "completed" || effectiveStatus === "needs_review";
  const isFailed = effectiveStatus === "failed";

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
        isAnalyzing ? (
          <div className="w-full py-2.5 px-4 font-sans text-sm font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg flex items-center justify-center gap-2">
            <Sparkles size={14} className="animate-spin" />
            <span>자동 인식 중...</span>
          </div>
        ) : hasOcr || isFailed ? (
          <button
            type="button"
            onClick={() => setShowReview(true)}
            className="w-full py-2.5 px-4 font-sans text-sm font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Eye size={14} />
            인식 결과 보기
          </button>
        ) : null
      ) : (
        <>
          {hasOcr ? (
            <button
              type="button"
              onClick={() => setShowReview(true)}
              className="px-3 py-1.5 flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 dark:text-blue-300 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 rounded-lg transition-colors border border-blue-200/50 dark:border-blue-800/50 cursor-pointer"
              title="인식된 결과 보기"
            >
              <Eye size={13} />
              인식 결과 보기
            </button>
          ) : isFailed ? (
            <button
              type="button"
              onClick={() => handleStartOcr(false)}
              disabled={isAnalyzing}
              className="px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-600 rounded-lg transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
            >
              <AlertTriangle size={13} />
              다시 시도
            </button>
          ) : isAnalyzing ? (
            <button
              type="button"
              disabled
              className="px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium text-white bg-blue-600/50 rounded-lg transition-colors shadow-sm cursor-not-allowed"
            >
              <Sparkles size={13} className="animate-spin" />
              분석 중
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleStartOcr(false)}
              disabled={isAnalyzing}
              className="px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
              title="문서 정보를 자동 인식 및 분석합니다"
            >
              <Sparkles size={13} />
              정보 자동인식
            </button>
          )}
        </>
      )}

      {/* Progress modal */}
      <OcrProgressModal
        isOpen={isAnalyzing}
        step={step}
        progress={progress}
        onCancel={() => {
          cancelInFlight();
        }}
        documentType={documentType as any}
      />

      {/* Review/comparison modal */}
      {showReview && (
        <OcrReviewModal
          isAdmin={isAdmin}
          isOpen={showReview}
          onClose={() => {
            cancelInFlight();
            setShowReview(false);
          }}
          documentType={documentType as any}
          ocrStatus={effectiveStatus || ""}
          ocrData={effectiveData || {}}
          diagnostic={localDiagnostic || ocrDiagnostic}
          customerData={customerData}
          sourceFile={selectedSourceFile || file}
          ocrFields={reviewFields.length > 0 ? reviewFields : undefined}
          onOcrFieldsChange={reviewFields.length > 0 ? setReviewFields : undefined}
          ocrEditedValues={reviewFields.length > 0 ? reviewEditedValues : undefined}
          onOcrEditedValuesChange={reviewFields.length > 0 ? setReviewEditedValues : undefined}
          onApply={handleApply}
          onReRecognize={() => handleStartOcr(true)}
          isRecognizing={isAnalyzing}
        />
      )}
    </div>
  );
};
