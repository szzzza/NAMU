import React, { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, Check, AlertTriangle, Info, Save, ShieldCheck } from "lucide-react";
import { OcrFieldReview, compareCustomerAndOcr } from "../../utils/ocrFieldNormalizer";
import { OcrNationalityCandidate } from "../../types";
import { OcrFieldLocation, normalizeBox2d } from "../../types/ocr";
import { normalizeBirthDate } from "../../lib/utils";
import { BUILD_INFO } from "../../utils/buildInfo";
import {
  OcrReviewSplitLayout,
  OcrReviewFooter,
  NoLocationBadge,
  OcrViewerImage,
  OcrHighlightBox,
} from "./OcrReviewSplitLayout";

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
  // Re-recognition support
  onReRecognize?: () => void;
  isRecognizing?: boolean;
}

const REQUIRED_PASSPORT_KEYS = [
  "customerName",
  "customerBirthDate",
  "nationality",
  "passportNumber",
  "passportExpiryDate",
  "passportIssueDate",
  "customerGender",
];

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
  onReRecognize,
  isRecognizing = false,
}) => {
  const [localFields, setLocalFields] = useState<OcrFieldReview[]>([]);
  const [localEditedValues, setLocalEditedValues] = useState<Record<string, string>>({});

  const fields = ocrFields !== undefined ? ocrFields : localFields;
  const setFields = onOcrFieldsChange !== undefined ? onOcrFieldsChange : setLocalFields;

  const editedValues = ocrEditedValues !== undefined ? ocrEditedValues : localEditedValues;
  const setEditedValues = onOcrEditedValuesChange !== undefined ? onOcrEditedValuesChange : setLocalEditedValues;

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [activeFieldKey, setActiveFieldKey] = useState<string | null>(null);
  const [hoveredFieldKey, setHoveredFieldKey] = useState<string | null>(null);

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
    if (isOpen) {
      setActiveImageIndex(0);
      setActiveFieldKey(null);
      setHoveredFieldKey(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && ocrData && customerData) {
      if (ocrFields === undefined || ocrFields.length === 0) {
        const isPassport = documentType === "passport";
        const reviews = compareCustomerAndOcr(customerData, ocrData, isPassport);
        setFields(reviews);

        const initialEdits: Record<string, string> = {};
        reviews.forEach((f) => {
          initialEdits[f.key] = f.ocrValue;
        });
        setEditedValues(initialEdits);

        if (isPassport) {
          const nationalityReview = reviews.find((r) => r.key === "nationality");
          const genderReview = reviews.find((r) => r.key === "customerGender");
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

  // Build exact viewer images matching coordinates returned by OCR
  const viewerImages: OcrViewerImage[] = useMemo(() => {
    const previewList: string[] = Array.isArray(ocrData?.previewImages)
      ? ocrData.previewImages.filter((u: any) => typeof u === "string" && u.length > 0)
      : [];
    if (previewList.length > 0) {
      return previewList.map((url, idx) => ({
        id: `passport_img_${idx}`,
        url,
        label: previewList.length > 1 ? `${idx + 1}페이지` : sourceFile?.name || "여권 원본",
        fileName: sourceFile?.name || (previewList.length > 1 ? `여권 ${idx + 1}p` : "여권 원본"),
      }));
    }
    const fallbackUrl = ocrData?.previewDataUrl || previewUrl;
    if (fallbackUrl) {
      return [
        {
          id: "passport_img_0",
          url: fallbackUrl,
          label: sourceFile?.name || "여권 원본",
          fileName: sourceFile?.name || "여권 원본",
        },
      ];
    }
    return [];
  }, [ocrData?.previewImages, ocrData?.previewDataUrl, previewUrl, sourceFile?.name]);

  // Normalize fieldLocations strictly (never guess missing positions)
  const fieldLocations: Record<string, OcrFieldLocation> = useMemo(() => {
    const raw = ocrData?.fieldLocations;
    if (!raw || typeof raw !== "object") return {};
    const out: Record<string, OcrFieldLocation> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v !== "object") continue;
      const loc = v as any;
      const normBox = normalizeBox2d(loc.box_2d);
      if (!normBox) continue;
      const imgIdx =
        typeof loc.imageIndex === "number" &&
        loc.imageIndex >= 0 &&
        loc.imageIndex < Math.max(1, viewerImages.length)
          ? loc.imageIndex
          : 0;
      out[k] = { imageIndex: imgIdx, box_2d: normBox };
    }
    return out;
  }, [ocrData?.fieldLocations, viewerImages.length]);

  const highlightBoxes: OcrHighlightBox[] = useMemo(
    () =>
      Object.entries(fieldLocations).map(([fieldKey, loc]) => {
        const f = fields.find((x) => x.key === fieldKey);
        return {
          fieldKey,
          label: f?.label || fieldKey,
          valuePreview: editedValues[fieldKey] || f?.ocrValue || "",
          imageIndex: loc.imageIndex,
          box_2d: loc.box_2d,
        };
      }),
    [fieldLocations, fields, editedValues]
  );

  if (!isOpen || !ocrData) return null;

  const docTypeName = documentType === "passport" ? "여권" : "외국인등록증";
  const hasValidationFailed = ocrStatus === "needs_review";
  const hasDifferences = fields.some((f) => f.ocrValue && f.currentValue !== f.ocrValue);

  const hasEmptyRequiredPassportField =
    documentType === "passport" &&
    REQUIRED_PASSPORT_KEYS.some((k) => {
      const f = fields.find((item) => item.key === k);
      const val = editedValues[k] ?? f?.ocrValue ?? "";
      return !String(val || "").trim();
    });

  const shouldShowReRecognize =
    Boolean(onReRecognize) &&
    (ocrStatus === "failed" ||
      Boolean(ocrData?.failureReason) ||
      ocrData?.mrzValid === false ||
      (Array.isArray(ocrData?.uncertainFields) && ocrData.uncertainFields.length > 0) ||
      fields.some((f) => Boolean(f.isUncertain)) ||
      hasEmptyRequiredPassportField);

  const handleValueChange = (key: string, newValue: string) => {
    setEditedValues((prev) => ({ ...prev, [key]: newValue }));

    setFields((prevFields) =>
      prevFields.map((f) => {
        if (f.key === key) {
          const hasDiff = !!newValue && f.currentValue !== newValue;
          return {
            ...f,
            ocrValue: newValue,
            shouldApply: hasDiff,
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
    setFields((prev) =>
      prev.map((f) => {
        if (f.key === key) {
          if (!editedValues[key]) return f;
          return { ...f, shouldApply: !f.shouldApply };
        }
        return f;
      })
    );
  };

  const handleApplySelected = () => {
    const selectedFields: Record<string, any> = {};
    fields.forEach((f) => {
      if (f.shouldApply && editedValues[f.key]) {
        selectedFields[f.key] = editedValues[f.key];
      }
    });
    onApply(selectedFields, false);
  };

  const handleSaveOcrOnly = () => {
    onApply({}, true);
  };

  const checkedFields = fields.filter((f) => f.shouldApply);
  const isApplyDisabled =
    isRecognizing ||
    checkedFields.length === 0 ||
    !checkedFields.some((f) => {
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
        return !!(
          ocrSelectedNationalityId &&
          ocrNationalityCandidates.some((c) => c.id === ocrSelectedNationalityId)
        );
      }
      if (f.key === "customerGender") {
        return ocrResolvedGender === "male" || ocrResolvedGender === "female";
      }
      return false;
    });

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm overflow-hidden">
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 15 }}
          className="relative flex flex-col w-full max-w-7xl h-[94vh] max-h-[960px] bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden"
        >
          {/* Header */}
          <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50 shrink-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  hasValidationFailed ? "bg-amber-500" : "bg-emerald-500"
                }`}
              />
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
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer"
              aria-label="닫기"
            >
              <X size={18} />
            </button>
          </div>

          {/* Shared Split Review Viewer */}
          <OcrReviewSplitLayout
            images={viewerImages}
            activeImageIndex={activeImageIndex}
            onActiveImageIndexChange={setActiveImageIndex}
            boxes={highlightBoxes}
            activeFieldKey={activeFieldKey}
            hoveredFieldKey={hoveredFieldKey}
            onSelectField={(fieldKey) => setActiveFieldKey(fieldKey)}
            onHoverField={setHoveredFieldKey}
            isRecognizing={isRecognizing}
            recognizingTitle={`${docTypeName} 재인식 중...`}
            recognizingMessage="직접 수정한 항목은 덮어쓰지 않고 유지됩니다."
            rightPaneHeader={
              <div className="space-y-3">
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

                {/* Alerts & Notices */}
                {hasValidationFailed && (
                  <div className="flex items-start gap-3 p-3.5 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 rounded-xl border border-amber-200 dark:border-amber-900/50">
                    <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                    <div className="text-sm">
                      <p className="font-semibold">
                        일부 항목 검증 미완료 · 노란색 항목을 확인해 주세요
                      </p>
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
                  <div className="flex items-start gap-3 p-3.5 bg-blue-50 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200 rounded-xl border border-blue-100 dark:border-blue-900/50">
                    <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                    <div className="text-sm">
                      <p className="font-semibold">고객정보 상이 안내</p>
                      <p className="mt-0.5 text-xs opacity-90">
                        새 문서에서 기존 고객정보와 다른 값이 인식되었습니다. 성명·국적·성별·발급일을 포함한 항목을 확인 후 반영해 주세요.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            }
          >
            {/* Unified Card Field Rows */}
            <div className="space-y-2.5">
              {fields.map((f) => {
                const isDiff = f.ocrValue && f.currentValue !== f.ocrValue;
                const isValEmpty = !editedValues[f.key];
                const isHighlighted = Boolean(f.isUncertain);
                const isCurrent = activeFieldKey === f.key || hoveredFieldKey === f.key;
                const hasLoc = Boolean(fieldLocations[f.key]);

                return (
                  <div
                    key={f.key}
                    id={`ocr-field-row-${f.key}`}
                    onMouseEnter={() => setHoveredFieldKey(f.key)}
                    onMouseLeave={() => setHoveredFieldKey(null)}
                    onClick={() => setActiveFieldKey(f.key)}
                    className={`p-3.5 rounded-2xl border transition-all bg-white dark:bg-neutral-900 shadow-sm space-y-2 ${
                      isCurrent
                        ? "border-amber-400 ring-2 ring-amber-400/25 bg-amber-50/15"
                        : isHighlighted
                          ? "border-amber-300 dark:border-amber-700/70 bg-amber-50/50 dark:bg-amber-950/20"
                          : isDiff
                            ? "border-blue-200 dark:border-blue-800/60"
                            : "border-neutral-200 dark:border-neutral-800"
                    }`}
                  >
                    {/* Top row: Checkbox + Label + Badges */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          disabled={isValEmpty}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCheckboxToggle(f.key);
                          }}
                          className={`w-5 h-5 rounded flex items-center justify-center border transition-all shrink-0 ${
                            isValEmpty
                              ? "bg-gray-100 dark:bg-gray-800 border-gray-200 dark:border-gray-700 cursor-not-allowed text-gray-400"
                              : f.shouldApply
                                ? "bg-amber-500 border-amber-500 text-white cursor-pointer"
                                : "bg-white border-gray-300 dark:bg-gray-900 dark:border-gray-600 hover:border-amber-400 cursor-pointer"
                          }`}
                          aria-label={`${f.label} 반영 선택`}
                        >
                          {f.shouldApply && !isValEmpty && <Check size={13} strokeWidth={3} />}
                        </button>
                        <span className="text-xs font-bold text-gray-800 dark:text-gray-200 truncate">
                          {f.label}
                        </span>
                        {documentType === "passport" && f.needsStaffCheck && (
                          <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400 shrink-0">
                            직접 확인
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!hasLoc && <NoLocationBadge />}
                        {!isValEmpty && (
                          <span
                            className={`inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                              f.confidence === "high"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                : f.confidence === "medium"
                                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                  : "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300"
                            }`}
                          >
                            {f.confidence === "high"
                              ? "높음"
                              : f.confidence === "medium"
                                ? "중간"
                                : "낮음"}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Existing value vs Recognized value */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                      <div className="sm:col-span-4 px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-700/70">
                        <span className="block text-[10px] font-semibold text-gray-400 dark:text-gray-500">
                          기존 고객정보
                        </span>
                        <span className="text-xs text-gray-600 dark:text-gray-300 break-all">
                          {f.currentValue || (
                            <span className="italic text-gray-400">빈 값</span>
                          )}
                        </span>
                      </div>

                      <div className="sm:col-span-8">
                        <input
                          type="text"
                          value={editedValues[f.key] || ""}
                          onFocus={() => setActiveFieldKey(f.key)}
                          onChange={(e) => handleValueChange(f.key, e.target.value)}
                          className={`w-full px-3 py-1.5 font-sans text-sm rounded-lg focus:outline-none focus:ring-2 transition-all text-gray-900 dark:text-gray-100 border ${
                            isHighlighted
                              ? "bg-amber-50/80 dark:bg-amber-950/40 border-amber-400 dark:border-amber-600 focus:ring-amber-400"
                              : "bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 focus:ring-amber-400"
                          }`}
                          placeholder="미인식 (직접 입력)"
                        />
                      </div>
                    </div>

                    {/* Stage 2-B-2A-2: Nationality Match Details */}
                    {documentType === "passport" && f.key === "nationality" && (
                      <div className="mt-1 space-y-2 text-xs border-t border-gray-100 dark:border-gray-700 pt-2">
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
                        {ocrNationalityStatus === "single" &&
                          ocrNationalityCandidates &&
                          ocrNationalityCandidates.length > 0 && (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 mb-1">
                                <span className="px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 rounded font-bold text-[10px]">
                                  일치 후보 1개
                                </span>
                                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                  자동 매칭됨
                                </span>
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
                                      <span className="font-semibold">
                                        {cand.name} {cand.englishName ? `(${cand.englishName})` : ""}
                                      </span>
                                      <span className="text-[10px] text-gray-500 dark:text-gray-400 font-mono">
                                        MRZ: {cand.mrzCode || "N/A"}
                                      </span>
                                    </div>
                                    {isSelected && (
                                      <Check size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        {ocrNationalityStatus === "multiple" &&
                          ocrNationalityCandidates &&
                          ocrNationalityCandidates.length > 0 && (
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
                      <div className="text-xs">
                        {ocrResolvedGender === "male" ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            남성으로 매칭됨
                          </span>
                        ) : ocrResolvedGender === "female" ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            여성으로 매칭됨
                          </span>
                        ) : (
                          <span className="text-amber-500 dark:text-amber-400">
                            성별을 자동으로 매칭할 수 없습니다.
                          </span>
                        )}
                      </div>
                    )}

                    {/* Passport Issue Date Warnings */}
                    {documentType === "passport" &&
                      f.key === "passportIssueDate" &&
                      ocrData.passportIssueDateWarnings &&
                      ocrData.passportIssueDateWarnings.length > 0 && (
                        <div className="space-y-1 text-xs text-amber-600 dark:text-amber-400">
                          {ocrData.passportIssueDateWarnings.map((warn: string, idx: number) => (
                            <div key={idx} className="flex items-start gap-1">
                              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                              <span>{warn}</span>
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                );
              })}

              {/* Future-application Readiness Preview (Passport only) */}
              {documentType === "passport" && (() => {
                const nationalityField = fields.find((f) => f.key === "nationality");
                const isNationalityChecked = nationalityField ? nationalityField.shouldApply : false;

                let bgClass =
                  "bg-gray-50 dark:bg-gray-800/40 border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400";
                let textMessage =
                  "국적 반영 선택이 되지 않았습니다. (국적 후보 선택은 현재 선택 사항입니다.)";

                if (isNationalityChecked) {
                  if (ocrSelectedNationalityId) {
                    bgClass =
                      "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300";
                    textMessage = "국적 반영 준비 완료";
                  } else if (ocrNationalityStatus === "multiple") {
                    bgClass =
                      "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300";
                    textMessage = "반영할 국적 후보를 선택해 주세요";
                  } else {
                    bgClass =
                      "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300";
                    textMessage =
                      "일치하는 관리자 국적 설정이 없어 자동 반영할 수 없습니다";
                  }
                }

                return (
                  <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${bgClass}`}>
                    <Info size={14} className="shrink-0" />
                    <div className="flex-1">
                      <span className="font-semibold mr-1.5">[여권 정보 반영 준비 상태]</span>
                      <span>{textMessage}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Admin diagnostics */}
              {isAdmin && (
                <details className="border border-neutral-200 dark:border-neutral-700 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 group">
                  <summary className="text-sm font-medium text-neutral-900 dark:text-white p-3.5 cursor-pointer flex items-center justify-between select-none">
                    <span>
                      발급일 OCR 진단 보기 ({diagnostic?.buildInfo?.buildId || BUILD_INFO.buildId})
                    </span>
                  </summary>
                  <div className="p-3.5 pt-0 border-t border-neutral-200 dark:border-neutral-700">
                    {!diagnostic ? (
                      ocrStatus ? (
                        <div className="text-sm text-red-500 flex flex-col gap-1">
                          <p>OCR 처리는 완료되었지만 진단 정보 전달에 실패했습니다.</p>
                          <code className="text-[10px] bg-red-50 dark:bg-red-900/20 px-1 py-0.5 rounded w-fit">
                            DIAGNOSTIC_PROPAGATION_MISSING
                          </code>
                        </div>
                      ) : (
                        <p className="text-sm text-neutral-500">
                          발급일 OCR 진단 정보가 생성되지 않았습니다.
                        </p>
                      )
                    ) : (
                      <>
                        <pre className="text-xs text-neutral-600 dark:text-neutral-300 overflow-x-auto whitespace-pre-wrap max-h-60 overflow-y-auto">
                          {JSON.stringify(
                            diagnostic,
                            (key, value) => {
                              if (key === "previewUrl" && value) return "[Preview URL Generated]";
                              return value;
                            },
                            2
                          )}
                        </pre>
                        {diagnostic.passes && (
                          <div className="mt-4 grid grid-cols-2 gap-2">
                            {diagnostic.passes.map((p: any, i: number) =>
                              p.previewUrl ? (
                                <div
                                  key={i}
                                  className="flex flex-col gap-1 border p-2 bg-white dark:bg-neutral-900"
                                >
                                  <span className="text-[10px] text-neutral-500">
                                    {p.sourceMeta}
                                  </span>
                                  <img
                                    src={p.previewUrl}
                                    alt="crop"
                                    className="max-w-full h-auto border"
                                  />
                                </div>
                              ) : null
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </details>
              )}
            </div>
          </OcrReviewSplitLayout>

          {/* Unified Footer */}
          <OcrReviewFooter
            leftContent={
              <button
                type="button"
                onClick={handleSaveOcrOnly}
                className="px-4 py-2 text-xs font-bold text-neutral-700 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                title="고객 프로필 데이터는 수정하지 않고, 문서에 OCR 데이터만 기록해둡니다."
              >
                <Save size={14} />
                <span>OCR 결과만 저장</span>
              </button>
            }
            showReRecognize={shouldShowReRecognize}
            onReRecognize={onReRecognize}
            isRecognizing={isRecognizing}
            onCancel={onClose}
            onSave={handleApplySelected}
            saveDisabled={isApplyDisabled}
          />
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
