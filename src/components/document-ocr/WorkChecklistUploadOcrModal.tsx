import React, { useState, useEffect, useRef, useMemo } from "react";
import { fetchOcrApi, getOcrAuthErrorMessage } from "../../utils/ocrApiClient";
import { 
  Upload, 
  X, 
  FileText, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle, 
  Check, 
  Eye, 
  User, 
  Building, 
  Briefcase, 
  Calendar, 
  RefreshCw, 
  Maximize2,
  Minimize2,
  Zap,
} from "lucide-react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../../firebase";
import { cn } from "../../lib/utils";
import { Customer, JobSearchInfo } from "../../types";
import { OcrFieldLocation, normalizeBox2d } from "../../types/ocr";
import { 
  TASK_FORM_FIELDS, 
  DEFAULT_CHECKLIST_REGIONS, 
  OcrRegionNormalized 
} from "./WorkChecklistOcrSettings";
import { testSingleRegionRecognition, OcrTestFieldResult } from "../../utils/ocrRegionTester";
import { formatEducationLevel } from "../../utils/checklistOcrMapper";
import { mapChecklistOcrToJobSearchInfo, parseBilingualName } from "../../utils/checklistOcrMapper";
import { prepareImageForOcr } from "../../utils/ocrImageResizer";
import { useData } from "../../contexts/DataContext";
import { normalizeVisaType } from "../../utils/visaNormalizer";
import {
  OcrReviewSplitLayout,
  OcrReviewFooter,
  NoLocationBadge,
  OcrViewerImage,
  OcrHighlightBox,
} from "./OcrReviewSplitLayout";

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
    icon: Zap,
    description: "Gemini Flash-Lite 기반 초고속 AI 판독 (단일 통합 모델)",
    color: "bg-amber-600 text-white shadow-amber-500/20",
  },
  {
    id: "ai_precise" as OcrEngineMode,
    label: "AI 정밀",
    badge: "Gemini Flash-Lite",
    icon: Eye,
    description: "Gemini Flash-Lite 멀티모달 모델 기반 실시간 정밀 이미지 분석",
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
      const normalizedCode = normalizeVisaType(val, visaTypes);
      const matched = visaTypes.find((v) => v.code === normalizedCode) || visaTypes.find((v) => {
        const cleanVal = val.toUpperCase().replace(/[\s\-_/()]/g, "");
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

      if (normalizedCode && normalizedCode !== val) {
        return {
          isLinked: true,
          label: "체류자격 표준화",
          code: normalizedCode,
          displayText: `${normalizedCode} (표준 체류자격)`,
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
  const [activeImageIndex, setActiveImageIndex] = useState<number>(0);
  const [showOnlyWithValues, setShowOnlyWithValues] = useState(false);
  const [aiFieldLocations, setAiFieldLocations] = useState<Record<string, OcrFieldLocation>>({});

  // Request cancellation, stale response guard, and manual edit preservation
  const shouldAutoRecognizeRef = useRef<boolean>(false);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);
  const userEditedKeysRef = useRef<Record<string, boolean>>({});
  const isOpenRef = useRef<boolean>(isOpen);
  isOpenRef.current = isOpen;

  const cancelOngoingRecognition = () => {
    requestSeqRef.current += 1;
    if (ocrAbortRef.current) {
      ocrAbortRef.current.abort();
      ocrAbortRef.current = null;
    }
  };

  // Reset or initialize on open / file change
  useEffect(() => {
    if (isOpen) {
      loadTemplateRegions();
      setActiveImageIndex(0);
      setFocusedFieldKey(null);
      setHoveredFieldKey(null);
      if (initialFile) {
        setSelectedFile(initialFile);
        userEditedKeysRef.current = {};
        setAiFieldLocations({});
        loadFile(initialFile, true);
      } else {
        setSelectedFile(null);
        setImageSrc(null);
        setOcrResults({});
        setEditedValues({});
        setSelectedKeys(new Set());
        setAiFieldLocations({});
        userEditedKeysRef.current = {};
      }
    } else {
      cancelOngoingRecognition();
      setIsRecognizing(false);
      setOcrStage("idle");
      shouldAutoRecognizeRef.current = false;
    }

    return () => {
      cancelOngoingRecognition();
    };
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

  const loadFile = (file: File, triggerRecognize: boolean = true) => {
    cancelOngoingRecognition();
    userEditedKeysRef.current = {};
    setAiFieldLocations({});
    setOcrResults({});
    setEditedValues({});
    setSelectedKeys(new Set());
    setFocusedFieldKey(null);
    setActiveImageIndex(0);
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
          void startFullChecklistRecognition(img, file, undefined, true);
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
    e.target.value = "";
  };

  // 🚀 Multi-Engine Checklist OCR Execution
  const startFullChecklistRecognition = async (
    imgObj?: HTMLImageElement,
    fileObj?: File,
    overrideEngineMode?: OcrEngineMode,
    isFreshLoad: boolean = false
  ) => {
    const engineMode = overrideEngineMode || selectedEngine;
    const img = imgObj || imageElementRef.current;
    if (!img) return;

    cancelOngoingRecognition();
    const mySeq = requestSeqRef.current;
    const controller = new AbortController();
    ocrAbortRef.current = controller;

    if (isFreshLoad) {
      userEditedKeysRef.current = {};
    }

    const overallStart = performance.now();
    setIsRecognizing(true);
    setOcrStage("preparing");
    setOcrStageMessage("이미지 최적화 처리 중...");
    setRecognitionProgress(5);
    setLastExecutionTimeMs(null);
    if (isFreshLoad) {
      setOcrResults({});
      setEditedValues({});
      setSelectedKeys(new Set());
      setAiFieldLocations({});
    }

    console.log(`[Checklist OCR] Executing multi-engine OCR with mode: ${engineMode}`);

    let progressTimer: any = null;
    let timedOut = false;

    try {
      // Step 1: Image Resize & Compression (max 1200px, JPEG 0.78)
      const preparedImage = await prepareImageForOcr(img, 1200, 0.78);
      if (mySeq !== requestSeqRef.current || !isOpenRef.current) return;

      setRecognitionProgress(15);
      setOcrStage("analyzing");

      if (engineMode === "ai_precise") {
        setOcrStageMessage("체크리스트 서식 항목 정밀 분석 중...");
      } else if (engineMode === "fast_vision") {
        setOcrStageMessage("체크리스트 텍스트 추출 중...");
      } else if (engineMode === "hybrid") {
        setOcrStageMessage("체크리스트 항목 자동 매핑 중...");
      } else if (engineMode === "ai_lite") {
        setOcrStageMessage("체크리스트 서식 항목 초고속 분석 중...");
      } else if (engineMode === "google_drive") {
        setOcrStageMessage("체크리스트 서식 문서 분석 중...");
      }

      let currentProgress = 30;
      setRecognitionProgress(30);

      progressTimer = setInterval(() => {
        if (currentProgress < 95) {
          currentProgress += 1;
          setRecognitionProgress(currentProgress);
        }
      }, 500);

      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 45000);

      if (engineMode === "ai_precise") {
        let response: Response;
        try {
          response = await fetchOcrApi("/api/ocr/stream-checklist-full", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageBase64: preparedImage.base64 }),
            signal: controller.signal,
          });
        } catch (fetchErr: any) {
          clearTimeout(timeoutId);
          if (fetchErr?.name === "AbortError") {
            if (!timedOut) return;
            throw new Error("서버 응답 시간(45초)이 초과되었습니다. [초고속 AI (기본)] 모드를 이용해 주세요.");
          }
          throw fetchErr;
        }

        clearTimeout(timeoutId);
        if (mySeq !== requestSeqRef.current || !isOpenRef.current) return;

        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            throw new Error(getOcrAuthErrorMessage(response.status));
          }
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
          if (done || mySeq !== requestSeqRef.current || !isOpenRef.current) break;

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
                  // Preserve manual staff edits on re-recognize
                  if (!userEditedKeysRef.current[key]) {
                    setEditedValues((prev) => ({ ...prev, [key]: cleanVal }));
                    if (cleanVal.length > 0) {
                      setSelectedKeys((prev) => new Set(prev).add(key));
                    }
                  }
                });

                const livePct = Math.min(85, 30 + Math.round((processedKeys.size / 46) * 55));
                setRecognitionProgress(livePct);
                setOcrStageMessage(`체크리스트 정밀 판독 중... (${processedKeys.size} / 46개 항목)`);
              }
            } catch (e: any) {
              if (e.message && !e.message.includes("JSON")) throw e;
            }
          }
        }

        if (mySeq !== requestSeqRef.current || !isOpenRef.current) return;
        const totalElapsed = Math.round(performance.now() - overallStart);
        setLastExecutionTimeMs(totalElapsed);
        setLastEngineName("Gemini Flash-Lite");
        setLastApiCalls({ vision: 0, gemini: 1, drive: 0 });

        setOcrStage("complete");
        setOcrStageMessage("정밀 판독 완료!");
        setRecognitionProgress(100);
        incrementTodayOcrCount();
      } else {
        let response: Response;
        try {
          response = await fetchOcrApi("/api/ocr", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "CHECKLIST",
              imageBase64: preparedImage.base64,
              engineMode,
            }),
            signal: controller.signal,
          });
        } catch (fetchErr: any) {
          clearTimeout(timeoutId);
          if (fetchErr?.name === "AbortError") {
            if (!timedOut) return;
            throw new Error("서버 응답 시간(45초)이 초과되었습니다. 다시 시도하시거나 네트워크 연결을 확인해 주세요.");
          }
          throw fetchErr;
        }

        clearTimeout(timeoutId);
        if (mySeq !== requestSeqRef.current || !isOpenRef.current) return;

        if (response.status === 401 || response.status === 403) {
          throw new Error(getOcrAuthErrorMessage(response.status));
        }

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
        const parsedLocations: Record<string, OcrFieldLocation> = {};
        if (resData.fieldLocations && typeof resData.fieldLocations === "object") {
          for (const [k, rawLoc] of Object.entries(resData.fieldLocations)) {
            if (!rawLoc || typeof rawLoc !== "object") continue;
            const loc = rawLoc as any;
            const normBox = normalizeBox2d(loc.box_2d);
            if (normBox) {
              parsedLocations[k] = { imageIndex: 0, box_2d: normBox };
            }
          }
        }
        setAiFieldLocations(parsedLocations);

        const editedFlags = userEditedKeysRef.current;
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

          if (cleanVal && (fieldDef.key === "currentVisa" || fieldDef.key === "targetVisa")) {
            cleanVal = normalizeVisaType(cleanVal, visaTypes);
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
        // Never overwrite fields manually edited by staff!
        setEditedValues((prev) => {
          const merged: Record<string, string> = {};
          TASK_FORM_FIELDS.forEach((f) => {
            merged[f.key] = editedFlags[f.key] ? (prev[f.key] ?? "") : newEdits[f.key];
          });
          return merged;
        });
        setSelectedKeys((prev) => {
          const next = new Set<string>(newSelected);
          Object.keys(editedFlags).forEach((k) => {
            if (editedFlags[k]) {
              if (prev.has(k)) next.add(k);
              else next.delete(k);
            }
          });
          return next;
        });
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
      if (mySeq !== requestSeqRef.current || !isOpenRef.current) return;
      if (err?.name === "AbortError" && !timedOut) return;
      console.error(`[Checklist OCR Error - Mode: ${engineMode}]`, err);
      setOcrStage("error");
      setOcrStageMessage(err.message || "판독 처리 중 오류가 발생했습니다.");
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      if (mySeq === requestSeqRef.current) {
        ocrAbortRef.current = null;
        setIsRecognizing(false);
      }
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
        return formatEducationLevel(jobSearchInfo?.educationLevel) || "";
      case "schoolName":
        return jobSearchInfo?.finalSchoolName || "";
      case "stayPeriod":
        return jobSearchInfo?.residencePeriod || "";
      case "drivingLicense":
        return jobSearchInfo?.hasDriverLicense === "yes" ? "유 (있음)" : jobSearchInfo?.hasDriverLicense === "no" ? "무 (없음)" : "";
      case "certificates":
        return jobSearchInfo?.certifications || "";
      case "jobSeekingPeriod":
        return (jobSearchInfo as any)?.jobSeekExpiryDate || (jobSearchInfo as any)?.jobSeekingPeriod || "";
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
    // 체류자격 필드 최종 표준화 적용
    const normalizedEdits = { ...editedValues };
    if (normalizedEdits.currentVisa) {
      normalizedEdits.currentVisa = normalizeVisaType(normalizedEdits.currentVisa, visaTypes);
    }
    if (normalizedEdits.targetVisa) {
      normalizedEdits.targetVisa = normalizeVisaType(normalizedEdits.targetVisa, visaTypes);
    }

    const mapping = mapChecklistOcrToJobSearchInfo(normalizedEdits, selectedKeys, jobSearchInfo, visaTypes);
    onApply({
      customerUpdates: mapping.customerUpdates,
      jobSearchInfoUpdates: mapping.jobSearchInfoUpdates,
      rawOcrData: normalizedEdits,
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

  const REQUIRED_CHECKLIST_KEYS = [
    "customerName",
    "registrationNumber",
    "customerContact",
    "currentVisa",
  ];
  const hasMissingRequiredChecklistField =
    ocrStage === "complete" &&
    REQUIRED_CHECKLIST_KEYS.some((k) => !String(editedValues[k] || "").trim());
  const hasUncertainChecklistField =
    ocrStage === "complete" &&
    (recognizedCount === 0 ||
      TASK_FORM_FIELDS.some((f) => {
        const res = ocrResults[f.key];
        const hasVal = String(editedValues[f.key] || "").trim().length > 0;
        return Boolean(
          hasVal && res && (res.status === "warning" || res.confidence < 0.7)
        );
      }));
  const showReRecognizeButton =
    Boolean(imageSrc) &&
    (ocrStage === "error" ||
      hasMissingRequiredChecklistField ||
      hasUncertainChecklistField);

  const checklistViewerImages: OcrViewerImage[] = useMemo(() => {
    if (!imageSrc) return [];
    return [
      {
        id: "checklist_0",
        url: imageSrc,
        label: selectedFile?.name || "체크리스트 서식",
        fileName: selectedFile?.name || "체크리스트 서식",
      },
    ];
  }, [imageSrc, selectedFile?.name]);

  // Prefer AI fieldLocations; fall back to configured region settings; never guess otherwise
  const checklistFieldLocationMap = useMemo(() => {
    const out: Record<string, OcrFieldLocation> = {};
    TASK_FORM_FIELDS.forEach((f) => {
      const aiLoc = aiFieldLocations[f.key];
      if (aiLoc) {
        out[f.key] = aiLoc;
        return;
      }
      const r = regions[f.key];
      if (r && r.w > 0 && r.h > 0) {
        const box = normalizeBox2d([
          r.y * 1000,
          r.x * 1000,
          (r.y + r.h) * 1000,
          (r.x + r.w) * 1000,
        ]);
        if (box) {
          out[f.key] = { imageIndex: 0, box_2d: box };
        }
      }
    });
    return out;
  }, [aiFieldLocations, regions]);

  const checklistHighlightBoxes: OcrHighlightBox[] = useMemo(
    () =>
      TASK_FORM_FIELDS.map<OcrHighlightBox | null>((f) => {
        const loc = checklistFieldLocationMap[f.key];
        if (!loc) return null;
        return {
          fieldKey: f.key,
          label: f.label,
          valuePreview: editedValues[f.key] || "",
          imageIndex: loc.imageIndex,
          box_2d: loc.box_2d,
        };
      }).filter((b): b is OcrHighlightBox => b !== null),
    [checklistFieldLocationMap, editedValues]
  );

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
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50/80 dark:bg-neutral-900/80 backdrop-blur-sm shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/20">
              <FileText size={20} />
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
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-700/50 transition-all shadow-sm cursor-pointer"
              >
                <Upload size={14} />
                다른 파일 선택
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsMaximized(!isMaximized)}
              className="p-2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all cursor-pointer"
              title={isMaximized ? "창 크기 복원" : "전체화면 최대화"}
            >
              {isMaximized ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all cursor-pointer"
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
          <OcrReviewSplitLayout
            images={checklistViewerImages}
            activeImageIndex={activeImageIndex}
            onActiveImageIndexChange={setActiveImageIndex}
            boxes={checklistHighlightBoxes}
            activeFieldKey={focusedFieldKey}
            hoveredFieldKey={hoveredFieldKey}
            onSelectField={(fieldKey) => setFocusedFieldKey(fieldKey)}
            onHoverField={setHoveredFieldKey}
            isRecognizing={isRecognizing}
            recognizingTitle="체크리스트 분석 중..."
            recognizingMessage={ocrStageMessage || undefined}
            recognizingProgress={recognitionProgress}
            errorOverlay={
              ocrStage === "error"
                ? {
                    title: "OCR 판독 오류 발생",
                    message: ocrStageMessage || "판독 중 오류가 발생하였습니다.",
                    onRetry: () => {
                      if (imageElementRef.current) {
                        void startFullChecklistRecognition(
                          imageElementRef.current,
                          selectedFile || undefined,
                          undefined,
                          false
                        );
                      }
                    },
                    retryLabel: "재인식",
                  }
                : null
            }
            toolbarLeftExtra={
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isRecognizing}
                className="ml-1 px-2 py-0.5 text-[10px] font-bold rounded-lg bg-neutral-800 hover:bg-neutral-700 text-amber-400 border border-neutral-700 transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                title="다른 파일로 변경"
              >
                <Upload size={11} />
                <span>변경</span>
              </button>
            }
          >
            {filteredFields.map((fieldDef) => {
              const isSelected = selectedKeys.has(fieldDef.key);
              const ocrRes = ocrResults[fieldDef.key];
              const editedVal = editedValues[fieldDef.key] || "";
              const isFocused = focusedFieldKey === fieldDef.key;
              const isHovered = hoveredFieldKey === fieldDef.key;
              const catMeta = CATEGORY_META[fieldDef.category] || CATEGORY_META.notesAndSign;
              const hasRecognizedValue = editedVal.trim().length > 0;
              const hasLoc = Boolean(checklistFieldLocationMap[fieldDef.key]);

              return (
                <div
                  id={`ocr-field-row-${fieldDef.key}`}
                  key={fieldDef.key}
                  onMouseEnter={() => setHoveredFieldKey(fieldDef.key)}
                  onMouseLeave={() => setHoveredFieldKey(null)}
                  onClick={() => setFocusedFieldKey(fieldDef.key)}
                  className={cn(
                    "p-3.5 rounded-2xl border transition-all bg-white dark:bg-neutral-900 shadow-sm",
                    isFocused || isHovered
                      ? "border-amber-400 ring-2 ring-amber-400/25 bg-amber-50/15"
                      : isSelected && hasRecognizedValue
                      ? "border-emerald-300 dark:border-emerald-800/80"
                      : "border-neutral-200 dark:border-neutral-800"
                  )}
                >
                  <div className="flex items-start justify-between gap-3 mb-2">
                    {/* Checkbox + Label */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectKey(fieldDef.key);
                        }}
                        className={cn(
                          "w-5 h-5 rounded-md flex items-center justify-center transition-colors shrink-0 cursor-pointer",
                          isSelected
                            ? "bg-amber-500 text-white"
                            : "border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-800 text-transparent"
                        )}
                      >
                        <Check size={14} strokeWidth={3} />
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center flex-wrap gap-1.5">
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
                          {!hasLoc && <NoLocationBadge />}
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
                        onClick={(e) => {
                          e.stopPropagation();
                          void reRecognizeFields([fieldDef.key]);
                        }}
                        disabled={isRecognizing}
                        className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded text-neutral-400 hover:text-amber-500 transition-colors cursor-pointer"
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
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1">
                            <Sparkles size={11} />
                            인식된 값 (수정 가능)
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              value={editedVal}
                              onFocus={() => setFocusedFieldKey(fieldDef.key)}
                              onChange={(e) => {
                                const val = e.target.value;
                                userEditedKeysRef.current[fieldDef.key] = true;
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
                                onClick={(e) => {
                                  e.stopPropagation();
                                  userEditedKeysRef.current[fieldDef.key] = true;
                                  setEditedValues((prev) => ({ ...prev, [fieldDef.key]: "" }));
                                  setSelectedKeys((prev) => {
                                    const next = new Set(prev);
                                    next.delete(fieldDef.key);
                                    return next;
                                  });
                                }}
                                className="absolute right-2.5 top-2.5 text-neutral-400 hover:text-rose-500 cursor-pointer"
                                title="지우기"
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                        </div>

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

                  {/* 성명(영문/한글) 자동 분리 안내 표시 */}
                  {fieldDef.key === "customerName" && (() => {
                    const parsed = parseBilingualName(editedVal);
                    if (parsed.nameEng && parsed.nameKor) {
                      return (
                        <div className="mt-2.5 flex items-center flex-wrap gap-2 text-[11px] bg-blue-50/90 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-xl p-2.5 text-blue-900 dark:text-blue-200">
                          <span className="font-bold flex items-center gap-1 text-blue-700 dark:text-blue-300">
                            <Sparkles size={12} className="text-blue-500 shrink-0" />
                            자동 분리 감지:
                          </span>
                          <span className="bg-white dark:bg-neutral-800 px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800/60">
                            <span className="font-medium text-neutral-500 dark:text-neutral-400">성명(영문):</span>{" "}
                            <strong className="text-blue-700 dark:text-blue-300">{parsed.nameEng}</strong>
                          </span>
                          <span className="bg-white dark:bg-neutral-800 px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800/60">
                            <span className="font-medium text-neutral-500 dark:text-neutral-400">성명(한글):</span>{" "}
                            <strong className="text-blue-700 dark:text-blue-300">{parsed.nameKor}</strong>
                          </span>
                          <span className="text-[10px] text-blue-600/80 dark:text-blue-400/80 ml-auto">
                            ※ 적용 시 성명(영문) 및 성명(한글)에 각각 나뉘어 자동 입력됩니다.
                          </span>
                        </div>
                      );
                    }
                    return null;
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
          </OcrReviewSplitLayout>
        )}

        {/* Unified Footer */}
        <OcrReviewFooter
          showReRecognize={showReRecognizeButton}
          onReRecognize={() => {
            if (imageElementRef.current) {
              void startFullChecklistRecognition(
                imageElementRef.current,
                selectedFile || undefined,
                undefined,
                false
              );
            }
          }}
          isRecognizing={isRecognizing}
          onCancel={onClose}
          onSave={handleApplyToForm}
          saveDisabled={selectedCount === 0 || isRecognizing}
        />
      </div>
    </div>
  );
};
