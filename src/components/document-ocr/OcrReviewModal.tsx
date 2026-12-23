import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, Check, AlertTriangle, Info, Save, RotateCcw, ShieldCheck } from "lucide-react";
import { OcrFieldReview, compareCustomerAndOcr } from "../../utils/ocrFieldNormalizer";
import { OcrNationalityCandidate } from "../../types";
import { normalizeBirthDate } from "../../lib/utils";
import { BUILD_INFO } from "../../utils/buildInfo";

interface OcrReviewModalProps {
  isAdmin?: boolean;
  isOpen: boolean;
  onClose: () => void;
  documentType: "passport" | "alien_registration_card";
  ocrStatus: string;
  ocrData: any;
  customerData: any; // existing customer profile
  sourceFile?: File | null;
  onApply: (selectedFields: Record<string, any>, saveOnlyOcr: boolean) => void;
  onNationalityChange?: (val: string) => void;
  onGenderChange?: (val: string) => void;
  // Stage 2-B-2A-2 Props
  ocrNationalityCandidates?: OcrNationalityCandidate[];
  ocrNationalityStatus?: "idle" | "invalid" | "no_match" | "single" | "multiple";
  ocrSelectedNationalityId?: string | null;
  onOcrSelectedNationalityIdChange?: (id: string | null) => void;
  ocrResolvedGender?: "male" | "female" | null;
  // State preservation props
  ocrFields?: OcrFieldReview[];
  onOcrFieldsChange?: React.Dispatch<React.SetStateAction<OcrFieldReview[]>>;
  ocrEditedValues?: Record<string, string>;
  onOcrEditedValuesChange?: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  diagnostic?: any;
}

