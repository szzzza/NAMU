import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import * as pdfjsLib from "pdfjs-dist";
import {
  FileText,
  Download,
  Printer,
  RefreshCw,
  Search,
  Check,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  X,
  Sparkles,
  Layers,
  Info,
  ExternalLink,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  CheckCircle2,
  CheckCircle,
  RotateCw,
  HardDrive,
  Cloud,
  Loader2,
  Sliders,
  Star
} from "lucide-react";
import { useData } from "../contexts/DataContext";
import { getTaskContentLabel } from "../utils/taskContentUtils";
import { auth } from "../firebase";
import { pdfTemplateRegistry, PdfTemplateRegistryEntry } from "../config/pdfTemplateRegistry";
import {
  generateJobSeekerFilledPdf,
  fetchSingleJobSeekerFullData,
  GeneratedJobSeekerPdfResult,
  buildJobSeekerPdfFieldValues,
  saveJobSeekerPdfToDrive
} from "../services/jobSeekerPdfFillService";
import { resolveRequiredDocToTemplateKey } from "../services/productionPdfTemplateService";
import { invalidateProductionPdfMappingCache } from "../services/pdfTemplateMappingService";
import { resolveInitialTemplateKeyForTask } from "../services/taskTemplateDefaultService";
import { getJobSeekerTemplateConfig, JobSeekerTemplateConfig } from "../services/jobSeekerTemplateConfigService";
import PdfCoordinateEditorModal from "./admin/PdfCoordinateEditorModal";
import { getDriveFileStreamUrl } from "../services/googleApiService";
import { openAuthenticatedDriveFile } from "../utils/apiAuthClient";
import { PdfSignatureOptionBanner } from "./PdfSignatureOptionBanner";

// PDF.js worker configuration
if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
}

export type JobSeekerPdfErrorType =
  | "NO_TEMPLATE_ID"       // templateId 없음 -> 연계서식 설정 필요
  | "NO_DOCUMENT_TEMPLATE" // documentTemplate 없음 -> 지정된 서식이 존재하지 않음
  | "NO_PDF_SOURCE"        // PDF 원본 없음 -> 서식 원본 파일 없음
  | "NO_ACTIVE_MAPPING"    // activeMapping 없음 -> 좌표 매핑 필요
  | "GENERAL_ERROR";

export interface JobSeekerPdfErrorInfo {
  type: JobSeekerPdfErrorType;
  title: string;
  message: string;
}

export function classifyPdfError(
  err: any,
  templateKey?: string,
  templateDoc?: any
): JobSeekerPdfErrorInfo {
  const errMsg = err?.message || String(err || "");

  // 1. templateId 없음 -> 연계서식 설정 필요
  if (!templateKey || templateKey.trim() === "" || errMsg.includes("templateKey가 지정되지 않았습니다")) {
    return {
      type: "NO_TEMPLATE_ID",
      title: "연계서식 설정이 필요합니다.",
      message: "구직자 등록 시 자동으로 작성할 연계서식이 설정되어 있지 않습니다.\n관리자 설정 > 출입국(VISA) 설정에서 연계 서식을 지정해 주세요."
    };
  }

  // 2. documentTemplate 없음 -> 지정된 서식이 존재하지 않음
  if (
    errMsg.includes("등록된 서식을 찾을 수 없습니다") ||
    errMsg.includes("not found in registry") ||
    errMsg.includes("지정된 서식이 존재하지 않")
  ) {
    return {
      type: "NO_DOCUMENT_TEMPLATE",
      title: "지정된 서식이 존재하지 않습니다.",
      message: `관리자 설정에서 지정된 서식(${templateKey})을 찾을 수 없습니다.\n해당 서식이 삭제되었거나 유효하지 않습니다.`
    };
  }

  // 3. PDF 원본 없음 -> 서식 원본 파일 없음
  if (
    errMsg.includes("PDF 원본 파일") ||
    errMsg.includes("PDF 원본") ||
    errMsg.includes("불러올 수 없습니다") ||
    errMsg.includes("파일 형식이 올바르지 않습니다")
  ) {
    const tName = templateDoc?.name || templateKey;
    return {
      type: "NO_PDF_SOURCE",
      title: "서식 원본 파일이 없습니다.",
      message: `선택된 서식('${tName}')의 PDF 원본 파일(작성용 PDF)을 불러올 수 없습니다.\n관리자 설정의 [서식 관리]에서 PDF 원본 파일 등록 상태를 확인해 주세요.`
    };
  }

  // 4. activeMapping 없음 -> 좌표 매핑 필요
  if (
    errMsg.includes("활성 매핑 좌표") ||
    errMsg.includes("좌표 매핑") ||
    errMsg.includes("매핑 데이터가 존재하지 않") ||
    errMsg.includes("active version mapping") ||
    errMsg.includes("mapping validation failed") ||
    errMsg.includes("좌표 설정")
  ) {
    return {
      type: "NO_ACTIVE_MAPPING",
      title: "서식 좌표 매핑이 필요합니다.",
      message: "현재 관리자 설정에서 선택한 서식의\n활성 좌표 매핑이 없습니다.\n관리자 설정에서 좌표 매핑을 완료한 후 다시 시도해주세요."
    };
  }

  // 5. 기타 일반 오류
  return {
    type: "GENERAL_ERROR",
    title: "서식 자동작성 처리 오류",
    message: errMsg || "PDF 서식 생성 도중 오류가 발생했습니다."
  };
}

export interface JobSeekerPdfAutoFillModalProps {
  isOpen: boolean;
  onClose: () => void;
  jobSeeker: any;
  onJobSeekerUpdate?: (updatedSeeker: any) => void;
  initialTemplateKey?: string;
  initialTemplateDoc?: any;
  mode?: "auto" | "manual";
  hideTemplateSelector?: boolean;
  onOpenCoordinateEditor?: (entry: any) => void;
}

