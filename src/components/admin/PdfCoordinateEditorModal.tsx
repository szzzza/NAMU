import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RotateCw,
  Sliders,
  Check,
  AlertCircle,
  Eye,
  Settings,
  HelpCircle,
  Save,
  RefreshCw,
  Info,
  ArrowDownToLine,
  Undo2,
  Redo2,
  Sparkles,
  Copy,
  Trash2,
  ShieldCheck,
  Zap,
  Printer,
  ChevronDown,
  Plus,
  PenTool,
  Stamp,
} from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import { PdfTemplateRegistryEntry } from "../../config/pdfTemplateRegistry";
import { PdfFieldMapping, PdfTemplateMapping } from "../../types/pdfMapping";
import { screenToPdf, pdfToScreen } from "../../utils/pdfCoordinateTransform";
import { renderPdfMappings } from "../../utils/renderPdfMappings";
import { wrapText, FontInterface } from "../../utils/pdfTextLayout";
import { calculateAutoTextLayout, getFieldBoundingBox } from "../../utils/pdfTextAutoLayout";
import { PDFDocument } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  embedKoreanFont,
  getKoreanFontMeasurer,
  getCachedKoreanFontMeasurer,
  ensureBrowserKoreanFontLoaded,
} from "../../utils/pdfFontLoader";
import {
  formatBirthDateForPdf,
  isCombinedBirthDateMapping,
} from "../../utils/pdfMappingValueResolver";
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, AlignLeft, AlignCenter, AlignRight } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";

import { cn } from "../../lib/utils";
import { getPdfFieldMetadata } from "../../config/pdfFieldMetadata";
import { getPdfFormDataBindings, isBindingTypeCompatible, getPdfFormDataBinding, PdfFormDataBindingDefinition } from "../../config/pdfFormDataBindingCatalog";
import {
  loadSingleTemplateMappingForEditor,
  loadMappingDraft,
  saveMappingDraft,
  publishMapping,
  rollbackMapping,
  getTemplateStatusInfo,
  PublishedStatusInfo,
  findTemplateDocument,
  invalidateProductionPdfMappingCache,
} from "../../services/pdfTemplateMappingService";
import { resolveProductionPdfSource } from "../../services/productionPdfTemplateService";
import {
  renderBlankPdfPageToPngBase64,
  buildAvailableBindingPayload,
  detectPdfPageFieldsWithAI,
  convertAiSuggestionsToMappings,
} from "../../services/pdfAiAutoPlaceService";
import { isCanonicalTemplateKey } from "../../utils/templateAutoFillUtils";
import { auth } from "../../firebase";
import PdfSimpleFieldList from "./PdfSimpleFieldList";
import PdfCompletionModal from "./PdfCompletionModal";
import PdfFloatingFieldToolbar from "./PdfFloatingFieldToolbar";

