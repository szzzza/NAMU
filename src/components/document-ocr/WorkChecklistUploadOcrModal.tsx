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
  HelpCircle,
  Zap,
  Hand
} from "lucide-react";

export type OcrEngineMode =
  | "fast_vision"
  | "hybrid"
  | "ai_precise"
  | "ai_lite"
  | "google_drive";

export const OCR_ENGINES = [
  {
    id: "ai_lite" as OcrEngineMode,
    label: "초고속 AI (기본)",
    badge: "Gemini Flash-Lite",
    icon: RefreshCw,
    description: "Gemini Flash-Lite 경량 모델 기반 초고속 AI 판독 (추천)",
    color: "bg-amber-600 text-white shadow-amber-500/20",
  },
  {
    id: "ai_precise" as OcrEngineMode,
    label: "AI 정밀",
    badge: "Gemini 3.7 Flash",
    icon: Eye,
    description: "Gemini 3.7 Flash 멀티모달 모델 기반 실시간 정밀 이미지 분석",
    color: "bg-emerald-600 text-white shadow-emerald-500/20",
  },
  {
    id: "fast_vision" as OcrEngineMode,
    label: "빠른 OCR",
    badge: "Cloud Vision",
    icon: Zap,
    description: "Google Cloud Vision API 기반 초고속 텍스트 추출 + AI 구조화",
    color: "bg-blue-600 text-white shadow-blue-500/20",
  },
  {
    id: "hybrid" as OcrEngineMode,
    label: "하이브리드",
    badge: "Vision + Gemini",
    icon: Sparkles,
    description: "Google Vision으로 텍스트를 추출하고 모호한/체크박스 필드만 Gemini로 보조 분석",
    color: "bg-purple-600 text-white shadow-purple-500/20",
  },
  {
    id: "google_drive" as OcrEngineMode,
    label: "Drive OCR",
    badge: "Google Docs",
    icon: FileText,
    description: "Google Drive Docs 변환 OCR (완료 후 임시 Docs 파일 자동 삭제)",
    color: "bg-indigo-600 text-white shadow-indigo-500/20",
  },
];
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
import { prepareImageForOcr } from "../../utils/ocrImageResizer";
import { useData } from "../../contexts/DataContext";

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
  const { visaTypes = [], nationalities = [] } = useData();
  const [isMaximized, setIsMaximized] = useState(false);

  // 설정값 연동 판별 함수 (체류자격, 국적 등)
  const getMasterLinkInfo = (fieldKey: string, rawVal: string) => {
    if (!rawVal || !rawVal.trim()) return null;
    const val = rawVal.trim();

    // 1. 체류자격 (현재 체류자격: currentVisa, 희망 체류자격: targetVisa)
    if (fieldKey === "currentVisa" || fieldKey === "targetVisa") {
      const cleanVal = val.toUpperCase().replace(/[\s\-_/()]/g, "");

      const matched = visaTypes.find((v) => {
        const cleanCode = v.code.toUpperCase().replace(/[\s\-_/()]/g, "");
        if (cleanCode === cleanVal) return true;
        if (v.code.toUpperCase() === val.toUpperCase()) return true;
        if (v.name && v.name.toUpperCase().includes(val.toUpperCase())) return true;
        return false;
      });

      if (matched) {
        // ex) E-9 | E-9(비전문취업) 처럼 원래 설정된 값을 표기
        const code = matched.code;
        const name = matched.name ? (matched.name.includes(code) ? matched.name : `${code}(${matched.name})`) : code;
        return {
          isLinked: true,
          label: "체류자격 연동",
          code: matched.code,
          displayText: `${matched.code} | ${name}`,
        };
      }

      return {
        isLinked: false,
        label: "체류자격 연동",
        displayText: "설정값 미일치 (직접 선택 권장)",
      };
    }

    // 2. 국적 (nationality)
    if (fieldKey === "nationality") {
      const lowerVal = val.toLowerCase().replace(/\s/g, "");
      const matched = nationalities.find((n) => {
        if (n.name && n.name.toLowerCase().replace(/\s/g, "") === lowerVal) return true;
        if (n.mrzCode && n.mrzCode.toLowerCase() === lowerVal) return true;
        if (n.englishName && n.englishName.toLowerCase().replace(/\s/g, "") === lowerVal) return true;
        return false;
      });

      if (matched) {
        return {
          isLinked: true,
          label: "국적 연동",
          code: matched.mrzCode || matched.name,
          displayText: matched.mrzCode ? `${matched.mrzCode} | ${matched.name}` : matched.name,
        };
      }

      return {
        isLinked: false,
        label: "국적 연동",
        displayText: "설정값 미일치 (직접 확인 필요)",
      };
    }

    return null;
  };

  // Body class toggle for hiding background floating widgets (e.g. messenger icon)
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add("ocr-modal-open");
    } else {
      document.body.classList.remove("ocr-modal-open");
    }
    return () => {
      document.body.classList.remove("ocr-modal-open");
    };
  }, [isOpen]);

  // Today OCR count tracking (Daily 1,500 Limit Deduction)
  const DAILY_OCR_LIMIT = 1500;

  const getTodayKey = () => {
    const d = new Date();
    return `namu_ocr_count_${d.getFullYear()}_${d.getMonth() + 1}_${d.getDate()}`;
  };

  const [todayOcrCount, setTodayOcrCount] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(getTodayKey());
      return saved ? parseInt(saved, 10) : 0;
    } catch {
      return 0;
    }
  });

  const remainingOcrCount = Math.max(0, DAILY_OCR_LIMIT - todayOcrCount);

  const incrementTodayOcrCount = () => {
    setTodayOcrCount((prev) => {
      const next = prev + 1;
      try {
        localStorage.setItem(getTodayKey(), next.toString());
      } catch (e) {
        console.warn("Failed to save OCR count to localStorage", e);
      }
      return next;
    });
  };

  // Image & File states
  const [selectedFile, setSelectedFile] = useState<File | null>(initialFile || null);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageElementRef = useRef<HTMLImageElement | null>(null);

  // Template Regions
  const [regions, setRegions] = useState<Record<string, OcrRegionNormalized>>(DEFAULT_CHECKLIST_REGIONS);

  // OCR Execution State & Multi-Engine Configuration
  const [selectedEngine, setSelectedEngine] = useState<OcrEngineMode>("ai_lite");
  const [lastExecutionTimeMs, setLastExecutionTimeMs] = useState<number | null>(null);
  const [lastEngineName, setLastEngineName] = useState<string>("");
  const [lastApiCalls, setLastApiCalls] = useState<{ vision: number; gemini: number; drive: number } | null>(null);

  const [isRecognizing, setIsRecognizing] = useState(false);
  const [ocrStage, setOcrStage] = useState<"idle" | "preparing" | "analyzing" | "mapping" | "complete" | "error">("idle");
  const [ocrStageMessage, setOcrStageMessage] = useState("");
  const [recognitionProgress, setRecognitionProgress] = useState(0);
  const [ocrResults, setOcrResults] = useState<Record<string, OcrTestFieldResult>>({});
  const [editedValues, setEditedValues] = useState<Record<string, string>>({});
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // UI state
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [hoveredFieldKey, setHoveredFieldKey] = useState<string | null>(null);
  const [focusedFieldKey, setFocusedFieldKey] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [showOnlyWithValues, setShowOnlyWithValues] = useState(false);

  // Image viewer Pan / Drag scroll state
  const [isPanActive, setIsPanActive] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const viewerContainerRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number }>({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

  // Fullscreen document view modal state
  const [isFullDocumentModalOpen, setIsFullDocumentModalOpen] = useState(false);
  const [modalZoom, setModalZoom] = useState(1);
  const [modalPanActive, setModalPanActive] = useState(false);
  const [isModalDragging, setIsModalDragging] = useState(false);
  const modalViewerRef = useRef<HTMLDivElement>(null);
  const modalDragStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number }>({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

  const handleViewerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanActive || !viewerContainerRef.current) return;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: viewerContainerRef.current.scrollLeft,
      scrollTop: viewerContainerRef.current.scrollTop,
    };
  };

  const handleViewerMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanActive || !isDragging || !viewerContainerRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    viewerContainerRef.current.scrollLeft = dragStartRef.current.scrollLeft - dx;
    viewerContainerRef.current.scrollTop = dragStartRef.current.scrollTop - dy;
  };

  const handleViewerMouseUp = () => {
    setIsDragging(false);
  };

  // Control whether auto-recognition should trigger on image load
  const shouldAutoRecognizeRef = useRef<boolean>(false);

  // Reset or initialize on open / file change
  useEffect(() => {
    if (isOpen) {
      if (initialFile) {
        setSelectedFile(initialFile);
        shouldAutoRecognizeRef.current = false;
        loadFile(initialFile, false);
      } else {
        // Clear previous state when opening without an initial file
        setSelectedFile(null);
        setImageSrc(null);
        setOcrResults({});
        setEditedValues({});
        setSelectedKeys(new Set());
      }
      loadTemplateRegions();
    } else {
      // Clear
      setIsRecognizing(false);
      setOcrStage("idle");
      shouldAutoRecognizeRef.current = false;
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

  const loadFile = (file: File, triggerRecognize: boolean = false) => {
    shouldAutoRecognizeRef.current = triggerRecognize;
    const reader = new FileReader();
    reader.onload = (e) => {
      const url = e.target?.result as string;
      setImageSrc(url);
      const img = new Image();
      img.onload = () => {
        imageElementRef.current = img;
        if (shouldAutoRecognizeRef.current) {
          shouldAutoRecognizeRef.current = false;
          startFullChecklistRecognition(img, file);
        }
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
      loadFile(file, true);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      loadFile(file, true);
    }
  };

  // 🚀 Multi-Engine Checklist OCR Execution
  const startFullChecklistRecognition = async (
    imgObj?: HTMLImageElement,
    fileObj?: File,
    overrideEngineMode?: OcrEngineMode
  ) => {
    const engineMode = overrideEngineMode || selectedEngine;
    const img = imgObj || imageElementRef.current;
    if (!img) return;

    const overallStart = performance.now();
    setIsRecognizing(true);
    setOcrStage("preparing");
    setOcrStageMessage("이미지 최적화 처리 중...");
    setRecognitionProgress(5);
    setOcrResults({});
    setEditedValues({});
    setSelectedKeys(new Set());
    setLastExecutionTimeMs(null);

    console.log(`[Checklist OCR] Executing multi-engine OCR with mode: ${engineMode}`);

    try {
      // Step 1: Image Resize & Compression (max 1800px, JPEG 0.85)
      const preparedImage = await prepareImageForOcr(img, 1800, 0.85);

      setRecognitionProgress(15);
      setOcrStage("analyzing");

      if (engineMode === "ai_precise") {
        setOcrStageMessage("Gemini 3.7 Flash AI 실시간 정밀 분석 중...");
      } else if (engineMode === "fast_vision") {
        setOcrStageMessage("Google Cloud Vision API 초고속 텍스트 추출 중...");
      } else if (engineMode === "hybrid") {
        setOcrStageMessage("Google Vision + Gemini 하이브리드 조합 분석 중...");
      } else if (engineMode === "ai_lite") {
        setOcrStageMessage("Gemini Flash-Lite 초고속 AI 분석 중...");
      } else if (engineMode === "google_drive") {
        setOcrStageMessage("Google Drive Docs 변환 OCR 처리 중...");
      }

      setRecognitionProgress(30);

      if (engineMode === "ai_precise") {
        // SSE Streaming path for Gemini 3.7 Flash
        const response = await fetch("/api/ocr/stream-checklist-full", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageBase64: preparedImage.base64 }),
        });

        if (!response.ok) {
          throw new Error(`서버 응답 오류 (${response.status})`);
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error("스트림 데이터를 읽을 수 없습니다.");
        }

        const decoder = new TextDecoder("utf-8");
        let buffer = "";
        let accumulatedText = "";
        const processedKeys = new Set<string>();

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const jsonStr = trimmed.replace(/^data:\s*/, "");
            try {
              const payload = JSON.parse(jsonStr);
              if (payload.error) throw new Error(payload.error);

              if (payload.event === "chunk" && payload.text) {
                accumulatedText += payload.text;
                const matches = Array.from(
                  accumulatedText.matchAll(
                    /"([a-zA-Z0-9_]+)"\s*:\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|([0-9.]+)|(true|false))/g
                  )
                );

                matches.forEach((m) => {
                  const key = m[1];
                  const rawVal = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
                  if (!key || processedKeys.has(key)) return;

                  const fieldDef = TASK_FORM_FIELDS.find((f) => f.key === key);
                  if (!fieldDef) return;

                  let cleanVal = (rawVal || "").trim();
                  if (
                    cleanVal === "(공란)" ||
                    cleanVal === "(미입력)" ||
                    cleanVal === "(인식된 내용 없음)" ||
                    cleanVal === "null" ||
                    cleanVal === "undefined"
                  ) {
                    cleanVal = "";
                  }

                  processedKeys.add(key);

                  setEditedValues((prev) => ({ ...prev, [key]: cleanVal }));
                  if (cleanVal.length > 0) {
                    setSelectedKeys((prev) => new Set(prev).add(key));
                  }
                });

                const livePct = Math.min(85, 30 + Math.round((processedKeys.size / 46) * 55));
                setRecognitionProgress(livePct);
                setOcrStageMessage(`Gemini 3.7 AI 정밀 판독 중... (${processedKeys.size} / 46개 항목)`);
              }
            } catch (e: any) {
              if (e.message && !e.message.includes("JSON")) throw e;
            }
          }
        }

        const totalElapsed = Math.round(performance.now() - overallStart);
        setLastExecutionTimeMs(totalElapsed);
        setLastEngineName("Gemini 3.7 Flash");
        setLastApiCalls({ vision: 0, gemini: 1, drive: 0 });

        setOcrStage("complete");
        setOcrStageMessage("Gemini 3.7 Flash 정밀 AI 판독 완료!");
        setRecognitionProgress(100);
        incrementTodayOcrCount();
      } else {
        // Multi-Engine Server API Endpoint
        const response = await fetch("/api/ocr/recognize-checklist-engine", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: preparedImage.base64,
            engineMode,
          }),
        });

        const contentType = response.headers.get("content-type") || "";
        let resData: any = null;

        if (contentType.includes("application/json")) {
          try {
            resData = await response.json();
          } catch (jsonErr: any) {
            throw new Error(`JSON 응답 파싱 실패: ${jsonErr.message}`);
          }
        } else {
          const rawText = await response.text();
          const cleanErrText = rawText.replace(/<[^>]*>?/gm, "").trim().slice(0, 250);
          throw new Error(
            `서버 오류 (${response.status}): ${cleanErrText || response.statusText || "알 수 없는 서버 응답"}`
          );
        }

        if (!response.ok || resData?.error || resData?.success === false) {
          const serverErrorMessage =
            resData?.error ||
            resData?.message ||
            `OCR 엔진 연동 실패 (상태 코드 ${response.status})`;
          throw new Error(serverErrorMessage);
        }

        const extractedData: Record<string, string> = resData.data || {};
        const newResults: Record<string, OcrTestFieldResult> = {};
        const newEdits: Record<string, string> = {};
        const newSelected = new Set<string>();

        TASK_FORM_FIELDS.forEach((fieldDef) => {
          const rawVal = extractedData[fieldDef.key] ?? "";
          let cleanVal = (typeof rawVal === "string" ? rawVal : String(rawVal)).trim();

          if (
            cleanVal === "(공란)" ||
            cleanVal === "(미입력)" ||
            cleanVal === "(인식된 내용 없음)" ||
            cleanVal === "null" ||
            cleanVal === "undefined"
          ) {
            cleanVal = "";
          }

          newEdits[fieldDef.key] = cleanVal;
          if (cleanVal.length > 0) {
            newSelected.add(fieldDef.key);
          }

          newResults[fieldDef.key] = {
            fieldKey: fieldDef.key,
            label: fieldDef.label,
            cropDataUrl: "",
            cropWidth: preparedImage.width,
            cropHeight: preparedImage.height,
            recognizedText: cleanVal || "(공란)",
            parsedValue: cleanVal || "",
            confidence: cleanVal.length > 0 ? 0.98 : 0.2,
            executionTimeMs: resData.executionTimeMs || Math.round(performance.now() - overallStart),
            recognitionMode: fieldDef.defaultMode || "text",
            status: cleanVal.length > 0 ? "success" : "warning",
            engine: resData.engineName || engineMode,
          };
        });

        setOcrResults(newResults);
        setEditedValues(newEdits);
        setSelectedKeys(newSelected);
        setLastExecutionTimeMs(resData.executionTimeMs || Math.round(performance.now() - overallStart));
        setLastEngineName(resData.engineName || engineMode);
        if (resData.apiCalls) {
          setLastApiCalls(resData.apiCalls);
        }

        setOcrStage("complete");
        setOcrStageMessage(`${resData.engineName || engineMode} 판독 완료!`);
        setRecognitionProgress(100);
        incrementTodayOcrCount();
      }
    } catch (err: any) {
      console.error(`[Checklist OCR Error - Mode: ${engineMode}]`, err);
      setOcrStage("error");
      setOcrStageMessage(err.message || "판독 처리 중 오류가 발생했습니다.");
    } finally {
      setIsRecognizing(false);
    }
  };

  // Re-recognize specific selected/failed fields on demand
  const reRecognizeFields = async (targetFieldKeys?: string[]) => {
    const img = imageElementRef.current;
    if (!img) return;

    const keysToProcess = targetFieldKeys || Array.from(selectedKeys);
    if (keysToProcess.length === 0) return;

    setIsRecognizing(true);
    setOcrStage("analyzing");
    setOcrStageMessage(`선택한 ${keysToProcess.length}개 항목 개별 재인식 중...`);

    const start = performance.now();
    let callCount = 0;

    for (const key of keysToProcess) {
      const fieldDef = TASK_FORM_FIELDS.find((f) => f.key === key);
      const region = regions[key];
      if (!fieldDef || !region) continue;

      try {
        callCount++;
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

        setOcrResults((prev) => ({ ...prev, [key]: res }));
        const parsedVal = res.parsedValue === "(공란)" || res.parsedValue === "(인식된 내용 없음)" ? "" : res.parsedValue;
        setEditedValues((prev) => ({ ...prev, [key]: parsedVal }));

        if (parsedVal && parsedVal.trim().length > 0) {
          setSelectedKeys((prev) => new Set(prev).add(key));
        }
      } catch (e) {
        console.warn(`[Checklist Re-OCR] Field ${key} failed:`, e);
      }
    }

    const elapsed = Math.round(performance.now() - start);
    console.log(`[Checklist Re-OCR] Re-recognized ${keysToProcess.length} fields in ${elapsed}ms (${callCount} Gemini API calls).`);

    setIsRecognizing(false);
    setOcrStage("complete");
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
    <div className={cn(
      "fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-md overflow-hidden animate-in fade-in duration-200",
      isMaximized ? "p-0" : "p-2 sm:p-4"
    )}>
      <div className={cn(
        "bg-white dark:bg-neutral-900 shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden transition-all duration-200",
        isMaximized
          ? "w-full h-full max-w-none max-h-none rounded-none border-0"
          : "w-full max-w-7xl h-[94vh] max-h-[960px] rounded-2xl"
      )}>
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50/80 dark:bg-neutral-900/80 backdrop-blur-sm shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/20">
              <Sparkles size={20} className="animate-pulse" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
                구직자 등록
              </h2>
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
              onClick={() => setIsMaximized(!isMaximized)}
              className="p-2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all"
              title={isMaximized ? "창 크기 복원" : "전체화면 최대화"}
            >
              {isMaximized ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* OCR Engine Selection Bar */}
        <div className="px-6 py-2 bg-neutral-100/90 dark:bg-neutral-800/80 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3 shrink-0">

          {/* 실시간 잔여 OCR 횟수 표기 배지 */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 dark:bg-emerald-950/40 border border-emerald-500/20 dark:border-emerald-800/60 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 shadow-xs">
            <Sparkles size={14} className="text-emerald-500 fill-emerald-500" />
            <span>OCR: <strong className="text-emerald-600 dark:text-emerald-400 font-black">{remainingOcrCount.toLocaleString()}회</strong></span>
          </div>

          {/* OCR Model Dropdown Selector & Re-recognize Button */}
          <div className="flex items-center gap-2 shrink-0">
            <label
              htmlFor="ocr-engine-select"
              className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5 cursor-pointer select-none"
            >
              <Zap size={14} className="text-amber-500 fill-amber-500" />
              <span>OCR 모델 선택:</span>
            </label>
            <select
              id="ocr-engine-select"
              value={selectedEngine}
              disabled={isRecognizing}
              onChange={(e) => {
                const newEngine = e.target.value as OcrEngineMode;
                setSelectedEngine(newEngine);
                if (imageElementRef.current && !isRecognizing) {
                  startFullChecklistRecognition(imageElementRef.current, selectedFile || undefined, newEngine);
                }
              }}
              className="px-3 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs font-bold rounded-xl shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500/50 cursor-pointer disabled:opacity-50 transition-all min-w-[200px]"
            >
              {OCR_ENGINES.map((eng) => (
                <option key={eng.id} value={eng.id}>
                  {eng.label} ({eng.badge})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => startFullChecklistRecognition()}
              disabled={isRecognizing}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/40 hover:bg-amber-200 dark:hover:bg-amber-800/60 border border-amber-300 dark:border-amber-700/60 rounded-xl transition-all disabled:opacity-50 cursor-pointer shadow-sm ml-1"
              title="현재 서식 AI 재인식"
            >
              <RefreshCw size={13} className={isRecognizing ? "animate-spin" : ""} />
              <span>재인식</span>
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
              체크리스트 스캔본 또는 촬영 이미지(JPG, PNG, WEBP)를<br />이곳으로 드래그하거나 클릭하여 선택하세요.
            </p>
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 text-white font-bold text-xs shadow-md hover:bg-amber-600 transition-all">
              <Upload size={15} />
              파일 선택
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
                  <span className="truncate max-w-[140px] sm:max-w-[180px]">{selectedFile?.name || "체크리스트 서식"}</span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isRecognizing}
                    className="ml-1 px-2 py-0.5 text-[10px] font-bold rounded-lg bg-neutral-800 hover:bg-neutral-700 text-amber-400 border border-neutral-700 transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    title="다른 파일로 변경"
                  >
                    <Upload size={11} />
                    <span>변경</span>
                  </button>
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
                    title="기본 크기 (100%)"
                  >
                    <RotateCw size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPanActive(!isPanActive)}
                    className={cn(
                      "p-1.5 rounded-lg transition-all flex items-center gap-1 text-[11px] font-bold ml-1 border cursor-pointer",
                      isPanActive
                        ? "bg-amber-500 text-white border-amber-400 shadow-sm"
                        : "bg-neutral-800 text-neutral-400 hover:text-neutral-200 border-neutral-700 hover:bg-neutral-700"
                    )}
                    title="손바닥 드래그 이동 모드"
                  >
                    <Hand size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalZoom(1);
                      setModalPanActive(false);
                      setIsFullDocumentModalOpen(true);
                    }}
                    className="p-1.5 hover:bg-neutral-800 rounded-lg transition-colors text-neutral-400 hover:text-neutral-200 ml-1 cursor-pointer"
                    title="전체보기 (확대/축소 모달 열기)"
                  >
                    <Maximize2 size={14} />
                  </button>
                </div>
              </div>

              {/* Scrollable Canvas Container */}
              <div
                ref={viewerContainerRef}
                onMouseDown={handleViewerMouseDown}
                onMouseMove={handleViewerMouseMove}
                onMouseUp={handleViewerMouseUp}
                onMouseLeave={handleViewerMouseUp}
                className={cn(
                  "flex-1 overflow-auto p-4 flex items-start justify-center relative bg-neutral-950/60 select-none",
                  isPanActive
                    ? isDragging
                      ? "cursor-grabbing"
                      : "cursor-grab"
                    : "cursor-default"
                )}
              >
                <div
                  className="relative transition-transform duration-150 origin-top shadow-2xl rounded-lg overflow-hidden border border-neutral-800 max-w-full my-1 shrink-0"
                  style={{ transform: `scale(${zoomLevel})` }}
                >
                  <img
                    src={imageSrc}
                    alt="Work Checklist Document"
                    className="max-w-full h-auto block object-contain pointer-events-none"
                  />

                  {/* Bounding Boxes Overlay */}
                  {TASK_FORM_FIELDS.map((f) => {
                    const r = regions[f.key];
                    if (!r) return null;
                    const isHovered = hoveredFieldKey === f.key;
                    const isFocused = focusedFieldKey === f.key;
                    const val = editedValues[f.key];
                    const isCurrent = isFocused || isHovered;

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
                          isCurrent
                            ? "bg-amber-400/40 border-amber-300 border-2 z-30 shadow-lg scale-[1.02]"
                            : "bg-transparent border-transparent z-0"
                        )}
                        title={`${f.label}: ${val || "(공란)"}`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* 4-Stage Stepper Progress Overlay during recognition */}
              {isRecognizing && (
                <div className="absolute inset-0 bg-neutral-950/85 backdrop-blur-sm flex flex-col items-center justify-center p-6 z-30 text-white select-none animate-in fade-in duration-200">
                  <div className="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center mb-4 border border-amber-500/30 shadow-lg shadow-amber-500/10">
                    <Loader2 size={32} className="animate-spin text-amber-400" />
                  </div>

                  <h4 className="text-base font-extrabold text-white mb-1">
                    {selectedEngine === "ai_lite"
                      ? "Gemini Flash 초고속 AI 서식 판독"
                      : selectedEngine === "google_drive"
                      ? "Google Drive 정밀 OCR 서식 분석"
                      : selectedEngine === "fast_vision"
                      ? "Google Cloud Vision 초고속 판독"
                      : "Gemini 3.7 Flash AI 서식 일괄 판독"}
                  </h4>
                  <p className="text-xs text-amber-300 font-medium mb-6">
                    {ocrStageMessage}
                  </p>

                  {/* 4-Stage Stepper Pills */}
                  <div className="flex items-center gap-1.5 mb-6 max-w-md w-full justify-between px-2">
                    {[
                      { key: "preparing", label: "이미지 준비", step: 1 },
                      { key: "analyzing", label: "AI 분석", step: 2 },
                      { key: "mapping", label: "필드 매핑", step: 3 },
                      { key: "complete", label: "완료", step: 4 },
                    ].map((st, idx) => {
                      const isDone =
                        (ocrStage === "analyzing" && st.step < 2) ||
                        (ocrStage === "mapping" && st.step < 3) ||
                        (ocrStage === "complete" && st.step <= 4);
                      const isCurrent = ocrStage === st.key;

                      return (
                        <React.Fragment key={st.key}>
                          <div className="flex flex-col items-center gap-1">
                            <div
                              className={cn(
                                "w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs transition-all",
                                isDone
                                  ? "bg-emerald-500 text-white shadow-md shadow-emerald-500/30"
                                  : isCurrent
                                  ? "bg-amber-500 text-white ring-4 ring-amber-500/20 animate-pulse shadow-md shadow-amber-500/30"
                                  : "bg-neutral-800 text-neutral-500 border border-neutral-700"
                              )}
                            >
                              {isDone ? <Check size={14} strokeWidth={3} /> : st.step}
                            </div>
                            <span
                              className={cn(
                                "text-[10px] font-bold whitespace-nowrap",
                                isCurrent || isDone ? "text-amber-300" : "text-neutral-500"
                              )}
                            >
                              {st.label}
                            </span>
                          </div>
                          {idx < 3 && (
                            <div
                              className={cn(
                                "flex-1 h-1 rounded-full transition-all mx-1 mb-4",
                                isDone ? "bg-emerald-500" : "bg-neutral-800"
                              )}
                            />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>

                  <div className="w-72 bg-neutral-800 rounded-full h-2 overflow-hidden border border-neutral-700">
                    <div
                      className="bg-gradient-to-r from-amber-500 to-emerald-400 h-full rounded-full transition-all duration-300"
                      style={{ width: `${recognitionProgress}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-neutral-400 mt-2">
                    {recognitionProgress}% 완료 ({lastEngineName || "OCR 분석"})
                  </span>
                </div>
              )}

              {/* Explicit OCR Error Overlay */}
              {ocrStage === "error" && !isRecognizing && (
                <div className="absolute inset-0 bg-neutral-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 z-30 text-white select-none animate-in fade-in duration-200">
                  <div className="w-14 h-14 rounded-2xl bg-red-500/20 text-red-400 flex items-center justify-center mb-4 border border-red-500/30 shadow-lg shadow-red-500/10">
                    <AlertCircle size={32} className="text-red-400" />
                  </div>

                  <h4 className="text-base font-extrabold text-white mb-1">
                    OCR 판독 오류 발생
                  </h4>
                  <p className="text-xs text-red-300 font-medium text-center max-w-md mb-6 leading-relaxed">
                    {ocrStageMessage || "선택하신 OCR 엔진으로 판독 중 오류가 발생하였습니다."}
                  </p>

                  <div className="flex flex-col items-center gap-3 bg-neutral-900/90 p-4 rounded-2xl border border-neutral-800 max-w-lg w-full">
                    <span className="text-xs font-bold text-neutral-300">
                      다른 OCR 엔진을 선택하여 재시도하세요:
                    </span>
                    <div className="flex flex-wrap justify-center gap-2">
                      {OCR_ENGINES.map((eng) => (
                        <button
                          key={eng.id}
                          type="button"
                          onClick={() => {
                            setSelectedEngine(eng.id);
                            if (imageElementRef.current) {
                              startFullChecklistRecognition(imageElementRef.current, selectedFile || undefined, eng.id);
                            }
                          }}
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all border shadow-sm",
                            selectedEngine === eng.id
                              ? eng.color
                              : "bg-neutral-800 border-neutral-700 text-neutral-200 hover:bg-neutral-700"
                          )}
                        >
                          <eng.icon size={13} />
                          <span>{eng.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Pane: Categorized OCR Review & Edit Cards */}
            <div className="flex-1 flex flex-col h-full bg-neutral-50/50 dark:bg-neutral-900/50 overflow-hidden">
              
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
                          <button
                            type="button"
                            onClick={() => reRecognizeFields([fieldDef.key])}
                            disabled={isRecognizing}
                            className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded text-neutral-400 hover:text-amber-500 transition-colors"
                            title="이 항목만 개별 AI 재인식"
                          >
                            <RefreshCw size={12} className={isRecognizing ? "animate-spin" : ""} />
                          </button>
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

                      {/* Input & Link Status Row */}
                      {(() => {
                        const linkInfo = getMasterLinkInfo(fieldDef.key, editedVal);

                        return (
                          <div className={cn(
                            "gap-3 mt-2 pt-2 border-t border-neutral-100 dark:border-neutral-800/60",
                            linkInfo ? "grid grid-cols-1 md:grid-cols-2" : "grid grid-cols-1"
                          )}>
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

                            {/* 체류자격/국적 등 설정값 연동 표기 */}
                            {linkInfo && (
                              <div className="space-y-1">
                                <label className="text-[10px] font-bold text-neutral-600 dark:text-neutral-400 flex items-center gap-1">
                                  {linkInfo.isLinked ? (
                                    <CheckCircle2 size={11} className="text-emerald-500" />
                                  ) : (
                                    <AlertCircle size={11} className="text-amber-500" />
                                  )}
                                  {linkInfo.label} (원래 설정값 매칭)
                                </label>
                                <div className={cn(
                                  "px-3 py-2 text-xs rounded-xl border flex items-center justify-between gap-2 font-medium truncate min-h-[38px]",
                                  linkInfo.isLinked
                                    ? "bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 font-semibold"
                                    : "bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800/60 text-amber-800 dark:text-amber-300"
                                )}>
                                  <span className="truncate" title={linkInfo.displayText}>
                                    {linkInfo.displayText}
                                  </span>
                                  {linkInfo.isLinked && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-200 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 shrink-0 font-bold">
                                      연동됨
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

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

              {/* Modal Footer (Simplified & Right-aligned) */}
              <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shrink-0 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 text-xs font-bold text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition-all cursor-pointer"
                >
                  취소
                </button>

                <button
                  type="button"
                  onClick={handleApplyToForm}
                  disabled={selectedCount === 0}
                  className="px-6 py-2.5 text-xs font-bold text-white bg-amber-500 hover:bg-amber-600 rounded-xl transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer min-w-[72px]"
                >
                  적용
                </button>
              </div>

            </div>

          </div>
        )}

      </div>

      {/* Full Screen Document Preview Modal */}
      {isFullDocumentModalOpen && imageSrc && (
        <div className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-md flex flex-col animate-in fade-in duration-200">
          {/* Header */}
          <div className="px-6 py-4 bg-neutral-900 border-b border-neutral-800 flex items-center justify-between z-10 shrink-0">
            <div className="flex items-center gap-3">
              <FileText className="text-amber-400" size={20} />
              <div>
                <h2 className="text-base font-bold text-white">
                  {selectedFile?.name || "체크리스트 서식 원본"}
                </h2>
                <p className="text-xs text-neutral-400">
                  문서 전체 확대/축소 및 자유 드래그 모드
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModalZoom((prev) => Math.max(0.4, prev - 0.2))}
                className="p-2 hover:bg-neutral-800 rounded-xl text-neutral-300 hover:text-white transition-colors cursor-pointer"
                title="축소"
              >
                <ZoomOut size={18} />
              </button>
              <span className="text-sm font-mono font-bold text-amber-400 px-2">
                {Math.round(modalZoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setModalZoom((prev) => Math.min(3, prev + 0.2))}
                className="p-2 hover:bg-neutral-800 rounded-xl text-neutral-300 hover:text-white transition-colors cursor-pointer"
                title="확대"
              >
                <ZoomIn size={18} />
              </button>
              <button
                type="button"
                onClick={() => setModalZoom(1)}
                className="p-2 hover:bg-neutral-800 rounded-xl text-neutral-300 hover:text-white transition-colors cursor-pointer"
                title="100% 원본 크기"
              >
                <RotateCw size={16} />
              </button>

              <button
                type="button"
                onClick={() => setModalPanActive(!modalPanActive)}
                className={cn(
                  "p-2 rounded-xl transition-all flex items-center gap-1.5 text-xs font-bold border cursor-pointer ml-2",
                  modalPanActive
                    ? "bg-amber-500 text-white border-amber-400 shadow-sm"
                    : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700 border-neutral-700"
                )}
                title="손바닥 드래그 이동 모드"
              >
                <Hand size={16} />
                <span>손바닥 드래그</span>
              </button>

              <div className="w-px h-6 bg-neutral-800 mx-2" />

              <button
                type="button"
                onClick={() => setIsFullDocumentModalOpen(false)}
                className="p-2 hover:bg-neutral-800 rounded-xl text-neutral-400 hover:text-white transition-colors cursor-pointer"
                title="닫기"
              >
                <X size={22} />
              </button>
            </div>
          </div>

          {/* Canvas Viewport */}
          <div
            ref={modalViewerRef}
            onMouseDown={(e) => {
              if (!modalPanActive || !modalViewerRef.current) return;
              setIsModalDragging(true);
              modalDragStartRef.current = {
                x: e.clientX,
                y: e.clientY,
                scrollLeft: modalViewerRef.current.scrollLeft,
                scrollTop: modalViewerRef.current.scrollTop,
              };
            }}
            onMouseMove={(e) => {
              if (!modalPanActive || !isModalDragging || !modalViewerRef.current) return;
              const dx = e.clientX - modalDragStartRef.current.x;
              const dy = e.clientY - modalDragStartRef.current.y;
              modalViewerRef.current.scrollLeft = modalDragStartRef.current.scrollLeft - dx;
              modalViewerRef.current.scrollTop = modalDragStartRef.current.scrollTop - dy;
            }}
            onMouseUp={() => setIsModalDragging(false)}
            onMouseLeave={() => setIsModalDragging(false)}
            className={cn(
              "flex-1 overflow-auto p-8 flex items-start justify-center bg-neutral-950 relative select-none",
              modalPanActive
                ? isModalDragging
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : "cursor-default"
            )}
          >
            <div
              className="relative transition-transform duration-150 origin-top shadow-2xl rounded-lg overflow-hidden border border-neutral-800 max-w-full my-auto shrink-0"
              style={{ transform: `scale(${modalZoom})` }}
            >
              <img
                src={imageSrc}
                alt="Full Document View"
                className="max-w-full h-auto block object-contain pointer-events-none"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
