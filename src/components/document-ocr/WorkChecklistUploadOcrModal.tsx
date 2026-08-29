import React, { useState, useEffect, useRef, useMemo } from "react";
import { 
  Upload, 
  X, 
  FileText, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle, 
  Check, 
  Loader2, 
  Eye, 
  ZoomIn, 
  ZoomOut, 
  RotateCw, 
  CheckSquare, 
  Square, 
  User, 
  Building, 
  Briefcase, 
  Calendar, 
  ArrowRight, 
  ChevronDown, 
  ChevronUp, 
  RefreshCw, 
  Edit3, 
  Save, 
  FileCheck,
  Maximize2,
  Minimize2,
  HelpCircle
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../../firebase";
import { cn } from "../../lib/utils";
import { Customer, JobSearchInfo } from "../../types";
import { 
  TASK_FORM_FIELDS, 
  DEFAULT_CHECKLIST_REGIONS, 
  TaskFormFieldDefinition, 
  OcrRegionNormalized 
} from "./WorkChecklistOcrSettings";
import { cropRegionToCanvas, testSingleRegionRecognition, OcrTestFieldResult } from "../../utils/ocrRegionTester";
import { mapChecklistOcrToJobSearchInfo } from "../../utils/checklistOcrMapper";

export interface WorkChecklistUploadOcrModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFile?: File | null;
  customerData?: Partial<Customer> | any;
  jobSearchInfo?: JobSearchInfo;
  onApply: (data: {
    customerUpdates: Partial<Customer>;
    jobSearchInfoUpdates: Partial<JobSearchInfo>;
    rawOcrData: Record<string, string>;
    file?: File | null;
  }) => void;
}

const CATEGORY_META: Record<string, { label: string; icon: any; color: string; badgeColor: string }> = {
  personal: {
    label: "인적사항 및 체류정보",
    icon: User,
    color: "text-blue-600 dark:text-blue-400",
    badgeColor: "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border-blue-200 dark:border-blue-800",
  },
  header: {
    label: "상단 관리 및 신체조건",
    icon: FileText,
    color: "text-purple-600 dark:text-purple-400",
    badgeColor: "bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 border-purple-200 dark:border-purple-800",
  },
  prevWork1: {
    label: "직전 근무처",
    icon: Building,
    color: "text-emerald-600 dark:text-emerald-400",
    badgeColor: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  },
  prevWork2: {
    label: "이전 근무처",
    icon: Building,
    color: "text-teal-600 dark:text-teal-400",
    badgeColor: "bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300 border-teal-200 dark:border-teal-800",
  },
  desiredConditions: {
    label: "근무처 희망조건",
    icon: Briefcase,
    color: "text-amber-600 dark:text-amber-400",
    badgeColor: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  },
  notesAndSign: {
    label: "특이사항 및 기타",
    icon: Calendar,
    color: "text-neutral-600 dark:text-neutral-400",
    badgeColor: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700",
  },
};