// Set PDFJS worker
// Using CDN matching the installed major version for stability
pdfjsLib.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version || pdfjsLib.version}/build/pdf.worker.min.mjs`;

const browserFontMeasurer: FontInterface = {
  widthOfTextAtSize: (text: string, size: number) => {
    return getCachedKoreanFontMeasurer().widthOfTextAtSize(text, size);
  }
};

function getAvailableLines(maxHeight: number | undefined, fontSize: number, lineHeight: number): number {
  if (maxHeight === undefined || maxHeight <= 0) return Infinity;
  const val = Math.floor((maxHeight - fontSize) / lineHeight) + 1;
  return Math.max(0, val);
}

const BUILTIN_PDF_URLS: Record<string, string> = {
  warrant_general: "/contract/warrant.pdf",
  warrant_immigration: "/contract/warrant_immigration.pdf",
  agency_confirmation: "/contract/Agency%20Certificate.pdf",
  delegation_contract: "/contract/mandate.pdf",
  residence_provider: "/contract/Confirmation_of_Residence.pdf",
  integrated_application: "/contract/application.pdf",
};

interface PdfCoordinateEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  entry: PdfTemplateRegistryEntry & { files?: any[] };
}

export default function PdfCoordinateEditorModal({
  isOpen,
  onClose,
  entry,
}: PdfCoordinateEditorModalProps) {
  const [draftMapping, setDraftMapping] = useState<PdfTemplateMapping | null>(null);
  const [savedMapping, setSavedMapping] = useState<PdfTemplateMapping | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isLoadingDraft, setIsLoadingDraft] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [saveErrorMsg, setSaveErrorMsg] = useState<string | null>(null);
  const [statusInfo, setStatusInfo] = useState<PublishedStatusInfo | null>(null);
  const [needsCoordinateReview, setNeedsCoordinateReview] = useState<boolean>(false);

  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState<boolean>(true);
  const [isRightPanelOpen, setIsRightPanelOpen] = useState<boolean>(false);
  const [editorMode, setEditorMode] = useState<"simple" | "advanced">("simple");
  const [activePlacingBinding, setActivePlacingBinding] = useState<PdfFormDataBindingDefinition | null>(null);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    isDragging: boolean;
  } | null>(null);
  const [historyStack, setHistoryStack] = useState<PdfTemplateMapping[]>([]);
  const [redoStack, setRedoStack] = useState<PdfTemplateMapping[]>([]);
  const [isCompletionModalOpen, setIsCompletionModalOpen] = useState<boolean>(false);
  const [isActivating, setIsActivating] = useState<boolean>(false);
  const [activationError, setActivationError] = useState<string | null>(null);

  const [editorPreviewValues, setEditorPreviewValues] = useState<Record<string, string>>({});
  const [showLivePreview, setShowLivePreview] = useState<boolean>(true);
  const [testPdfUrl, setTestPdfUrl] = useState<string | null>(null);
  const [testPdfBlob, setTestPdfBlob] = useState<Blob | null>(null);
  const [isTestPreviewOpen, setIsTestPreviewOpen] = useState<boolean>(false);
  const [testPdfNumPages, setTestPdfNumPages] = useState<number>(1);
  const [testPdfCurrentPage, setTestPdfCurrentPage] = useState<number>(1);
  const [testPdfZoom, setTestPdfZoom] = useState<number>(1.0);
  const [testPdfRenderError, setTestPdfRenderError] = useState<boolean>(false);
  const [testPdfGenerationError, setTestPdfGenerationError] = useState<string | null>(null);
  const [displayMode, setDisplayMode] = useState<"selected" | "all">("all");
  const [testPdfMode, setTestPdfMode] = useState<"selected" | "all">("selected");

  const [fontMeasurer, setFontMeasurer] = useState<FontInterface>(() => getCachedKoreanFontMeasurer());
  const [browserKoreanFontFamily, setBrowserKoreanFontFamily] = useState<string>(`"Batang", "NanumMyeongjo", serif`);
  const [draggingFieldId, setDraggingFieldId] = useState<string | null>(null);
  const [previewPdfRevision, setPreviewPdfRevision] = useState<number>(0);

  useEffect(() => {
    let isMounted = true;
    getKoreanFontMeasurer()
      .then((measurer) => {
        if (isMounted) {
          setFontMeasurer(measurer);
        }
      })
      .catch((err) => {
        console.warn("[PdfCoordinateEditorModal] Failed to load Korean font measurer:", err);
      });
    ensureBrowserKoreanFontLoaded()
      .then((family) => {
        if (isMounted) {
          setBrowserKoreanFontFamily(family);
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, []);


  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1.0);
  const [pdfWidth, setPdfWidth] = useState<number>(595.28); // standard A4 size points
  const [pdfHeight, setPdfHeight] = useState<number>(841.89);
  const [renderedWidth, setRenderedWidth] = useState<number>(0);
  const [renderedHeight, setRenderedHeight] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [isAddingField, setIsAddingField] = useState<boolean>(false);
  const [bindingSearchQuery, setBindingSearchQuery] = useState<string>("");
  const [editBindingSearchQuery, setEditBindingSearchQuery] = useState<string>("");
  const [selectedBindingKey, setSelectedBindingKey] = useState<string | null>(null);
  const [selectedMappingType, setSelectedMappingType] = useState<string | null>(null);
  const [isPlacing, setIsPlacing] = useState<boolean>(false);

  const [isAiAutoPlacing, setIsAiAutoPlacing] = useState<boolean>(false);
  const [aiAutoPlaceProgress, setAiAutoPlaceProgress] = useState<{ current: number; total: number } | null>(null);
  const [aiAutoPlaceSummary, setAiAutoPlaceSummary] = useState<string | null>(null);
  const aiAutoPlaceAbortRef = useRef<boolean>(false);

  const hasCustomFields = useMemo(() => {
    return !!draftMapping?.fields?.some((f) => f.isCustom);
  }, [draftMapping]);

  const lowConfidenceAiFields = useMemo(() => {
    return (draftMapping?.fields || []).filter((f) => f.aiConfidence === "low");
  }, [draftMapping]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pdfDocumentRef = useRef<any>(null); // Blank template PDF (also used by AI auto-place)
  const rawTemplateBytesRef = useRef<Uint8Array | null>(null); // Pristine copy of blank template PDF bytes
  const previewPdfDocumentRef = useRef<any>(null); // Live rendered PDF via renderPdfMappings + embedKoreanFont
  const renderTaskRef = useRef<any>(null);
  const lastInteractionWasDragRef = useRef<boolean>(false);
  const lastRenderedPreviewKeyRef = useRef<string>("");
  const templateBytesVersionRef = useRef<number>(0);

  const [pdfSource, setPdfSource] = useState<"write_pdf" | "pdf" | "builtin">("builtin");
  const [pdfSourceFileName, setPdfSourceFileName] = useState<string | null>(null);
  const [uploadedPdfError, setUploadedPdfError] = useState<{ filename: string; reason: string } | null>(null);
  const [useManualFallback, setUseManualFallback] = useState<boolean>(false);
  const [retryCount, setRetryCount] = useState<number>(0);

  const objectUrlRef = useRef<string | null>(null);

  const testObjectUrlRef = useRef<string | null>(null);
  const hasJustDraggedRef = useRef<boolean>(false);

  const cleanupTestObjectUrl = () => {
    if (testObjectUrlRef.current) {
      URL.revokeObjectURL(testObjectUrlRef.current);
      testObjectUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupTestObjectUrl();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      aiAutoPlaceAbortRef.current = true;
      setIsAiAutoPlacing(false);
      setAiAutoPlaceProgress(null);
      setDraggingFieldId(null);
      if (previewPdfDocumentRef.current) {
        try {
          previewPdfDocumentRef.current.destroy?.();
        } catch {}
        previewPdfDocumentRef.current = null;
      }
      rawTemplateBytesRef.current = null;
      lastRenderedPreviewKeyRef.current = "";
      cleanupTestObjectUrl();
    }
  }, [isOpen]);


  const cleanupObjectUrl = () => {
    if (objectUrlRef.current) {
      console.log("Revoking object URL:", objectUrlRef.current);
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };

  const fetchStatusInfo = async () => {
    try {
      const info = await getTemplateStatusInfo(entry.templateKey);
      setStatusInfo(info);
      setNeedsCoordinateReview(!!info?.needsCoordinateReview);
    } catch (err) {
      console.error("Failed to load status info:", err);
    }
  };

  const fetchSingleMapping = async () => {
    setIsLoadingDraft(true);
    try {
      const loaded = await loadSingleTemplateMappingForEditor(entry.templateKey, entry.mapping);
      setDraftMapping(JSON.parse(JSON.stringify(loaded.mapping)));
      setSavedMapping(JSON.parse(JSON.stringify(loaded.mapping)));
      setNeedsCoordinateReview(loaded.needsCoordinateReview);
      await fetchStatusInfo();
    } catch (err) {
      console.error("Failed to load template mapping:", err);
      const cloned = JSON.parse(JSON.stringify(entry.mapping)) as PdfTemplateMapping;
      setDraftMapping(cloned);
      setSavedMapping(cloned);
    } finally {
      setIsLoadingDraft(false);
    }
  };

  // 1. Initialize single mapping on open
  useEffect(() => {
    if (isOpen) {
      setSelectedFieldId(null);
      setPageIndex(0);
      setZoom(1.0);
      setLoading(true);
      setErrorMsg(null);
      setSaveSuccessMsg(null);
      setSaveErrorMsg(null);
      setStatusInfo(null);
      setNeedsCoordinateReview(false);
      aiAutoPlaceAbortRef.current = false;
      setIsAiAutoPlacing(false);
      setAiAutoPlaceProgress(null);
      setAiAutoPlaceSummary(null);

      setPdfSource("builtin");
      setPdfSourceFileName(null);
      setUploadedPdfError(null);
      setUseManualFallback(false);

      fetchSingleMapping();
    }
  }, [isOpen, entry.templateKey]);

  // Load PDF document
  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    setLoading(true);
    setErrorMsg(null);

    const loadPdf = async () => {
      cleanupObjectUrl();

      let pdf: any = null;
      let rawBytesCopy: Uint8Array | null = null;
      let displaySource: "write_pdf" | "pdf" | "builtin" = "builtin";
      let displayFileName: string | null = null;

      try {
        const sourceResult = await resolveProductionPdfSource(entry.templateKey, {
          allowAnyStaffPdfFallback: true,
        });
        if (sourceResult && sourceResult.bytes) {
          rawBytesCopy = new Uint8Array(sourceResult.bytes);
          const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(rawBytesCopy) });
          pdf = await loadingTask.promise;
          displaySource =
            sourceResult.fileCategory === "write_pdf"
              ? "write_pdf"
              : sourceResult.fileCategory === "pdf"
                ? "pdf"
                : sourceResult.sourceType === "writable_pdf"
                  ? "pdf"
                  : "builtin";
          displayFileName = sourceResult.fileName || null;
        }
      } catch (err: any) {
        console.warn("[Coordinate Editor] Failed to resolve PDF source:", err);
        if (active) {
          setErrorMsg("원본 서식 PDF를 불러오지 못했습니다.");
          setLoading(false);
        }
        return;
      }

      if (!active) {
        cleanupObjectUrl();
        return;
      }

      if (!pdf) {
        setErrorMsg("원본 서식 PDF를 불러오지 못했습니다.");
        setLoading(false);
        return;
      }

      if (pdf) {
        pdfDocumentRef.current = pdf;
        rawTemplateBytesRef.current = rawBytesCopy;
        templateBytesVersionRef.current += 1;
        lastRenderedPreviewKeyRef.current = "";
        if (previewPdfDocumentRef.current) {
          try {
            previewPdfDocumentRef.current.destroy?.();
          } catch {}
          previewPdfDocumentRef.current = null;
        }
        setTotalPages(pdf.numPages);
        setPdfSource(displaySource);
        setPdfSourceFileName(displayFileName);
        setUploadedPdfError(null);
        setPreviewPdfRevision((v) => v + 1);
        setLoading(false);
      } else {
        setLoading(false);
      }
    };

    loadPdf();

    return () => {
      active = false;
    };
  }, [isOpen, entry.templateKey, entry.pdfPath, entry.files, useManualFallback, retryCount]);

  // Clean up object URL on unmount or closing
  useEffect(() => {
    return () => {
      cleanupObjectUrl();
    };
  }, []);

  const effectiveSelectedFieldIdForPreview =
    displayMode === "selected" ? selectedFieldId : null;

  // Build live WYSIWYG preview PDF using the exact renderPdfMappings + embedKoreanFont pipeline
  useEffect(() => {
    if (!isOpen || loading || !draftMapping || !rawTemplateBytesRef.current) return;
    if (!showLivePreview) {
      lastRenderedPreviewKeyRef.current = "";
      if (previewPdfDocumentRef.current) {
        try {
          previewPdfDocumentRef.current.destroy?.();
        } catch {}
        previewPdfDocumentRef.current = null;
        setPreviewPdfRevision((v) => v + 1);
      }
      return;
    }
    // Pause PDF regeneration while actively dragging/resizing a field
    if (draggingFieldId) return;

    const variant = entry.variant;
    const variantFields = draftMapping.fields.filter((f) => {
      if (variant === "general" && !f.id.startsWith("std_")) return false;
      if (variant === "immigration" && !f.id.startsWith("imm_")) return false;
      return true;
    });

    const fieldsToRender =
      displayMode === "selected"
        ? variantFields.filter((f) => f.id === effectiveSelectedFieldIdForPreview)
        : variantFields;

    const fieldValues = buildEditorFieldValues(fieldsToRender);
    const previewRenderKey = JSON.stringify({
      v: templateBytesVersionRef.current,
      t: entry.templateKey,
      var: variant ?? null,
      mode: displayMode,
      sel: effectiveSelectedFieldIdForPreview,
      fields: fieldsToRender,
      values: fieldValues,
    });

    if (
      previewRenderKey === lastRenderedPreviewKeyRef.current &&
      previewPdfDocumentRef.current
    ) {
      return;
    }

    let cancelled = false;
    const delayMs = lastInteractionWasDragRef.current ? 60 : 250;
    lastInteractionWasDragRef.current = false;

    const timer = window.setTimeout(async () => {
      try {
        const baseBytes = rawTemplateBytesRef.current;
        if (!baseBytes || cancelled) return;

        const pdfDoc = await PDFDocument.load(new Uint8Array(baseBytes));
        const customFont = await embedKoreanFont(pdfDoc);
        if (cancelled) return;

        const pages = pdfDoc.getPages();
        renderPdfMappings(pages, fieldsToRender, fieldValues, customFont);

        const renderedBytes = await pdfDoc.save();
        if (cancelled) return;

        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(renderedBytes) });
        const nextPreviewPdf = await loadingTask.promise;
        if (cancelled) {
          try {
            nextPreviewPdf.destroy?.();
          } catch {}
          return;
        }

        const oldPreviewPdf = previewPdfDocumentRef.current;
        previewPdfDocumentRef.current = nextPreviewPdf;
        lastRenderedPreviewKeyRef.current = previewRenderKey;
        setPreviewPdfRevision((v) => v + 1);

        if (oldPreviewPdf && oldPreviewPdf !== nextPreviewPdf) {
          window.setTimeout(() => {
            try {
              oldPreviewPdf.destroy?.();
            } catch {}
          }, 500);
        }
      } catch (err) {
        console.warn("[Coordinate Editor] Live WYSIWYG PDF preview render failed:", err);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    loading,
    draftMapping,
    editorPreviewValues,
    showLivePreview,
    displayMode,
    effectiveSelectedFieldIdForPreview,
    draggingFieldId,
    entry.templateKey,
    entry.variant,
  ]);

  // Render current PDF page onto an offscreen canvas first, then copy in one drawImage call to prevent flicker
  useEffect(() => {
    const activePdf =
      showLivePreview && previewPdfDocumentRef.current
        ? previewPdfDocumentRef.current
        : pdfDocumentRef.current;
    if (!activePdf || loading) return;

    let active = true;

    const renderPage = async () => {
      let offscreenCanvas: HTMLCanvasElement | null = null;
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {}
          renderTaskRef.current = null;
        }

        const safePageNum = Math.min(Math.max(1, pageIndex + 1), activePdf.numPages || 1);
        const page = await activePdf.getPage(safePageNum);
        if (!active) return;

        // Use pdf.js unscaled viewport (scale 1.0) for exact PDF point dimensions
        const unscaledViewport = page.getViewport({ scale: 1.0 });
        const width = unscaledViewport.width || 595.28;
        const height = unscaledViewport.height || 841.89;

        const displayScale = zoom * 1.5;
        const cssWidth = width * displayScale;
        const cssHeight = height * displayScale;
        const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);
        const viewport = page.getViewport({ scale: displayScale * dpr });

        const targetWidth = Math.max(1, Math.round(viewport.width));
        const targetHeight = Math.max(1, Math.round(viewport.height));

        offscreenCanvas = document.createElement("canvas");
        offscreenCanvas.width = targetWidth;
        offscreenCanvas.height = targetHeight;
        const offscreenContext = offscreenCanvas.getContext("2d");
        if (!offscreenContext) return;

        const renderTask = page.render({
          canvasContext: offscreenContext,
          viewport,
        });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        if (renderTaskRef.current === renderTask) {
          renderTaskRef.current = null;
        }
        if (!active) return;

        const canvas = canvasRef.current;
        if (!canvas) return;
        const context = canvas.getContext("2d");
        if (!context) return;

        if (canvas.width !== targetWidth) {
          canvas.width = targetWidth;
        }
        if (canvas.height !== targetHeight) {
          canvas.height = targetHeight;
        }
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        context.clearRect(0, 0, targetWidth, targetHeight);
        context.drawImage(offscreenCanvas, 0, 0);

        setPdfWidth(width);
        setPdfHeight(height);
        setRenderedWidth(cssWidth);
        setRenderedHeight(cssHeight);
      } catch (err: any) {
        if (err?.name !== "RenderingCancelledException") {
          console.error("Error rendering PDF page:", err);
        }
      } finally {
        if (offscreenCanvas) {
          offscreenCanvas.width = 0;
          offscreenCanvas.height = 0;
        }
      }
    };

    renderPage();

    return () => {
      active = false;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {}
        renderTaskRef.current = null;
      }
    };
  }, [pageIndex, totalPages, zoom, loading, showLivePreview, previewPdfRevision]);

  // Filter fields based on the selected variant (for standard/immigration warrant) and search query
  const filteredFields = useMemo(() => {
    if (!draftMapping) return [];
    const variant = entry.variant;

    return draftMapping.fields.filter((field) => {
      // 1. Variant filtering
      if (variant === "general" && !field.id.startsWith("std_")) {
        return false;
      }
      if (variant === "immigration" && !field.id.startsWith("imm_")) {
        return false;
      }

      // 2. Search query filtering
      if (searchQuery) {
        const query = searchQuery.toLowerCase().trim();
        let labelKo = "";
        let shortLabelKo = "";
        let descriptionKo = "";
        let sourcePathKo = "";
        let categoryKo = "";

        if (field.isCustom) {
          const binding = getPdfFormDataBinding(entry.templateKey, field.bindingKey || "");
          if (field.labelKo) {
            labelKo = field.labelKo;
          } else if (binding) {
            labelKo = binding.labelKo;
          }
          if (binding) {
            descriptionKo = binding.descriptionKo || "";
            sourcePathKo = binding.sourcePathKo || "";
            categoryKo = binding.categoryKo || "";
          }
        } else {
          const meta = getPdfFieldMetadata(entry.templateKey, field.fieldKey);
          labelKo = meta.labelKo || "";
          shortLabelKo = meta.shortLabelKo || "";
          descriptionKo = meta.descriptionKo || "";
          sourcePathKo = meta.sourcePathKo || "";
          categoryKo = meta.categoryKo || "";
        }
        
        const labelMatches = labelKo.toLowerCase().includes(query);
        const shortLabelMatches = shortLabelKo.toLowerCase().includes(query);
        const keyMatches = field.fieldKey.toLowerCase().includes(query);
        const idMatches = field.id.toLowerCase().includes(query);
        const descMatches = descriptionKo.toLowerCase().includes(query);
        const sourceMatches = sourcePathKo.toLowerCase().includes(query);
        const categoryMatches = categoryKo.toLowerCase().includes(query);

        return (
          labelMatches ||
          shortLabelMatches ||
          keyMatches ||
          idMatches ||
          descMatches ||
          sourceMatches ||
          categoryMatches
        );
      }

      return true;
    });
  }, [draftMapping, entry.variant, searchQuery]);

  // Fields to render on the current PDF page
  const currentPageFields = useMemo(() => {
    return filteredFields.filter((field) => field.pageIndex === pageIndex);
  }, [filteredFields, pageIndex]);

  const selectedField = useMemo(() => {
    if (!selectedFieldId || !draftMapping) return null;
    return draftMapping.fields.find((f) => f.id === selectedFieldId) || null;
  }, [selectedFieldId, draftMapping]);

  const getFieldPreviewText = (field: PdfFieldMapping) => {
    const finalize = (text: string) =>
      isCombinedBirthDateMapping(field) ? formatBirthDateForPdf(text) : text;

    if (editorPreviewValues[field.id] !== undefined && editorPreviewValues[field.id] !== "") {
      return finalize(editorPreviewValues[field.id]);
    }
    const rawF = field as any;
    const effectiveBindingKey =
      field.bindingKey ||
      rawF.sourceField ||
      (field.fieldKey?.startsWith("custom_")
        ? field.fieldKey.split("_").slice(2, -1).join("_")
        : field.fieldKey);

    if (effectiveBindingKey) {
      const binding =
        getPdfFormDataBinding(entry.templateKey, effectiveBindingKey) ||
        getPdfFormDataBinding("", effectiveBindingKey);
      if (binding && binding.sampleValue) {
        return finalize(binding.sampleValue);
      }
    }
    const meta = getPdfFieldMetadata(entry.templateKey, field.fieldKey);
    if (meta && meta.sampleValue) {
      return finalize(meta.sampleValue);
    }

    const keyLower = (effectiveBindingKey || field.fieldKey || field.id || "").toLowerCase();
    if (
      keyLower.includes("nation") ||
      keyLower.includes("country") ||
      rawF.label?.includes("국적") ||
      rawF.labelKo?.includes("국적")
    ) {
      return "베트남";
    }

    if (field.labelKo) {
      return field.type === "check" ? "✓" : finalize(field.labelKo);
    }

    return finalize(meta.shortLabelKo || meta.labelKo || field.fieldKey);
  };

  const buildEditorFieldValues = (fields: PdfFieldMapping[]): Record<string, any> => {
    const fieldValues: Record<string, any> = {};
    const customizedBindingValues: Record<string, any> = {};

    fields.forEach((f) => {
      let val: any;
      if (f.type === "check") {
        val = editorPreviewValues[f.id] === "false" ? false : true;
      } else if (f.type === "erase") {
        val = true;
      } else if (f.type === "table" && f.tableColumns && f.tableColumns.length > 0) {
        const sampleRow: Record<string, string> = {};
        f.tableColumns.forEach((col, idx) => {
          sampleRow[col.key] = idx === 0 ? "1." : col.key === "quantity" ? "1 통" : "샘플 항목";
        });
        val = [sampleRow];
      } else {
        val = getFieldPreviewText(f) || "";
      }

      fieldValues[f.fieldKey] = val;
      fieldValues[f.id] = val;
      if (f.bindingKey) {
        if (editorPreviewValues[f.id] !== undefined && editorPreviewValues[f.id] !== "") {
          customizedBindingValues[f.bindingKey] = val;
        } else if (fieldValues[f.bindingKey] === undefined) {
          fieldValues[f.bindingKey] = val;
        }
      }
      const rawF = f as any;
      if (rawF.sourceField) {
        fieldValues[rawF.sourceField] = val;
      }

      const keyLower = (f.bindingKey || f.fieldKey || f.id || rawF.sourceField || "").toLowerCase();
      const isNation =
        keyLower.includes("nation") ||
        keyLower.includes("country") ||
        rawF.label?.includes("국적") ||
        rawF.labelKo?.includes("국적");
      if (isNation) {
        const natVal = (typeof val === "string" && val) || "베트남";
        fieldValues["nationality"] = natVal;
        fieldValues["nationalityName"] = natVal;
        fieldValues["nationality_multiline"] = natVal;
        fieldValues["country"] = natVal;
        fieldValues["countryName"] = natVal;
        fieldValues["nation"] = natVal;
        fieldValues["nationName"] = natVal;
        fieldValues["applicantNationality"] = natVal;
        fieldValues["jobSeekerNationality"] = natVal;
        fieldValues["customerNationality"] = natVal;
        fieldValues["foreignerNationality"] = natVal;
        fieldValues["imm_nationality"] = natVal;
        fieldValues["std_nationality"] = natVal;
        fieldValues["providerNationality"] = natVal;
      }
    });

    Object.entries(customizedBindingValues).forEach(([k, v]) => {
      fieldValues[k] = v;
    });

    return fieldValues;
  };

  const pushHistoryState = (mapping: PdfTemplateMapping) => {
    setHistoryStack((prev) => [...prev.slice(-25), JSON.parse(JSON.stringify(mapping))]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    if (historyStack.length === 0 || !draftMapping) return;
    const prev = historyStack[historyStack.length - 1];
    setRedoStack((r) => [...r, JSON.parse(JSON.stringify(draftMapping))]);
    setHistoryStack((h) => h.slice(0, -1));
    setDraftMapping(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || !draftMapping) return;
    const next = redoStack[redoStack.length - 1];
    setHistoryStack((h) => [...h, JSON.parse(JSON.stringify(draftMapping))]);
    setRedoStack((r) => r.slice(0, -1));
    setDraftMapping(next);
  };

  // Handle direct coordinate updates
  const updateFieldCoords = (fieldId: string, x: number, y: number) => {
    if (!draftMapping) return;

    setDraftMapping((prev) => {
      if (!prev) return null;
      const target = prev.fields.find((f) => f.id === fieldId);
      if (!target || (target.x === x && target.y === y)) {
        return prev;
      }
      return {
        ...prev,
        fields: prev.fields.map((f) => {
          if (f.id === fieldId) {
            return { ...f, x, y };
          }
          return f;
        }),
      };
    });
  };

  // Handle direct custom attribute updates
  const updateFieldProperty = (
    fieldId: string,
    key: keyof PdfFieldMapping,
    value: any
  ) => {
    if (!draftMapping) return;

    pushHistoryState(draftMapping);

    setDraftMapping((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        fields: prev.fields.map((f) => {
          if (f.id === fieldId) {
            const updated = { ...f, [key]: value };
            const isImg =
              f.type === "IMAGE" ||
              f.type === "image" ||
              f.bindingKey === "customerSignature" ||
              f.bindingKey === "assigneeStamp";
            if (isImg) {
              if (key === "maxWidth") {
                updated.width = value;
                if (updated.imageRect) updated.imageRect = { ...updated.imageRect, width: value };
              } else if (key === "maxHeight") {
                updated.height = value;
                if (updated.imageRect) updated.imageRect = { ...updated.imageRect, height: value };
              }
            }
            return updated;
          }
          return f;
        }),
      };
    });
  };

  // Pointer event handler for dragging handles
  const handlePointerDown = (e: React.PointerEvent, fieldId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedFieldId(fieldId);

    const field = draftMapping?.fields.find((f) => f.id === fieldId);
    if (!field) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const originalX = field.x;
    const originalY = field.y;
    let hasMoved = false;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      if (!hasMoved) {
        if (Math.hypot(deltaX, deltaY) <= 1) {
          return;
        }
        hasMoved = true;
        setDraggingFieldId(fieldId);
      }

      // Convert screen coordinate delta to PDF point delta
      // Note: Y is inverted between screen (top-down) and pdf-lib (bottom-up)
      const deltaPdfX = (deltaX / renderedWidth) * pdfWidth;
      const deltaPdfY = -(deltaY / renderedHeight) * pdfHeight;

      let newX = originalX + deltaPdfX;
      let newY = originalY + deltaPdfY;

      // Clamp to page bounds
      newX = Math.max(0, Math.min(pdfWidth, newX));
      newY = Math.max(0, Math.min(pdfHeight, newY));

      updateFieldCoords(fieldId, Number(newX.toFixed(2)), Number(newY.toFixed(2)));
    };

    const handlePointerUp = () => {
      if (hasMoved) {
        lastInteractionWasDragRef.current = true;
        setDraggingFieldId(null);
      }
      hasJustDraggedRef.current = true;
      setTimeout(() => {
        hasJustDraggedRef.current = false;
      }, 250);
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("pointercancel", handlePointerUp);
    };

    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerUp);
    document.addEventListener("pointercancel", handlePointerUp);
  };

  const handleResizePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    fieldId: string,
    handleType: "right" | "bottom" | "corner"
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const target = e.currentTarget;
    try {
      target.setPointerCapture(e.pointerId);
    } catch (err) {}

    const field = draftMapping?.fields.find((f) => f.id === fieldId);
    if (!field) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const initialMaxWidth = field.maxWidth !== undefined ? field.maxWidth : 100;
    const initialMaxHeight = field.maxHeight !== undefined ? field.maxHeight : 50;
    let hasResized = false;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      if (!hasResized) {
        if (Math.hypot(deltaX, deltaY) <= 1) {
          return;
        }
        hasResized = true;
        setDraggingFieldId(fieldId);
      }

      // Convert screen delta to PDF point delta
      const deltaPdfX = (deltaX / renderedWidth) * pdfWidth;
      const deltaPdfY = (deltaY / renderedHeight) * pdfHeight; // positive screen delta downward translates to positive height increase

      setDraftMapping((prev) => {
        if (!prev) return null;
        const targetField = prev.fields.find((f) => f.id === fieldId);
        if (!targetField) return prev;

        let nextWidth = targetField.maxWidth;
        let nextHeight = targetField.maxHeight;

        if (handleType === "right" || handleType === "corner") {
          let newWidth = initialMaxWidth;
          if (targetField.align === "center" && targetField.type !== "IMAGE" && targetField.type !== "image") {
            newWidth = initialMaxWidth + 2 * deltaPdfX;
          } else {
            newWidth = initialMaxWidth + deltaPdfX;
          }
          nextWidth = Number(Math.max(10, newWidth).toFixed(2));
        }

        if (handleType === "bottom" || handleType === "corner") {
          const newHeight = initialMaxHeight + deltaPdfY;
          nextHeight = Number(Math.max(10, newHeight).toFixed(2));
        }

        if (
          nextWidth === targetField.maxWidth &&
          nextHeight === targetField.maxHeight &&
          (handleType === "bottom" || nextWidth === targetField.width) &&
          (handleType === "right" || nextHeight === targetField.height)
        ) {
          return prev;
        }

        return {
          ...prev,
          fields: prev.fields.map((f) => {
            if (f.id === fieldId) {
              const updated = { ...f };

              if (handleType === "right" || handleType === "corner") {
                updated.maxWidth = nextWidth;
                updated.width = nextWidth;
                if (updated.imageRect && nextWidth !== undefined) {
                  updated.imageRect = { ...updated.imageRect, width: nextWidth };
                }
              }

              if (handleType === "bottom" || handleType === "corner") {
                updated.maxHeight = nextHeight;
                updated.height = nextHeight;
                if (updated.imageRect && nextHeight !== undefined) {
                  updated.imageRect = { ...updated.imageRect, height: nextHeight };
                }
              }

              return updated;
            }
            return f;
          }),
        };
      });
    };

    const handlePointerUp = () => {
      if (hasResized) {
        lastInteractionWasDragRef.current = true;
        setDraggingFieldId(null);
      }
      hasJustDraggedRef.current = true;
      setTimeout(() => {
        hasJustDraggedRef.current = false;
      }, 250);
      try {
        target.releasePointerCapture(e.pointerId);
      } catch (err) {}
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("pointercancel", handlePointerUp);
    };

    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerUp);
    document.addEventListener("pointercancel", handlePointerUp);
  };

  // Handle canvas container click to reposition or create coordinate mapping
  const handleCanvasContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // If a drag operation was just performed, ignore the subsequent click event
    if (hasJustDraggedRef.current) {
      hasJustDraggedRef.current = false;
      return;
    }

    // If in placement mode:
    if (isPlacing && selectedBindingKey && selectedMappingType && draftMapping) {
      const isTargetCanvas =
        (e.target as HTMLElement).classList.contains("pdf-canvas-overlay") ||
        (e.target as HTMLElement).tagName === "CANVAS";

      if (!isTargetCanvas) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;

      // Ensure click is within the rendered bounds of the page
      if (screenX < 0 || screenX > renderedWidth || screenY < 0 || screenY > renderedHeight) {
        return;
      }

      const { x, y } = screenToPdf(
        screenX,
        screenY,
        renderedWidth,
        renderedHeight,
        pdfWidth,
        pdfHeight
      );

      // Generate stable unique mapping ID
      const uniqueId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().split("-")[0]
        : Math.random().toString(36).substring(2, 10);
      
      const sanitizedTemplateKey = entry.templateKey.replace(/[^a-zA-Z0-9_]/g, "");
      const sanitizedBindingKey = selectedBindingKey.replace(/[^a-zA-Z0-9_]/g, "");
      const newFieldKey = `custom_${sanitizedTemplateKey}_${sanitizedBindingKey}_${uniqueId}`;

      // Check duplicate
      if (draftMapping.fields.some(f => f.fieldKey === newFieldKey)) {
        return;
      }

      const binding = getPdfFormDataBinding(entry.templateKey, selectedBindingKey);
      const sampleValue = binding?.sampleValue || "";

      const newField: PdfFieldMapping = {
        id: newFieldKey,
        fieldKey: newFieldKey,
        pageIndex: pageIndex,
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        fontSize: 10,
        enabled: true,
        align: "left",
        type: selectedMappingType as any,
        bindingKey: selectedBindingKey,
        isCustom: true
      };

      setDraftMapping(prev => {
        if (!prev) return null;
        return {
          ...prev,
          fields: [...prev.fields, newField]
        };
      });

      if (sampleValue) {
        setEditorPreviewValues(prev => ({
          ...prev,
          [newFieldKey]: sampleValue
        }));
      }

      setSelectedFieldId(newFieldKey);
      setDisplayMode("selected");
      setIsPlacing(false);
      setIsAddingField(false);
      return;
    }

    // Only click to handle if clicked directly on the canvas-container or canvas overlay,
    // not on field markers or sidebar elements
    const isTargetCanvas =
      (e.target as HTMLElement).classList.contains("pdf-canvas-overlay") ||
      (e.target as HTMLElement).tagName === "CANVAS";

    if (!isTargetCanvas) return;

    // Deselect if clicking on empty canvas space (do NOT teleport existing fields!)
    if (selectedFieldId) {
      setSelectedFieldId(null);
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePlacingBinding) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (err) {}

    const rect = e.currentTarget.getBoundingClientRect();
    const screenX = Math.max(0, Math.min(renderedWidth, e.clientX - rect.left));
    const screenY = Math.max(0, Math.min(renderedHeight, e.clientY - rect.top));

    setDragBox({
      startX: screenX,
      startY: screenY,
      currentX: screenX,
      currentY: screenY,
      isDragging: true,
    });
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragBox?.isDragging) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const screenX = Math.max(0, Math.min(renderedWidth, e.clientX - rect.left));
    const screenY = Math.max(0, Math.min(renderedHeight, e.clientY - rect.top));

    setDragBox((prev) => (prev ? { ...prev, currentX: screenX, currentY: screenY } : null));
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (err) {}

    if (!dragBox?.isDragging || !activePlacingBinding || !draftMapping) {
      setDragBox(null);
      return;
    }

    hasJustDraggedRef.current = true;
    setTimeout(() => {
      hasJustDraggedRef.current = false;
    }, 250);

    const startX = dragBox.startX;
    const startY = dragBox.startY;
    const currentX = dragBox.currentX;
    const currentY = dragBox.currentY;

    const boxLeft = Math.min(startX, currentX);
    const boxRight = Math.max(startX, currentX);
    const boxTop = Math.min(startY, currentY);
    const boxBottom = Math.max(startY, currentY);

    const dragWidth = boxRight - boxLeft;
    const dragHeight = boxBottom - boxTop;

    const isStamp = activePlacingBinding.key === "assigneeStamp";
    const isImage =
      isStamp ||
      activePlacingBinding.key === "customerSignature" ||
      activePlacingBinding.defaultMappingType === "IMAGE" ||
      activePlacingBinding.defaultMappingType === "image";

    const isCheck =
      !isImage &&
      (activePlacingBinding.defaultMappingType === "check" ||
       activePlacingBinding.valueType === "boolean");
    const fontSize = isCheck ? 12 : 10;

    // Convert screen coordinates to PDF coordinates
    // In PDF space: (0,0) is bottom-left, pdfHeight is top
    const pdfTop = screenToPdf(boxLeft, boxTop, renderedWidth, renderedHeight, pdfWidth, pdfHeight).y;
    const pdfBottom = screenToPdf(boxLeft, boxBottom, renderedWidth, renderedHeight, pdfWidth, pdfHeight).y;
    const pdfLeft = screenToPdf(boxLeft, boxTop, renderedWidth, renderedHeight, pdfWidth, pdfHeight).x;
    const pdfRight = screenToPdf(boxRight, boxBottom, renderedWidth, renderedHeight, pdfWidth, pdfHeight).x;

    let pdfX: number;
    let pdfY: number;
    let pdfMaxWidth: number | undefined;
    let pdfMaxHeight: number | undefined;
    let autoWrap = true;

    if (isImage) {
      pdfX = Math.round(pdfLeft * 100) / 100;
      pdfY = Math.round(pdfBottom * 100) / 100;
      const defaultW = isStamp ? 42 : 120;
      const defaultH = isStamp ? 42 : 50;
      pdfMaxWidth = dragWidth >= 10 ? Math.round(Math.abs(pdfRight - pdfLeft) * 100) / 100 : defaultW;
      pdfMaxHeight = dragHeight >= 8 ? Math.round(Math.abs(pdfTop - pdfBottom) * 100) / 100 : defaultH;
      autoWrap = false;
    } else if (dragWidth >= 10 && dragHeight >= 8) {
      pdfX = Math.round(pdfLeft * 100) / 100;
      // In PDF text rendering and outputAreaRect:
      // pdfTop = field.y + fontSize
      // Therefore, the text baseline field.y must be: pdfTop - fontSize
      // For check marks, pdfY is the bottom of the check mark area
      pdfY = Math.round((isCheck ? pdfBottom : (pdfTop - fontSize)) * 100) / 100;
      pdfMaxWidth = Math.round(Math.abs(pdfRight - pdfLeft) * 100) / 100;
      pdfMaxHeight = Math.round(Math.abs(pdfTop - pdfBottom) * 100) / 100;
      autoWrap = isCheck ? false : true;
    } else {
      // Fallback if user clicked without dragging
      pdfX = Math.round(pdfLeft * 100) / 100;
      pdfY = Math.round((isCheck ? pdfBottom : (pdfTop - fontSize)) * 100) / 100;
      pdfMaxWidth = isCheck ? 16 : 100;
      pdfMaxHeight = isCheck ? 16 : 20;
      autoWrap = isCheck ? false : true;
    }

    const uniqueId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().split("-")[0]
      : Math.random().toString(36).substring(2, 10);

    const sanitizedTemplateKey = entry.templateKey.replace(/[^a-zA-Z0-9_]/g, "");
    const sanitizedBindingKey = activePlacingBinding.key.replace(/[^a-zA-Z0-9_]/g, "");
    const newFieldKey = `custom_${sanitizedTemplateKey}_${sanitizedBindingKey}_${uniqueId}`;

    const newField: PdfFieldMapping = {
      id: newFieldKey,
      fieldKey: newFieldKey,
      pageIndex: pageIndex,
      x: pdfX,
      y: pdfY,
      width: isImage ? pdfMaxWidth : undefined,
      height: isImage ? pdfMaxHeight : undefined,
      imageRect: isImage ? { width: pdfMaxWidth, height: pdfMaxHeight } : undefined,
      maxWidth: pdfMaxWidth,
      maxHeight: pdfMaxHeight,
      fontSize: fontSize,
      lineHeight: isCheck ? 14 : Math.round(fontSize * 1.25 * 10) / 10,
      autoWrap: autoWrap,
      enabled: true,
      align: isImage ? "center" : "left",
      verticalAlign: isImage ? "middle" : isCheck ? undefined : "middle",
      type: isImage ? "IMAGE" : isCheck ? "check" : ((activePlacingBinding.defaultMappingType || "text") as any),
      bindingKey: activePlacingBinding.key,
      isCustom: true,
      ...(activePlacingBinding.key.startsWith("custom_input_") || activePlacingBinding.key.startsWith("custom_check_")
        ? { labelKo: activePlacingBinding.labelKo, isCustomInput: true }
        : {}),
    };

    pushHistoryState(draftMapping);

    setDraftMapping((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        fields: [...prev.fields, newField],
      };
    });

    if (activePlacingBinding.sampleValue) {
      setEditorPreviewValues((prev) => ({
        ...prev,
        [newFieldKey]: activePlacingBinding.sampleValue || "",
      }));
    }

    setSelectedFieldId(newFieldKey);
    setActivePlacingBinding(null);
    setDragBox(null);
  };

  const handleConfirmAndActivate = async () => {
    if (!draftMapping) return;
    setIsActivating(true);
    setActivationError(null);
    try {
      const mappingToSave = {
        ...draftMapping,
        templateKey: entry.templateKey,
        fields: draftMapping.fields.map((f) =>
          f.aiConfidence === "low" ? { ...f, aiConfidence: "high" as const } : f
        ),
      };

      const saveRes = await saveMappingDraft(entry.templateKey, mappingToSave);
      if (!saveRes.success || saveRes.version === undefined) {
        throw new Error(saveRes.error || "좌표 임시 저장에 실패했습니다.");
      }

      const publishRes = await publishMapping(entry.templateKey, saveRes.version);
      if (!publishRes.success) {
        throw new Error(publishRes.error || "좌표 적용에 실패했습니다.");
      }

      invalidateProductionPdfMappingCache(entry.templateKey);
      setNeedsCoordinateReview(false);
      setAiAutoPlaceSummary(null);
      setSavedMapping(JSON.parse(JSON.stringify(mappingToSave)));
      setDraftMapping(JSON.parse(JSON.stringify(mappingToSave)));
      await fetchStatusInfo();
      setIsCompletionModalOpen(false);
      setSaveSuccessMsg("서식 좌표 설정이 완료되어 실제 출력에 정상 반영되었습니다!");
      setTimeout(() => setSaveSuccessMsg(null), 5000);
    } catch (err: any) {
      console.error("Failed to publish mapping:", err);
      setActivationError(err?.message || "설정 완료 처리 중 오류가 발생했습니다.");
    } finally {
      setIsActivating(false);
    }
  };

  const handleCompleteSetup = async () => {
    if (!draftMapping) return;
    const mappingToSave = {
      ...draftMapping,
      templateKey: entry.templateKey,
    };

    setIsSaving(true);
    try {
      const saveRes = await saveMappingDraft(entry.templateKey, mappingToSave);
      if (saveRes.success && saveRes.version !== undefined) {
        const publishRes = await publishMapping(entry.templateKey, saveRes.version);
        if (publishRes.success) {
          setNeedsCoordinateReview(false);
          await fetchStatusInfo();
        }
      }

      invalidateProductionPdfMappingCache(entry.templateKey);
      setSavedMapping(JSON.parse(JSON.stringify(mappingToSave)));
      setDraftMapping(JSON.parse(JSON.stringify(mappingToSave)));
      setSaveSuccessMsg("좌표 배치가 성공적으로 저장 및 적용되었습니다.");
    } catch (err: any) {
      console.warn("Auto-save during setup completion:", err);
    } finally {
      setIsSaving(false);
    }

    await handleTestPdfPreview();
    setIsCompletionModalOpen(true);
  };

  const handleDeleteFieldDirect = (fieldId: string) => {
    if (!draftMapping) return;
    pushHistoryState(draftMapping);
    setDraftMapping((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        fields: prev.fields.filter((f) => f.id !== fieldId),
      };
    });
    if (selectedFieldId === fieldId) {
      setSelectedFieldId(null);
    }
  };

  const selectedFieldBinding = useMemo(() => {
    if (!selectedField) return null;
    const bKey = selectedField.bindingKey || selectedField.fieldKey;
    return getPdfFormDataBinding(entry.templateKey, bKey);
  }, [selectedField, entry.templateKey]);

  const handleUpdateFieldPartial = (fieldId: string, updated: Partial<PdfFieldMapping>) => {
    if (!draftMapping) return;
    pushHistoryState(draftMapping);
    setDraftMapping((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        fields: prev.fields.map((f) => {
          if (f.id === fieldId) {
            return { ...f, ...updated };
          }
          return f;
        }),
      };
    });
  };

  // Keyboard controls for fine tuning coordinates and undo/redo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Undo / Redo
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        handleRedo();
        e.preventDefault();
        return;
      }

      if (activePlacingBinding) {
        if (e.key === "Escape") {
          setActivePlacingBinding(null);
          setDragBox(null);
          e.preventDefault();
        }
        return;
      }

      if (isPlacing) {
        if (e.key === "Escape") {
          setIsPlacing(false);
          setIsAddingField(true);
          e.preventDefault();
        }
        return;
      }

      if (!selectedFieldId || !draftMapping) return;

      // Skip keyboard controls if typing in an input
      const targetTag = (e.target as HTMLElement).tagName;
      if (targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT") {
        return;
      }

      const step = e.shiftKey ? 5 : 1;
      let deltaX = 0;
      let deltaY = 0;

      if (e.key === "ArrowLeft") {
        deltaX = -step;
        e.preventDefault();
      } else if (e.key === "ArrowRight") {
        deltaX = step;
        e.preventDefault();
      } else if (e.key === "ArrowUp") {
        deltaY = step; // In PDF space, Up increases Y
        e.preventDefault();
      } else if (e.key === "ArrowDown") {
        deltaY = -step; // Down decreases Y
        e.preventDefault();
      }

      if (deltaX !== 0 || deltaY !== 0) {
        const field = draftMapping.fields.find((f) => f.id === selectedFieldId);
        if (field) {
          let newX = field.x + deltaX;
          let newY = field.y + deltaY;

          newX = Math.max(0, Math.min(pdfWidth, newX));
          newY = Math.max(0, Math.min(pdfHeight, newY));

          updateFieldCoords(selectedFieldId, Number(newX.toFixed(2)), Number(newY.toFixed(2)));
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedFieldId, draftMapping, pdfWidth, pdfHeight, isPlacing, activePlacingBinding, historyStack, redoStack]);

  // Duplicate selected coordinate mapping
  const handleDuplicateSelectedField = () => {
    if (!selectedField || !draftMapping) return;

    const effectiveBindingKey = selectedField.bindingKey || selectedField.fieldKey;

    // Safety check 1: Binding key exists in current template's binding catalog
    const binding = getPdfFormDataBinding(entry.templateKey, effectiveBindingKey);
    if (!binding) {
      alert(`복제 실패: '${effectiveBindingKey}' 데이터 바인딩이 카탈로그에 존재하지 않습니다.`);
      return;
    }

    // Safety check 2: Compatible with the mapping type
    const currentType = selectedField.type || "text";
    if (!isBindingTypeCompatible(entry.templateKey, effectiveBindingKey, currentType)) {
      alert(`복제 실패: 이 데이터 바인딩 '${binding.labelKo}'은(는) 현재 필드 타입 '${currentType}'과(와) 호환되지 않습니다.`);
      return;
    }

    // Generate unique fieldKey
    let uniqueId = "";
    let generatedFieldKey = "";
    let attempts = 0;
    do {
      if (typeof window !== "undefined" && window.crypto && typeof window.crypto.randomUUID === "function") {
        uniqueId = window.crypto.randomUUID().replace(/-/g, "").substring(0, 8);
      } else {
        uniqueId = Math.random().toString(36).substring(2, 10);
      }
      generatedFieldKey = `custom_${entry.templateKey}_${effectiveBindingKey}_${uniqueId}`;
      attempts++;
    } while (draftMapping.fields.some(f => f.fieldKey === generatedFieldKey) && attempts < 100);

    // Deep clone the selected mapping
    const clonedField: PdfFieldMapping = JSON.parse(JSON.stringify(selectedField));

    // Update keys
    clonedField.id = generatedFieldKey;
    clonedField.fieldKey = generatedFieldKey;
    clonedField.bindingKey = effectiveBindingKey;
    clonedField.isCustom = true;
    clonedField.isDuplicate = true;

    // Offset and clamp coordinates
    const originalX = selectedField.x;
    const originalY = selectedField.y;
    clonedField.x = Math.max(0, Math.min(pdfWidth, Math.round((originalX + 10) * 100) / 100));
    clonedField.y = Math.max(0, Math.min(pdfHeight, Math.round((originalY - 10) * 100) / 100));

    // Add to local draft
    setDraftMapping(prev => {
      if (!prev) return null;
      return {
        ...prev,
        fields: [...prev.fields, clonedField]
      };
    });

    // Copy preview text value
    const currentPreviewVal = getFieldPreviewText(selectedField);
    setEditorPreviewValues(prev => ({
      ...prev,
      [clonedField.id]: currentPreviewVal
    }));

    // Select the duplicated coordinate automatically
    setSelectedFieldId(clonedField.id);

    // Switch to selected-field-only display mode
    setDisplayMode("selected");
  };

  // Delete selected coordinate mapping
  const handleDeleteSelectedField = () => {
    if (!selectedField || !draftMapping) return;

    let labelKo = "한글명 미등록";
    if (selectedField.isCustom) {
      const binding = getPdfFormDataBinding(entry.templateKey, selectedField.bindingKey || "");
      labelKo = selectedField.labelKo || (binding ? binding.labelKo : (selectedField.bindingKey || "사용자 추가 필드"));
    } else {
      const meta = getPdfFieldMetadata(entry.templateKey, selectedField.fieldKey);
      labelKo = meta.labelKo;
    }

    const warningText = selectedField.isCustom
      ? "사용자 추가 좌표를 현재 편집본에서 제거합니다."
      : "기본 좌표를 현재 편집본에서 제거합니다. 기본값 복원으로 다시 가져올 수 있습니다.";

    const confirmMsg = `정말로 이 좌표를 삭제하시겠습니까?