export default function JobSeekerPdfAutoFillModal({
  isOpen,
  onClose,
  jobSeeker,
  onJobSeekerUpdate,
  initialTemplateKey,
  initialTemplateDoc,
  mode = "manual",
  hideTemplateSelector = false,
  onOpenCoordinateEditor
}: JobSeekerPdfAutoFillModalProps) {
  const isAutoMode = mode === "auto" || hideTemplateSelector;
  const { users, taskChecklists, templates, tasks, customers, visaTaskContents } = useData();

  // 1. Data State
  const [currentSeeker, setCurrentSeeker] = useState<any>(jobSeeker);
  const [isRefreshingSeeker, setIsRefreshingSeeker] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [seekerTemplateConfig, setSeekerTemplateConfig] = useState<JobSeekerTemplateConfig | null>(null);

  // 2. Template Selection State
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string>(
    initialTemplateKey || ""
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  // 3. PDF Generation & Preview State
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<JobSeekerPdfErrorInfo | null>(null);
  const [generatedResult, setGeneratedResult] = useState<GeneratedJobSeekerPdfResult | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [zoom, setZoom] = useState(1.0);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [useSignature, setUseSignature] = useState(true);

  // Coordinate Editor Modal state
  const [isCoordinateEditorOpen, setIsCoordinateEditorOpen] = useState(false);
  const [coordinateEditorEntry, setCoordinateEditorEntry] = useState<any | null>(null);

  // 4. Google Drive Saving & Retry State
  const [isSavingDrive, setIsSavingDrive] = useState(false);
  const [saveDriveProgressText, setSaveDriveProgressText] = useState<string | null>(null);
  const [savedDriveInfo, setSavedDriveInfo] = useState<{
    driveFileId: string;
    webViewLink: string;
    driveFolderId: string;
    savedAt: string;
    fileName: string;
    reusedDriveUpload?: boolean;
  } | null>(null);
  const [saveDriveError, setSaveDriveError] = useState<{
    message: string;
    stage?: string;
    pendingUpload?: {
      driveFileId: string;
      webViewLink: string;
      driveFolderId: string;
    };
  } | null>(null);

  // Reset drive status when template or seeker changes
  useEffect(() => {
    setSavedDriveInfo(null);
    setSaveDriveError(null);
    setSaveDriveProgressText(null);
  }, [selectedTemplateKey, currentSeeker?.id]);

  // Canvas & PDF document refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfJsDocRef = useRef<any>(null);
  const currentRenderTaskRef = useRef<any>(null);
  const objectUrlRef = useRef<string | null>(null);

  // Resolve admin / agent profile
  const adminProfile = useMemo(() => {
    if (!users || users.length === 0) return null;
    return users.find((u) => u.role === "admin") || users[0] || null;
  }, [users]);

  // Find linked customer & linked tasks for this seeker
  const linkedCustomer = useMemo(() => {
    if (!currentSeeker) return null;
    if (currentSeeker._linkedCustomer) return currentSeeker._linkedCustomer;
    if (currentSeeker.customerId && customers) {
      return customers.find((c) => c.id === currentSeeker.customerId) || null;
    }
    return null;
  }, [currentSeeker, customers]);

  const linkedTask = useMemo(() => {
    if (!currentSeeker || !tasks || tasks.length === 0) return null;
    if (currentSeeker.taskId) {
      const byId = tasks.find((t) => t.id === currentSeeker.taskId);
      if (byId) return byId;
    }
    if (currentSeeker.managementNo) {
      const byMgmt = tasks.find((t) => t.managementNo === currentSeeker.managementNo);
      if (byMgmt) return byMgmt;
    }
    if (currentSeeker.customerId) {
      const byCust = tasks.find((t) => t.customerId === currentSeeker.customerId);
      if (byCust) return byCust;
    }
    return null;
  }, [currentSeeker, tasks]);

  // Determine Recommended Templates based on seeker's visa, desiredVisa, or linked task
  const recommendedTemplateKeys = useMemo(() => {
    const keys = new Set<string>();
    const seekerVisa = (currentSeeker?.desiredVisaType || currentSeeker?.visaType || "").trim();

    // Default universal recommendations for job seekers
    keys.add("integrated_application");
    keys.add("warrant_immigration");
    keys.add("agency_confirmation");

    // Match task checklists
    if (taskChecklists && taskChecklists.length > 0) {
      taskChecklists.forEach((chk) => {
        const matchesVisa = seekerVisa && chk.visaCode && chk.visaCode.toLowerCase().includes(seekerVisa.toLowerCase());
        const matchesTask = linkedTask && chk.taskContent && linkedTask.taskContent && chk.taskContent === linkedTask.taskContent;

        if (matchesVisa || matchesTask) {
          chk.requiredDocuments?.forEach((docItem) => {
            const resolved = resolveRequiredDocToTemplateKey(docItem, templates || []);
            if (resolved) keys.add(resolved);
          });
          chk.requirements?.forEach((reqItem) => {
            const resolved = resolveRequiredDocToTemplateKey(reqItem, templates || []);
            if (resolved) keys.add(resolved);
          });
        }
      });
    }

    return Array.from(keys);
  }, [currentSeeker, linkedTask, taskChecklists, templates]);

  // Sync initial job seeker prop
  useEffect(() => {
    if (isOpen && jobSeeker) {
      setCurrentSeeker(jobSeeker);
      // Auto-fetch 1 single fresh document to prevent stale summary data
      if (jobSeeker.id) {
        setIsRefreshingSeeker(true);
        fetchSingleJobSeekerFullData(jobSeeker.id)
          .then((fresh) => {
            if (fresh) {
              setCurrentSeeker(fresh);
              if (onJobSeekerUpdate) onJobSeekerUpdate(fresh);
              setRefreshNotice("최신 구직자 정보(단일 조회)가 동기화되었습니다.");
              setTimeout(() => setRefreshNotice(null), 3000);
            }
          })
          .catch((err) => {
            console.warn("[JobSeeker PDF] Single refresh notice:", err);
          })
          .finally(() => {
            setIsRefreshingSeeker(false);
          });
      }
    }
  }, [isOpen, jobSeeker?.id]);

  // Handle explicit manual refresh of single job seeker doc
  const handleManualRefreshSeeker = async () => {
    if (!currentSeeker?.id) return;
    setIsRefreshingSeeker(true);
    try {
      const fresh = await fetchSingleJobSeekerFullData(currentSeeker.id);
      if (fresh) {
        setCurrentSeeker(fresh);
        if (onJobSeekerUpdate) onJobSeekerUpdate(fresh);
        setRefreshNotice("구직자 원본 데이터가 새로고침되었습니다.");
        setTimeout(() => setRefreshNotice(null), 3000);
        // Trigger re-generation
        await triggerPdfGeneration(selectedTemplateKey, fresh);
      }
    } catch (err: any) {
      alert(`구직자 정보 조회 실패: ${err?.message || err}`);
    } finally {
      setIsRefreshingSeeker(false);
    }
  };

  // Cleanup object URLs
  const cleanupObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupObjectUrl();
    };
  }, [cleanupObjectUrl]);

  // Coordinate Editor Handlers
  const handleOpenCoordinateEditor = useCallback(() => {
    const effectiveKey = selectedTemplateKey;
    if (!effectiveKey) return;
    const tDoc =
      initialTemplateDoc ||
      (templates || []).find((t: any) => t.id === effectiveKey || t.templateKey === effectiveKey);
    const regEntry = pdfTemplateRegistry.find((r) => r.templateKey === effectiveKey);
    const writePdfFile =
      tDoc?.files?.find((f: any) => f.fileCategory === "write_pdf") ||
      tDoc?.files?.find((f: any) => f.fileCategory === "pdf");
    const pdfPath = writePdfFile?.fileName || tDoc?.fileName || regEntry?.pdfPath || `${effectiveKey}.pdf`;
    const singleMapping = tDoc?.mappingPublished || tDoc?.mappingDraft || tDoc?.activeVersionMapping;

    const entry: any = {
      templateKey: effectiveKey,
      displayName: tDoc?.name || regEntry?.displayName || effectiveKey,
      templateName: tDoc?.name || regEntry?.displayName || effectiveKey,
      titleKo: tDoc?.name || regEntry?.titleKo || effectiveKey,
      category: tDoc?.category || regEntry?.category || "출입국(VISA)",
      pdfPath: pdfPath,
      pageCount: regEntry?.pageCount || 1,
      fields: singleMapping?.fields || regEntry?.mapping?.fields || [],
      mapping: singleMapping || regEntry?.mapping || {
        templateKey: effectiveKey,
        templateName: tDoc?.name || effectiveKey,
        version: "v1.0",
        fields: []
      },
      files: tDoc?.files || []
    };

    if (onOpenCoordinateEditor) {
      onOpenCoordinateEditor(entry);
    } else {
      setCoordinateEditorEntry(entry);
      setIsCoordinateEditorOpen(true);
    }
  }, [selectedTemplateKey, initialTemplateDoc, templates, onOpenCoordinateEditor]);

  const handleCloseCoordinateEditor = useCallback(() => {
    setIsCoordinateEditorOpen(false);
    setCoordinateEditorEntry(null);
    if (selectedTemplateKey) {
      invalidateProductionPdfMappingCache(selectedTemplateKey);
      triggerPdfGeneration(selectedTemplateKey, currentSeeker);
    }
  }, [selectedTemplateKey, currentSeeker]);

  // Generate PDF trigger
  const triggerPdfGeneration = useCallback(
    async (tKey: string, seekerData: any, signatureOption?: boolean) => {
      if (!tKey || tKey.trim() === "") {
        const classified = classifyPdfError(
          new Error("templateKey가 지정되지 않았습니다."),
          tKey,
          initialTemplateDoc
        );
        setErrorInfo(classified);
        setGenerationError(classified.message);
        setGeneratedResult(null);
        pdfJsDocRef.current = null;
        setGenerating(false);
        return;
      }

      setGenerating(true);
      setGenerationError(null);
      setErrorInfo(null);
      setCurrentPage(1);

      const effectiveUseSignature = signatureOption !== undefined ? signatureOption : useSignature;

      try {
        const result = await generateJobSeekerFilledPdf(tKey, seekerData, {
          customer: linkedCustomer,
          task: linkedTask,
          profile: adminProfile,
          applicationDate: new Date(),
          useCustomerSignature: effectiveUseSignature,
        });

        cleanupObjectUrl();
        objectUrlRef.current = result.objectUrl;
        setGeneratedResult(result);
        setTotalPages(result.pageCount);
        setErrorInfo(null);

        // Load into PDF.js
        const loadingTask = pdfjsLib.getDocument({ data: result.pdfBytes });
        const pdfDoc = await loadingTask.promise;
        pdfJsDocRef.current = pdfDoc;
        setTotalPages(pdfDoc.numPages);
      } catch (err: any) {
        console.error("[JobSeeker PDF] PDF Generation Failed:", err);
        setGeneratedResult(null);
        pdfJsDocRef.current = null;
        const targetDoc =
          initialTemplateDoc ||
          (templates || []).find((t: any) => t.id === tKey || t.templateKey === tKey);
        const classified = classifyPdfError(err, tKey, targetDoc);
        setErrorInfo(classified);
        setGenerationError(classified.message);
      } finally {
        setGenerating(false);
      }
    },
    [linkedCustomer, linkedTask, adminProfile, cleanupObjectUrl, initialTemplateDoc, templates, useSignature]
  );

  const handleToggleUseSignature = (val: boolean) => {
    setUseSignature(val);
    if (selectedTemplateKey && currentSeeker) {
      triggerPdfGeneration(selectedTemplateKey, currentSeeker, val);
    }
  };

  // Auto-generate on modal open or template change
  useEffect(() => {
    if (isOpen) {
      if (!selectedTemplateKey || selectedTemplateKey.trim() === "") {
        const classified = classifyPdfError(
          new Error("templateKey가 지정되지 않았습니다."),
          "",
          initialTemplateDoc
        );
        setErrorInfo(classified);
        setGenerationError(classified.message);
      } else if (currentSeeker) {
        triggerPdfGeneration(selectedTemplateKey, currentSeeker);
      }
    }
  }, [isOpen, selectedTemplateKey, currentSeeker?.id, triggerPdfGeneration, initialTemplateDoc]);

  // Render current PDF page to canvas
  useEffect(() => {
    if (!pdfJsDocRef.current || generating || generationError) return;

    let active = true;

    const renderPage = async () => {
      try {
        if (currentRenderTaskRef.current) {
          try {
            currentRenderTaskRef.current.cancel();
          } catch {}
          currentRenderTaskRef.current = null;
        }

        const pdf = pdfJsDocRef.current;
        const page = await pdf.getPage(currentPage);
        if (!active) return;

        const viewport = page.getViewport({ scale: zoom * 1.6 });
        const canvas = canvasRef.current;
        if (!canvas) return;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        const renderContext = {
          canvasContext: ctx,
          viewport: viewport
        };

        const renderTask = page.render(renderContext);
        currentRenderTaskRef.current = renderTask;
        await renderTask.promise;
      } catch (err: any) {
        if (err?.name !== "RenderingCancelledException") {
          console.error("[JobSeeker PDF] Canvas render error:", err);
        }
      }
    };

    renderPage();

    return () => {
      active = false;
      if (currentRenderTaskRef.current) {
        try {
          currentRenderTaskRef.current.cancel();
        } catch {}
      }
    };
  }, [currentPage, zoom, generating, generationError, generatedResult]);

  // Fetch job seeker template config on modal open
  useEffect(() => {
    if (isOpen) {
      getJobSeekerTemplateConfig()
        .then((cfg) => {
          if (cfg) setSeekerTemplateConfig(cfg);
        })
        .catch(() => {});
    }
  }, [isOpen]);

  // Sync initial template key following 4-level priority:
  // 1. 현재 업무에 지정된 defaultTemplateId
  // 2. 현재 업무에 연동된 서식
  // 3. 추천 서식
  // 4. 목록 첫 번째 서식
  useEffect(() => {
    if (!isOpen) return;

    if (initialTemplateKey) {
      setSelectedTemplateKey(initialTemplateKey);
      return;
    }

    if (initialTemplateDoc?.templateKey || initialTemplateDoc?.id) {
      setSelectedTemplateKey(initialTemplateDoc.templateKey || initialTemplateDoc.id);
      return;
    }

    if (isAutoMode && !initialTemplateDoc) {
      return;
    }

    const currentTaskContent = (
      linkedTask?.taskContent ||
      currentSeeker?.taskContent ||
      "구직자 등록"
    ).trim();

    const registryKeys = new Set(pdfTemplateRegistry.map((item) => item.templateKey));
    const availableList: any[] = pdfTemplateRegistry.map((item) => ({
      ...item,
      id: item.templateKey,
      isRecommended: recommendedTemplateKeys.includes(item.templateKey)
    }));

    if (templates && templates.length > 0) {
      templates.forEach((t: any) => {
        const key = t.templateKey || t.id;
        if (!registryKeys.has(key)) {
          registryKeys.add(key);
          availableList.push({
            templateKey: key,
            id: t.id,
            displayName: t.name || key,
            titleKo: t.name || key,
            isRecommended: recommendedTemplateKeys.includes(key),
            linkedTaskContent: t.linkedTaskContent,
            isDefault: !!t.isDefault
          });
        } else {
          const found = availableList.find((a) => a.templateKey === key);
          if (found) {
            found.linkedTaskContent = t.linkedTaskContent;
            found.isDefault = !!t.isDefault;
            found.id = t.id;
          }
        }
      });
    }

    const resolved = resolveInitialTemplateKeyForTask({
      taskContent: currentTaskContent,
      linkedTask,
      templates,
      visaTaskContents,
      jobSeekerTemplateConfig: seekerTemplateConfig,
      recommendedTemplateKeys,
      availableTemplates: availableList
    });

    if (resolved) {
      setSelectedTemplateKey(resolved);
    }
  }, [
    isOpen,
    initialTemplateKey,
    initialTemplateDoc,
    isAutoMode,
    linkedTask,
    currentSeeker?.taskContent,
    templates,
    visaTaskContents,
    seekerTemplateConfig,
    recommendedTemplateKeys
  ]);

  // Filter templates list (combines built-in registry and registered document_templates)
  const filteredTemplates = useMemo(() => {
    const registryKeys = new Set(pdfTemplateRegistry.map((item) => item.templateKey));
    let list: (PdfTemplateRegistryEntry & { isRecommended?: boolean; isCustomTemplate?: boolean; linkedTaskContent?: string; isDefault?: boolean })[] = pdfTemplateRegistry.map((item) => ({
      ...item,
      isRecommended: recommendedTemplateKeys.includes(item.templateKey)
    }));

    if (templates && templates.length > 0) {
      templates.forEach((t: any) => {
        const key = t.templateKey || t.id;
        if (!registryKeys.has(key)) {
          registryKeys.add(key);
          const isRec =
            recommendedTemplateKeys.includes(key) ||
            t.name?.includes("체크리스트") ||
            t.name?.includes("구직자");
          list.push({
            templateKey: key,
            displayName: t.name || key,
            titleKo: t.name || key,
            pdfPath: t.fileData || "",
            mapping: t.mappingPublished || t.mappingDraft || t.activeVersionMapping || { fields: [] },
            version: t.mappingPublishedVersion || t.activeVersionNumber || 1,
            category: t.category || "출입국(VISA)",
            descriptionKo: `등록 서식 (${t.fileName || t.name})`,
            isRecommended: isRec,
            isCustomTemplate: true,
            linkedTaskContent: t.linkedTaskContent,
            isDefault: !!t.isDefault
          });
        } else {
          const found = list.find((item) => item.templateKey === key);
          if (found) {
            found.linkedTaskContent = t.linkedTaskContent;
            found.isDefault = !!t.isDefault;
          }
        }
      });
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (t) =>
          t.displayName.toLowerCase().includes(q) ||
          (t.titleKo && t.titleKo.toLowerCase().includes(q)) ||
          (t.descriptionKo && t.descriptionKo.toLowerCase().includes(q)) ||
          (t.category && t.category.toLowerCase().includes(q)) ||
          (t.linkedTaskContent && t.linkedTaskContent.toLowerCase().includes(q))
      );
    }

    if (selectedCategory === "recommended") {
      list = list.filter((t) => t.isRecommended);
    } else if (selectedCategory !== "all") {
      list = list.filter((t) => t.category === selectedCategory);
    }

    // Sort: Default templates & recommended items first
    return list.sort((a, b) => {
      if (a.isDefault && !b.isDefault) return -1;
      if (!a.isDefault && b.isDefault) return 1;
      return (b.isRecommended ? 1 : 0) - (a.isRecommended ? 1 : 0);
    });
  }, [searchQuery, selectedCategory, recommendedTemplateKeys, templates]);

  // Active template metadata
  const currentTemplateMeta = useMemo(() => {
    // 1. If initialTemplateDoc was passed directly from admin settings load
    if (initialTemplateDoc && (initialTemplateDoc.id === selectedTemplateKey || initialTemplateDoc.templateKey === selectedTemplateKey)) {
      return {
        templateKey: initialTemplateDoc.templateKey || initialTemplateDoc.id,
        displayName: initialTemplateDoc.name,
        titleKo: initialTemplateDoc.name,
        pdfPath: initialTemplateDoc.fileData || "",
        mapping: initialTemplateDoc.mappingPublished || initialTemplateDoc.mappingDraft || initialTemplateDoc.activeVersionMapping || { fields: [] },
        version: initialTemplateDoc.mappingPublishedVersion || initialTemplateDoc.activeVersionNumber || 1,
        category: initialTemplateDoc.category || "출입국(VISA)",
        descriptionKo: `연계 서식 (${initialTemplateDoc.fileName || initialTemplateDoc.name})`
      };
    }
    const foundReg = pdfTemplateRegistry.find((t) => t.templateKey === selectedTemplateKey);
    if (foundReg) return foundReg;
    if (templates) {
      const custom = templates.find((t) => t.id === selectedTemplateKey || t.templateKey === selectedTemplateKey);
      if (custom) {
        return {
          templateKey: custom.templateKey || custom.id,
          displayName: custom.name,
          titleKo: custom.name,
          pdfPath: custom.fileData || "",
          mapping: custom.mappingPublished || custom.mappingDraft || custom.activeVersionMapping || { fields: [] },
          version: custom.mappingPublishedVersion || custom.activeVersionNumber || 1,
          category: custom.category || "출입국(VISA)",
          descriptionKo: `등록 서식 (${custom.fileName || custom.name})`
        };
      }
    }
    return undefined;
  }, [selectedTemplateKey, templates, initialTemplateDoc]);

  // Download Handler
  const handleDownload = () => {
    if (!generatedResult) return;
    const a = document.createElement("a");
    a.href = generatedResult.objectUrl;
    a.download = generatedResult.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Print Handler
  const handlePrint = () => {
    if (!generatedResult) return;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.src = generatedResult.objectUrl;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      setTimeout(() => {
        iframe.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          document.body.removeChild(iframe);
        }, 1000);
      }, 200);
    };
  };

  // Google Drive Save & Retry Handler
  const handleSaveToDrive = async (existingUploadOverride?: {
    driveFileId: string;
    webViewLink: string;
    driveFolderId: string;
  }) => {
    if (!generatedResult || !currentSeeker) return;

    setIsSavingDrive(true);
    setSaveDriveError(null);
    const retryPayload = existingUploadOverride || saveDriveError?.pendingUpload;
    setSaveDriveProgressText(
      retryPayload ? "메타데이터 재저장 중 (중복 업로드 없음)..." : "구글 드라이브 구직자 폴더 확인 중..."
    );

    try {
      const res = await saveJobSeekerPdfToDrive({
        jobSeeker: currentSeeker,
        generatedResult,
        customer: linkedCustomer,
        task: linkedTask,
        updaterProfile: {
          uid: auth.currentUser?.uid || "system",
          displayName: auth.currentUser?.displayName || "담당자"
        },
        onProgress: (text) => {
          setSaveDriveProgressText(text);
        },
        existingUpload: retryPayload
      });

      if (res.success) {
        setSavedDriveInfo({
          driveFileId: res.driveFileId,
          webViewLink: res.webViewLink,
          driveFolderId: res.driveFolderId,
          savedAt: new Date().toLocaleTimeString("ko-KR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
          }),
          fileName: generatedResult.fileName,
          reusedDriveUpload: res.reusedDriveUpload
        });
        setSaveDriveError(null);

        // Update seeker folder if was newly created
        if (res.driveFolderId && !currentSeeker.driveFolderId) {
          const updatedSeeker = {
            ...currentSeeker,
            driveFolderId: res.driveFolderId
          };
          setCurrentSeeker(updatedSeeker);
          if (onJobSeekerUpdate) {
            onJobSeekerUpdate(updatedSeeker);
          }
        }
      } else {
        setSaveDriveError({
          message: res.error || "구글 드라이브 저장 중 오류가 발생했습니다.",
          stage: res.stage,
          pendingUpload: res.pendingUpload
        });
      }
    } catch (err: any) {
      setSaveDriveError({
        message: err?.message || "드라이브 저장 처리 중 예기치 않은 오류가 발생했습니다.",
        stage: "UNKNOWN"
      });
    } finally {
      setIsSavingDrive(false);
      setSaveDriveProgressText(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="job-seeker-pdf-autofill-modal-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        id="job-seeker-pdf-autofill-modal-container"
        className={`bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden transition-all duration-300 ${
          isMaximized ? "w-full h-full rounded-none" : "w-full max-w-7xl h-[94vh]"
        }`}
      >
        {/* Header */}
        <div
          id="job-seeker-pdf-autofill-header"
          className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4 shrink-0 bg-neutral-50/80 dark:bg-neutral-900/80"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <FileText size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-neutral-100 truncate">
                  {isAutoMode ? "구직자 등록 서식 자동작성 (PDF)" : "구직자 서식 자동작성 (PDF)"}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                    isAutoMode
                      ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800"
                      : "bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300"
                  }`}
                >
                  {isAutoMode
                    ? `연계 서식 자동작성 (${currentTemplateMeta?.titleKo || currentTemplateMeta?.displayName || "설정 서식"})`
                    : "활성 버전 실시간 매핑"}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                <span className="font-semibold text-neutral-700 dark:text-neutral-200">
                  {currentSeeker?.nameKor || currentSeeker?.name || "구직자"}
                </span>
                {currentSeeker?.managementNo && (
                  <>
                    <span>•</span>
                    <span>관리번호: {currentSeeker.managementNo}</span>
                  </>
                )}
                {currentSeeker?.visaType && (
                  <>
                    <span>•</span>
                    <span>체류자격: {currentSeeker.visaType}</span>
                  </>
                )}
                {linkedTask?.taskContent && (
                  <>
                    <span>•</span>
                    <span className="text-blue-600 dark:text-blue-400">연계업무: {getTaskContentLabel(linkedTask.taskContent, linkedTask.customTaskContent)}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Header Action Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            {refreshNotice && (
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg animate-in fade-in">
                <Check size={13} />
                {refreshNotice}
              </span>
            )}

            <button
              type="button"
              onClick={handleManualRefreshSeeker}
              disabled={isRefreshingSeeker || generating}
              className="px-2.5 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors flex items-center gap-1.5 disabled:opacity-50"
              title="최신 구직자 데이터 1건 다시 불러오기"
            >
              <RefreshCw size={13} className={isRefreshingSeeker ? "animate-spin text-blue-600" : ""} />
              <span className="hidden sm:inline">구직자 정보 새로고침</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMaximized(!isMaximized)}
              className="p-2 text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-200 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors"
              title={isMaximized ? "창 복원" : "최대화"}
            >
              {isMaximized ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 text-neutral-500 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors"
              title="닫기"
            >
              <X size={19} />
            </button>
          </div>
        </div>

        {/* Main Content Layout (Split Left Sidebar: Templates Search & Selection, Right: Live PDF Preview) */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
          {/* Left Column: Template Selection UI (Hidden in Auto Mode) */}
          {!isAutoMode && (
            <div
              id="job-seeker-pdf-template-selector-panel"
              className="w-full md:w-80 lg:w-96 border-b md:border-b-0 md:border-r border-neutral-200 dark:border-neutral-800 flex flex-col shrink-0 bg-neutral-50/50 dark:bg-neutral-900/40"
            >
              {/* Search and Category Filter */}
              <div className="p-3.5 border-b border-neutral-200 dark:border-neutral-800 space-y-2.5">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="서식명, 업무 키워드 검색..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Category Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar text-xs">
                  {[
                    { id: "all", label: "전체" },
                    { id: "recommended", label: "⭐ 추천 서식" },
                    { id: "출입국/비자", label: "출입국/비자" },
                    { id: "위임/대행", label: "위임/대행" },
                    { id: "계약/기타", label: "계약/기타" }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSelectedCategory(tab.id)}
                      className={`px-2.5 py-1 rounded-full whitespace-nowrap transition-colors font-medium ${
                        selectedCategory === tab.id
                          ? "bg-blue-600 text-white shadow-xs"
                          : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Template List */}
              <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                {filteredTemplates.length === 0 ? (
                  <div className="py-12 text-center text-xs text-neutral-400 dark:text-neutral-500">
                    <FileText size={28} className="mx-auto mb-2 opacity-40" />
                    검색 조건에 일치하는 서식이 없습니다.
                  </div>
                ) : (
                  filteredTemplates.map((t) => {
                    const isSelected = selectedTemplateKey === t.templateKey;
                    return (
                      <div
                        key={t.templateKey}
                        onClick={() => {
                          if (selectedTemplateKey !== t.templateKey) {
                            setSelectedTemplateKey(t.templateKey);
                          }
                        }}
                        className={`p-3 rounded-xl border transition-all cursor-pointer text-left relative ${
                          isSelected
                            ? "bg-blue-50/80 dark:bg-blue-950/40 border-blue-500 dark:border-blue-500/80 shadow-xs ring-1 ring-blue-500/30"
                            : "bg-white dark:bg-neutral-800/80 border-neutral-200 dark:border-neutral-700/80 hover:border-neutral-300 dark:hover:border-neutral-600"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? "bg-blue-600 text-white"
                                  : "bg-neutral-100 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300"
                              }`}
                            >
                              <FileText size={15} />
                            </div>
                            <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                              {t.displayName}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {t.isRecommended && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                                추천
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-100 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400">
                              v{t.version}
                            </span>
                          </div>
                        </div>

                        {t.descriptionKo && (
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 line-clamp-2 mt-1.5 leading-relaxed">
                            {t.descriptionKo}
                          </p>
                        )}

                        {(t.isDefault || t.linkedTaskContent) && (
                          <div className="flex flex-wrap items-center gap-1 mt-1.5">
                            {t.isDefault && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1">
                                <Star size={10} className="fill-amber-500 text-amber-500" />
                                기본 서식
                              </span>
                            )}
                            {t.linkedTaskContent && (
                              <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800">
                                {t.linkedTaskContent}
                              </span>
                            )}
                          </div>
                        )}

                        <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-neutral-100 dark:border-neutral-700/60 text-[10px] text-neutral-400">
                          <span>분류: {t.category || "일반"}</span>
                          {isSelected && (
                            <span className="flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400">
                              <CheckCircle2 size={12} />
                              작성 및 미리보기 중
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Bottom Recommendation Tip */}
              <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-100/50 dark:bg-neutral-900/60 text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-2">
                <ShieldCheck size={14} className="text-blue-600 shrink-0" />
                <span>관리자 설정에서 검증 및 활성화된 최신 버전을 기준으로 자동 입력됩니다.</span>
              </div>
            </div>
          )}

          {/* Right Column: PDF Preview Stage & Action Toolbar */}
          <div
            id="job-seeker-pdf-preview-stage"
            className="flex-1 flex flex-col bg-neutral-100 dark:bg-neutral-950 overflow-hidden relative"
          >
            {/* Action Bar / Controls Toolbar */}
            <div
              id="job-seeker-pdf-toolbar"
              className="px-4 py-2.5 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs z-10"
            >
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                    {currentTemplateMeta?.displayName || selectedTemplateKey}
                  </span>
                  {generatedResult?.activeVersionNumber !== undefined && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
                      <FileCheck2 size={11} />
                      v{generatedResult.activeVersionNumber} 활성 버전
                    </span>
                  )}
                  {generatedResult?.sourceType && (
                    <span className="hidden sm:inline-block text-[10px] text-neutral-400">
                      ({generatedResult.sourceType === "writable_pdf" ? "업로드 서식" : "내장 표준 서식"})
                    </span>
                  )}
                </div>
              </div>

              {/* Center Page Navigator & Zoom Controls */}
              <div className="flex items-center gap-2 text-xs">
                {/* Page Navigation */}
                <div className="flex items-center gap-1 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg border border-neutral-200 dark:border-neutral-700">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage <= 1 || generating}
                    className="p-1 text-neutral-600 dark:text-neutral-300 hover:bg-white dark:hover:bg-neutral-700 rounded disabled:opacity-30"
                    title="이전 페이지"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span className="px-1.5 font-medium text-neutral-800 dark:text-neutral-200">
                    {currentPage} / {totalPages || 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage >= totalPages || generating}
                    className="p-1 text-neutral-600 dark:text-neutral-300 hover:bg-white dark:hover:bg-neutral-700 rounded disabled:opacity-30"
                    title="다음 페이지"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>

                {/* Zoom Controls */}
                <div className="hidden sm:flex items-center gap-1 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg border border-neutral-200 dark:border-neutral-700">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))}
                    disabled={zoom <= 0.6 || generating}
                    className="p-1 text-neutral-600 dark:text-neutral-300 hover:bg-white dark:hover:bg-neutral-700 rounded disabled:opacity-30"
                    title="축소"
                  >
                    <ZoomOut size={14} />
                  </button>
                  <span className="px-1.5 text-[11px] font-medium text-neutral-700 dark:text-neutral-300 w-12 text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2.0, z + 0.15))}
                    disabled={zoom >= 2.0 || generating}
                    className="p-1 text-neutral-600 dark:text-neutral-300 hover:bg-white dark:hover:bg-neutral-700 rounded disabled:opacity-30"
                    title="확대"
                  >
                    <ZoomIn size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1.0)}
                    className="px-1.5 py-0.5 text-[10px] text-neutral-500 hover:bg-white dark:hover:bg-neutral-700 rounded"
                    title="기본 크기"
                  >
                    100%
                  </button>
                </div>
              </div>

              {/* Action Buttons: Save to Drive & Download & Print & Inspector Toggle */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsInspectorOpen(!isInspectorOpen)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 ${
                    isInspectorOpen
                      ? "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-800"
                      : "bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50"
                  }`}
                  title="자동 입력된 필드 데이터 확인"
                >
                  <Info size={13} />
                  <span className="hidden md:inline">입력값 확인</span>
                  {isInspectorOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>

                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={!generatedResult || generating}
                  className="px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  title="브라우저 인쇄"
                >
                  <Printer size={14} />
                  <span className="hidden sm:inline">인쇄</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={!generatedResult || generating}
                  className="px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  title="PC로 PDF 다운로드"
                >
                  <Download size={14} />
                  <span className="hidden sm:inline">다운로드</span>
                </button>

                {/* Google Drive Save Action Button */}
                {savedDriveInfo ? (
                  <div className="flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-lg py-1 px-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-bold hidden sm:inline">Drive 저장 완료</span>
                    {(savedDriveInfo.driveFileId || savedDriveInfo.webViewLink) && (
                      <button
                        type="button"
                        onClick={() =>
                          openAuthenticatedDriveFile(
                            savedDriveInfo.driveFileId,
                            savedDriveInfo.webViewLink,
                            { name: savedDriveInfo.fileName, mimeType: "application/pdf" }
                          )
                        }
                        className="ml-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                        title="파일 바로 열기"
                      >
                        <ExternalLink size={11} />
                        <span>열기</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSaveToDrive()}
                    disabled={!generatedResult || generating || isSavingDrive}
                    className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed ${
                      saveDriveError?.pendingUpload
                        ? "bg-amber-600 hover:bg-amber-700 text-white animate-pulse"
                        : saveDriveError
                        ? "bg-red-600 hover:bg-red-700 text-white"
                        : "bg-blue-600 hover:bg-blue-700 text-white"
                    }`}
                    title={
                      saveDriveError?.pendingUpload
                        ? "드라이브 업로드는 완료됨. 메타데이터만 즉시 재저장 (중복 업로드 없음)"
                        : "해당 구직자의 Google Drive 폴더에 PDF 저장 및 통합 파일 목록 자동 반영"
                    }
                  >
                    {isSavingDrive ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span className="truncate max-w-[130px]">{saveDriveProgressText || "저장 중..."}</span>
                      </>
                    ) : saveDriveError?.pendingUpload ? (
                      <>
                        <RotateCw size={14} />
                        <span>메타데이터 재저장</span>
                      </>
                    ) : (
                      <>
                        <HardDrive size={14} />
                        <span>Drive 저장</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Drive Save Status Banners */}
            {savedDriveInfo && (
              <div
                id="job-seeker-pdf-drive-success-banner"
                className="px-4 py-2 bg-emerald-50/90 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-3 text-xs text-emerald-800 dark:text-emerald-200 animate-in slide-in-from-top-1"
              >
                <div className="flex items-center gap-2 truncate">
                  <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                  <span className="truncate">
                    <strong>구직자 Drive 저장 완료:</strong> '{savedDriveInfo.fileName}' 파일이 구직자 전용 폴더에 등록되었습니다.
                    <span className="hidden md:inline ml-1 text-emerald-600 dark:text-emerald-400">
                      (서식: {generatedResult?.templateKey} · 버전: v{generatedResult?.activeVersionNumber || 1} · {savedDriveInfo.savedAt}
                      {savedDriveInfo.reusedDriveUpload ? " · 중복방지 재사용" : ""})
                    </span>
                  </span>
                </div>
                {(savedDriveInfo.driveFileId || savedDriveInfo.webViewLink) && (
                  <button
                    type="button"
                    onClick={() =>
                      openAuthenticatedDriveFile(
                        savedDriveInfo.driveFileId,
                        savedDriveInfo.webViewLink,
                        { name: savedDriveInfo.fileName, mimeType: "application/pdf" }
                      )
                    }
                    className="shrink-0 text-[11px] underline font-semibold hover:text-emerald-950 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    파일 바로 확인 <ExternalLink size={11} />
                  </button>
                )}
              </div>
            )}

            {saveDriveError && (
              <div
                id="job-seeker-pdf-drive-error-banner"
                className="px-4 py-2 bg-amber-50/95 dark:bg-amber-950/60 border-b border-amber-300 dark:border-amber-800 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-100 animate-in slide-in-from-top-1"
              >
                <div className="flex items-center gap-2 truncate">
                  <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                  <span className="truncate">
                    <strong>저장 오류:</strong> {saveDriveError.message}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSaveToDrive(saveDriveError.pendingUpload)}
                  disabled={isSavingDrive}
                  className="shrink-0 px-2.5 py-1 rounded bg-amber-700 hover:bg-amber-800 text-white font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                >
                  <RotateCw size={11} className={isSavingDrive ? "animate-spin" : ""} />
                  <span>{saveDriveError.pendingUpload ? "메타데이터만 재시도 (중복방지)" : "다시 시도"}</span>
                </button>
              </div>
            )}

            {/* Electronic Signature Option Banner */}
            {generatedResult && generatedResult.hasSignatureField && (
              <div className="px-4 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-white/70 dark:bg-neutral-900/70">
                <PdfSignatureOptionBanner
                  hasSignatureField={generatedResult.hasSignatureField}
                  activeSignature={generatedResult.activeSignature}
                  useSignature={useSignature}
                  onToggleUseSignature={handleToggleUseSignature}
                />
              </div>
            )}

            {/* Foldable Data Inspector Banner */}
            {isInspectorOpen && generatedResult && (
              <div
                id="job-seeker-pdf-data-inspector"
                className="bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 p-3 max-h-48 overflow-y-auto text-xs animate-in slide-in-from-top-2"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                    <Sparkles size={13} className="text-blue-600" />
                    자동 입력된 구직자 정보 요약
                  </span>
                  <span className="text-[11px] text-neutral-400">
                    빈 값은 공란으로 처리되며, 긴 텍스트는 줄바꿈 처리됩니다.
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-[11px]">
                  <div className="p-2 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
                    <span className="text-neutral-400 block text-[10px]">성명 (한글/영문)</span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-100">
                      {generatedResult.fieldValues["nameKor"] || generatedResult.fieldValues["name"] || "(공란)"}
                    </span>
                  </div>
                  <div className="p-2 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
                    <span className="text-neutral-400 block text-[10px]">외국인등록번호</span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-100">
                      {generatedResult.fieldValues["registrationNumber"] || "(공란)"}
                    </span>
                  </div>
                  <div className="p-2 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
                    <span className="text-neutral-400 block text-[10px]">국적 / 성별</span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-100">
                      {[generatedResult.fieldValues["nationality"], generatedResult.fieldValues["gender"]]
                        .filter(Boolean)
                        .join(" / ") || "(공란)"}
                    </span>
                  </div>
                  <div className="p-2 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
                    <span className="text-neutral-400 block text-[10px]">연락처</span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-100">
                      {generatedResult.fieldValues["contact"] || "(공란)"}
                    </span>
                  </div>
                  <div className="p-2 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
                    <span className="text-neutral-400 block text-[10px]">체류자격 / 만료일</span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-100">
                      {[generatedResult.fieldValues["visaType"], generatedResult.fieldValues["visaExpiryDate"]]
                        .filter(Boolean)
                        .join(" / ") || "(공란)"}
                    </span>
                  </div>
                  <div className="p-2 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
                    <span className="text-neutral-400 block text-[10px]">여권번호</span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-100">
                      {generatedResult.fieldValues["passportNumber"] || "(공란)"}
                    </span>
                  </div>
                  <div className="p-2 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 col-span-2">
                    <span className="text-neutral-400 block text-[10px]">주소지</span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-100 truncate block">
                      {generatedResult.fieldValues["address"] || "(공란)"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Canvas Stage Area */}
            <div className="flex-1 overflow-auto p-4 sm:p-8 flex items-start justify-center relative">
              {/* 1. Loading State */}
              {generating && (
                <div className="absolute inset-0 z-20 bg-white/70 dark:bg-neutral-900/70 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3">
                  <div className="p-4 bg-white dark:bg-neutral-800 rounded-2xl shadow-xl border border-neutral-200 dark:border-neutral-700 flex items-center gap-3 animate-in zoom-in-95 duration-200">
                    <RefreshCw size={20} className="animate-spin text-blue-600" />
                    <div className="text-left">
                      <p className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                        서식 자동작성 및 PDF 렌더링 중...
                      </p>
                      <p className="text-[11px] text-neutral-500">
                        활성 버전 매핑 좌표에 구직자 정보를 채우고 있습니다.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. Error State (STRICT: Report error clearly without falling back to unrelated templates) */}
              {(generationError || errorInfo) && (
                <div className="max-w-md my-auto p-6 bg-white dark:bg-neutral-900 rounded-2xl shadow-xl border border-red-200 dark:border-red-900/60 text-center animate-in fade-in zoom-in-95 duration-200">
                  <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto mb-3.5">
                    <AlertTriangle size={24} />
                  </div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 mb-2">
                    {errorInfo?.title || "서식 로딩 실패"}
                  </h3>
                  <div className="text-xs text-neutral-700 dark:text-neutral-300 mb-5 bg-neutral-50 dark:bg-neutral-850 p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 text-center whitespace-pre-line leading-relaxed font-medium">
                    {errorInfo?.message || generationError}
                  </div>
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    {/* [다시 시도] */}
                    {errorInfo?.type !== "NO_TEMPLATE_ID" && (
                      <button
                        type="button"
                        onClick={() => triggerPdfGeneration(selectedTemplateKey, currentSeeker)}
                        className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm flex items-center gap-1.5"
                      >
                        <RotateCw size={13} />
                        다시 시도
                      </button>
                    )}

                    {/* [좌표 매핑 설정] - 활성 좌표 매핑이 없을 경우 즉시 에디터 실행 */}
                    {errorInfo?.type === "NO_ACTIVE_MAPPING" && (
                      <button
                        type="button"
                        onClick={handleOpenCoordinateEditor}
                        className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl transition-colors shadow-sm flex items-center gap-1.5"
                      >
                        <Sliders size={13} />
                        좌표 매핑 설정
                      </button>
                    )}

                    {/* [기본 통합신청서로 보기] - 수동 모드에서만 선택적으로 표시 (자동 모드에서는 절대 표시하지 않음) */}
                    {!isAutoMode && selectedTemplateKey !== "integrated_application" && (
                      <button
                        type="button"
                        onClick={() => setSelectedTemplateKey("integrated_application")}
                        className="px-3.5 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-xl transition-colors"
                      >
                        기본 통합신청서로 보기
                      </button>
                    )}

                    {/* [닫기] */}
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-xl transition-colors"
                    >
                      닫기
                    </button>
                  </div>
                </div>
              )}

              {/* 3. Canvas for crisp PDF Page Rendering */}
              {!generationError && !errorInfo && (
                <div className="bg-white shadow-2xl rounded-lg overflow-hidden border border-neutral-300 dark:border-neutral-700 max-w-full">
                  <canvas ref={canvasRef} className="block mx-auto max-w-full h-auto" />
                </div>
              )}
            </div>

            {/* Bottom Footer Info */}
            <div className="px-4 py-2 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
              <div className="flex items-center gap-2">
                <span>한글 폰트: 바탕체 (Batang.ttf)</span>
                <span>•</span>
                <span>출력 파일명: {generatedResult?.fileName || "jobseeker_form.pdf"}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg transition-colors font-medium"
                >
                  닫기
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 좌표 매핑 에디터 모달 (오류 화면의 [좌표 매핑 설정] 클릭 시 즉시 실행) */}
      {isCoordinateEditorOpen && coordinateEditorEntry && (
        <React.Suspense fallback={null}>
          <PdfCoordinateEditorModal
            isOpen={isCoordinateEditorOpen}
            onClose={handleCloseCoordinateEditor}
            entry={coordinateEditorEntry}
          />
        </React.Suspense>
      )}
    </div>
  );
}
