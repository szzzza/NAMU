import React, { useState, useRef, useEffect } from "react";
import { 
  getResidenceRegions, 
  saveResidenceRegions, 
  clearResidenceRegions,
  ResidenceDocumentType,
  ResidenceDocumentSide,
  ResidenceLayoutVersion,
  OcrRegion
} from "../../config/residenceCardOcrRegions";
import { ResidenceCardOcrRegionEditor } from "./ResidenceCardOcrRegionEditor";
import { Settings, Info, RotateCw, ChevronDown } from "lucide-react";

const REGION_LABELS: Record<string, string> = {
  alienRegistrationNumber: "외국인등록번호",
  fullName: "성명",
  nationality: "국적",
  gender: "성별",
  statusOfStay: "체류자격",
  issueDate: "발급일자",
  stayPeriodTable: "체류기간",
  addressHistoryTable: "체류지",
};


function CustomSelect({
  value,
  options,
  onChange
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (val: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedOption = options.find((o) => o.value === value);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`flex items-center justify-between w-full min-w-[150px] bg-white dark:bg-neutral-900 border ${isOpen ? "border-blue-500 ring-2 ring-blue-500/20" : "border-neutral-200 dark:border-neutral-800"} text-neutral-700 dark:text-neutral-200 text-sm font-semibold rounded-xl px-4 py-2.5 focus:outline-none transition-all cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800`}
      >
        <span>{selectedOption?.label}</span>
        <ChevronDown className={`w-4 h-4 ml-2 text-neutral-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="absolute z-10 w-full mt-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-xl overflow-hidden py-1.5 animate-in fade-in zoom-in-95 duration-100">
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                className={`flex items-center justify-between w-full text-left px-4 py-2.5 text-sm font-semibold transition-colors ${
                  isSelected
                    ? "bg-blue-600 text-white dark:bg-blue-600 dark:text-white"
                    : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                <span>{option.label}</span>
                
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ResidenceCardOcrRegionSettings() {
  const [docType, setDocType] = useState<ResidenceDocumentType>("registration");
  const [side, setSide] = useState<ResidenceDocumentSide>("front");
  const [layoutVersion, setLayoutVersion] = useState<ResidenceLayoutVersion>("modern");
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  // Trigger re-render when local storage changes
  const [renderTrigger, setRenderTrigger] = useState(0);

  // Migrate "외국인등록증 앞면 구형" settings to "신형" on mount
  useEffect(() => {
    try {
      const legacyKey1 = "residence_ocr_regions_registration_legacy_front";
      const legacyKey2 = "residence_ocr_regions_registration_front";
      const modernKey = "residence_ocr_regions_registration_modern_front";

      const legacyData = localStorage.getItem(legacyKey1) || localStorage.getItem(legacyKey2);
      if (legacyData) {
        localStorage.setItem(modernKey, legacyData);
        localStorage.removeItem(legacyKey1);
        localStorage.removeItem(legacyKey2);
        setRenderTrigger(v => v + 1);
      }
    } catch (e) {
      console.error("Migration failed:", e);
    }
  }, []);
  
  const newKey = `residence_ocr_regions_${docType}_${layoutVersion}_${side}`;
  const hasLocalSettings = !!localStorage.getItem(newKey) || (layoutVersion === "legacy" && !!localStorage.getItem(`residence_ocr_regions_${docType}_${side}`));
  const regions = getResidenceRegions(docType, side, layoutVersion);

  const handleClear = () => {
    clearResidenceRegions(docType, side, layoutVersion);
    setRenderTrigger(v => v + 1);
  };

  return (
    <div className="space-y-6">
      {/* Title & Description */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-bold dark:text-white">등록증 OCR 영역 설정</h3>
            <span className={`px-2.5 py-1 text-xs font-bold rounded-full border ${hasLocalSettings ? "bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200/50" : "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border-emerald-200/50"}`}>
              {hasLocalSettings ? "사용자 설정 사용 중" : "기본 설정 사용 중"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {hasLocalSettings && (
              <button
                type="button"
                onClick={handleClear}
                className="px-4 py-2.5 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition flex items-center justify-center gap-1.5"
              >
                <RotateCw size={14} />
                기본값 복원
              </button>
            )}
            
            <button
              type="button"
              onClick={() => setIsEditorOpen(true)}
              className="px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition shrink-0 flex items-center justify-center gap-1.5 shadow-md"
            >
              <Settings size={14} />
              영역 설정
            </button>
          </div>
        </div>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          외국인등록증, 거소증, 영주증의 앞/뒷면 OCR 인식 영역을 설정합니다.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 mb-2">
        <CustomSelect
          value={docType}
          onChange={(val) => setDocType(val as ResidenceDocumentType)}
          options={[
            { value: "registration", label: "외국인등록증" },
            { value: "residence", label: "거소증" },
            { value: "permanent", label: "영주증" },
          ]}
        />
        <CustomSelect
          value={side}
          onChange={(val) => setSide(val as ResidenceDocumentSide)}
          options={[
            { value: "front", label: "앞면" },
            { value: "back", label: "뒷면" },
          ]}
        />
        <CustomSelect
          value={layoutVersion}
          onChange={(val) => setLayoutVersion(val as ResidenceLayoutVersion)}
          options={[
            { value: "modern", label: "신형 (2023-04-01 이후)" },
            { value: "legacy", label: "구형 (2023-03-31 이전)" },
          ]}
        />
      </div>

      {isEditorOpen && (
        <ResidenceCardOcrRegionEditor
          isOpen={isEditorOpen}
          onClose={() => setIsEditorOpen(false)}
          docType={docType}
          side={side}
          initialRegions={regions}
          layoutVersion={layoutVersion}
          onSave={(newRegions) => {
            saveResidenceRegions(docType, side, newRegions, layoutVersion);
            setRenderTrigger(v => v + 1);
            setIsEditorOpen(false);
          }}
        />
      )}
    </div>
  );
}