- 연결 데이터: ${labelKo}
- 필드 키: ${selectedField.fieldKey}
- 바인딩 키: ${selectedField.bindingKey || "없음"}
- 페이지: ${selectedField.pageIndex + 1} 페이지
- 위치: X=${selectedField.x}, Y=${selectedField.y}
- 종류: ${selectedField.isCustom ? "사용자 추가 좌표" : "기본 제공 좌표"}

${warningText}`;

    if (!window.confirm(confirmMsg)) return;

    // Filter out the deleted field
    const updatedFields = draftMapping.fields.filter(f => f.id !== selectedField.id);

    // Find the nearest remaining field on the same page
    const remainingOnSamePage = updatedFields.filter(f => f.pageIndex === selectedField.pageIndex);
    let nearestFieldId: string | null = null;
    if (remainingOnSamePage.length > 0) {
      let minDistance = Infinity;
      for (const f of remainingOnSamePage) {
        const dist = Math.hypot(f.x - selectedField.x, f.y - selectedField.y);
        if (dist < minDistance) {
          minDistance = dist;
          nearestFieldId = f.id;
        }
      }
    }

    // Update draft mapping
    setDraftMapping(prev => {
      if (!prev) return null;
      return {
        ...prev,
        fields: updatedFields
      };
    });

    // Update selection
    setSelectedFieldId(nearestFieldId);
  };

  // Reset selected field to default mapping
  const handleResetSelectedField = () => {
    if (!selectedFieldId || !draftMapping) return;

    const originalField = entry.mapping.fields.find((f) => f.id === selectedFieldId);
    if (!originalField) return;

    setDraftMapping((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        fields: prev.fields.map((f) => {
          if (f.id === selectedFieldId) {
            return { ...originalField };
          }
          return f;
        }),
      };
    });
  };

  // Reset all fields to default mappings
  const handleResetAllFields = () => {
    if (!window.confirm("모든 좌표와 설정을 초기 설정값으로 복원하시겠습니까?")) {
      return;
    }
    const cloned = JSON.parse(JSON.stringify(entry.mapping)) as PdfTemplateMapping;
    setDraftMapping(cloned);
    setSelectedFieldId(null);
  };

  const isDirty = useMemo(() => {
    if (!draftMapping || !savedMapping) return false;
    return JSON.stringify(draftMapping) !== JSON.stringify(savedMapping);
  }, [draftMapping, savedMapping]);

  const handleSaveDraft = async () => {
    if (!draftMapping) return;
    setIsSaving(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);
    try {
      const mappingToSave = {
        ...draftMapping,
        templateKey: entry.templateKey,
      };

      const res = await saveMappingDraft(entry.templateKey, mappingToSave);
      if (!res.success) {
        throw new Error(res.error || "좌표 임시 저장에 실패했습니다.");
      }

      invalidateProductionPdfMappingCache(entry.templateKey);
      setSavedMapping(JSON.parse(JSON.stringify(mappingToSave)));
      setDraftMapping(JSON.parse(JSON.stringify(mappingToSave)));
      setSaveSuccessMsg("좌표가 성공적으로 임시 저장되었습니다.");

      await fetchStatusInfo();
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      setSaveErrorMsg(err.message || String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleReloadDraft = async () => {
    if (!window.confirm("저장되어 있는 좌표를 다시 불러오시겠습니까? 현재 변경 사항은 모두 유실됩니다.")) {
      return;
    }
    setIsLoadingDraft(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);
    try {
      const loaded = await loadSingleTemplateMappingForEditor(entry.templateKey, entry.mapping);
      setDraftMapping(JSON.parse(JSON.stringify(loaded.mapping)));
      setSavedMapping(JSON.parse(JSON.stringify(loaded.mapping)));
      setNeedsCoordinateReview(loaded.needsCoordinateReview);
      setSaveSuccessMsg("저장된 좌표를 성공적으로 다시 불러왔습니다.");
      await fetchStatusInfo();
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      setSaveErrorMsg(`불러오기 실패: ${err.message || String(err)}`);
    } finally {
      setIsLoadingDraft(false);
    }
  };

  const handleTestPdfPreview = async () => {
    if (!draftMapping) return;
    setIsTestPreviewOpen(true);
    setTestPdfGenerationError(null);
    setTestPdfRenderError(false);
    setTestPdfBlob(null);
    try {
      setIsSaving(true);

      const sourceResult = await resolveProductionPdfSource(entry.templateKey, {
        allowAnyStaffPdfFallback: true,
      });
      if (!sourceResult || !sourceResult.bytes || sourceResult.bytes.length === 0) {
        throw new Error("원본 서식 PDF를 불러오지 못했습니다.");
      }

      const pdfDoc = await PDFDocument.load(sourceResult.bytes);
      const customFont = await embedKoreanFont(pdfDoc);

      const pages = pdfDoc.getPages();
      const fieldValues = buildEditorFieldValues(draftMapping.fields);

      renderPdfMappings(pages, draftMapping.fields, fieldValues, customFont);
      const savedBytes = await pdfDoc.save();
      
      const blob = new Blob([savedBytes.buffer.slice(savedBytes.byteOffset, savedBytes.byteOffset + savedBytes.byteLength) as ArrayBuffer], { type: 'application/pdf' });
      const objectUrl = URL.createObjectURL(blob);
      cleanupTestObjectUrl();
      testObjectUrlRef.current = objectUrl;
      setTestPdfUrl(objectUrl);
      setTestPdfBlob(blob);
      setTestPdfCurrentPage(1);
    } catch (e: any) {
      console.error(e);
      setTestPdfGenerationError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsSaving(false);
    }
  };

  const handlePublishMapping = async () => {
    if (!draftMapping) return;
    
    // 1. Require current local draft to be saved first
    if (isDirty) {
      setSaveErrorMsg("현재 변경 사항이 저장되지 않았습니다. 먼저 '임시 좌표 저장' 버튼을 클릭해 주세요.");
      return;
    }

    const currentDraftVersion = statusInfo?.mappingDraftVersion || 0;
    const currentPublishedVersion = statusInfo?.mappingPublishedVersion || 0;

    // 3. Show confirmation dialog
    const confirmed = window.confirm(
      `실제 출력에 적용하시겠습니까?\n\n` +
      `- 대상 서식: ${entry.displayName}\n` +
      `- 임시 저장 버전: v${currentDraftVersion}\n` +
      `- 현재 게시 버전: v${currentPublishedVersion}\n\n` +
      `⚠️ 주의: 적용 즉시 직원 및 사용자가 생성하는 실제 PDF 결과물의 출력 좌표가 변경됩니다.`
    );

    if (!confirmed) return;

    setIsSaving(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);

    try {
      const result = await publishMapping(entry.templateKey, currentDraftVersion);
      if (result.success) {
        setSaveSuccessMsg("실제 출력에 성공적으로 반영되었습니다!");
        
        // Reload status info
        await fetchStatusInfo();

        setTimeout(() => setSaveSuccessMsg(null), 4000);
      } else {
        // Check for conflict
        if (result.error?.includes("충돌 발생")) {
          alert(result.error);
        }
        setSaveErrorMsg(result.error || "게시 중 오류가 발생했습니다.");
      }
    } catch (err: any) {
      setSaveErrorMsg(err.message || String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRollbackMapping = async () => {
    if (!statusInfo?.hasPreviousPublished) {
      setSaveErrorMsg("복원할 이전 게시 버전이 존재하지 않습니다.");
      return;
    }

    const confirmed = window.confirm(
      `이전 게시 버전으로 복원하시겠습니까?\n\n` +
      `⚠️ 주의: 현재 실제 출력에 적용된 좌표가 이전 게시 버전으로 롤백되며, 즉시 PDF 생성에 반영됩니다.`
    );

    if (!confirmed) return;

    setIsSaving(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);

    try {
      const result = await rollbackMapping(entry.templateKey);
      if (result.success) {
        setSaveSuccessMsg("이전 게시 버전으로 복원이 완료되었습니다!");
        
        // Reload status info
        const info = await getTemplateStatusInfo(entry.templateKey);
        setStatusInfo(info);

        // Also reload the latest published mapping into the editor draft
        const docInfo = await findTemplateDocument(entry.templateKey);
        if (docInfo && docInfo.data && docInfo.data.mappingPublished) {
          const published = docInfo.data.mappingPublished as PdfTemplateMapping;
          setDraftMapping(JSON.parse(JSON.stringify(published)));
          setSavedMapping(JSON.parse(JSON.stringify(published)));
        }

        setTimeout(() => setSaveSuccessMsg(null), 4000);
      } else {
        setSaveErrorMsg(result.error || "복원 중 오류가 발생했습니다.");
      }
    } catch (err: any) {
      setSaveErrorMsg(err.message || String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoadPublishedMapping = async () => {
    if (!window.confirm("현재 실제 출력에 적용되어 있는 게시 좌표를 편집기로 불러오시겠습니까? 현재 변경 중인 사항은 덮어씌워집니다.")) {
      return;
    }
    setIsLoadingDraft(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);
    try {
      const docInfo = await findTemplateDocument(entry.templateKey);
      if (docInfo && docInfo.data && docInfo.data.mappingPublished) {
        const published = docInfo.data.mappingPublished as PdfTemplateMapping;
        setDraftMapping(JSON.parse(JSON.stringify(published)));
        setSavedMapping(JSON.parse(JSON.stringify(published)));
        setSaveSuccessMsg("실제 적용 좌표를 성공적으로 불러왔습니다.");
        await fetchStatusInfo();
        setTimeout(() => setSaveSuccessMsg(null), 4000);
      } else {
        setSaveErrorMsg("현재 적용된 실제 게시 좌표가 존재하지 않습니다.");
      }
    } catch (err: any) {
      setSaveErrorMsg(`실제 적용 좌표 불러오기 실패: ${err.message || String(err)}`);
    } finally {
      setIsLoadingDraft(false);
    }
  };

  const handleClose = () => {
    if (isDirty) {
      if (!window.confirm("변경 사항이 저장되지 않았습니다. 정말로 종료하시겠습니까?")) {
        return;
      }
    }
    onClose();
  };

  const handleXClose = () => {
    // 1. Close Test PDF preview if open and revoke temporary Object URLs
    cleanupTestObjectUrl();
    setTestPdfUrl(null);
    setTestPdfBlob(null);
    setIsTestPreviewOpen(false);
    setTestPdfGenerationError(null);
    setTestPdfRenderError(false);

    // 2. Discard all local unsaved state (clearing placement mode, active adding, selected fields, preview values, error states, etc.)
    setIsPlacing(false);
    setIsAddingField(false);
    setSelectedFieldId(null);
    setDisplayMode("selected");
    setEditorPreviewValues({});
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);
    setErrorMsg(null);

    // Set local mappings to null to ensure absolutely zero stale local data carries over/leaks
    setDraftMapping(null);
    setSavedMapping(null);

    // 3. Call the parent modal close handler immediately without showing confirmation
    onClose();
  };

  // AI Auto-Place: sends ONLY blank template PDF pages + field catalog (never customer data).
  // Never overwrites existing fields and never auto-completes/publishes setup.
  const handleAiAutoPlace = async () => {
    const pdfDoc = pdfDocumentRef.current;
    if (!pdfDoc || !draftMapping || isAiAutoPlacing || loading || isLoadingDraft || isSaving) {
      return;
    }

    const totalPdfPages = Number(pdfDoc.numPages) || totalPages || 1;
    const availableBindings = getPdfFormDataBindings(entry.templateKey);
    const bindingPayload = buildAvailableBindingPayload(availableBindings);
    const allowCustomInputs = !isCanonicalTemplateKey(entry.templateKey);

    aiAutoPlaceAbortRef.current = false;
    setIsAiAutoPlacing(true);
    setAiAutoPlaceProgress({ current: 1, total: totalPdfPages });
    setAiAutoPlaceSummary(null);
    setSaveErrorMsg(null);
    setSaveSuccessMsg(null);

    try {
      const snapshotBeforeAi: PdfTemplateMapping = JSON.parse(JSON.stringify(draftMapping));
      let workingFields: PdfFieldMapping[] = [...draftMapping.fields];
      const allAddedFields: PdfFieldMapping[] = [];
      let totalSkippedOverlap = 0;

      for (let p = 0; p < totalPdfPages; p++) {
        if (aiAutoPlaceAbortRef.current) return;
        setAiAutoPlaceProgress({ current: p + 1, total: totalPdfPages });

        const rendered = await renderBlankPdfPageToPngBase64(pdfDoc, p);
        if (aiAutoPlaceAbortRef.current) return;

        const suggestions = await detectPdfPageFieldsWithAI({
          templateKey: entry.templateKey,
          pageIndex: p,
          totalPages: totalPdfPages,
          pdfWidth: rendered.pdfWidth,
          pdfHeight: rendered.pdfHeight,
          imageBase64: rendered.base64,
          mimeType: rendered.mimeType,
          availableBindings: bindingPayload,
          allowCustomInputs,
        });
        if (aiAutoPlaceAbortRef.current) return;

        const { addedFields, skippedOverlapCount } = convertAiSuggestionsToMappings({
          suggestions,
          pageIndex: p,
          pdfWidth: rendered.pdfWidth,
          pdfHeight: rendered.pdfHeight,
          existingFields: workingFields,
          availableBindings,
          allowCustomInputs,
        });

        totalSkippedOverlap += skippedOverlapCount;
        if (addedFields.length > 0) {
          workingFields = [...workingFields, ...addedFields];
          allAddedFields.push(...addedFields);
        }
      }

      if (aiAutoPlaceAbortRef.current) return;

      if (allAddedFields.length === 0) {
        const msg =
          totalSkippedOverlap > 0
            ? `기존 칸(${totalSkippedOverlap}곳)과 겹치는 제안만 있어 새 칸을 추가하지 않았습니다.`
            : "AI가 새로 배치할 빈칸을 찾지 못했습니다. 수동으로 항목을 배치해주세요.";
        setAiAutoPlaceSummary(msg);
        return;
      }

      pushHistoryState(snapshotBeforeAi);
      setDraftMapping({
        ...draftMapping,
        fields: workingFields,
      });

      // Make newly added AI check fields visible in live preview immediately
      const newCheckPreviews: Record<string, string> = {};
      for (const f of allAddedFields) {
        if (f.type === "check") {
          newCheckPreviews[f.id] = "true";
        }
      }
      if (Object.keys(newCheckPreviews).length > 0) {
        setEditorPreviewValues((prev) => ({ ...prev, ...newCheckPreviews }));
      }

      const lowCount = allAddedFields.filter((f) => f.aiConfidence === "low").length;
      const focusTarget = allAddedFields.find((f) => f.aiConfidence === "low") || allAddedFields[0];
      if (focusTarget) {
        setPageIndex(focusTarget.pageIndex);
        setSelectedFieldId(focusTarget.id);
      }

      const parts: string[] = [`AI 자동 배치 초안 ${allAddedFields.length}개가 추가되었습니다.`];
      if (lowCount > 0) {
        parts.push(`확신이 낮은 항목 ${lowCount}개는 주황색으로 표시됩니다.`);
      }
      if (totalSkippedOverlap > 0) {
        parts.push(`기존 칸과 겹치는 ${totalSkippedOverlap}개는 덮어쓰지 않았습니다.`);
      }
      parts.push("내용을 확인한 뒤 '설정 완료'를 눌러주세요.");
      setAiAutoPlaceSummary(parts.join(" "));
    } catch (err: any) {
      if (!aiAutoPlaceAbortRef.current) {
        setSaveErrorMsg(err?.message || "AI 자동 배치 중 오류가 발생했습니다.");
      }
    } finally {
      if (!aiAutoPlaceAbortRef.current) {
        setIsAiAutoPlacing(false);
        setAiAutoPlaceProgress(null);
      }
    }
  };

  const handleJumpToNextLowConfidenceField = () => {
    if (lowConfidenceAiFields.length === 0) return;
    const currentIdx = lowConfidenceAiFields.findIndex((f) => f.id === selectedFieldId);
    const nextField = lowConfidenceAiFields[(currentIdx + 1) % lowConfidenceAiFields.length];
    if (nextField) {
      setPageIndex(nextField.pageIndex);
      setSelectedFieldId(nextField.id);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-neutral-100 dark:bg-neutral-950 font-sans text-neutral-900 dark:text-neutral-100">
      {/* 1. Header Toolbar */}
      <header className="flex items-center justify-between px-6 py-3 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-xl">
            <Settings size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-md font-bold tracking-tight">서식 좌표 미리보기 편집기</h2>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {entry.displayName} ({pdfSourceFileName || entry.pdfPath.split("/").pop()})
            </p>
          </div>
        </div>

        {/* Center: status indicators and success/error messages */}
        <div className="hidden md:flex items-center gap-3">
          {isLoadingDraft && (
            <div className="flex items-center gap-1.5 text-xs text-neutral-500">
              <RefreshCw size={14} className="animate-spin text-blue-500" />
              <span>정보를 불러오는 중...</span>
            </div>
          )}
          {isSaving && (
            <div className="flex items-center gap-1.5 text-xs text-neutral-500">
              <RefreshCw size={14} className="animate-spin text-blue-500" />
              <span>처리 중...</span>
            </div>
          )}
          {isAiAutoPlacing && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-50 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800 rounded-lg text-xs text-violet-700 dark:text-violet-300 font-semibold">
              <RefreshCw size={14} className="animate-spin text-violet-600 dark:text-violet-400" />
              <span>
                AI 빈칸 분석 중{aiAutoPlaceProgress ? ` (${aiAutoPlaceProgress.current}/${aiAutoPlaceProgress.total}페이지)` : "..."}
              </span>
            </div>
          )}
          {saveSuccessMsg && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-green-50 dark:bg-green-950/20 border border-green-200/50 dark:border-green-900/30 rounded-lg text-xs text-green-700 dark:text-green-400 font-medium animate-pulse">
              <Check size={14} className="text-green-500" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}
          {saveErrorMsg && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 dark:bg-red-950/20 border border-red-200/50 dark:border-red-900/30 rounded-lg text-xs text-red-700 dark:text-red-400 font-medium">
              <AlertCircle size={14} className="text-red-500" />
              <span>{saveErrorMsg}</span>
            </div>
          )}
          {isDirty && !saveSuccessMsg && !saveErrorMsg && !isSaving && !isLoadingDraft && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30 rounded-lg text-xs text-amber-700 dark:text-amber-400 font-medium">
              <AlertCircle size={14} className="text-amber-500" />
              <span>미저장 변경사항 있음</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Mode Switch: Simple (Non-Developer) vs Advanced */}
          <div className="flex items-center bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl border border-neutral-200 dark:border-neutral-700">
            <button
              onClick={() => {
                setEditorMode("simple");
                setIsRightPanelOpen(false);
              }}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                editorMode === "simple"
                  ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
              )}
            >
              <Sparkles size={13} className="text-amber-500" />
              <span>간편 설정</span>
            </button>
            <button
              onClick={() => {
                setEditorMode("advanced");
                setIsRightPanelOpen(true);
              }}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                editorMode === "advanced"
                  ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
              )}
            >
              <Sliders size={13} />
              <span>고급 설정</span>
            </button>
          </div>

          {/* Undo / Redo controls */}
          <div className="flex items-center bg-neutral-100 dark:bg-neutral-800 p-0.5 rounded-xl border border-neutral-200 dark:border-neutral-700">
            <button
              onClick={handleUndo}
              disabled={historyStack.length === 0}
              className="p-1.5 text-neutral-600 dark:text-neutral-300 hover:bg-white dark:hover:bg-neutral-700 rounded-lg disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title="실행 취소 (Ctrl+Z)"
            >
              <Undo2 size={15} />
            </button>
            <button
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="p-1.5 text-neutral-600 dark:text-neutral-300 hover:bg-white dark:hover:bg-neutral-700 rounded-lg disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title="다시 실행 (Ctrl+Y)"
            >
              <Redo2 size={15} />
            </button>
          </div>

          <div className="w-px h-6 bg-neutral-200 dark:bg-neutral-800 mx-0.5" />

          {/* Advanced Mode extra actions */}
          {editorMode === "advanced" && (
            <>
              <button
                onClick={handleResetAllFields}
                disabled={isLoadingDraft || isSaving}
                className="flex items-center gap-1.5 px-3 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400 text-xs font-bold rounded-xl border border-red-200/30 dark:border-red-900/40 transition-colors disabled:opacity-50"
                title="기본 좌표로 초기화"
              >
                <RotateCw size={14} />
                초기화
              </button>

              <div className="w-px h-6 bg-neutral-200 dark:bg-neutral-800 mx-0.5" />
            </>
          )}

          {/* AI Auto-Place Action (빈 서식 페이지별 분석 → 초안 삽입, 설정 완료 자동 실행 안 함) */}
          <button
            type="button"
            onClick={handleAiAutoPlace}
            disabled={isLoadingDraft || isSaving || loading || isAiAutoPlacing || !draftMapping}
            className={cn(
              "flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl transition-all border shadow-sm cursor-pointer disabled:cursor-not-allowed",
              isAiAutoPlacing
                ? "bg-violet-600 text-white border-violet-600"
                : "bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/40 dark:hover:bg-violet-900/50 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800 disabled:opacity-50"
            )}
            title="빈 서식 PDF를 페이지별로 분석해 빈칸 좌표 초안을 제안합니다. 기존 칸은 덮어쓰지 않으며 고객 정보는 전송하지 않습니다."
          >
            {isAiAutoPlacing ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Sparkles size={14} />
            )}
            <span>
              {isAiAutoPlacing
                ? `AI 분석 중${aiAutoPlaceProgress ? ` (${aiAutoPlaceProgress.current}/${aiAutoPlaceProgress.total})` : "..."}`
                : "AI 자동 배치"}
            </span>
          </button>

          {/* Primary Action 1: Temporary Save (임시 저장) */}
          <button
            onClick={handleSaveDraft}
            disabled={isLoadingDraft || isSaving || isAiAutoPlacing || !isDirty}
            className={cn(
              "flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl transition-all border",
              isDirty && !isAiAutoPlacing
                ? "bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 border-neutral-300 dark:border-neutral-600"
                : "bg-neutral-50 dark:bg-neutral-800/50 text-neutral-400 dark:text-neutral-500 border-neutral-200 dark:border-neutral-700/50 cursor-not-allowed"
            )}
            title="현재 배치를 임시 저장합니다."
          >
            <Save size={14} />
            <span>임시 저장</span>
          </button>

          {/* Primary Action 2: Print Preview (출력 미리보기) */}
          <button
            onClick={handleTestPdfPreview}
            disabled={isLoadingDraft || isSaving}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-bold transition-all shadow-sm"
            title="실제 한글 데이터가 입력된 PDF 출력물을 미리 확인합니다."
          >
            <Printer size={14} />
            <span>출력 미리보기</span>
          </button>

          {/* Primary Action 3: Complete Setup (설정 완료) */}
          <button
            onClick={handleCompleteSetup}
            disabled={isLoadingDraft || isSaving}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white border border-blue-600 rounded-xl text-xs font-bold transition-all shadow-sm shadow-blue-500/25"
            title="배치 상태를 검증하고 최종 확인 모달을 엽니다."
          >
            <Check size={14} />
            <span>설정 완료</span>
          </button>

          <div className="w-px h-6 bg-neutral-200 dark:bg-neutral-800 mx-1" />

          {/* Left panel toggle */}
          <button
            onClick={() => setIsLeftPanelOpen(!isLeftPanelOpen)}
            className={cn(
              "p-2 rounded-xl transition-all border",
              isLeftPanelOpen
                ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 border-blue-200/50 dark:border-blue-900/30"
                : "text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700"
            )}
            title={isLeftPanelOpen ? "왼쪽 필드 목록 닫기" : "왼쪽 필드 목록 열기"}
            aria-label={isLeftPanelOpen ? "왼쪽 필드 목록 닫기" : "왼쪽 필드 목록 열기"}
          >
            {isLeftPanelOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>

          {/* Right panel toggle (only if advanced or user explicitly opens) */}
          <button
            onClick={() => setIsRightPanelOpen(!isRightPanelOpen)}
            className={cn(
              "p-2 rounded-xl transition-all border",
              isRightPanelOpen
                ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 border-blue-200/50 dark:border-blue-900/30"
                : "text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700"
            )}
            title={isRightPanelOpen ? "오른쪽 상세속성 닫기" : "오른쪽 상세속성 열기"}
            aria-label={isRightPanelOpen ? "오른쪽 상세속성 닫기" : "오른쪽 상세속성 열기"}
          >
            {isRightPanelOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
          </button>

          <div className="w-px h-6 bg-neutral-200 dark:bg-neutral-800 mx-1" />

          <button
            onClick={handleXClose}
            className="p-2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all"
            title="닫기"
            aria-label="닫기"
          >
            <X size={20} />
          </button>
        </div>
      </header>

      {needsCoordinateReview && (
        <div className="flex items-center justify-center gap-2 px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 text-xs font-semibold text-amber-800 dark:text-amber-200 shrink-0">
          <AlertCircle size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
          <span>서식이 교체되었습니다. 좌표를 확인해주세요</span>
        </div>
      )}

      {(aiAutoPlaceSummary || lowConfidenceAiFields.length > 0) && (
        <div className="flex items-center justify-center flex-wrap gap-2.5 px-4 py-2 bg-amber-50/90 dark:bg-amber-950/35 border-b border-amber-200 dark:border-amber-800/60 text-xs font-medium text-amber-900 dark:text-amber-200 shrink-0">
          <Sparkles size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            {aiAutoPlaceSummary ||
              `AI 자동 배치 항목 중 확신이 낮은 ${lowConfidenceAiFields.length}개 칸이 주황색으로 표시되어 있습니다. 확인 후 '설정 완료'를 눌러주세요.`}
          </span>
          {lowConfidenceAiFields.length > 0 && (
            <button
              type="button"
              onClick={handleJumpToNextLowConfidenceField}
              className="px-2.5 py-0.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
            >
              확인 필요 항목 이동 ({lowConfidenceAiFields.length})
            </button>
          )}
          {aiAutoPlaceSummary && (
            <button
              type="button"
              onClick={() => setAiAutoPlaceSummary(null)}
              className="p-0.5 text-amber-700 dark:text-amber-300 hover:bg-amber-200/60 dark:hover:bg-amber-900/50 rounded cursor-pointer"
              aria-label="안내 닫기"
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}

      {/* Draft notice banner for small screens */}
      <div className="lg:hidden flex flex-col items-center justify-center gap-2 px-4 py-2.5 bg-neutral-50 dark:bg-neutral-900 text-center text-xs shrink-0 border-b border-neutral-200 dark:border-neutral-800">
        <div className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300 font-medium">
          <AlertCircle size={14} className="text-amber-500" />
          <span>임시 좌표 저장 및 기본값 복원이 가능합니다.</span>
        </div>
        <div className="flex items-center gap-2 mt-1">
          <button
            onClick={handleReloadDraft}
            disabled={isLoadingDraft || isSaving}
            className="px-2.5 py-1.5 bg-neutral-100 dark:bg-neutral-800 rounded-lg text-[11px] font-bold"
          >
            불러오기
          </button>
          <button
            onClick={handleResetAllFields}
            disabled={isLoadingDraft || isSaving}
            className="px-2.5 py-1.5 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 rounded-lg text-[11px] font-bold"
          >
            기본값 복원
          </button>
          <button
            onClick={handleSaveDraft}
            disabled={isLoadingDraft || isSaving || !isDirty}
            className={cn(
              "px-2.5 py-1.5 rounded-lg text-[11px] font-bold",
              isDirty ? "bg-blue-600 text-white" : "bg-neutral-200 dark:bg-neutral-800 text-neutral-400 cursor-not-allowed"
            )}
          >
            임시저장
          </button>
        </div>
      </div>

      {/* 2. Main Work Area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel: Field List */}
        <aside className={cn("bg-white dark:bg-neutral-900 flex flex-col shrink-0 transition-all", isLeftPanelOpen ? "w-80 border-r border-neutral-200 dark:border-neutral-800" : "w-0 overflow-hidden border-r-0")}>
          {editorMode === "simple" ? (
            <PdfSimpleFieldList
              templateKey={entry.templateKey}
              placedFields={draftMapping?.fields || []}
              activePlacingBinding={activePlacingBinding}
              onSelectBindingForPlacement={(b) => {
                setActivePlacingBinding(b);
                setDragBox(null);
              }}
              onSelectExistingField={(id) => {
                setSelectedFieldId(id);
                const f = draftMapping?.fields.find((field) => field.id === id);
                if (f) {
                  setPageIndex(f.pageIndex);
                }
              }}
              selectedFieldId={selectedFieldId}
              currentPageIndex={pageIndex}
            />
          ) : isAddingField ? (
            <div className="flex-1 flex flex-col overflow-hidden bg-neutral-50 dark:bg-neutral-900/30">
              {/* Header */}
              <div className="p-4 border-b border-neutral-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                    새 좌표 필드 추가
                  </h3>
                  <button
                    onClick={() => setIsAddingField(false)}
                    className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded text-neutral-400"
                  >
                    <X size={14} />
                  </button>
                </div>
                {/* 1. Data search input */}
                <input
                  type="text"
                  placeholder="데이터 한글명, 키, 설명 검색..."
                  value={bindingSearchQuery}
                  onChange={(e) => setBindingSearchQuery(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
                />
              </div>

              {/* 2. Available binding list from the current template catalog */}
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {(() => {
                  const allBindings = getPdfFormDataBindings(entry.templateKey);
                  const query = bindingSearchQuery.toLowerCase().trim();
                  const filtered = allBindings.filter(b => {
                    if (!query) return true;
                    return (
                      (b.labelKo || "").toLowerCase().includes(query) ||
                      (b.key || "").toLowerCase().includes(query) ||
                      (b.descriptionKo || "").toLowerCase().includes(query) ||
                      (b.sourcePathKo || "").toLowerCase().includes(query) ||
                      (b.categoryKo || "").toLowerCase().includes(query)
                    );
                  });

                  if (filtered.length === 0) {
                    return (
                      <div className="p-4 text-center text-neutral-400 text-xs">
                        검색된 데이터 규격이 없습니다.
                      </div>
                    );
                  }

                  return filtered.map((binding) => {
                    const isSelected = selectedBindingKey === binding.key;
                    return (
                      <button
                        key={binding.key}
                        onClick={() => {
                          setSelectedBindingKey(binding.key);
                          setSelectedMappingType(binding.defaultMappingType);
                        }}
                        className={cn(
                          "w-full text-left p-2 rounded-lg text-xs transition-colors border",
                          isSelected
                            ? "bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-blue-400 font-medium"
                            : "bg-white dark:bg-neutral-900 border-neutral-150 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[11px] text-neutral-800 dark:text-neutral-200 truncate">{binding.labelKo}</span>
                          <span className="text-[9px] bg-neutral-100 dark:bg-neutral-800 px-1 py-0.5 rounded text-neutral-400 font-mono scale-95">{binding.categoryKo}</span>
                        </div>
                        <p className="font-mono text-[9px] text-neutral-400 dark:text-neutral-500 mt-0.5 truncate">{binding.key}</p>
                      </button>
                    );
                  });
                })()}
              </div>

              {/* Selected metadata display & Compatible mapping-type selector */}
              {selectedBindingKey && (() => {
                const binding = getPdfFormDataBinding(entry.templateKey, selectedBindingKey);
                if (!binding) return null;
                return (
                  <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 space-y-2.5">
                    <div className="space-y-1 text-[11px]">
                      <div>
                        <span className="text-neutral-400 font-medium">데이터 한글명:</span>{" "}
                        <span className="font-bold text-neutral-800 dark:text-neutral-200">{binding.labelKo}</span>
                      </div>
                      <div>
                        <span className="text-neutral-400 font-medium">바인딩 키:</span>{" "}
                        <span className="font-mono text-neutral-600 dark:text-neutral-400">{binding.key}</span>
                      </div>
                      <div>
                        <span className="text-neutral-400 font-medium">출처 경로:</span>{" "}
                        <span className="text-neutral-700 dark:text-neutral-300 font-medium">{binding.sourcePathKo}</span>
                      </div>
                      {binding.descriptionKo && (
                        <div className="bg-neutral-50 dark:bg-neutral-950/30 p-1.5 rounded text-neutral-500 text-[10px] leading-relaxed border border-neutral-100 dark:border-neutral-900">
                          {binding.descriptionKo}
                        </div>
                      )}
                    </div>

                    {/* Mapping Type Selector */}
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
                        출력 형식 (타입)
                      </label>
                      <select
                        value={selectedMappingType || ""}
                        onChange={(e) => setSelectedMappingType(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg outline-none focus:ring-1 focus:ring-blue-500 text-neutral-800 dark:text-white"
                      >
                        {binding.supportedMappingTypes.map(t => (
                          <option key={t} value={t}>
                            {t === "text" ? "일반 텍스트 (text)" :
                             t === "text-array" ? "텍스트 배열 (text-array)" :
                             t === "table" ? "테이블 표 (table)" :
                             t === "numbered-list" ? "번호 목록 (numbered-list)" :
                             t === "check" ? "체크박스 (check)" :
                             t === "erase" ? "공란 삭제 (erase)" : t}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={() => {
                          setIsPlacing(true);
                          setIsAddingField(false);
                        }}
                        className="flex-1 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs transition-colors text-center"
                      >
                        PDF에서 위치 지정
                      </button>
                      <button
                        onClick={() => setIsAddingField(false)}
                        className="px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 font-bold rounded-lg text-xs transition-colors"
                      >
                        취소
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-neutral-100 dark:border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
                    매핑 필드 목록 ({filteredFields.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingField(true);
                      setSelectedBindingKey(null);
                      setSelectedMappingType(null);
                      setBindingSearchQuery("");
                    }}
                    title="좌표 필드 추가"
                    aria-label="좌표 필드 추가"
                    className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="필드 ID 또는 키 검색..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
                />
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {filteredFields.map((field) => {
                  const isSelected = field.id === selectedFieldId;
                  const isOnCurrentPage = field.pageIndex === pageIndex;
                  
                  let labelKo = "알 수 없는 필드";
                  let sourcePathKo = "";
                  if (field.isCustom) {
                    const binding = getPdfFormDataBinding(entry.templateKey, field.bindingKey || "");
                    if (field.labelKo) {
                      labelKo = field.labelKo;
                      sourcePathKo = binding?.sourcePathKo || "서류 작성 시 직접 입력";
                    } else if (binding) {
                      labelKo = binding.labelKo;
                      sourcePathKo = binding.sourcePathKo;
                    } else {
                      labelKo = field.bindingKey || "사용자 정의 필드";
                    }
                  } else {
                    const meta = getPdfFieldMetadata(entry.templateKey, field.fieldKey);
                    labelKo = meta.labelKo;
                    sourcePathKo = meta.sourcePathKo || "";
                  }

                  const isLowConfidenceAi = field.aiConfidence === "low";

                  return (
                    <button
                      key={field.id}
                      onClick={() => {
                        setSelectedFieldId(field.id);
                        setPageIndex(field.pageIndex);
                      }}
                      className={cn(
                        "w-full text-left p-2.5 rounded-xl text-xs transition-all flex items-center justify-between border",
                        isSelected
                          ? isLowConfidenceAi
                            ? "bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-bold"
                            : "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-400 font-bold"
                          : isLowConfidenceAi
                          ? "bg-amber-50/50 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/35 border-amber-300/80 dark:border-amber-800/70 text-amber-900 dark:text-amber-200"
                          : "bg-transparent hover:bg-neutral-50 dark:hover:bg-neutral-800/50 border-transparent text-neutral-700 dark:text-neutral-300"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className={cn("text-[12px] truncate max-w-[130px]", isSelected ? (isLowConfidenceAi ? "text-amber-800 dark:text-amber-300 font-bold" : "text-blue-700 dark:text-blue-400 font-bold") : "text-neutral-900 dark:text-neutral-100 font-semibold")}>
                            {labelKo}
                          </p>
                          {isLowConfidenceAi ? (
                            <span className="shrink-0 text-[8px] bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 px-1 py-0.5 rounded font-bold">
                              AI 확인 필요
                            </span>
                          ) : field.aiSuggested ? (
                            <span className="shrink-0 text-[8px] bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-300 border border-violet-200/70 dark:border-violet-800/60 px-1 py-0.5 rounded font-bold">
                              AI 초안
                            </span>
                          ) : null}
                          {field.isCustom && !field.aiSuggested && (
                            <span className="shrink-0 text-[8px] bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200/50 dark:border-blue-900/30 px-1 py-0.5 rounded font-bold">
                              사용자 추가
                            </span>
                          )}
                          {field.isDuplicate && (
                            <span className="shrink-0 text-[8px] bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200/50 dark:border-indigo-900/30 px-1 py-0.5 rounded font-bold">
                              복제됨
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5 truncate">{field.fieldKey}</p>
                        {sourcePathKo && (
                          <p className="text-[10px] text-neutral-400 dark:text-neutral-500 font-medium truncate mt-0.5">
                            {sourcePathKo}
                          </p>
                        )}
                        <p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5">
                          페이지: {field.pageIndex + 1} | X: {field.x} | Y: {field.y}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 pl-2">
                        {!field.enabled && (
                          <span className="text-[9px] bg-red-50 dark:bg-red-950/30 text-red-500 border border-red-200 dark:border-red-900 px-1 py-0.5 rounded font-bold">
                            비활성
                          </span>
                        )}
                        {isOnCurrentPage && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="현재 페이지에 있음" />
                        )}
                      </div>
                    </button>
                  );
                })}
                {filteredFields.length === 0 && (
                  <div className="p-8 text-center text-neutral-400 text-xs">
                    검색된 필드가 없습니다.
                  </div>
                )}
              </div>
            </>
          )}
        </aside>

        {/* Center Panel: PDF Stage */}
        <main className="flex-1 flex flex-col bg-neutral-100 dark:bg-neutral-950 overflow-hidden relative">
          {activePlacingBinding && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-blue-600 dark:bg-blue-750 text-white px-5 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 z-50 text-xs font-bold border border-blue-400/40 backdrop-blur-md animate-in fade-in slide-in-from-top-2">
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                <span>
                  PDF의 빈칸을 마우스로 드래그하여 입력 영역을 지정하세요:{" "}
                  <span className="bg-blue-900/80 px-2 py-0.5 rounded-md ml-1 text-amber-300">
                    {activePlacingBinding.labelKo}
                  </span>
                </span>
              </span>
              <button
                onClick={() => {
                  setActivePlacingBinding(null);
                  setDragBox(null);
                }}
                className="bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ml-2"
              >
                취소 (Esc)
              </button>
            </div>
          )}

          {isPlacing && !activePlacingBinding && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-indigo-600 dark:bg-indigo-700 text-white px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-3 z-50 text-xs font-semibold border border-indigo-500/30">
              <span className="flex items-center gap-1.5 animate-pulse">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                PDF에서 데이터가 출력될 시작 위치를 클릭하세요. (선택 데이터: <span className="underline font-bold">{getPdfFormDataBinding(entry.templateKey, selectedBindingKey || "")?.labelKo}</span>)
              </span>
              <button
                onClick={() => {
                  setIsPlacing(false);
                  setIsAddingField(true);
                }}
                className="bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors"
              >
                취소 (Esc)
              </button>
            </div>
          )}

          {/* Top Sticky Toolbar for page, zoom and reset actions */}
          <div className="flex flex-wrap items-center justify-between px-6 py-3 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 shrink-0 shadow-sm gap-4">
            {/* Page Navigation */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                disabled={pageIndex === 0}
                className="p-1.5 bg-neutral-50 dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg text-neutral-500 disabled:opacity-30 disabled:pointer-events-none transition-colors border border-neutral-200/45 dark:border-neutral-700/50"
              >
                <ChevronLeft size={16} />
              </button>
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <span className="text-blue-600 dark:text-blue-400">{pageIndex + 1}</span>
                <span className="text-neutral-300">/</span>
                <span className="text-neutral-500">{totalPages}</span>
              </div>
              <button
                onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
                disabled={pageIndex === totalPages - 1}
                className="p-1.5 bg-neutral-50 dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg text-neutral-500 disabled:opacity-30 disabled:pointer-events-none transition-colors border border-neutral-200/45 dark:border-neutral-700/50"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Zoom controls */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                disabled={zoom <= 0.5}
                className="p-1.5 bg-neutral-50 dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg text-neutral-500 disabled:opacity-30 disabled:pointer-events-none transition-colors border border-neutral-200/45 dark:border-neutral-700/50"
                title="축소"
              >
                <ZoomOut size={16} />
              </button>
              <span className="text-xs font-bold w-12 text-center text-neutral-600 dark:text-neutral-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}
                disabled={zoom >= 2.5}
                className="p-1.5 bg-neutral-50 dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg text-neutral-500 disabled:opacity-30 disabled:pointer-events-none transition-colors border border-neutral-200/45 dark:border-neutral-700/50"
                title="확대"
              >
                <ZoomIn size={16} />
              </button>
            </div>

            {/* Active Source Badge & Fallback Controls */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-neutral-400 dark:text-neutral-500">바탕 파일:</span>
              {pdfSource === "write_pdf" ? (
                <span
                  className="text-[11px] px-2 py-1 bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold rounded-lg border border-emerald-200/50 dark:border-emerald-800/30 flex items-center gap-1 max-w-[260px]"
                  title={pdfSourceFileName || "작성용 PDF"}
                >
                  <Check size={12} className="text-emerald-600 shrink-0" />
                  <span className="shrink-0">작성용 PDF</span>
                  {pdfSourceFileName && (
                    <span className="font-normal opacity-80 truncate">· {pdfSourceFileName}</span>
                  )}
                </span>
              ) : pdfSource === "pdf" ? (
                <span
                  className="text-[11px] px-2 py-1 bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-bold rounded-lg border border-blue-200/50 dark:border-blue-800/30 flex items-center gap-1 max-w-[260px]"
                  title={pdfSourceFileName || "PDF 파일"}
                >
                  <Check size={12} className="text-blue-600 shrink-0" />
                  <span className="shrink-0">PDF 파일</span>
                  {pdfSourceFileName && (
                    <span className="font-normal opacity-80 truncate">· {pdfSourceFileName}</span>
                  )}
                </span>
              ) : (
                <span
                  className="text-[11px] px-2 py-1 bg-neutral-100 dark:bg-neutral-800/60 text-neutral-700 dark:text-neutral-300 font-bold rounded-lg border border-neutral-300 dark:border-neutral-700 flex items-center gap-1 max-w-[260px]"
                  title={pdfSourceFileName || "기본 PDF"}
                >
                  <span className="shrink-0">기본 PDF</span>
                  {pdfSourceFileName && (
                    <span className="font-normal opacity-80 truncate">· {pdfSourceFileName}</span>
                  )}
                </span>
              )}

              {/* Toggle Buttons if write_pdf is available */}
              {entry.files?.some((f: any) => f.fileCategory === "write_pdf") && (
                <div className="flex items-center gap-1.5 ml-2">
                  {pdfSource === "write_pdf" ? (
                    <button
                      onClick={() => setUseManualFallback(true)}
                      className="px-2 py-1 text-[11px] bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300 font-bold rounded-lg border border-neutral-300 dark:border-neutral-700 transition-colors"
                      title="기본 PDF 보기로 전환"
                    >
                      기본 PDF로 전환
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setUseManualFallback(false);
                        setRetryCount((r) => r + 1);
                      }}
                      className="px-2 py-1 text-[11px] bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 font-bold rounded-lg border border-emerald-200/50 dark:border-emerald-800/30 transition-colors"
                      title="작성용 PDF 보기로 전환"
                    >
                      작성용 PDF 사용
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* General Reset Option */}
            <button
              onClick={handleResetAllFields}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 dark:bg-red-950/20 hover:bg-red-100 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400 text-xs font-bold rounded-lg border border-red-200/30 dark:border-red-900/40 transition-colors"
            >
              <RotateCw size={14} />
              기본 좌표로 초기화
            </button>
          </div>

          {/* Uploaded Writable PDF Failure Warning Banner */}
          {uploadedPdfError && (
            <div className="mx-6 mt-3 p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs shrink-0">
              <div className="flex items-start gap-2.5">
                <AlertCircle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-bold text-amber-900 dark:text-amber-200">
                    업로드된 작성용 PDF 파일을 불러오는 데 실패했습니다.
                  </p>
                  <p className="text-amber-700/90 dark:text-amber-400/90 font-medium">
                    <strong>파일명:</strong> {uploadedPdfError.filename} | <strong>오류 원인:</strong> {uploadedPdfError.reason}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 self-end md:self-auto shrink-0">
                <button
                  onClick={() => {
                    setRetryCount((r) => r + 1);
                    setUseManualFallback(false);
                  }}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg transition-colors flex items-center gap-1"
                >
                  <RefreshCw size={12} />
                  다시 시도
                </button>
                <button
                  onClick={() => {
                    setUseManualFallback(true);
                  }}
                  className="px-2.5 py-1 bg-neutral-200 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 font-bold rounded-lg transition-colors"
                >
                  기본 PDF 사용
                </button>
              </div>
            </div>
          )}

          {/* PDF Viewer Box: centers when small, scrolls cleanly from top-left when larger */}
          <div className="flex-1 overflow-auto p-8 flex" ref={containerRef}>
            {loading ? (
              <div className="m-auto flex flex-col items-center justify-center p-20 space-y-4">
                <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs text-neutral-500 dark:text-neutral-400">PDF 문서를 렌더링하는 중입니다...</p>
              </div>
            ) : errorMsg ? (
              <div className="m-auto flex flex-col items-center justify-center p-8 text-red-500 max-w-md text-center bg-red-50 dark:bg-red-950/20 rounded-xl border border-red-200/50 dark:border-red-900/30">
                <AlertCircle size={32} className="mb-3 text-red-600 dark:text-red-400 animate-pulse" />
                <h4 className="text-sm font-bold text-red-800 dark:text-red-200 mb-2">PDF 로드 실패</h4>
                <div className="text-xs text-red-600/90 dark:text-red-400/90 space-y-1.5 text-left bg-white dark:bg-neutral-900 p-4 rounded-lg border border-red-100 dark:border-neutral-800 w-full max-w-sm">
                  <p><strong>템플릿명:</strong> {entry.displayName}</p>
                  <p className="break-all"><strong>시도한 URL:</strong> {entry.pdfPath}</p>
                  <p className="break-all text-neutral-500 dark:text-neutral-400 mt-2"><strong>오류 메시지:</strong> {errorMsg}</p>
                </div>
              </div>
            ) : (
              /* The Canvas Frame */
              <div
                className="relative m-auto shrink-0 bg-white shadow-xl select-none"
                style={{ width: renderedWidth, height: renderedHeight }}
                onClick={handleCanvasContainerClick}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
              >
                <canvas ref={canvasRef} className="block shadow-sm" />

                {/* PDF Interactive Click Area and Marker Overlay Layer */}
                <div className={cn("absolute inset-0 pdf-canvas-overlay", (isPlacing || activePlacingBinding) ? "cursor-crosshair z-40" : "cursor-default")}>
                  {/* Realtime Drag-to-create preview box */}
                  {dragBox?.isDragging && (
                    <div
                      style={{
                        position: "absolute",
                        left: Math.min(dragBox.startX, dragBox.currentX),
                        top: Math.min(dragBox.startY, dragBox.currentY),
                        width: Math.max(2, Math.abs(dragBox.currentX - dragBox.startX)),
                        height: Math.max(2, Math.abs(dragBox.currentY - dragBox.startY)),
                        pointerEvents: "none",
                        zIndex: 60,
                      }}
                      className="border-2 border-dashed border-blue-600 bg-blue-500/20 rounded shadow-md flex items-center justify-center pointer-events-none"
                    >
                      <span className="text-[10px] font-bold text-blue-800 bg-white/95 px-2 py-0.5 rounded shadow-sm border border-blue-200">
                        {activePlacingBinding?.labelKo || "영역 지정"}
                      </span>
                    </div>
                  )}
                  {displayMode === "selected" && !selectedFieldId && !isPlacing && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/5 dark:bg-black/25 backdrop-blur-[1px] pointer-events-none p-6 text-center z-30">
                      <div className="bg-white/95 dark:bg-neutral-900/95 border border-neutral-200 dark:border-neutral-800 rounded-2xl px-5 py-4 shadow-xl max-w-xs flex flex-col items-center gap-2">
                        <Sliders size={24} className="text-blue-500 animate-bounce" />
                        <p className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                          선택 필드 미리보기 모드
                        </p>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-medium">
                          왼쪽 좌표 필드에서 확인할 항목을 선택하세요.
                        </p>
                      </div>
                    </div>
                  )}

                  {currentPageFields.map((field) => {
                    const isSelected = field.id === selectedFieldId;
                    if (displayMode === "selected" && !isSelected) {
                      return null;
                    }

                    const { x: screenX, y: screenY } = pdfToScreen(
                      field.x,
                      field.y,
                      renderedWidth,
                      renderedHeight,
                      pdfWidth,
                      pdfHeight
                    );

                    // Width and height helpers for erase type
                    const eraseWidth = field.eraseRect?.width || 50;
                    const eraseHeight = field.eraseRect?.height || 20;
                    const screenEraseWidth = (eraseWidth / pdfWidth) * renderedWidth;
                    const screenEraseHeight = (eraseHeight / pdfHeight) * renderedHeight;

                    const isStampField =
                      field.bindingKey === "assigneeStamp" ||
                      field.fieldKey === "assigneeStamp";
                    const isImageField =
                      field.type === "IMAGE" ||
                      field.type === "image" ||
                      field.bindingKey === "customerSignature" ||
                      field.fieldKey === "customerSignature" ||
                      isStampField;
                    const isCompatibleForWrap = (field.type === undefined || field.type === "text" || field.type === "text-array") && !isImageField;
                    const isWrapActive = field.maxWidth !== undefined && field.maxHeight !== undefined && field.maxHeight > 0 && isCompatibleForWrap;
                    const isLowConfidenceAi = field.aiConfidence === "low";

                    const textVal = getFieldPreviewText(field);
                    const autoLayout = isWrapActive
                      ? calculateAutoTextLayout(textVal, field, fontMeasurer)
                      : null;

                    let outputAreaRect = null;
                    if (isWrapActive && autoLayout && isSelected) {
                      const { x: sLeft, y: sTop } = pdfToScreen(
                        autoLayout.box.boxLeft,
                        autoLayout.box.boxTop,
                        renderedWidth,
                        renderedHeight,
                        pdfWidth,
                        pdfHeight
                      );

                      const sWidth = (autoLayout.box.boxWidth / pdfWidth) * renderedWidth;
                      const sHeight = (autoLayout.box.boxHeight / pdfHeight) * renderedHeight;

                      outputAreaRect = (
                        <div
                          style={{
                            position: "absolute",
                            left: sLeft,
                            top: sTop,
                            width: sWidth,
                            height: sHeight,
                            pointerEvents: "auto",
                            zIndex: 35,
                          }}
                          onPointerDown={(e) => {
                            // Dragging anywhere on the box moves the field
                            handlePointerDown(e, field.id);
                          }}
                          title="드래그하여 위치 이동, 모서리 핸들로 크기 조절"
                          className={cn(
                            "border-2 border-dashed transition-colors cursor-move",
                            autoLayout.isOverflow
                              ? "border-red-500 bg-red-500/[0.04]"
                              : isLowConfidenceAi
                              ? "border-amber-500 bg-amber-500/[0.10] dark:border-amber-400 dark:bg-amber-400/[0.10]"
                              : "border-blue-500/70 bg-transparent dark:border-blue-400/70"
                          )}
                        >
                          {/* Floating Field Toolbar rendered comfortably above the top of the box */}
                          <PdfFloatingFieldToolbar
                            field={field}
                            templateKey={entry.templateKey}
                            onUpdateField={(updated) => handleUpdateFieldPartial(field.id, updated)}
                            onDeleteField={() => handleDeleteFieldDirect(field.id)}
                            onDuplicateField={handleDuplicateSelectedField}
                            zoom={zoom}
                            style={{
                              position: "absolute",
                              left: "50%",
                              top: "-38px",
                              transform: "translateX(-50%)",
                            }}
                          />

                          {/* Transparent box only: actual text is rendered into the PDF backdrop via renderPdfMappings */}

                          {/* Overflow Warning Badge */}
                          {autoLayout.isOverflow && (
                            <div
                              className="absolute -top-5 right-0 bg-red-600 text-white text-[9px] px-1.5 py-0.5 rounded font-bold shadow pointer-events-none"
                              title={autoLayout.overflowWarning}
                            >
                              최소 글자 크기 초과
                            </div>
                          )}

                          {/* Low-Confidence AI Badge */}
                          {isLowConfidenceAi && !autoLayout.isOverflow && (
                            <div
                              className="absolute -top-5 right-0 bg-amber-500 text-white text-[9px] px-1.5 py-0.5 rounded font-bold shadow pointer-events-none whitespace-nowrap"
                              title={field.aiReason || "AI 확신도가 낮아 확인이 필요합니다."}
                            >
                              AI 확인 필요
                            </div>
                          )}

                          {/* Drag Handles */}
                          <div
                            onPointerDown={(e) => handleResizePointerDown(e, field.id, "right")}
                            className={cn(
                              "absolute right-[-4px] top-1/2 translate-y-[-50%] w-[8px] h-[16px] rounded-sm cursor-col-resize z-50 shadow-sm",
                              isLowConfidenceAi ? "bg-amber-500 dark:bg-amber-400" : "bg-blue-600 dark:bg-blue-400"
                            )}
                            title="너비 조절"
                          />
                          <div
                            onPointerDown={(e) => handleResizePointerDown(e, field.id, "bottom")}
                            className={cn(
                              "absolute bottom-[-4px] left-1/2 translate-x-[-50%] w-[16px] h-[8px] rounded-sm cursor-row-resize z-50 shadow-sm",
                              isLowConfidenceAi ? "bg-amber-500 dark:bg-amber-400" : "bg-blue-600 dark:bg-blue-400"
                            )}
                            title="높이 조절"
                          />
                          <div
                            onPointerDown={(e) => handleResizePointerDown(e, field.id, "corner")}
                            className={cn(
                              "absolute bottom-[-5px] right-[-5px] w-[10px] h-[10px] rounded-full cursor-nwse-resize z-50 border-2 border-white shadow-sm",
                              isLowConfidenceAi ? "bg-amber-500 dark:bg-amber-400" : "bg-blue-600 dark:bg-blue-400"
                            )}
                            title="너비 및 높이 조절"
                          />
                        </div>
                      );
                    }

                    let imageAreaRect = null;
                    if (isImageField) {
                      const imgBoxWidth = field.width || field.imageRect?.width || field.maxWidth || (isStampField ? 42 : 120);
                      const imgBoxHeight = field.height || field.imageRect?.height || field.maxHeight || (isStampField ? 42 : 50);
                      const { x: sLeft, y: sTop } = pdfToScreen(
                        field.x,
                        field.y + imgBoxHeight,
                        renderedWidth,
                        renderedHeight,
                        pdfWidth,
                        pdfHeight
                      );
                      const sWidth = (imgBoxWidth / pdfWidth) * renderedWidth;
                      const sHeight = (imgBoxHeight / pdfHeight) * renderedHeight;
                      const imgLabel = isStampField ? "담당 직원 도장" : "고객 전자서명";

                      imageAreaRect = (
                        <div
                          style={{
                            position: "absolute",
                            left: sLeft,
                            top: sTop,
                            width: sWidth,
                            height: sHeight,
                            pointerEvents: "auto",
                            zIndex: isSelected ? 36 : 22,
                          }}
                          onPointerDown={(e) => {
                            if (!isSelected) {
                              setSelectedFieldId(field.id);
                            }
                            handlePointerDown(e, field.id);
                          }}
                          title={`${imgLabel} 영역\n위치: X=${field.x}, Y=${field.y}\n크기: 가로 ${Math.round(imgBoxWidth)}pt, 세로 ${Math.round(imgBoxHeight)}pt`}
                          className={cn(
                            "border-2 border-dashed transition-all cursor-move flex flex-col items-center justify-center select-none rounded-sm relative",
                            isLowConfidenceAi
                              ? isSelected
                                ? "border-amber-600 bg-amber-500/20 shadow-lg ring-2 ring-amber-500/30"
                                : "border-amber-500 bg-amber-500/12 hover:border-amber-600 hover:bg-amber-500/20"
                              : isStampField
                              ? isSelected
                                ? "border-emerald-600 bg-emerald-500/15 shadow-lg ring-2 ring-emerald-500/20"
                                : "border-emerald-400/80 bg-emerald-50/10 hover:border-emerald-500 hover:bg-emerald-50/20"
                              : isSelected
                                ? "border-blue-600 bg-blue-500/15 shadow-lg ring-2 ring-blue-500/20"
                                : "border-blue-400/80 bg-blue-50/10 hover:border-blue-500 hover:bg-blue-50/20"
                          )}
                        >
                          {isLowConfidenceAi && (
                            <div
                              className="absolute -top-4 left-0 bg-amber-500 text-white text-[8px] px-1 py-0.2 rounded font-bold shadow pointer-events-none whitespace-nowrap"
                              title={field.aiReason || "AI 확신도가 낮아 확인이 필요합니다."}
                            >
                              AI 확인 필요
                            </div>
                          )}
                          {isSelected && (
                            <PdfFloatingFieldToolbar
                              field={field}
                              templateKey={entry.templateKey}
                              onUpdateField={(updated) => handleUpdateFieldPartial(field.id, updated)}
                              onDeleteField={() => handleDeleteFieldDirect(field.id)}
                              onDuplicateField={handleDuplicateSelectedField}
                              zoom={zoom}
                              style={{
                                position: "absolute",
                                left: "50%",
                                top: "-38px",
                                transform: "translateX(-50%)",
                              }}
                            />
                          )}

                          <div
                            className={cn(
                              "flex items-center gap-1 pointer-events-none font-bold text-center p-0.5 overflow-hidden",
                              isLowConfidenceAi
                                ? "text-amber-800 dark:text-amber-300"
                                : isStampField
                                ? "text-emerald-700 dark:text-emerald-300"
                                : "text-blue-700 dark:text-blue-300"
                            )}
                          >
                            {isStampField ? (
                              <Stamp size={13} className={cn("shrink-0", isLowConfidenceAi ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400")} />
                            ) : (
                              <PenTool size={14} className={cn("shrink-0", isLowConfidenceAi ? "text-amber-600 dark:text-amber-400" : "text-blue-600 dark:text-blue-400")} />
                            )}
                            <div className="flex flex-col text-left leading-tight">
                              <span className="text-[10px] leading-tight font-bold whitespace-nowrap">{imgLabel}</span>
                              <span className="text-[9px] font-mono opacity-80 whitespace-nowrap">
                                {Math.round(imgBoxWidth)} × {Math.round(imgBoxHeight)} pt
                              </span>
                            </div>
                          </div>

                          {isSelected && (
                            <>
                              <div
                                onPointerDown={(e) => handleResizePointerDown(e, field.id, "right")}
                                className="absolute right-[-4px] top-1/2 translate-y-[-50%] w-[8px] h-[16px] bg-blue-600 dark:bg-blue-400 rounded-sm cursor-col-resize z-50 shadow-sm"
                                title="너비 조절"
                              />
                              <div
                                onPointerDown={(e) => handleResizePointerDown(e, field.id, "bottom")}
                                className="absolute bottom-[-4px] left-1/2 translate-x-[-50%] w-[16px] h-[8px] bg-blue-600 dark:bg-blue-400 rounded-sm cursor-row-resize z-50 shadow-sm"
                                title="높이 조절"
                              />
                              <div
                                onPointerDown={(e) => handleResizePointerDown(e, field.id, "corner")}
                                className="absolute bottom-[-5px] right-[-5px] w-[10px] h-[10px] bg-blue-600 dark:bg-blue-400 rounded-full cursor-nwse-resize z-50 border-2 border-white shadow-sm"
                                title="너비 및 높이 조절"
                              />
                            </>
                          )}
                        </div>
                      );
                    }

                    return (
                      <React.Fragment key={field.id}>
                        {/* 0. Output-Area Rectangle */}
                        {outputAreaRect}

                        {/* 0.5. IMAGE / Customer Signature Rectangle */}
                        {imageAreaRect}

                        {/* 1. Erase Rectangle visual preview */}
                        {field.type === "erase" && (
                          <div
                            style={{
                              position: "absolute",
                              left: screenX,
                              // bottom-left origin mapping means on screen it starts at screenY - screenEraseHeight
                              top: screenY - screenEraseHeight,
                              width: screenEraseWidth,
                              height: screenEraseHeight,
                              pointerEvents: "none",
                            }}
                            className={cn(
                              "border border-dashed transition-all",
                              isSelected
                                ? "bg-amber-500/20 border-amber-600 z-25"
                                : "bg-red-500/10 border-red-400/80"
                            )}
                          />
                        )}

                        {/* 2. Text-Array visual guide */}
                        {field.type === "text-array" && isSelected && !isWrapActive && (
                          <div
                            style={{
                              position: "absolute",
                              left: screenX,
                              top: screenY,
                              width: "150px",
                              height: `${((field.lineHeight || 14) * 3 / pdfHeight) * renderedHeight}px`,
                              pointerEvents: "none",
                            }}
                            className="border border-dashed border-blue-400/40 bg-blue-50/5 text-[8px] text-blue-500/60 p-1 font-mono"
                          >
                            [Text Array Line 1]
                            <br />
                            [Text Array Line 2]
                          </div>
                        )}

                        {/* 3. Table Column/Row guides */}
                        {field.type === "table" && isSelected && field.tableColumns && (
                          <div
                            style={{
                              position: "absolute",
                              left: 0,
                              top: screenY,
                              width: renderedWidth,
                              pointerEvents: "none",
                            }}
                            className="border-t border-dashed border-purple-400/40"
                          >
                            {field.tableColumns.map((col, idx) => {
                              const screenColX = (col.x / pdfWidth) * renderedWidth;
                              return (
                                <div
                                  key={idx}
                                  style={{
                                    position: "absolute",
                                    left: screenColX,
                                    top: -4,
                                    height: `${((field.rowSpacing || 24) * 3 / pdfHeight) * renderedHeight}px`,
                                  }}
                                  className="border-l border-dashed border-purple-500/50 pl-1 text-[8px] font-mono text-purple-600/70"
                                >
                                  {col.key}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* 4. Draggable Anchor Point (for text, check, and table fields) */}
                        {!isImageField && (
                          <div
                            style={{
                              position: "absolute",
                              left: screenX,
                              top: screenY,
                              transform: "translate(-50%, -50%)",
                              touchAction: "none",
                              zIndex: isSelected ? 30 : 20,
                              pointerEvents: isPlacing ? "none" : "auto",
                            }}
                            onPointerDown={(e) => handlePointerDown(e, field.id)}
                            className={cn(
                              "group/anchor cursor-move transition-opacity duration-150",
                              isSelected || isLowConfidenceAi
                                ? "opacity-100"
                                : showLivePreview
                                ? "opacity-0 hover:opacity-100 focus-within:opacity-100"
                                : "opacity-40 hover:opacity-100"
                            )}
                            title={[
                              `한글명: ${
                                field.isCustom
                                  ? (field.labelKo || getPdfFormDataBinding(entry.templateKey, field.bindingKey || "")?.labelKo || field.bindingKey || "사용자 추가")
                                  : getPdfFieldMetadata(entry.templateKey, field.fieldKey).labelKo
                              }`,
                              `필드 키: ${field.fieldKey}`,
                              `좌표: X=${field.x}, Y=${field.y}`,
                              `정렬: ${field.align || "left"}`,
                              `폰트 크기: ${field.fontSize || 11}pt`,
                              ...(isLowConfidenceAi ? [`AI 확신도: 낮음 (확인 필요)${field.aiReason ? ` - ${field.aiReason}` : ""}`] : []),
                            ].join("\n")}
                          >
                            {/* Circle Handle */}
                            <div
                              className={cn(
                                "rounded-full border-2 bg-white flex items-center justify-center transition-all duration-150 shadow-md",
                                isLowConfidenceAi
                                  ? isWrapActive
                                    ? (isSelected ? "w-2.5 h-2.5 border-amber-500 bg-amber-500 ring-2 ring-amber-200" : "w-2.5 h-2.5 border-amber-500 bg-amber-400")
                                    : (isSelected
                                        ? "w-4 h-4 border-amber-600 scale-125 ring-4 ring-amber-100 dark:ring-amber-900/40"
                                        : "w-3.5 h-3.5 border-amber-500 bg-amber-50 hover:border-amber-600")
                                  : isWrapActive
                                  ? (isSelected ? "w-2.5 h-2.5 border-blue-500 bg-blue-500 ring-2 ring-blue-200" : "w-2 h-2 border-neutral-400 bg-neutral-400")
                                  : (isSelected
                                      ? "w-4 h-4 border-blue-600 scale-125 ring-4 ring-blue-100 dark:ring-blue-900/30"
                                      : "w-3.5 h-3.5 border-neutral-400 hover:border-blue-500"),
                                !field.enabled && "border-red-400 bg-red-50 dark:bg-red-950/20 border-dashed"
                              )}
                            >
                              {!isWrapActive && (
                                <div
                                  className={cn(
                                    "w-1 h-1 rounded-full",
                                    isLowConfidenceAi ? "bg-amber-600" : isSelected ? "bg-blue-600" : "bg-neutral-500",
                                    !field.enabled && "bg-red-500"
                                  )}
                                />
                              )}
                            </div>

                            {/* Floating Side Label (Only shown on hover for unselected fields) */}
                            {!isSelected && (
                              <div
                                style={{
                                  position: "absolute",
                                  left: "14px",
                                  top: "-10px",
                                  whiteSpace: "nowrap",
                                }}
                                className={cn(
                                  "px-1.5 py-0.5 rounded text-[10px] font-bold select-none shadow-md border pointer-events-none transition-all flex items-center gap-1",
                                  "bg-white/95 dark:bg-neutral-850/95 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 opacity-0 group-hover/anchor:opacity-100"
                                )}
                              >
                                <span>
                                  {(() => {
                                    if (field.isCustom) {
                                      if (field.labelKo) return field.labelKo;
                                      const binding = getPdfFormDataBinding(entry.templateKey, field.bindingKey || "");
                                      return binding ? (binding.labelKo) : (field.bindingKey || "사용자 추가");
                                    }
                                    const meta = getPdfFieldMetadata(entry.templateKey, field.fieldKey);
                                    return meta.shortLabelKo || meta.labelKo;
                                  })()}
                                </span>
                                {field.type && (
                                  <span className="text-[8px] opacity-60 font-mono">[{field.type}]</span>
                                )}
                              </div>
                            )}

                            {/* Floating Field Toolbar for selected standard (non-wrapped) field */}
                            {isSelected && !isWrapActive && (
                              <PdfFloatingFieldToolbar
                                field={field}
                                templateKey={entry.templateKey}
                                onUpdateField={(updated) => handleUpdateFieldPartial(field.id, updated)}
                                onDeleteField={() => handleDeleteFieldDirect(field.id)}
                                onDuplicateField={handleDuplicateSelectedField}
                                zoom={zoom}
                                style={{
                                  position: "absolute",
                                  left: "50%",
                                  top: "-42px",
                                  transform: "translateX(-50%)",
                                }}
                              />
                            )}
                          </div>
                        )}

                        {/* 4.5. Text-Start Indicator for Output Area */}
                        {isWrapActive && isSelected && (
                          <div
                            style={{
                              position: "absolute",
                              left: screenX,
                              top: screenY,
                              transform: "translate(-50%, -50%)",
                              pointerEvents: "none",
                              zIndex: 42,
                            }}
                            className="w-[3px] h-3.5 bg-blue-600 dark:bg-blue-400 rounded-sm shadow-md animate-pulse"
                            title="글자 시작점 (Text Start)"
                          />
                        )}

                        {/* 5. Transparent Hit-Box for Unselected Wrapped / Auto-Layout Fields (no duplicate HTML text) */}
                        {!isSelected && isWrapActive && autoLayout && (
                          (() => {
                            const { x: sLeft, y: sTop } = pdfToScreen(
                              autoLayout.box.boxLeft,
                              autoLayout.box.boxTop,
                              renderedWidth,
                              renderedHeight,
                              pdfWidth,
                              pdfHeight
                            );
                            const sWidth = (autoLayout.box.boxWidth / pdfWidth) * renderedWidth;
                            const sHeight = (autoLayout.box.boxHeight / pdfHeight) * renderedHeight;

                            return (
                              <div
                                style={{
                                  position: "absolute",
                                  left: sLeft,
                                  top: sTop,
                                  width: sWidth,
                                  height: sHeight,
                                  pointerEvents: isPlacing || activePlacingBinding ? "none" : "auto",
                                  zIndex: isLowConfidenceAi ? 21 : 18,
                                }}
                                onPointerDown={(e) => {
                                  setSelectedFieldId(field.id);
                                  handlePointerDown(e, field.id);
                                }}
                                title={
                                  isLowConfidenceAi
                                    ? `AI 확인 필요${field.aiReason ? ` (${field.aiReason})` : ""} — 클릭해 위치나 항목을 확인하세요.`
                                    : `${field.labelKo || getPdfFieldMetadata(entry.templateKey, field.fieldKey).labelKo} — 클릭하거나 드래그하여 이동`
                                }
                                className={cn(
                                  "select-none rounded-[2px] cursor-move transition-colors",
                                  isLowConfidenceAi
                                    ? "border-2 border-dashed border-amber-500 bg-amber-500/10 hover:bg-amber-500/20"
                                    : "border border-dashed border-transparent hover:border-blue-400/80 hover:bg-blue-500/[0.04]"
                                )}
                              >
                                {isLowConfidenceAi && (
                                  <span className="absolute -top-3.5 left-0 bg-amber-500 text-white text-[8px] px-1 py-0.2 rounded font-sans font-bold shadow pointer-events-none whitespace-nowrap">
                                    확인 필요
                                  </span>
                                )}
                              </div>
                            );
                          })()
                        )}
                      </React.Fragment>
                    );
                  })}

                  {/* Temporary Drag/Resize Text Preview Layer (ONLY while actively dragging/resizing a field, exact Korean TTF & PDF baseline) */}
                  {draggingFieldId && renderedWidth > 0 && renderedHeight > 0 && pdfWidth > 0 && pdfHeight > 0 && (() => {
                    const dragField = currentPageFields.find((f) => f.id === draggingFieldId);
                    if (!dragField) return null;
                    const isStamp =
                      dragField.bindingKey === "assigneeStamp" ||
                      dragField.fieldKey === "assigneeStamp";
                    const isImg =
                      dragField.type === "IMAGE" ||
                      dragField.type === "image" ||
                      dragField.bindingKey === "customerSignature" ||
                      dragField.fieldKey === "customerSignature" ||
                      isStamp;
                    if (isImg || dragField.type === "erase") return null;

                    const pxPerPt = renderedWidth / pdfWidth;
                    const isLowConf = dragField.aiConfidence === "low";
                    const fillColor = isLowConf ? "#b45309" : "#2563eb";

                    if (dragField.type === "check") {
                      const checkStyle = dragField.checkStyle || "check";
                      const checkSize = dragField.fontSize || 10;
                      if (checkStyle === "circle") {
                        const center = pdfToScreen(
                          dragField.x + checkSize / 2,
                          dragField.y + checkSize / 2,
                          renderedWidth,
                          renderedHeight,
                          pdfWidth,
                          pdfHeight
                        );
                        return (
                          <svg
                            width={renderedWidth}
                            height={renderedHeight}
                            className="absolute inset-0 pointer-events-none z-45 overflow-visible"
                          >
                            <circle
                              cx={center.x}
                              cy={center.y}
                              r={(checkSize / 2) * pxPerPt}
                              fill="none"
                              stroke={fillColor}
                              strokeWidth={1.5 * pxPerPt}
                            />
                          </svg>
                        );
                      }
                      if (checkStyle === "cross") {
                        const p1 = pdfToScreen(dragField.x, dragField.y, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
                        const p2 = pdfToScreen(dragField.x + checkSize, dragField.y + checkSize, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
                        const p3 = pdfToScreen(dragField.x, dragField.y + checkSize, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
                        const p4 = pdfToScreen(dragField.x + checkSize, dragField.y, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
                        return (
                          <svg
                            width={renderedWidth}
                            height={renderedHeight}
                            className="absolute inset-0 pointer-events-none z-45 overflow-visible"
                          >
                            <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={fillColor} strokeWidth={1.5 * pxPerPt} />
                            <line x1={p3.x} y1={p3.y} x2={p4.x} y2={p4.y} stroke={fillColor} strokeWidth={1.5 * pxPerPt} />
                          </svg>
                        );
                      }
                      if (checkStyle === "box") {
                        const topLeft = pdfToScreen(dragField.x, dragField.y + checkSize, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
                        return (
                          <svg
                            width={renderedWidth}
                            height={renderedHeight}
                            className="absolute inset-0 pointer-events-none z-45 overflow-visible"
                          >
                            <rect
                              x={topLeft.x}
                              y={topLeft.y}
                              width={checkSize * pxPerPt}
                              height={checkSize * pxPerPt}
                              fill={fillColor}
                            />
                          </svg>
                        );
                      }
                      const scale = checkSize / 10;
                      const a = pdfToScreen(dragField.x, dragField.y + 4 * scale, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
                      const b = pdfToScreen(dragField.x + 3 * scale, dragField.y + 1 * scale, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
                      const c = pdfToScreen(dragField.x + 8 * scale, dragField.y + 8 * scale, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
                      return (
                        <svg
                          width={renderedWidth}
                          height={renderedHeight}
                          className="absolute inset-0 pointer-events-none z-45 overflow-visible"
                        >
                          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={fillColor} strokeWidth={1.5 * pxPerPt} strokeLinecap="round" />
                          <line x1={b.x} y1={b.y} x2={c.x} y2={c.y} stroke={fillColor} strokeWidth={1.5 * pxPerPt} strokeLinecap="round" />
                        </svg>
                      );
                    }

                    const dragText = getFieldPreviewText(dragField);
                    if (!dragText) return null;

                    const isWrapCompatible =
                      dragField.type === undefined ||
                      dragField.type === "text" ||
                      dragField.type === "text-array";
                    const isWrap =
                      dragField.autoWrap === true &&
                      dragField.maxWidth !== undefined &&
                      dragField.maxWidth > 0 &&
                      dragField.maxHeight !== undefined &&
                      dragField.maxHeight > 0 &&
                      isWrapCompatible;

                    if (isWrap) {
                      const layout = calculateAutoTextLayout(dragText, dragField, fontMeasurer);
                      return (
                        <svg
                          width={renderedWidth}
                          height={renderedHeight}
                          className="absolute inset-0 pointer-events-none z-45 overflow-visible"
                        >
                          {layout.linePlacements.map((placement) => {
                            if (!placement.isWithinBox && placement.lineIndex > 0) return null;
                            const pos = pdfToScreen(
                              placement.x,
                              placement.y,
                              renderedWidth,
                              renderedHeight,
                              pdfWidth,
                              pdfHeight
                            );
                            return (
                              <text
                                key={placement.lineIndex}
                                x={pos.x}
                                y={pos.y}
                                fontSize={layout.fontSize * pxPerPt}
                                fontFamily={browserKoreanFontFamily}
                                fill={layout.isOverflow ? "#dc2626" : fillColor}
                                textAnchor="start"
                                dominantBaseline="alphabetic"
                              >
                                {placement.text}
                              </text>
                            );
                          })}
                        </svg>
                      );
                    }

                    const fontSize = dragField.fontSize || 11;
                    const lineHeight = dragField.lineHeight || 14;
                    const lines =
                      dragField.autoWrap === true && dragField.maxWidth && dragField.maxWidth > 0
                        ? wrapText(dragText, dragField.maxWidth, fontSize, fontMeasurer)
                        : dragText.split("\n");
                    const textAnchor =
                      dragField.align === "center"
                        ? "middle"
                        : dragField.align === "right"
                        ? "end"
                        : "start";

                    let startY = dragField.y;
                    if (dragField.type === "text-array" && dragField.verticalAlign === "middle") {
                      const validLines = lines.filter((l) => l !== "").length;
                      startY = dragField.y + ((validLines - 1) * lineHeight) / 2;
                    }

                    return (
                      <svg
                        width={renderedWidth}
                        height={renderedHeight}
                        className="absolute inset-0 pointer-events-none z-45 overflow-visible"
                      >
                        {lines.map((line, idx) => {
                          const pos = pdfToScreen(
                            dragField.x,
                            startY - idx * lineHeight,
                            renderedWidth,
                            renderedHeight,
                            pdfWidth,
                            pdfHeight
                          );
                          return (
                            <text
                              key={idx}
                              x={pos.x}
                              y={pos.y}
                              fontSize={fontSize * pxPerPt}
                              fontFamily={browserKoreanFontFamily}
                              fill={fillColor}
                              textAnchor={textAnchor}
                              dominantBaseline="alphabetic"
                            >
                              {line}
                            </text>
                          );
                        })}
                      </svg>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Right Panel: Coordinate & Property Editor */}
        <aside className={cn("bg-white dark:bg-neutral-900 flex flex-col shrink-0 overflow-y-auto transition-all", (isRightPanelOpen && editorMode === "advanced") ? "w-80 border-l border-neutral-200 dark:border-neutral-800" : "w-0 overflow-hidden border-l-0")}>
          {/* 2. Individual Field Property Panel */}
          <div className="p-4 border-b border-neutral-100 dark:border-neutral-800">
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500 flex items-center gap-1.5">
              <Sliders size={14} />
              속성 패널
            </h3>
          </div>

          {selectedField ? (
            <div className="p-5 space-y-6 flex-1 flex flex-col">
              {/* Field Info Header */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] bg-blue-50 dark:bg-blue-950/40 border border-blue-200/50 dark:border-blue-900/30 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-md font-mono font-bold inline-block">
                    {selectedField.id}
                  </span>
                  {selectedField.aiSuggested && (
                    <span
                      className={cn(
                        "text-[10px] px-2 py-0.5 rounded-md font-bold border inline-block",
                        selectedField.aiConfidence === "low"
                          ? "bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                          : "bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800"
                      )}
                    >
                      {selectedField.aiConfidence === "low"
                        ? "AI 초안 · 확인 필요"
                        : selectedField.aiConfidence === "medium"
                        ? "AI 초안 · 보통"
                        : "AI 초안 · 높음"}
                    </span>
                  )}
                </div>
                <h4 className="text-sm font-bold truncate font-mono">{selectedField.fieldKey}</h4>
                <p className="text-[11px] text-neutral-400">
                  타입: <span className="font-bold font-mono">{selectedField.type || "text"}</span>
                </p>
                {selectedField.aiConfidence === "low" && (
                  <div className="mt-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 space-y-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                    <p className="font-semibold">
                      AI 확신도가 낮아 위치와 연결 항목 확인이 필요합니다.
                    </p>
                    {selectedField.aiReason && (
                      <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                        사유: {selectedField.aiReason}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => handleUpdateFieldPartial(selectedField.id, { aiConfidence: "high" })}
                      className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold transition-colors cursor-pointer"
                    >
                      확인 완료로 표시
                    </button>
                  </div>
                )}
              </div>

              {/* 3. Connected Data (연결 데이터) Section */}
              {(() => {
                let labelKo = "한글명 미등록";
                let sourcePathKo = "";
                let descriptionKo = "";
                let sampleValue = "";
                let hasSample = false;
                let isFallback = false;

                if (selectedField.isCustom) {
                  const binding = getPdfFormDataBinding(entry.templateKey, selectedField.bindingKey || "");
                  if (selectedField.labelKo) {
                    labelKo = selectedField.labelKo;
                    sourcePathKo = binding?.sourcePathKo || "서류 작성 시 직접 입력";
                    descriptionKo = "서류 작성 화면의 빠진 정보 입력에 표시되고 업무에 저장되는 직접 입력 항목입니다.";
                    sampleValue = selectedField.labelKo;
                    hasSample = true;
                  } else if (binding) {
                    labelKo = binding.labelKo;
                    sourcePathKo = binding.sourcePathKo;
                    descriptionKo = binding.descriptionKo || "사용자 정의 필드 데이터 바인딩입니다.";
                    sampleValue = binding.sampleValue || "";
                    hasSample = !!binding.sampleValue;
                  } else {
                    labelKo = selectedField.bindingKey || "사용자 추가 필드";
                    descriptionKo = "이 필드는 관리자가 추가한 사용자 정의 필드입니다.";
                  }
                } else {
                  const meta = getPdfFieldMetadata(entry.templateKey, selectedField.fieldKey);
                  labelKo = meta.labelKo;
                  sourcePathKo = meta.sourcePathKo || "";
                  descriptionKo = meta.descriptionKo || "";
                  sampleValue = meta.sampleValue || "";
                  hasSample = !!meta.sampleValue;
                  isFallback = meta.labelKo === "한글명 미등록";
                }

                return (
                  <div className="space-y-4">
                    {/* 연결 데이터 Card */}
                    <div className="space-y-3 p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/50 dark:border-neutral-700/30 text-xs">
                      <div className="flex items-center justify-between">
                        <h5 className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                          연결 데이터
                        </h5>
                        {selectedField.isCustom ? (
                          <div className="flex gap-1">
                            <span className="text-[9px] bg-blue-50 dark:bg-blue-950/20 text-blue-600 border border-blue-200/40 px-1 py-0.5 rounded font-bold">
                              사용자 추가 좌표
                            </span>
                            {selectedField.isDuplicate && (
                              <span className="text-[9px] bg-indigo-50 dark:bg-indigo-950/20 text-indigo-600 border border-indigo-200/40 px-1 py-0.5 rounded font-bold">
                                복제됨
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[9px] bg-neutral-100 dark:bg-neutral-800 text-neutral-500 border border-neutral-200/40 px-1 py-0.5 rounded font-bold">
                            기본 제공 좌표
                          </span>
                        )}
                      </div>

                      <div className="space-y-2.5">
                        <div>
                          <span className="text-neutral-400 block text-[10px] mb-0.5 font-medium">데이터 한글명</span>
                          <span className={cn("font-bold text-neutral-900 dark:text-neutral-100", isFallback && "text-red-500 dark:text-red-400")}>
                            {labelKo}
                          </span>
                        </div>

                        {selectedField.isCustom && (
                          <div>
                            <span className="text-neutral-400 block text-[10px] mb-0.5 font-medium">바인딩 키 (bindingKey)</span>
                            <span className="font-mono bg-neutral-100 dark:bg-neutral-850 px-1.5 py-0.5 rounded text-[10px] font-semibold border border-neutral-200/40 dark:border-neutral-700/30">
                              {selectedField.bindingKey || "-"}
                            </span>
                          </div>
                        )}

                        <div>
                          <span className="text-neutral-400 block text-[10px] mb-0.5 font-medium">데이터 출처</span>
                          <span className="font-semibold text-neutral-800 dark:text-neutral-200 bg-neutral-100/50 dark:bg-neutral-800/30 px-1.5 py-0.5 rounded text-[10px] border border-neutral-200/30 dark:border-neutral-700/20 block truncate">
                            {sourcePathKo || "-"}
                          </span>
                        </div>

                        <div>
                          <span className="text-neutral-400 block text-[10px] mb-0.5 font-medium">데이터 설명</span>
                          <span className="text-neutral-600 dark:text-neutral-300 block leading-relaxed text-[11px] bg-white dark:bg-neutral-900/50 p-2 rounded border border-neutral-100 dark:border-neutral-800">
                            {descriptionKo}
                          </span>
                        </div>

                        {hasSample && (
                          <div>
                            <span className="text-neutral-400 block text-[10px] mb-0.5 font-medium">예시 값 (sampleValue)</span>
                            <span className="font-mono text-blue-600 dark:text-blue-400 bg-blue-50/50 dark:bg-blue-950/20 px-2 py-0.5 rounded text-[10px] font-semibold border border-blue-200/20 dark:border-blue-900/20 block truncate">
                              {sampleValue}
                            </span>
                          </div>
                        )}

                        <div>
                          <span className="text-neutral-400 block text-[10px] mb-0.5 font-medium">좌표 필드 키 (fieldKey)</span>
                          <span className="font-mono bg-neutral-100 dark:bg-neutral-850 px-1.5 py-0.5 rounded text-[10px] font-semibold border border-neutral-200/40 dark:border-neutral-700/30">
                            {selectedField.fieldKey}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 연결 데이터 변경 searchable selector */}
                    <div className="space-y-2 p-3.5 bg-white dark:bg-neutral-900/40 rounded-xl border border-neutral-200/50 dark:border-neutral-850 text-xs">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                          연결 데이터 변경
                        </label>
                        {!selectedField.isCustom && (
                          <span className="text-[9px] text-neutral-400 font-medium">
                            변경 불가 (기본 좌표)
                          </span>
                        )}
                      </div>

                      {selectedField.isCustom ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            placeholder="데이터 한글명, 키, 설명 검색..."
                            value={editBindingSearchQuery}
                            onChange={(e) => setEditBindingSearchQuery(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-neutral-900 border border-neutral-250 dark:border-neutral-700 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
                          />
                          <div className="max-h-48 overflow-y-auto border border-neutral-200 dark:border-neutral-800 rounded-lg p-1 space-y-1 bg-white dark:bg-neutral-900">
                            {(() => {
                              const allBindings = getPdfFormDataBindings(entry.templateKey);
                              const query = editBindingSearchQuery.toLowerCase().trim();
                              const filtered = allBindings.filter(b => {
                                if (!query) return true;
                                return (
                                  (b.labelKo || "").toLowerCase().includes(query) ||
                                  (b.key || "").toLowerCase().includes(query) ||
                                  (b.descriptionKo || "").toLowerCase().includes(query) ||
                                  (b.sourcePathKo || "").toLowerCase().includes(query) ||
                                  (b.categoryKo || "").toLowerCase().includes(query)
                                );
                              });

                              if (filtered.length === 0) {
                                return <div className="text-[11px] text-neutral-400 p-2 text-center">검색 결과가 없습니다.</div>;
                              }

                              return filtered.map((binding) => {
                                const isSelected = selectedField.bindingKey === binding.key;
                                return (
                                  <button
                                    key={binding.key}
                                    type="button"
                                    onClick={() => {
                                      // Check if mapping type is compatible with selected binding
                                      const currentType = selectedField.type || "text";
                                      if (!isBindingTypeCompatible(entry.templateKey, binding.key, currentType)) {
                                        // Block change and explain compatible types
                                        const compatibleTypes: string[] = [];
                                        const allTypes: ("text" | "text-array" | "table" | "numbered-list" | "erase" | "check")[] = ["text", "text-array", "table", "numbered-list", "erase", "check"];
                                        allTypes.forEach(t => {
                                          if (isBindingTypeCompatible(entry.templateKey, binding.key, t)) {
                                            compatibleTypes.push(t);
                                          }
                                        });
                                        alert(`이 데이터 바인딩 '${binding.labelKo}'은(는) 현재 필드 타입 '${currentType}'과(와) 호환되지 않습니다.\n\n호환 가능한 필드 타입: [${compatibleTypes.join(", ")}]`);
                                        return;
                                      }

                                      // Update bindingKey only
                                      updateFieldProperty(selectedField.id, "bindingKey", binding.key);
                                      
                                      // Update local preview value to the new binding sample
                                      if (binding.sampleValue !== undefined) {
                                        setEditorPreviewValues(prev => ({
                                          ...prev,
                                          [selectedField.id]: binding.sampleValue || ""
                                        }));
                                      }
                                    }}
                                    className={cn(
                                      "w-full text-left p-2 rounded-lg text-xs transition-colors border flex flex-col gap-0.5",
                                      isSelected
                                        ? "bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-blue-400 font-medium"
                                        : "bg-white dark:bg-neutral-900 border-transparent text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                    )}
                                  >
                                    <div className="flex items-center justify-between w-full">
                                      <span className="font-bold text-[11px] truncate">{binding.labelKo}</span>
                                      <span className="text-[9px] bg-neutral-100 dark:bg-neutral-800 px-1 py-0.5 rounded text-neutral-400 font-mono scale-95">{binding.categoryKo}</span>
                                    </div>
                                    <div className="flex items-center justify-between w-full font-mono text-[9px] text-neutral-400">
                                      <span className="truncate">{binding.key}</span>
                                      <span className="text-[8px] uppercase">{binding.defaultMappingType}</span>
                                    </div>
                                  </button>
                                );
                              });
                            })()}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <input
                            type="text"
                            disabled
                            value={selectedField.fieldKey}
                            className="w-full px-2.5 py-1.5 text-xs bg-neutral-100 dark:bg-neutral-800 text-neutral-400 border border-neutral-200 dark:border-neutral-700 rounded-lg outline-none cursor-not-allowed font-mono"
                          />
                          <p className="text-[10px] text-neutral-400 leading-relaxed font-medium">
                            기본 제공 좌표는 데이터 바인딩 구조가 고정되어 있습니다. 변경하려면 사용자 정의 좌표를 추가해 주세요.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Text Preview Input for compatible text fields */}
              {(selectedField.type === undefined ||
                selectedField.type === "text" ||
                selectedField.type === "text-array" ||
                selectedField.type === "numbered-list" ||
                selectedField.type === "table") && (
                <div className="space-y-2 p-3 bg-blue-50/40 dark:bg-blue-950/10 rounded-xl border border-blue-100/50 dark:border-blue-900/20 text-xs">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-blue-700 dark:text-blue-400">
                      좌표 확인용 입력값
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        let fallbackVal = selectedField.fieldKey;
                        if (selectedField.isCustom) {
                          const binding = getPdfFormDataBinding(entry.templateKey, selectedField.bindingKey || "");
                          fallbackVal = binding?.sampleValue || binding?.labelKo || selectedField.fieldKey;
                        } else {
                          const meta = getPdfFieldMetadata(entry.templateKey, selectedField.fieldKey);
                          fallbackVal = meta.sampleValue || meta.shortLabelKo || meta.labelKo || selectedField.fieldKey;
                        }
                        setEditorPreviewValues(prev => ({
                          ...prev,
                          [selectedField.id]: fallbackVal
                        }));
                      }}
                      className="text-[10px] text-neutral-400 hover:text-blue-600 dark:hover:text-blue-400 font-bold transition-colors"
                      title="기본값으로 복원"
                    >
                      초기화
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={getFieldPreviewText(selectedField)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditorPreviewValues(prev => ({
                        ...prev,
                        [selectedField.id]: val
                      }));
                    }}
                    placeholder="실제 출력과 매칭을 확인하기 위해 테스트하고 싶은 값을 입력하세요."
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-mono resize-none"
                  />
                  <p className="text-[10px] text-neutral-400/90 leading-relaxed font-medium">
                    PDF 미리보기 및 테스트 출력을 확인하기 위한 임시 값입니다. 데이터베이스에 영구 저장되지 않습니다.
                  </p>
                </div>
              )}

              {/* Status Toggle */}
              <div className="flex items-center justify-between p-3 bg-neutral-50 dark:bg-neutral-800/50 rounded-xl border border-neutral-200/30 dark:border-neutral-700/30">
                <div className="space-y-0.5">
                  <span className="text-xs font-bold">필드 활성화</span>
                  <p className="text-[10px] text-neutral-400">문서 생성 시 출력 여부</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedField.enabled}
                    onChange={(e) => updateFieldProperty(selectedField.id, "enabled", e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-neutral-200 peer-focus:outline-none dark:bg-neutral-700 peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600 rounded-full"></div>
                </label>
              </div>

              {/* Coordinate X & Y controls */}
              <div className="space-y-4">
                <h5 className="text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                  좌표 보정 (PDF 포인트 단위)
                </h5>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">X 좌표</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max={pdfWidth}
                      value={selectedField.x}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        updateFieldCoords(selectedField.id, val, selectedField.y);
                      }}
                      className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 text-center font-bold"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">Y 좌표</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max={pdfHeight}
                      value={selectedField.y}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        updateFieldCoords(selectedField.id, selectedField.x, val);
                      }}
                      className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 text-center font-bold"
                    />
                  </div>
                </div>

                {/* Micro-adjust keyboard tip */}
                <div className="flex gap-1.5 p-2.5 bg-neutral-50 dark:bg-neutral-800/50 rounded-lg text-[10px] text-neutral-500">
                  <HelpCircle size={12} className="shrink-0 text-neutral-400 mt-0.5" />
                  <span>
                    좌표 입력창 바깥을 누르고 <strong>방향키</strong>를 누르면 1pt, <strong>Shift + 방향키</strong>를 누르면 5pt씩 미세조정됩니다.
                  </span>
                </div>
              </div>

              {/* Compatible Attributes (e.g. fontSize, pageIndex) */}
              <div className="space-y-4">
                <h5 className="text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                  고급 설정
                </h5>

                {/* Page Index input */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">배치 페이지</label>
                  <select
                    value={selectedField.pageIndex}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      updateFieldProperty(selectedField.id, "pageIndex", val);
                      setPageIndex(val); // switch page view automatically
                    }}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                  >
                    {Array.from({ length: totalPages }).map((_, idx) => (
                      <option key={idx} value={idx}>
                        {idx + 1} 페이지
                      </option>
                    ))}
                  </select>
                </div>

                {/* Font Size & Alignment (only for compatible text types) */}
                {(selectedField.type === undefined ||
                  selectedField.type === "text" ||
                  selectedField.type === "text-array" ||
                  selectedField.type === "numbered-list" ||
                  selectedField.type === "table") && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">폰트 크기 (pt)</label>
                      <input
                        type="number"
                        step="1"
                        min="6"
                        max="48"
                        value={selectedField.fontSize}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10) || 11;
                          updateFieldProperty(selectedField.id, "fontSize", val);
                        }}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">정렬 방식 (Alignment)</label>
                      <div className="grid grid-cols-3 gap-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-lg">
                        <button
                          type="button"
                          onClick={() => updateFieldProperty(selectedField.id, "align", "left")}
                          className={cn(
                            "flex flex-col items-center gap-1 py-1.5 text-[10px] font-bold rounded-md transition-all",
                            (selectedField.align || "left") === "left"
                              ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                              : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                          )}
                          title="왼쪽 정렬"
                          aria-label="왼쪽 정렬"
                        >
                          <AlignLeft size={16} />
                          <span>왼쪽</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => updateFieldProperty(selectedField.id, "align", "center")}
                          className={cn(
                            "flex flex-col items-center gap-1 py-1.5 text-[10px] font-bold rounded-md transition-all",
                            selectedField.align === "center"
                              ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                              : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                          )}
                          title="가운데 정렬"
                          aria-label="가운데 정렬"
                        >
                          <AlignCenter size={16} />
                          <span>가운데</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => updateFieldProperty(selectedField.id, "align", "right")}
                          className={cn(
                            "flex flex-col items-center gap-1 py-1.5 text-[10px] font-bold rounded-md transition-all",
                            selectedField.align === "right"
                              ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                              : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                          )}
                          title="오른쪽 정렬"
                          aria-label="오른쪽 정렬"
                        >
                          <AlignRight size={16} />
                          <span>오른쪽</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">세로 정렬 (Vertical Alignment)</label>
                      <div className="grid grid-cols-3 gap-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-lg text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => updateFieldProperty(selectedField.id, "verticalAlign", "top")}
                          className={cn(
                            "py-1.5 rounded-md transition-all text-center",
                            selectedField.verticalAlign === "top"
                              ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                              : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                          )}
                          title="상단 정렬"
                        >
                          상단
                        </button>
                        <button
                          type="button"
                          onClick={() => updateFieldProperty(selectedField.id, "verticalAlign", "middle")}
                          className={cn(
                            "py-1.5 rounded-md transition-all text-center",
                            selectedField.verticalAlign === "middle" || !selectedField.verticalAlign
                              ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                              : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                          )}
                          title="세로 중앙 정렬 (기본)"
                        >
                          중앙
                        </button>
                        <button
                          type="button"
                          onClick={() => updateFieldProperty(selectedField.id, "verticalAlign", "bottom")}
                          className={cn(
                            "py-1.5 rounded-md transition-all text-center",
                            selectedField.verticalAlign === "bottom"
                              ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                              : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                          )}
                          title="하단 정렬"
                        >
                          하단
                        </button>
                      </div>
                    </div>

                    {/* Auto Wrap and Output Area Dimensions */}
                    {(() => {
                      const isCompatibleForWrap = selectedField.type === undefined || selectedField.type === "text" || selectedField.type === "text-array";
                      if (!isCompatibleForWrap) return null;

                      const textVal = getFieldPreviewText(selectedField);
                      const autoLayout = calculateAutoTextLayout(textVal, selectedField, fontMeasurer);
                      const isOver = autoLayout.isOverflow;

                      return (
                        <div className="space-y-3.5 pt-4 border-t border-dashed border-neutral-200 dark:border-neutral-800">
                          <div className="flex items-center justify-between p-2.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/50 dark:border-neutral-700/30">
                            <div className="space-y-0.5 animate-fade-in">
                              <label className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">자동 줄바꿈 (Auto Wrap)</label>
                              <p className="text-[9px] text-neutral-400">너비를 초과한 글자는 다음 줄로 이동합니다.</p>
                            </div>
                            <input
                              type="checkbox"
                              checked={!!selectedField.autoWrap}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setDraftMapping((prev) => {
                                  if (!prev) return null;
                                  return {
                                    ...prev,
                                    fields: prev.fields.map((f) => {
                                      if (f.id === selectedField.id) {
                                        return {
                                          ...f,
                                          autoWrap: checked,
                                          maxWidth: f.maxWidth === undefined ? 150 : f.maxWidth,
                                          maxHeight: f.maxHeight === undefined ? 40 : f.maxHeight,
                                          lineHeight: f.lineHeight === undefined ? 12 : f.lineHeight,
                                        };
                                      }
                                      return f;
                                    }),
                                  };
                                });
                              }}
                              className="w-4 h-4 text-blue-600 border-neutral-300 rounded focus:ring-blue-500 cursor-pointer"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400">출력영역 너비 (Width)</label>
                              <input
                                type="number"
                                step="0.1"
                                placeholder="미지정"
                                value={selectedField.maxWidth !== undefined ? selectedField.maxWidth : ""}
                                onChange={(e) => {
                                  const valStr = e.target.value.trim();
                                  if (valStr === "") {
                                    updateFieldProperty(selectedField.id, "maxWidth", undefined);
                                  } else {
                                    const val = parseFloat(valStr);
                                    if (val > 0 && Number.isFinite(val)) {
                                      updateFieldProperty(selectedField.id, "maxWidth", val);
                                    }
                                  }
                                }}
                                className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400">출력영역 높이 (Height)</label>
                              <input
                                type="number"
                                step="0.1"
                                placeholder="미지정"
                                value={selectedField.maxHeight !== undefined ? selectedField.maxHeight : ""}
                                onChange={(e) => {
                                  const valStr = e.target.value.trim();
                                  if (valStr === "") {
                                    updateFieldProperty(selectedField.id, "maxHeight", undefined);
                                  } else {
                                    const val = parseFloat(valStr);
                                    if (val > 0 && Number.isFinite(val)) {
                                      updateFieldProperty(selectedField.id, "maxHeight", val);
                                    }
                                  }
                                }}
                                className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400">줄 간격 (Line Height)</label>
                            <input
                              type="number"
                              step="0.1"
                              placeholder="기본값 (14)"
                              value={selectedField.lineHeight !== undefined ? selectedField.lineHeight : ""}
                              onChange={(e) => {
                                const valStr = e.target.value.trim();
                                if (valStr === "") {
                                  updateFieldProperty(selectedField.id, "lineHeight", undefined);
                                } else {
                                  const val = parseFloat(valStr);
                                  if (val > 0 && Number.isFinite(val)) {
                                    updateFieldProperty(selectedField.id, "lineHeight", val);
                                  }
                                }
                              }}
                              className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                            />
                          </div>

                          {/* Helper text */}
                          <p className="text-[9px] text-neutral-400 dark:text-neutral-500 leading-normal">
                            너비를 초과한 글자는 다음 줄로 이동합니다. 높이는 출력 가능한 줄 수를 확인하는 기준입니다. (단위: PDF points)
                          </p>

                          {/* Output statistics */}
                          <div className={cn(
                            "p-2.5 rounded-xl border text-[11px] space-y-1.5",
                            isOver
                              ? "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900/30"
                              : "bg-neutral-50 dark:bg-neutral-800/30 border-neutral-200/50 dark:border-neutral-700/30"
                          )}>
                            <div className="flex justify-between items-center">
                              <span className="text-neutral-400 dark:text-neutral-500">자동 계산 글자 크기:</span>
                              <span className="font-bold text-neutral-700 dark:text-neutral-200 font-mono">
                                {autoLayout.fontSize} pt
                                {autoLayout.fontSize < (selectedField.fontSize || 10) && (
                                  <span className="text-[10px] text-blue-600 dark:text-blue-400 ml-1 font-normal">
                                    (최대 {selectedField.fontSize || 10}pt에서 자동 축소)
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-neutral-400 dark:text-neutral-500">배치된 줄 수:</span>
                              <span className="font-bold text-neutral-700 dark:text-neutral-200">
                                {autoLayout.lines.length} 줄
                              </span>
                            </div>
                            {isOver ? (
                              <p className="text-red-600 dark:text-red-400 font-bold text-[10px] pt-1 border-t border-dashed border-red-200/50 dark:border-red-900/20">
                                ⚠️ {autoLayout.overflowWarning || "입력 내용이 설정된 출력영역 높이를 초과합니다."}
                              </p>
                            ) : (
                              <p className="text-emerald-600 dark:text-emerald-400 font-medium text-[10px] pt-1 border-t border-dashed border-neutral-200/50 dark:border-neutral-700/30">
                                ✓ 출력 영역 내 정상 배치 (세로 중앙 정렬)
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}

                {/* Erase Rectangle sizes */}
                {selectedField.type === "erase" && selectedField.eraseRect && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">지우기 가로 크기 (width)</label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        value={selectedField.eraseRect.width}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10) || 10;
                          updateFieldProperty(selectedField.id, "eraseRect", {
                            ...selectedField.eraseRect,
                            width: val,
                          });
                        }}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">지우기 세로 크기 (height)</label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        value={selectedField.eraseRect.height}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10) || 10;
                          updateFieldProperty(selectedField.id, "eraseRect", {
                            ...selectedField.eraseRect,
                            height: val,
                          });
                        }}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                      />
                    </div>
                  </div>
                )}

                {/* Image (Electronic Signature / Staff Stamp) sizes */}
                {(selectedField.type === "IMAGE" ||
                  selectedField.type === "image" ||
                  selectedField.bindingKey === "customerSignature" ||
                  selectedField.bindingKey === "assigneeStamp" ||
                  selectedField.fieldKey === "assigneeStamp") && (() => {
                  const isStampSel =
                    selectedField.bindingKey === "assigneeStamp" ||
                    selectedField.fieldKey === "assigneeStamp";
                  return (
                    <div className="space-y-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                      <div
                        className={cn(
                          "p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold",
                          isStampSel
                            ? "bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/40 text-emerald-900 dark:text-emerald-300"
                            : "bg-blue-50/70 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/40 text-blue-900 dark:text-blue-300"
                        )}
                      >
                        {isStampSel ? (
                          <Stamp size={14} className="text-emerald-600" />
                        ) : (
                          <PenTool size={14} className="text-blue-600" />
                        )}
                        <span>
                          {isStampSel ? "담당 직원 도장 영역 (IMAGE)" : "고객 전자서명 영역 (IMAGE)"}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                          {isStampSel ? "도장 가로 크기 (너비, pt)" : "서명 가로 크기 (너비, pt)"}
                        </label>
                        <input
                          type="number"
                          step="1"
                          min="10"
                          value={selectedField.width || selectedField.imageRect?.width || selectedField.maxWidth || (isStampSel ? 42 : 120)}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10) || 10;
                            updateFieldProperty(selectedField.id, "width", val);
                            updateFieldProperty(selectedField.id, "maxWidth", val);
                            if (selectedField.imageRect) {
                              updateFieldProperty(selectedField.id, "imageRect", { ...selectedField.imageRect, width: val });
                            }
                          }}
                          className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                          {isStampSel ? "도장 세로 크기 (높이, pt)" : "서명 세로 크기 (높이, pt)"}
                        </label>
                        <input
                          type="number"
                          step="1"
                          min="10"
                          value={selectedField.height || selectedField.imageRect?.height || selectedField.maxHeight || (isStampSel ? 42 : 50)}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10) || 10;
                            updateFieldProperty(selectedField.id, "height", val);
                            updateFieldProperty(selectedField.id, "maxHeight", val);
                            if (selectedField.imageRect) {
                              updateFieldProperty(selectedField.id, "imageRect", { ...selectedField.imageRect, height: val });
                            }
                          }}
                          className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                        />
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Action buttons */}
              <div className="mt-auto pt-6 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={handleDuplicateSelectedField}
                    className="flex items-center justify-center gap-1.5 py-2 px-3 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/40 text-blue-600 dark:text-blue-400 text-xs font-bold rounded-xl border border-blue-200/40 dark:border-blue-900/30 transition-colors cursor-pointer"
                  >
                    <Copy size={14} />
                    좌표 복제
                  </button>
                  <button
                    onClick={handleDeleteSelectedField}
                    className="flex items-center justify-center gap-1.5 py-2 px-3 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 text-xs font-bold rounded-xl border border-red-200/40 dark:border-red-900/30 transition-colors cursor-pointer"
                  >
                    <Trash2 size={14} />
                    선택 좌표 삭제
                  </button>
                </div>
                {!selectedField.isCustom && (
                  <button
                    onClick={handleResetSelectedField}
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300 text-xs font-bold rounded-xl border border-neutral-200/50 dark:border-neutral-700/50 transition-colors"
                  >
                    <RotateCcw size={14} />
                    이 필드 초기화
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-neutral-400 text-xs flex-1 flex flex-col justify-center items-center space-y-2">
              <Eye size={24} className="opacity-40" />
              <p>편집할 필드를 선택하세요.</p>
              <p className="text-[10px] text-neutral-400 leading-relaxed px-4">
                PDF 상의 노란색/검은색 필드 점을 클릭하거나 왼쪽 필드 목록에서 선택할 수 있습니다.
              </p>
            </div>
          )}
        </aside>
      </div>

      {isTestPreviewOpen && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-6 backdrop-blur-xs">
          <div className="bg-white dark:bg-neutral-900 w-full max-w-5xl h-full rounded-2xl flex flex-col shadow-2xl overflow-hidden border border-neutral-200/50 dark:border-neutral-800">
            {/* Header */}
            <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50 dark:bg-neutral-900">
              <h2 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
                <Eye className="text-blue-500" size={18} />
                테스트 출력 — 저장되지 않음
              </h2>
              <button
                onClick={() => {
                  cleanupTestObjectUrl();
                  setTestPdfUrl(null);
                  setTestPdfBlob(null);
                  setIsTestPreviewOpen(false);
                  setTestPdfGenerationError(null);
                  setTestPdfRenderError(false);
                }}
                className="p-2 hover:bg-neutral-200 dark:hover:bg-neutral-800 rounded-lg text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-350 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Content Area */}
            {isSaving ? (
              <div className="flex-1 flex flex-col items-center justify-center bg-neutral-100 dark:bg-neutral-800 text-neutral-500">
                <RefreshCw className="animate-spin text-blue-500 w-10 h-10 mb-4" />
                <p className="text-sm font-bold">테스트 PDF 생성 중...</p>
                <p className="text-xs mt-1 text-neutral-400">데이터를 매핑하여 임시 문서를 준비하고 있습니다.</p>
              </div>
            ) : testPdfGenerationError ? (
              <div className="flex-1 flex items-center justify-center bg-neutral-100 dark:bg-neutral-800 p-6">
                <div className="flex flex-col items-center justify-center p-8 text-center bg-white dark:bg-neutral-900 rounded-xl shadow-lg max-w-md mx-auto border border-neutral-200 dark:border-neutral-800">
                  <AlertCircle className="text-red-500 w-12 h-12 mb-4" />
                  <h3 className="text-sm font-bold text-red-600 dark:text-red-400 mb-2">
                    테스트 PDF 생성에 실패했습니다.
                  </h3>
                  <div className="text-[11px] text-neutral-600 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-850 p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 text-left font-mono w-full max-h-36 overflow-y-auto mb-6 leading-relaxed">
                    {testPdfGenerationError}
                  </div>
                  <div className="flex gap-2 w-full">
                    <button
                      onClick={handleTestPdfPreview}
                      className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-all cursor-pointer"
                    >
                      다시 시도 (Retry)
                    </button>
                    <button
                      onClick={() => {
                        cleanupTestObjectUrl();
                        setTestPdfUrl(null);
                        setTestPdfBlob(null);
                        setIsTestPreviewOpen(false);
                        setTestPdfGenerationError(null);
                        setTestPdfRenderError(false);
                      }}
                      className="py-2 px-4 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs font-bold rounded-lg transition-all border border-neutral-200 dark:border-neutral-700 cursor-pointer"
                    >
                      닫기
                    </button>
                  </div>
                </div>
              </div>
            ) : testPdfRenderError ? (
              <div className="flex-1 flex items-center justify-center bg-neutral-100 dark:bg-neutral-800 p-6">
                <div className="flex flex-col items-center justify-center p-8 text-center bg-white dark:bg-neutral-900 rounded-xl shadow-lg max-w-md mx-auto border border-neutral-200 dark:border-neutral-800">
                  <AlertCircle className="text-red-500 w-12 h-12 mb-4" />
                  <h3 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 mb-2">
                    테스트 PDF를 화면에 표시하지 못했습니다.
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-6 leading-relaxed">
                    브라우저 환경 또는 보안 제한으로 인해 인앱 렌더링을 완료할 수 없습니다. 생성된 PDF를 직접 다운로드하여 확인하실 수 있습니다.
                  </p>
                  <div className="flex gap-2 w-full">
                    {testPdfUrl && (
                      <a
                        href={testPdfUrl}
                        download={`${entry.templateKey}_test_preview.pdf`}
                        className="flex-1 flex items-center justify-center gap-2 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-all"
                      >
                        <ArrowDownToLine size={14} />
                        PDF 다운로드
                      </a>
                    )}
                    <button
                      onClick={() => {
                        setTestPdfRenderError(false);
                        handleTestPdfPreview();
                      }}
                      className="flex-1 py-2 px-4 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs font-bold rounded-lg transition-all border border-neutral-200 dark:border-neutral-700 cursor-pointer"
                    >
                      다시 시도
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Control Bar (Toolbar) */}
                <div className="p-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-4 text-xs">
                  {/* Page Navigation */}
                  <div className="flex items-center gap-2">
                    <button
                      disabled={testPdfCurrentPage <= 1}
                      onClick={() => setTestPdfCurrentPage(p => Math.max(1, p - 1))}
                      className="p-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-750 rounded hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40 transition-colors cursor-pointer"
                      title="이전 페이지"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span className="font-semibold text-neutral-700 dark:text-neutral-300 px-2 min-w-20 text-center">
                      페이지 {testPdfCurrentPage} / {testPdfNumPages}
                    </span>
                    <button
                      disabled={testPdfCurrentPage >= testPdfNumPages}
                      onClick={() => setTestPdfCurrentPage(p => Math.min(testPdfNumPages, p + 1))}
                      className="p-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-750 rounded hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40 transition-colors cursor-pointer"
                      title="다음 페이지"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>

                  {/* Zoom Controls */}
                  <div className="flex items-center gap-2">
                    <button
                      disabled={testPdfZoom <= 0.5}
                      onClick={() => setTestPdfZoom(z => Math.max(0.5, z - 0.1))}
                      className="p-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-750 rounded hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40 transition-colors cursor-pointer"
                      title="축소"
                    >
                      <ZoomOut size={16} />
                    </button>
                    <span className="font-semibold text-neutral-700 dark:text-neutral-300 w-16 text-center font-mono">
                      {Math.round(testPdfZoom * 100)}%
                    </span>
                    <button
                      disabled={testPdfZoom >= 3.0}
                      onClick={() => setTestPdfZoom(z => Math.min(3.0, z + 0.1))}
                      className="p-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-750 rounded hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40 transition-colors cursor-pointer"
                      title="확대"
                    >
                      <ZoomIn size={16} />
                    </button>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center gap-2">
                    {testPdfUrl && (
                      <>
                        <a
                          href={testPdfUrl}
                          target="_blank"
                          referrerPolicy="no-referrer"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 border border-neutral-200 dark:border-neutral-750 rounded-lg text-neutral-700 dark:text-neutral-350 transition-colors font-semibold"
                        >
                          <Eye size={14} />
                          새 창에서 열기
                        </a>
                        <a
                          href={testPdfUrl}
                          download={`${entry.templateKey}_test_preview.pdf`}
                          className="flex items-center gap-1 px-3 py-1.5 bg-blue-50 dark:bg-blue-950/25 hover:bg-blue-100 dark:hover:bg-blue-900/35 border border-blue-200/50 dark:border-blue-900/40 rounded-lg text-blue-700 dark:text-blue-400 transition-colors font-bold"
                        >
                          <ArrowDownToLine size={14} />
                          테스트 PDF 다운로드
                        </a>
                      </>
                    )}
                  </div>
                </div>

                {/* PDF Canvas View area: centers when small, scrolls from top-left when larger */}
                <div className="flex-1 overflow-auto bg-neutral-200 dark:bg-neutral-800 p-6 flex animate-fade-in">
                  {testPdfBlob && (
                    <div className="relative m-auto shrink-0 inline-block transition-transform duration-100">
                      <Document
                        file={testPdfBlob}
                        onLoadSuccess={({ numPages }) => {
                          setTestPdfNumPages(numPages);
                          setTestPdfRenderError(false);
                        }}
                        onLoadError={(err) => {
                          console.error("react-pdf load error:", err);
                          setTestPdfRenderError(true);
                        }}
                        loading={
                          <div className="flex flex-col items-center justify-center p-12 bg-white dark:bg-neutral-900 rounded-xl shadow-lg border border-neutral-200/30">
                            <RefreshCw className="animate-spin text-blue-500 w-8 h-8 mb-3" />
                            <span className="text-neutral-500 font-bold text-xs">PDF 렌더링 중...</span>
                          </div>
                        }
                      >
                        <Page
                          pageNumber={testPdfCurrentPage}
                          scale={testPdfZoom}
                          renderTextLayer={false}
                          renderAnnotationLayer={false}
                          className="shadow-2xl border border-neutral-300 dark:border-neutral-700 bg-white"
                          loading={
                            <div className="flex flex-col items-center justify-center p-12 bg-white dark:bg-neutral-900 rounded-xl shadow-lg border border-neutral-200/30">
                              <RefreshCw className="animate-spin text-blue-500 w-8 h-8 mb-3" />
                              <span className="text-neutral-500 font-bold text-xs">페이지 로딩 중...</span>
                            </div>
                          }
                        />
                      </Document>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Setup Completion Modal */}
      <PdfCompletionModal
        isOpen={isCompletionModalOpen}
        onClose={() => setIsCompletionModalOpen(false)}
        templateDisplayName={entry.displayName}
        pdfBlobUrl={testPdfUrl}
        placedFields={draftMapping?.fields || []}
        onConfirmAndActivate={handleConfirmAndActivate}
        isActivating={isActivating}
        errorMsg={activationError}
      />
    </div>
  );
}