export const WorkChecklistUploadOcrModal: React.FC<WorkChecklistUploadOcrModalProps> = ({
  isOpen,
  onClose,
  initialFile,
  customerData,
  jobSearchInfo,
  onApply,
}) => {
  // Image & File states
  const [selectedFile, setSelectedFile] = useState<File | null>(initialFile || null);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageElementRef = useRef<HTMLImageElement | null>(null);

  // Template Regions
  const [regions, setRegions] = useState<Record<string, OcrRegionNormalized>>(DEFAULT_CHECKLIST_REGIONS);

  // OCR Execution State
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [recognitionProgress, setRecognitionProgress] = useState(0);
  const [currentRunningField, setCurrentRunningField] = useState("");
  const [ocrResults, setOcrResults] = useState<Record<string, OcrTestFieldResult>>({});
  const [editedValues, setEditedValues] = useState<Record<string, string>>({});
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // UI state
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [hoveredFieldKey, setHoveredFieldKey] = useState<string | null>(null);
  const [focusedFieldKey, setFocusedFieldKey] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [showOnlyWithValues, setShowOnlyWithValues] = useState(false);

  // Reset or initialize on open / file change
  useEffect(() => {
    if (isOpen) {
      if (initialFile) {
        setSelectedFile(initialFile);
        loadFile(initialFile);
      }
      loadTemplateRegions();
    } else {
      // Clear
      setIsRecognizing(false);
    }
  }, [isOpen, initialFile]);

  // Load custom regions from Firestore if exists
  const loadTemplateRegions = async () => {
    try {
      const docRef = doc(db, "admin_ocr_settings", "workChecklist_default");
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data();
        if (data.regions && Object.keys(data.regions).length > 0) {
          setRegions(data.regions);
          return;
        }
      }
    } catch (e) {
      console.warn("Could not load custom regions from Firestore, using default", e);
    }
    setRegions(DEFAULT_CHECKLIST_REGIONS);
  };

  const loadFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const url = e.target?.result as string;
      setImageSrc(url);
      const img = new Image();
      img.onload = () => {
        imageElementRef.current = img;
        // Auto start OCR once image loaded
        startBatchRecognition(img, file);
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  };

  const handleFileDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      setSelectedFile(file);
      loadFile(file);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      loadFile(file);
    }
  };

  // Run Batch OCR across all fields defined in the template
  const startBatchRecognition = async (imgObj?: HTMLImageElement, fileObj?: File) => {
    const img = imgObj || imageElementRef.current;
    if (!img) return;

    setIsRecognizing(true);
    setRecognitionProgress(0);
    setOcrResults({});
    setEditedValues({});
    setSelectedKeys(new Set());

    const fieldsToProcess = TASK_FORM_FIELDS.filter((f) => !!regions[f.key]);
    const total = fieldsToProcess.length;
    let completed = 0;
    const newResults: Record<string, OcrTestFieldResult> = {};
    const newEdits: Record<string, string> = {};
    const newSelected = new Set<string>();

    // Process in batches of 4 with Gemini AI as primary engine
    const BATCH_SIZE = 4;
    for (let i = 0; i < fieldsToProcess.length; i += BATCH_SIZE) {
      const batch = fieldsToProcess.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (fieldDef) => {
          const region = regions[fieldDef.key];
          setCurrentRunningField(fieldDef.label);
          try {
            const res = await testSingleRegionRecognition(
              img,
              region,
              fieldDef.key,
              fieldDef.label,
              fieldDef.type as any,
              "gemini",
              region.recognitionMode || fieldDef.defaultMode,
              region.choiceOptions || fieldDef.choiceOptions || fieldDef.defaultOptions
            );
            newResults[fieldDef.key] = res;
            const parsedVal = res.parsedValue === "(공란)" || res.parsedValue === "(인식된 내용 없음)" ? "" : res.parsedValue;
            newEdits[fieldDef.key] = parsedVal;
            if (parsedVal && parsedVal.trim().length > 0) {
              newSelected.add(fieldDef.key);
            }
          } catch (err: any) {
            console.error(`OCR error for ${fieldDef.key}:`, err);
            newResults[fieldDef.key] = {
              fieldKey: fieldDef.key,
              label: fieldDef.label,
              cropDataUrl: "",
              cropWidth: 0,
              cropHeight: 0,
              recognizedText: "",
              parsedValue: "",
              confidence: 0,
              executionTimeMs: 0,
              status: "error",
              engine: "CV Mark Detector",
              error: err.message || "판독 실패",
            };
          } finally {
            completed++;
            setRecognitionProgress(Math.round((completed / total) * 100));
          }
        })
      );
    }

    setOcrResults({ ...newResults });
    setEditedValues({ ...newEdits });
    setSelectedKeys(new Set(newSelected));
    setIsRecognizing(false);
    setCurrentRunningField("");
  };

  // Toggle selection
  const toggleSelectKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSelectAll = (select: boolean) => {
    if (select) {
      const all = new Set(TASK_FORM_FIELDS.map((f) => f.key));
      setSelectedKeys(all);
    } else {
      setSelectedKeys(new Set());
    }
  };

  const handleSelectOnlyRecognized = () => {
    const recognized = new Set<string>();
    Object.entries(editedValues).forEach(([k, v]) => {
      if (v && v.trim().length > 0) recognized.add(k);
    });
    setSelectedKeys(recognized);
  };

  // Get current form value for side-by-side comparison
  const getCurrentFormValue = (key: string): string => {
    if (!customerData && !jobSearchInfo) return "";
    switch (key) {
      case "customerName":
        return customerData?.customerName || customerData?.name || "";
      case "registrationNumber":
        return customerData?.registrationNumber || "";
      case "customerGender":
        return customerData?.customerGender === "male" || customerData?.gender === "male"
          ? "남 (male)"
          : customerData?.customerGender === "female" || customerData?.gender === "female"
          ? "여 (female)"
          : "";
      case "customerContact":
        return customerData?.customerContact || customerData?.contact || "";
      case "customerAddress":
        return customerData?.customerAddress || customerData?.address || "";
      case "nationality":
        return customerData?.nationality || "";
      case "currentVisa":
        return customerData?.visaType || "";
      case "targetVisa":
        return jobSearchInfo?.desiredVisaType || "";
      case "bodyHeight":
        return jobSearchInfo?.height ? `${jobSearchInfo.height} cm` : "";
      case "bodyWeight":
        return jobSearchInfo?.weight ? `${jobSearchInfo.weight} kg` : "";
      case "marriageStatus":
        return jobSearchInfo?.maritalStatus === "married" ? "기혼 (결혼)" : jobSearchInfo?.maritalStatus === "single" ? "미혼" : "";
      case "education":
        return jobSearchInfo?.educationLevel || "";
      case "schoolName":
        return jobSearchInfo?.finalSchoolName || "";
      case "stayPeriod":
        return jobSearchInfo?.residencePeriod || "";
      case "drivingLicense":
        return jobSearchInfo?.hasDriverLicense === "yes" ? "유 (있음)" : jobSearchInfo?.hasDriverLicense === "no" ? "무 (없음)" : "";
      case "certificates":
        return jobSearchInfo?.certifications || "";
      case "koreanTopik":
        return jobSearchInfo?.koreanLevel?.topik ? `${jobSearchInfo.koreanLevel.topik}급` : "";
      case "koreanKiip":
        return jobSearchInfo?.koreanLevel?.kiip ? `${jobSearchInfo.koreanLevel.kiip}단계` : "";
      case "koreanLevel":
        return jobSearchInfo?.koreanLevel?.general || "";
      case "prevCompany1_name":
        return jobSearchInfo?.prevWorkplace1?.companyName || "";
      case "prevCompany1_job":
        return jobSearchInfo?.prevWorkplace1?.jobRole || "";
      case "prevCompany1_wage":
        return jobSearchInfo?.prevWorkplace1?.salary ? `${jobSearchInfo.prevWorkplace1.salary}만원` : "";
      case "desiredJob":
        return jobSearchInfo?.desiredJobConditions?.desiredJobType || "";
      case "desiredLocation":
        return jobSearchInfo?.desiredJobConditions?.desiredWorkArea || "";
      case "desiredSalary":
        return jobSearchInfo?.desiredJobConditions?.desiredSalary ? `${jobSearchInfo.desiredJobConditions.desiredSalary}만원` : "";
      case "workDays":
        return jobSearchInfo?.desiredJobConditions?.workDaysPerWeek || "";
      case "specialNotes":
        return jobSearchInfo?.specialNotes || "";
      default:
        return "";
    }
  };

  // Perform Final Apply to Form
  const handleApplyToForm = () => {
    const mapping = mapChecklistOcrToJobSearchInfo(editedValues, selectedKeys, jobSearchInfo);
    onApply({
      customerUpdates: mapping.customerUpdates,
      jobSearchInfoUpdates: mapping.jobSearchInfoUpdates,
      rawOcrData: editedValues,
      file: selectedFile,
    });
    onClose();
  };

  // Filtered fields based on category tab & value filters
  const filteredFields = useMemo(() => {
    return TASK_FORM_FIELDS.filter((f) => {
      if (activeCategory !== "all" && f.category !== activeCategory) return false;
      if (showOnlyWithValues) {
        const val = editedValues[f.key];
        return val && val.trim().length > 0;
      }
      return true;
    });
  }, [activeCategory, showOnlyWithValues, editedValues]);

  const recognizedCount = Object.values(editedValues).filter((v) => v && v.trim().length > 0).length;
  const selectedCount = selectedKeys.size;

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-md overflow-hidden animate-in fade-in duration-200">
      <div className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-7xl h-[94vh] max-h-[960px] flex flex-col overflow-hidden">
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50/80 dark:bg-neutral-900/80 backdrop-blur-sm shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/20">
              <Sparkles size={20} className="animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
                  구직자 체크리스트 AI OCR 인식 및 필드 적용
                </h2>
                <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300 dark:border-amber-700/50">
                  Gemini Vision 3.7
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                업로드된 체크리스트 서식에서 28개 인적·경력·희망조건 항목을 자동 판독하여 서식에 직접 반영합니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {imageSrc && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-700/50 transition-all shadow-sm"
              >
                <Upload size={14} />
                다른 파일 선택
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png, image/jpeg, image/jpg, image/webp"
          onChange={handleFileSelect}
          className="hidden"
        />

        {/* Modal Body */}
        {!imageSrc ? (
          /* Step 1: Upload Dropzone when no file selected */
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleFileDrop}
            className={cn(
              "flex-1 flex flex-col items-center justify-center p-8 m-6 border-2 border-dashed rounded-3xl transition-all cursor-pointer select-none text-center",
              isDragOver
                ? "border-amber-500 bg-amber-50/50 dark:bg-amber-950/20 scale-[0.99]"
                : "border-neutral-300 dark:border-neutral-700 bg-neutral-50/50 dark:bg-neutral-800/20 hover:border-amber-400 dark:hover:border-amber-600 hover:bg-amber-50/20"
            )}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="w-20 h-20 rounded-3xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-4 shadow-inner">
              <Upload size={36} />
            </div>
            <h3 className="text-lg font-bold text-neutral-800 dark:text-neutral-100 mb-2">
              구직자 체크리스트 서식 이미지 업로드
            </h3>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-md mb-6 leading-relaxed">
              체크리스트 스캔본 또는 촬영 이미지(JPG, PNG, WEBP)를 이곳으로 드래그하거나 클릭하여 선택하세요.
            </p>
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 text-white font-bold text-xs shadow-md hover:bg-amber-600 transition-all">
              <Upload size={15} />
              파일 선택하여 즉시 분석 시작
            </div>
          </div>
        ) : (
          /* Step 2 & 3: Dual-pane Split View (Left Canvas + Right Recognition Review) */
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
            
            {/* Left Pane: Interactive Document Image Viewer with Bounding Boxes */}
            <div className="w-full lg:w-[45%] h-[320px] lg:h-auto bg-neutral-900 border-b lg:border-b-0 lg:border-r border-neutral-800 flex flex-col relative overflow-hidden shrink-0">
              
              {/* Viewer Controls */}
              <div className="p-3 bg-neutral-900/90 backdrop-blur-sm border-b border-neutral-800 flex items-center justify-between text-xs text-neutral-300 z-10">
                <div className="flex items-center gap-2 font-medium">
                  <FileText size={14} className="text-amber-400" />
                  <span className="truncate max-w-[180px]">{selectedFile?.name || "체크리스트 서식"}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoomLevel((prev) => Math.max(0.7, prev - 0.2))}
                    className="p-1.5 hover:bg-neutral-800 rounded-lg transition-colors text-neutral-400 hover:text-neutral-200"
                    title="축소"
                  >
                    <ZoomOut size={15} />
                  </button>
                  <span className="text-[11px] font-mono font-bold px-1.5 text-neutral-400">
                    {Math.round(zoomLevel * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoomLevel((prev) => Math.min(2.5, prev + 0.2))}
                    className="p-1.5 hover:bg-neutral-800 rounded-lg transition-colors text-neutral-400 hover:text-neutral-200"
                    title="확대"
                  >
                    <ZoomIn size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomLevel(1)}
                    className="p-1.5 hover:bg-neutral-800 rounded-lg transition-colors text-neutral-400 hover:text-neutral-200 ml-1"
                    title="기본 크기"
                  >
                    <RotateCw size={14} />
                  </button>
                </div>
              </div>

              {/* Scrollable Canvas Container */}
              <div className="flex-1 overflow-auto p-4 flex items-center justify-center relative bg-neutral-950/60">
                <div
                  className="relative transition-transform duration-150 origin-center select-none shadow-2xl rounded-lg overflow-hidden border border-neutral-800"
                  style={{ transform: `scale(${zoomLevel})` }}
                >
                  <img
                    src={imageSrc}
                    alt="Work Checklist Document"
                    className="max-w-[540px] w-full h-auto block object-contain pointer-events-none"
                  />

                  {/* Bounding Boxes Overlay */}
                  {TASK_FORM_FIELDS.map((f) => {
                    const r = regions[f.key];
                    if (!r) return null;
                    const isHovered = hoveredFieldKey === f.key;
                    const isFocused = focusedFieldKey === f.key;
                    const isSelected = selectedKeys.has(f.key);
                    const val = editedValues[f.key];
                    const hasVal = val && val.trim().length > 0;

                    return (
                      <div
                        key={f.key}
                        onMouseEnter={() => setHoveredFieldKey(f.key)}
                        onMouseLeave={() => setHoveredFieldKey(null)}
                        onClick={() => {
                          setFocusedFieldKey(f.key);
                          const el = document.getElementById(`ocr-field-row-${f.key}`);
                          el?.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                        style={{
                          left: `${r.x * 100}%`,
                          top: `${r.y * 100}%`,
                          width: `${r.w * 100}%`,
                          height: `${r.h * 100}%`,
                        }}
                        className={cn(
                          "absolute cursor-pointer transition-all duration-150 rounded border flex items-center justify-start px-1 overflow-hidden",
                          isFocused || isHovered
                            ? "bg-amber-400/40 border-amber-300 border-2 z-30 shadow-lg scale-[1.02]"
                            : isSelected && hasVal
                            ? "bg-emerald-500/20 border-emerald-400/80 border z-10"
                            : hasVal
                            ? "bg-blue-500/20 border-blue-400/70 border z-10"
                            : "bg-neutral-500/10 border-neutral-500/30 border-dashed z-0"
                        )}
                        title={`${f.label}: ${val || "(공란)"}`}
                      >
                        {(isHovered || isFocused) && (
                          <div className="absolute top-0 left-0 bg-neutral-900/90 text-amber-300 text-[10px] font-bold px-1.5 py-0.5 rounded shadow z-40 whitespace-nowrap">
                            {f.label}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Laser Scanning Effect during recognition */}
              {isRecognizing && (
                <div className="absolute inset-0 bg-neutral-950/70 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 z-30 text-white select-none">
                  <div className="w-16 h-16 relative flex items-center justify-center mb-4">
                    <Loader2 size={48} className="animate-spin text-amber-400 absolute" />
                    <Sparkles size={24} className="text-amber-300 animate-pulse" />
                  </div>
                  <h4 className="text-base font-bold text-white mb-2">
                    Gemini AI가 서식을 정밀 판독하고 있습니다...
                  </h4>
                  <p className="text-xs text-amber-300 font-medium mb-4">
                    현재 분석 항목: {currentRunningField || "전체 서식 매핑 중"}
                  </p>
                  <div className="w-64 bg-neutral-800 rounded-full h-2.5 overflow-hidden border border-neutral-700">
                    <div
                      className="bg-amber-500 h-full rounded-full transition-all duration-300"
                      style={{ width: `${recognitionProgress}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-mono text-neutral-400 mt-2">
                    {recognitionProgress}% 완료
                  </span>
                </div>
              )}
            </div>

            {/* Right Pane: Categorized OCR Review, Edit & Selection Cards */}
            <div className="flex-1 flex flex-col h-full bg-neutral-50/50 dark:bg-neutral-900/50 overflow-hidden">
              
              {/* Toolbar & Filter Bar */}
              <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shrink-0 space-y-3">
                
                {/* Stats & Quick Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      인식된 필드:
                    </span>
                    <span className="px-2 py-0.5 text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400 rounded-full">
                      {recognizedCount} / {TASK_FORM_FIELDS.length}개 판독
                    </span>
                    <span className="px-2 py-0.5 text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 rounded-full">
                      {selectedCount}개 선택됨
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectAll(true)}
                      className="px-2.5 py-1 text-[11px] font-bold text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg transition-colors"
                    >
                      전체 선택
                    </button>
                    <button
                      type="button"
                      onClick={handleSelectOnlyRecognized}
                      className="px-2.5 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800/40 rounded-lg transition-colors"
                    >
                      인식 항목만 선택
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectAll(false)}
                      className="px-2.5 py-1 text-[11px] font-bold text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg transition-colors"
                    >
                      선택 해제
                    </button>
                    <button
                      type="button"
                      onClick={() => startBatchRecognition()}
                      disabled={isRecognizing}
                      className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800/40 rounded-lg transition-colors disabled:opacity-50"
                      title="AI 재인식 실행"
                    >
                      <RefreshCw size={12} className={isRecognizing ? "animate-spin" : ""} />
                      재인식
                    </button>
                  </div>
                </div>

                {/* Category Navigation Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
                  <button
                    type="button"
                    onClick={() => setActiveCategory("all")}
                    className={cn(
                      "px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all",
                      activeCategory === "all"
                        ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-sm"
                        : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200"
                    )}
                  >
                    전체 보기 ({TASK_FORM_FIELDS.length})
                  </button>
                  {Object.entries(CATEGORY_META).map(([catKey, meta]) => {
                    const count = TASK_FORM_FIELDS.filter((f) => f.category === catKey).length;
                    const Icon = meta.icon;
                    return (
                      <button
                        key={catKey}
                        type="button"
                        onClick={() => setActiveCategory(catKey)}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all",
                          activeCategory === catKey
                            ? "bg-amber-500 text-white shadow-sm"
                            : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                        )}
                      >
                        <Icon size={13} />
                        <span>{meta.label}</span>
                        <span className="text-[10px] opacity-75">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable Fields Review List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {filteredFields.map((fieldDef) => {
                  const isSelected = selectedKeys.has(fieldDef.key);
                  const ocrRes = ocrResults[fieldDef.key];
                  const editedVal = editedValues[fieldDef.key] || "";
                  const currentFormVal = getCurrentFormValue(fieldDef.key);
                  const isFocused = focusedFieldKey === fieldDef.key;
                  const isHovered = hoveredFieldKey === fieldDef.key;
                  const catMeta = CATEGORY_META[fieldDef.category] || CATEGORY_META.notesAndSign;
                  const hasRecognizedValue = editedVal.trim().length > 0;

                  return (
                    <div
                      id={`ocr-field-row-${fieldDef.key}`}
                      key={fieldDef.key}
                      onMouseEnter={() => setHoveredFieldKey(fieldDef.key)}
                      onMouseLeave={() => setHoveredFieldKey(null)}
                      className={cn(
                        "p-3.5 rounded-2xl border transition-all bg-white dark:bg-neutral-900 shadow-sm",
                        isFocused || isHovered
                          ? "border-amber-400 ring-2 ring-amber-400/20 bg-amber-50/10"
                          : isSelected && hasRecognizedValue
                          ? "border-emerald-300 dark:border-emerald-800/80"
                          : "border-neutral-200 dark:border-neutral-800"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3 mb-2">
                        
                        {/* Checkbox + Label */}
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => toggleSelectKey(fieldDef.key)}
                            className={cn(
                              "w-5 h-5 rounded-md flex items-center justify-center transition-colors shrink-0",
                              isSelected
                                ? "bg-amber-500 text-white"
                                : "border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-800 text-transparent"
                            )}
                          >
                            <Check size={14} strokeWidth={3} />
                          </button>

                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                                {fieldDef.label}
                              </span>
                              <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full border", catMeta.badgeColor)}>
                                {catMeta.label}
                              </span>
                              {fieldDef.type === "choice" && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-500">
                                  선택 마킹
                                </span>
                              )}
                            </div>
                            {fieldDef.description && (
                              <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-0.5">
                                {fieldDef.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* OCR Status Badge */}
                        <div className="shrink-0 flex items-center gap-1.5">
                          {hasRecognizedValue ? (
                            <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800/40">
                              <CheckCircle2 size={12} />
                              판독 완료
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500 bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 rounded-md">
                              공란 / 미입력
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Input & Comparison Row */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2 pt-2 border-t border-neutral-100 dark:border-neutral-800/60">
                        
                        {/* OCR Recognized / Editable Field */}
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1">
                            <Sparkles size={11} />
                            인식된 값 (수정 가능)
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              value={editedVal}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditedValues((prev) => ({ ...prev, [fieldDef.key]: val }));
                                if (val.trim().length > 0 && !selectedKeys.has(fieldDef.key)) {
                                  toggleSelectKey(fieldDef.key);
                                }
                              }}
                              placeholder="인식된 내용 없음 (직접 입력 가능)"
                              className={cn(
                                "w-full px-3 py-2 text-xs font-semibold rounded-xl border transition-all",
                                hasRecognizedValue
                                  ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700/60 text-neutral-900 dark:text-neutral-100 focus:ring-2 focus:ring-amber-500/20"
                                  : "bg-neutral-50 dark:bg-neutral-800/50 border-neutral-200 dark:border-neutral-700 text-neutral-400"
                              )}
                            />
                            {hasRecognizedValue && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditedValues((prev) => ({ ...prev, [fieldDef.key]: "" }));
                                  setSelectedKeys((prev) => {
                                    const next = new Set(prev);
                                    next.delete(fieldDef.key);
                                    return next;
                                  });
                                }}
                                className="absolute right-2.5 top-2.5 text-neutral-400 hover:text-rose-500"
                                title="지우기"
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Existing Form Value */}
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                            <Edit3 size={11} />
                            현재 저장된 기존 서식 값
                          </label>
                          <div className="px-3 py-2 text-xs rounded-xl bg-neutral-100/70 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700/60 text-neutral-600 dark:text-neutral-300 font-medium truncate">
                            {currentFormVal ? (
                              <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                                {currentFormVal}
                              </span>
                            ) : (
                              <span className="text-neutral-400 italic">기존 입력값 없음</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Small Cropped Thumbnail Preview for confidence check */}
                      {ocrRes?.cropDataUrl && (
                        <div className="mt-2 flex items-center gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800/40 text-[10px] text-neutral-400">
                          <span className="font-medium shrink-0">크롭 원본:</span>
                          <div className="h-6 max-w-[220px] bg-neutral-100 dark:bg-neutral-800 rounded border border-neutral-200 dark:border-neutral-700 overflow-hidden flex items-center">
                            <img
                              src={ocrRes.cropDataUrl}
                              alt={fieldDef.label}
                              className="h-full w-auto object-contain"
                            />
                          </div>
                          <span className="ml-auto font-mono text-[10px] text-neutral-400">
                            엔진: {ocrRes.engine}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Modal Footer with 1-Click Apply */}
              <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shrink-0 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 text-xs font-bold text-neutral-700 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition-all"
                  >
                    취소 및 닫기
                  </button>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 hidden sm:block">
                    선택된 <strong className="text-amber-600 dark:text-amber-400">{selectedCount}개</strong> 필드가 고객 및 구직 정보에 자동 적용됩니다.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleApplyToForm}
                  disabled={selectedCount === 0}
                  className="flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 rounded-xl transition-all shadow-md shadow-amber-500/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <FileCheck size={16} />
                  <span>인식된 정보 서식에 적용하기 ({selectedCount}개)</span>
                  <ArrowRight size={14} />
                </button>
              </div>

            </div>

          </div>
        )}

      </div>
    </div>
  );
};