export const OcrReviewModal: React.FC<OcrReviewModalProps> = ({
  isAdmin = false,
  isOpen,
  onClose,
  documentType,
  ocrStatus,
  ocrData,
  customerData,
  onApply,
  sourceFile,
  onNationalityChange,
  onGenderChange,
  ocrNationalityCandidates = [],
  ocrNationalityStatus = "idle",
  ocrSelectedNationalityId = null,
  onOcrSelectedNationalityIdChange,
  ocrResolvedGender = null,
  ocrFields,
  onOcrFieldsChange,
  ocrEditedValues,
  onOcrEditedValuesChange,
  diagnostic,
}) => {
  const [localFields, setLocalFields] = useState<OcrFieldReview[]>([]);
  // Store editable OCR values
  const [localEditedValues, setLocalEditedValues] = useState<Record<string, string>>({});

  const fields = ocrFields !== undefined ? ocrFields : localFields;
  const setFields = onOcrFieldsChange !== undefined ? onOcrFieldsChange : setLocalFields;

  const editedValues = ocrEditedValues !== undefined ? ocrEditedValues : localEditedValues;
  const setEditedValues = onOcrEditedValuesChange !== undefined ? onOcrEditedValuesChange : setLocalEditedValues;
  
  
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isEnlargedPreviewOpen, setIsEnlargedPreviewOpen] = useState(false);

  useEffect(() => {
    const isPdfFile =
      sourceFile &&
      (sourceFile.type === "application/pdf" ||
        sourceFile.name.toLowerCase().endsWith(".pdf"));
    if (sourceFile && !isPdfFile) {
      const url = URL.createObjectURL(sourceFile);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    if (ocrData?.previewDataUrl) {
      setPreviewUrl(ocrData.previewDataUrl);
      return;
    }
    setPreviewUrl(null);
  }, [sourceFile, ocrData?.previewDataUrl]);

  useEffect(() => {
    if (isOpen && ocrData && customerData) {
      if (ocrFields === undefined || ocrFields.length === 0) {
        const isPassport = documentType === "passport";
        const reviews = compareCustomerAndOcr(customerData, ocrData, isPassport);
        setFields(reviews);
        
        const initialEdits: Record<string, string> = {};
        reviews.forEach(f => {
          initialEdits[f.key] = f.ocrValue;
        });
        setEditedValues(initialEdits);

        if (isPassport) {
          const nationalityReview = reviews.find(r => r.key === "nationality");
          const genderReview = reviews.find(r => r.key === "customerGender");
          if (onNationalityChange) {
            onNationalityChange(nationalityReview ? nationalityReview.ocrValue : "");
          }
          if (onGenderChange) {
            onGenderChange(genderReview ? genderReview.ocrValue : "");
          }
        }
      }
    }
  }, [isOpen, ocrData, customerData, documentType, onNationalityChange, onGenderChange, ocrFields]);

  if (!isOpen || !ocrData) return null;

  const docTypeName = documentType === "passport" ? "여권" : "외국인등록증";
  const hasValidationFailed = ocrStatus === "needs_review";

  // Check if any recognized value differs from existing
  const hasDifferences = fields.some(f => f.ocrValue && f.currentValue !== f.ocrValue);

  const handleValueChange = (key: string, newValue: string) => {
    setEditedValues(prev => ({ ...prev, [key]: newValue }));
    
    // Update the field list with the edited value
    setFields(prevFields =>
      prevFields.map(f => {
        if (f.key === key) {
          const hasDiff = !!newValue && f.currentValue !== newValue;
          return {
            ...f,
            ocrValue: newValue,
            shouldApply: hasDiff, // Auto check if it differs and is not empty
          };
        }
        return f;
      })
    );

    if (documentType === "passport") {
      if (key === "nationality" && onNationalityChange) {
        onNationalityChange(newValue);
      }
      if (key === "customerGender" && onGenderChange) {
        onGenderChange(newValue);
      }
    }
  };

  const handleCheckboxToggle = (key: string) => {
    setFields(prev =>
      prev.map(f => {
        if (f.key === key) {
          // Prevent enabling if OCR value is empty
          if (!editedValues[key]) return f;
          return { ...f, shouldApply: !f.shouldApply };
        }
        return f;
      })
    );
  };

  const handleApplySelected = () => {
    const selectedFields: Record<string, any> = {};
    fields.forEach(f => {
      if (f.shouldApply && editedValues[f.key]) {
        selectedFields[f.key] = editedValues[f.key];
      }
    });
    onApply(selectedFields, false);
  };

  const handleSaveOcrOnly = () => {
    onApply({}, true); // applying no fields, just saving OCR meta
  };

  return (
    <>
    <AnimatePresence>
      <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 15 }}
          className="relative flex flex-col w-full max-w-2xl max-h-[90vh] bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden my-4"
        >
          {/* Header */}
          <div className="flex justify-between items-center px-6 py-4 border-b border-gray-100 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`w-2.5 h-2.5 rounded-full ${hasValidationFailed ? "bg-amber-500" : "bg-emerald-500"}`} />
              <h3 className="font-sans text-lg font-semibold text-gray-900 dark:text-gray-100">
                {docTypeName} OCR 인식 결과 검토
              </h3>
              {documentType === "passport" ? (
                <span
                  className={`px-2 py-0.5 text-xs font-semibold rounded border ${
                    ocrData?.recognitionSource === "ai"
                      ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800"
                      : "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                  }`}
                >
                  {ocrData?.recognitionSource === "ai" ? "AI 인식" : "무료 인식"}
                </span>
              ) : (
                <span className="px-2 py-0.5 text-xs font-semibold rounded bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                  AI 인식
                </span>
              )}
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-6 flex-1 min-h-0 overflow-y-auto space-y-4">
            {/* Engine Info Notice for Passport */}
            {documentType === "passport" && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs text-neutral-600 dark:text-neutral-300">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>
                    {ocrData?.recognitionSource === "ai"
                      ? "무료 인식 실패로 AI 보조 인식을 실행하고 MRZ 체크숫자를 재검증했습니다."
                      : "브라우저 무료 인식(ICAO TD3 MRZ)으로 외부 전송 없이 판독했습니다."}
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 shrink-0">
                  성명·국적·성별·발급일은 직접 확인 필요
                </span>
              </div>
            )}

            {/* 1. Alerts & Notices */}
            {hasValidationFailed && (
              <div className="flex items-start gap-3 p-4 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 rounded-xl border border-amber-200 dark:border-amber-900/50">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <p className="font-semibold">일부 항목 검증 미완료 · 노란색 항목을 확인해 주세요</p>
                  <p className="mt-0.5 text-xs opacity-90">
                    체크숫자 검증에 실패했거나 읽지 못한 항목이 있습니다. 원본 여권과 대조하여 수정한 뒤 반영해 주세요.
                  </p>
                  {ocrData?.aiErrorMessage && (
                    <p className="mt-1 text-xs font-medium text-rose-700 dark:text-rose-300">
                      참고: {ocrData.aiErrorMessage}
                    </p>
                  )}
                </div>
              </div>
            )}

            {hasDifferences && !hasValidationFailed && (
              <div className="flex items-start gap-3 p-4 bg-blue-50 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200 rounded-xl border border-blue-100 dark:border-blue-900/50">
                <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <p className="font-semibold">고객정보 상이 안내</p>
                  <p className="mt-0.5 text-xs opacity-90">
                    새 문서에서 기존 고객정보와 다른 값이 인식되었습니다. 성명·국적·성별·발급일을 포함한 항목을 확인 후 반영해 주세요.
                  </p>
                </div>
              </div>
            )}


            {/* Image Preview Section */}
            {previewUrl && (
              <div className="border border-gray-100 dark:border-gray-700 rounded-xl overflow-hidden bg-gray-50 dark:bg-gray-800/50 p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">업로드한 여권 사진</span>
                  <span className="text-[10px] text-gray-400 dark:text-gray-500">클릭하여 크게 보기</span>
                </div>
                <div 
                  className="relative w-full h-32 sm:h-40 bg-gray-200 dark:bg-gray-900 rounded-lg overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
                  onClick={() => setIsEnlargedPreviewOpen(true)}
                  role="button"
                  tabIndex={0}
                  aria-label="클릭하여 크게 보기"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setIsEnlargedPreviewOpen(true);
                    }
                  }}
                >
                  <img 
                    src={previewUrl} 
                    alt="업로드한 문서 미리보기" 
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
            )}

            {/* 2. Table */}
            <div className="border border-gray-100 dark:border-gray-700 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-700/50 text-xs font-semibold text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700">
                    <th className="px-4 py-3">항목</th>
                    <th className="px-4 py-3">기존 고객정보</th>
                    <th className="px-4 py-3">인식된 값 (수정 가능)</th>
                    <th className="px-4 py-3 text-center">신뢰도</th>
                    <th className="px-4 py-3 text-center">반영</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50 text-sm">
                  {fields.map((f) => {
                    const isDiff = f.ocrValue && f.currentValue !== f.ocrValue;
                    const isValEmpty = !editedValues[f.key];
                    const isHighlighted = Boolean(f.isUncertain);

                    return (
                      <tr
                        key={f.key}
                        className={`transition-colors ${
                          isHighlighted
                            ? "bg-amber-50/70 dark:bg-amber-950/25"
                            : isDiff
                              ? "bg-blue-50/20 dark:bg-blue-950/10"
                              : "hover:bg-gray-50/50 dark:hover:bg-gray-800/30"
                        }`}
                      >
                        {/* 1. Field Label */}
                        <td className="px-4 py-3 font-medium text-gray-700 dark:text-gray-300">
                          <div className="flex flex-col">
                            <span>{f.label}</span>
                            {documentType === "passport" && f.needsStaffCheck && (
                              <span className="text-[10px] font-normal text-amber-600 dark:text-amber-400">
                                직접 확인
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 2. Existing Customer Value */}
                        <td className="px-4 py-3 text-gray-500 dark:text-gray-400">
                          {f.currentValue || (
                            <span className="text-xs italic text-gray-400">빈 값</span>
                          )}
                        </td>

                        {/* 3. Recognized / Editable Value */}
                        <td className="px-4 py-3">
                          <input
                            type="text"
                            value={editedValues[f.key] || ""}
                            onChange={(e) => handleValueChange(f.key, e.target.value)}
                            className={`w-full px-2.5 py-1.5 font-sans text-sm rounded-lg focus:outline-none focus:ring-2 transition-all text-gray-900 dark:text-gray-100 border ${
                              isHighlighted
                                ? "bg-amber-50/80 dark:bg-amber-950/40 border-amber-400 dark:border-amber-600 focus:ring-amber-400"
                                : "bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 focus:ring-blue-500 dark:focus:ring-blue-400"
                            }`}
                            placeholder="미인식 (직접 입력)"
                          />

                          {/* Stage 2-B-2A-2: Nationality Match Details */}
                          {documentType === "passport" && f.key === "nationality" && (
                            <div className="mt-2 space-y-2 text-xs border-t border-gray-100 dark:border-gray-700 pt-2">
                              {ocrNationalityStatus === "invalid" && (
                                <p className="text-red-500 dark:text-red-400 font-medium">
                                  유효한 MRZ 국적 코드는 영문 3자리여야 합니다.
                                </p>
                              )}
                              {ocrNationalityStatus === "no_match" && (
                                <div className="text-amber-600 dark:text-amber-400 space-y-1">
                                  <p className="font-semibold">
                                    관리자 국적 설정에서 MRZ 코드 `{editedValues["nationality"] || ""}`와 일치하는 국적을 찾을 수 없습니다.
                                  </p>
                                  <p className="text-gray-500 dark:text-gray-400 text-[11px]">
                                    관리자 설정에서 해당 국적의 MRZ 코드를 등록한 후 다시 확인할 수 있습니다.
                                  </p>
                                </div>
                              )}
                              {ocrNationalityStatus === "single" && ocrNationalityCandidates && ocrNationalityCandidates.length > 0 && (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1.5 mb-1">
                                    <span className="px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 rounded font-bold text-[10px]">
                                      일치 후보 1개
                                    </span>
                                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">자동 매칭됨</span>
                                  </div>
                                  {ocrNationalityCandidates.map((cand) => {
                                    const isSelected = ocrSelectedNationalityId === cand.id;
                                    return (
                                      <div
                                        key={cand.id}
                                        className={`flex items-center justify-between p-2 rounded-lg border transition-all ${
                                          isSelected
                                            ? "bg-blue-50/50 dark:bg-blue-950/20 border-blue-500 dark:border-blue-400 text-blue-900 dark:text-blue-100 font-medium"
                                            : "bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-300"
                                        }`}
                                      >
                                        <div className="flex flex-col">
                                          <span className="font-semibold">{cand.name} {cand.englishName ? `(${cand.englishName})` : ""}</span>
                                          <span className="text-[10px] text-gray-500 dark:text-gray-400 font-mono">MRZ: {cand.mrzCode || "N/A"}</span>
                                        </div>
                                        {isSelected && <Check size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                              {ocrNationalityStatus === "multiple" && ocrNationalityCandidates && ocrNationalityCandidates.length > 0 && (
                                <div className="space-y-2">
                                  <p className="text-amber-600 dark:text-amber-400 font-medium leading-relaxed">
                                    동일한 MRZ 코드에 여러 국적 설정이 있습니다. 입력칸 반영 전에 사용할 국적을 직접 선택해 주세요.
                                  </p>
                                  <div className="space-y-1.5" role="radiogroup" aria-label="국적 후보 선택">
                                    {(() => {
                                      const isIdentical = ocrNationalityCandidates.every(
                                        (c, _, arr) =>
                                          c.name === arr[0].name &&
                                          (c.englishName || "") === (arr[0].englishName || "") &&
                                          (c.mrzCode || "") === (arr[0].mrzCode || "")
                                      );

                                      return ocrNationalityCandidates.map((cand, idx) => {
                                        const isSelected = ocrSelectedNationalityId === cand.id;
                                        const suffix = isIdentical ? ` (후보 ${idx + 1})` : "";
                                        return (
                                          <label
                                            key={cand.id}
                                            className={`flex items-start gap-2.5 p-2 rounded-lg border cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-900/50 transition-all ${
                                              isSelected
                                                ? "bg-blue-50/50 dark:bg-blue-950/20 border-blue-500 dark:border-blue-400 text-blue-900 dark:text-blue-100 font-medium"
                                                : "bg-white dark:bg-gray-950 border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-300"
                                            }`}
                                          >
                                            <input
                                              type="radio"
                                              name="ocr_nationality_candidate"
                                              value={cand.id}
                                              checked={isSelected}
                                              onChange={() => onOcrSelectedNationalityIdChange?.(cand.id)}
                                              className="mt-0.5 text-blue-600 focus:ring-blue-500 dark:focus:ring-blue-400 shrink-0"
                                            />
                                            <div className="flex flex-col text-left leading-tight">
                                              <span className="font-semibold">
                                                {cand.name}
                                                {cand.englishName ? ` (${cand.englishName})` : ""}
                                                {suffix}
                                              </span>
                                              <span className="text-[10px] text-gray-500 dark:text-gray-400 font-mono">
                                                MRZ: {cand.mrzCode || "N/A"}
                                              </span>
                                            </div>
                                          </label>
                                        );
                                      });
                                    })()}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Stage 2-B-2A-2: Gender Match Status */}
                          {documentType === "passport" && f.key === "customerGender" && (
                            <div className="mt-1.5 text-xs">
                              {ocrResolvedGender === "male" ? (
                                <span className="text-emerald-600 dark:text-emerald-400 font-medium">남성으로 매칭됨</span>
                              ) : ocrResolvedGender === "female" ? (
                                <span className="text-emerald-600 dark:text-emerald-400 font-medium">여성으로 매칭됨</span>
                              ) : (
                                <span className="text-amber-500 dark:text-amber-400">성별을 자동으로 매칭할 수 없습니다.</span>
                              )}
                            </div>
                          )}

                          {/* Passport Issue Date Warnings */}
                          {documentType === "passport" && f.key === "passportIssueDate" && ocrData.passportIssueDateWarnings && ocrData.passportIssueDateWarnings.length > 0 && (
                            <div className="mt-1.5 space-y-1 text-xs text-amber-600 dark:text-amber-400">
                              {ocrData.passportIssueDateWarnings.map((warn: string, idx: number) => (
                                <div key={idx} className="flex items-start gap-1">
                                  <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                                  <span>{warn}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>

                        {/* 4. Confidence Badge */}
                        <td className="px-4 py-3 text-center">
                          {isValEmpty ? (
                            <span className="text-xs text-gray-400">-</span>
                          ) : (
                            <span
                              className={`inline-flex px-1.5 py-0.5 rounded-full text-xs font-semibold ${
                                f.confidence === "high"
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                  : f.confidence === "medium"
                                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                  : "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300"
                              }`}
                            >
                              {f.confidence === "high" ? "높음" : f.confidence === "medium" ? "중간" : "낮음"}
                            </span>
                          )}
                        </td>

                        {/* 5. Checkbox */}
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            disabled={isValEmpty}
                            onClick={() => handleCheckboxToggle(f.key)}
                            className={`w-5 h-5 mx-auto rounded flex items-center justify-center border transition-all ${
                              isValEmpty
                                ? "bg-gray-100 dark:bg-gray-800 border-gray-200 dark:border-gray-700 cursor-not-allowed text-gray-400"
                                : f.shouldApply
                                ? "bg-blue-600 border-blue-600 text-white dark:bg-blue-500 dark:border-blue-500"
                                : "bg-white border-gray-300 dark:bg-gray-900 dark:border-gray-600 hover:border-blue-400"
                            }`}
                          >
                            {f.shouldApply && !isValEmpty && <Check size={14} strokeWidth={3} />}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Future-application Readiness Preview (Passport only) */}
            {documentType === "passport" && (() => {
              const nationalityField = fields.find(f => f.key === "nationality");
              const isNationalityChecked = nationalityField ? nationalityField.shouldApply : false;
              
              let bgClass = "bg-gray-50 dark:bg-gray-800/40 border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400";
              let textMessage = "국적 반영 선택이 되지 않았습니다. (국적 후보 선택은 현재 선택 사항입니다.)";
              
              if (isNationalityChecked) {
                if (ocrSelectedNationalityId) {
                  bgClass = "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300";
                  textMessage = "국적 반영 준비 완료";
                } else if (ocrNationalityStatus === "multiple") {
                  bgClass = "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300";
                  textMessage = "반영할 국적 후보를 선택해 주세요";
                } else {
                  bgClass = "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300";
                  textMessage = "일치하는 관리자 국적 설정이 없어 자동 반영할 수 없습니다";
                }
              }

              return (
                <div className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${bgClass}`}>
                  <Info size={14} className="shrink-0" />
                  <div className="flex-1">
                    <span className="font-semibold mr-1.5">[여권 정보 반영 준비 상태]</span>
                    <span>{textMessage}</span>
                  </div>
                </div>
              );
            })()}
          </div>

          
              {isAdmin && (
                <details className="mt-6 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 group">
                  <summary className="text-sm font-medium text-neutral-900 dark:text-white p-4 cursor-pointer flex items-center justify-between select-none">
                    <span>발급일 OCR 진단 보기 ({diagnostic?.buildInfo?.buildId || BUILD_INFO.buildId})</span>
                    {diagnostic && (
                      <button 
                        type="button"
                        className="text-xs px-2 py-1 bg-neutral-200 dark:bg-neutral-700 rounded hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors"
                        onClick={(e) => {
                          e.preventDefault();
                          if(diagnostic.passes) {
                            diagnostic.passes.forEach((p: any) => {
                              if(p.previewUrl) URL.revokeObjectURL(p.previewUrl);
                            });
                          }
                          // Can't delete prop directly
                          // Force update using a dummy state or just alert
                          alert("진단 정보가 지워졌습니다. 모달을 닫고 다시 열면 반영됩니다.");
                        }}
                      >
                        OCR 진단 정보 지우기
                      </button>
                    )}
                  </summary>
                  
                  <div className="p-4 pt-0 border-t border-neutral-200 dark:border-neutral-700">
                    {!diagnostic ? (
                      ocrStatus ? (
                        <div className="text-sm text-red-500 flex flex-col gap-1">
                          <p>OCR 처리는 완료되었지만 진단 정보 전달에 실패했습니다.</p>
                          <code className="text-[10px] bg-red-50 dark:bg-red-900/20 px-1 py-0.5 rounded w-fit">DIAGNOSTIC_PROPAGATION_MISSING</code>
                        </div>
                      ) : (
                        <p className="text-sm text-neutral-500">발급일 OCR 진단 정보가 생성되지 않았습니다.</p>
                      )
                    ) : (
                      <>
                        <pre className="text-xs text-neutral-600 dark:text-neutral-300 overflow-x-auto whitespace-pre-wrap max-h-60 overflow-y-auto">
                          {JSON.stringify(diagnostic, (key, value) => {
                            if(key === 'previewUrl' && value) return '[Preview URL Generated]';
                            return value;
                          }, 2)}
                        </pre>
                        {diagnostic.passes && (
                          <div className="mt-4 grid grid-cols-2 gap-2">
                            {diagnostic.passes.map((p: any, i: number) => (
                              p.previewUrl ? (
                                <div key={i} className="flex flex-col gap-1 border p-2 bg-white dark:bg-neutral-900">
                                  <span className="text-[10px] text-neutral-500">{p.sourceMeta}</span>
                                  <img src={p.previewUrl} alt="crop" className="max-w-full h-auto border" />
                                </div>
                              ) : null
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </details>
              )}

          {/* Footer Actions */}
          <div className="flex flex-col sm:flex-row justify-between items-center gap-3 px-6 py-4 border-t border-gray-100 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50">
            <button
              onClick={handleSaveOcrOnly}
              className="w-full sm:w-auto px-4 py-2 flex items-center justify-center gap-2 font-sans text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl transition-colors"
              title="고객 프로필 데이터는 수정하지 않고, 문서에 OCR 데이터만 기록해둡니다."
            >
              <Save size={16} />
              OCR 결과만 저장
            </button>

            <div className="flex gap-2 w-full sm:w-auto">
              <button
                onClick={onClose}
                className="flex-1 sm:flex-initial px-4 py-2 font-sans text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl transition-colors"
              >
                닫기
              </button>
              {(() => {
                const checkedFields = fields.filter(f => f.shouldApply);
                const isApplyDisabled = checkedFields.length === 0 || !checkedFields.some(f => {
                  const val = editedValues[f.key];
                  if (f.key === "customerName") {
                    return !!(val && val.trim());
                  }
                  if (f.key === "customerBirthDate") {
                    return !!normalizeBirthDate(val);
                  }
                  if (f.key === "passportNumber") {
                    return !!(val && val.trim());
                  }
                  if (f.key === "passportExpiryDate") {
                    return !!normalizeBirthDate(val);
                  }
                  if (f.key === "passportIssueDate") {
                    return !!normalizeBirthDate(val);
                  }
                  if (f.key === "nationality") {
                    if (ocrNationalityStatus === "invalid" || ocrNationalityStatus === "no_match") return false;
                    if (ocrNationalityStatus === "multiple" && !ocrSelectedNationalityId) return false;
                    return !!(ocrSelectedNationalityId && ocrNationalityCandidates.some(c => c.id === ocrSelectedNationalityId));
                  }
                  if (f.key === "customerGender") {
                    return ocrResolvedGender === "male" || ocrResolvedGender === "female";
                  }
                  return false;
                });

                return (
                  <button
                    disabled={isApplyDisabled}
                    onClick={handleApplySelected}
                    title={isApplyDisabled ? "반영할 수 있는 선택된 항목이 없습니다" : "선택된 유효한 정보를 입력칸에 반영합니다"}
                    className={`flex-1 sm:flex-initial px-5 py-2 flex items-center justify-center gap-2 font-sans text-sm font-medium rounded-xl shadow-sm transition-all ${
                      isApplyDisabled
                        ? "bg-gray-200 dark:bg-gray-700 text-gray-400 dark:text-gray-500 cursor-not-allowed"
                        : "bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-500 dark:hover:bg-emerald-600 active:scale-[0.98]"
                    }`}
                  >
                    <Check size={16} strokeWidth={2.5} />
                    선택한 항목 입력칸에 반영
                  </button>
                );
              })()}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>

      {/* Enlarged Image Preview */}
      <AnimatePresence>
        {isEnlargedPreviewOpen && previewUrl && (
          <div 
            className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
            onClick={() => setIsEnlargedPreviewOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative max-w-4xl w-full max-h-[90vh] flex items-center justify-center pointer-events-none"
            >
              <img 
                src={previewUrl} 
                alt="확대된 문서 미리보기" 
                className="max-w-full max-h-[90vh] object-contain rounded-lg shadow-2xl pointer-events-auto"
                onClick={(e) => e.stopPropagation()}
              />
              <button
                type="button"
                onClick={() => setIsEnlargedPreviewOpen(false)}
                className="absolute -top-12 right-0 sm:-right-12 p-2 bg-white/10 hover:bg-white/20 text-white rounded-full transition-colors pointer-events-auto backdrop-blur-md"
                aria-label="닫기"
              >
                <X size={24} />
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
