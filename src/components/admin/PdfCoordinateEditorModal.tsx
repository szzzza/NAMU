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
  Send,
  ArrowDownToLine,
  Undo2,
  Copy,
  Trash2
} from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import { PdfTemplateRegistryEntry } from "../../config/pdfTemplateRegistry";
import { PdfFieldMapping, PdfTemplateMapping } from "../../types/pdfMapping";
import { screenToPdf, pdfToScreen } from "../../utils/pdfCoordinateTransform";

import { renderPdfMappings } from "../../utils/renderPdfMappings";
import { wrapText } from "../../utils/pdfTextLayout";

let _canvas: HTMLCanvasElement | null = null;
let _ctx: CanvasRenderingContext2D | null = null;

const browserFontMeasurer = {
  widthOfTextAtSize: (text: string, size: number) => {
    if (typeof document === "undefined") return text.length * size * 0.6;
    if (!_canvas) {
      _canvas = document.createElement("canvas");
      _ctx = _canvas.getContext("2d");
    }
    if (!_ctx) return text.length * size * 0.6;
    _ctx.font = `${size}px monospace`;
    return _ctx.measureText(text).width;
  }
};

function getAvailableLines(maxHeight: number | undefined, fontSize: number, lineHeight: number): number {
  if (maxHeight === undefined || maxHeight <= 0) return Infinity;
  const val = Math.floor((maxHeight - fontSize) / lineHeight) + 1;
  return Math.max(0, val);
}
import { PDFDocument } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, AlignLeft, AlignCenter, AlignRight } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";

import { cn } from "../../lib/utils";
import { getPdfFieldMetadata } from "../../config/pdfFieldMetadata";
import { getPdfFormDataBindings, isBindingTypeCompatible, getPdfFormDataBinding } from "../../config/pdfFormDataBindingCatalog";
import {
  loadMappingDraft,
  saveMappingDraft,
  publishMapping,
  rollbackMapping,
  getTemplateStatusInfo,
  PublishedStatusInfo,
  findTemplateDocument,
} from "../../services/pdfTemplateMappingService";

// Set PDFJS worker
// Using CDN matching the installed major version for stability
pdfjsLib.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version || pdfjsLib.version}/build/pdf.worker.min.mjs`;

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

  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState<boolean>(true);
  const [isRightPanelOpen, setIsRightPanelOpen] = useState<boolean>(true);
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
  const [displayMode, setDisplayMode] = useState<"selected" | "all">("selected");
  const [testPdfMode, setTestPdfMode] = useState<"selected" | "all">("selected");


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

  const hasCustomFields = useMemo(() => {
    return !!draftMapping?.fields?.some((f) => f.isCustom);
  }, [draftMapping]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pdfDocumentRef = useRef<any>(null);

  const [pdfSource, setPdfSource] = useState<"write_pdf" | "builtin">("builtin");
  const [uploadedPdfError, setUploadedPdfError] = useState<{ filename: string; reason: string } | null>(null);
  const [useManualFallback, setUseManualFallback] = useState<boolean>(false);
  const [retryCount, setRetryCount] = useState<number>(0);

  const objectUrlRef = useRef<string | null>(null);

  const testObjectUrlRef = useRef<string | null>(null);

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
    } catch (err) {
      console.error("Failed to load status info:", err);
    }
  };

  // 1. Deep clone default mapping on open
  useEffect(() => {
    if (isOpen) {
      const cloned = JSON.parse(JSON.stringify(entry.mapping)) as PdfTemplateMapping;
      setDraftMapping(cloned);
      setSavedMapping(cloned);
      setSelectedFieldId(null);
      setPageIndex(0);
      setZoom(1.0);
      setLoading(true);
      setErrorMsg(null);
      setSaveSuccessMsg(null);
      setSaveErrorMsg(null);
      setStatusInfo(null);

      setPdfSource("builtin");
      setUploadedPdfError(null);
      setUseManualFallback(false);

      const fetchDraft = async () => {
        setIsLoadingDraft(true);
        try {
          const savedDraft = await loadMappingDraft(entry.templateKey);
          if (savedDraft) {
            setDraftMapping(JSON.parse(JSON.stringify(savedDraft)));
            setSavedMapping(JSON.parse(JSON.stringify(savedDraft)));
          }
          await fetchStatusInfo();
        } catch (err) {
          console.error("Failed to load saved draft from Firestore:", err);
        } finally {
          setIsLoadingDraft(false);
        }
      };

      fetchDraft();
    }
  }, [isOpen, entry]);

  // Load PDF document
  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    setLoading(true);
    setErrorMsg(null);

    const loadPdf = async () => {
      // Find write_pdf first
      const writePdfFile = entry.files?.find((f: any) => f.fileCategory === "write_pdf");
      const writePdfName = writePdfFile ? (writePdfFile.fileName || "uploaded_write.pdf") : "";
      let primaryUrl = "";

      if (writePdfFile) {
        if (writePdfFile.driveFileId) {
          primaryUrl = `/api/drive-action?action=GET_IMAGE&fileId=${writePdfFile.driveFileId}`;
        } else if (writePdfFile.fileData) {
          primaryUrl = writePdfFile.fileData;
        }
      }

      const attemptLoad = async (url: string): Promise<any> => {
        const loadingTask = pdfjsLib.getDocument(url);
        return await loadingTask.promise;
      };

      cleanupObjectUrl();

      let pdf: any = null;
      let displaySource: "write_pdf" | "builtin" = "builtin";
      let errorOccurred: { filename: string; reason: string } | null = null;

      const builtInUrl = BUILTIN_PDF_URLS[entry.templateKey] || entry.pdfPath;

      if (primaryUrl && !useManualFallback) {
        try {
          console.log(`[PDF Load] Fetching Writable PDF bytes from: ${primaryUrl}`);
          const response = await fetch(primaryUrl);
          if (!response.ok) {
            throw new Error(`HTTP status: ${response.status}`);
          }
          const contentType = response.headers.get("content-type") || "";
          console.log(`[PDF Load] Response Content-Type: ${contentType}`);

          const buffer = await response.arrayBuffer();
          if (buffer.byteLength === 0) {
            throw new Error("Received empty file bytes");
          }

          const pdfBlob = new Blob([buffer], { type: "application/pdf" });
          const objectUrl = URL.createObjectURL(pdfBlob);
          objectUrlRef.current = objectUrl;

          console.log(`[PDF Load] Created object URL: ${objectUrl}`);
          pdf = await attemptLoad(objectUrl);
          console.log("Successfully loaded primary 작성용 PDF!");
          displaySource = "write_pdf";
        } catch (primaryErr: any) {
          console.warn("Failed to load primary 작성용 PDF, falling back to default built-in PDF:", primaryErr);
          errorOccurred = {
            filename: writePdfName,
            reason: primaryErr?.message || String(primaryErr),
          };
          cleanupObjectUrl();
        }
      }

      // Fallback to default built-in PDF if not loaded yet
      if (!pdf) {
        try {
          console.log("Attempting to load default built-in PDF from:", builtInUrl);
          pdf = await attemptLoad(builtInUrl);
          console.log("Successfully loaded built-in PDF!");
          displaySource = "builtin";
        } catch (fallbackErr: any) {
          console.error("Failed to load fallback built-in PDF:", fallbackErr);
          if (active) {
            setErrorMsg(fallbackErr?.message || String(fallbackErr));
          }
        }
      }

      if (!active) {
        cleanupObjectUrl();
        return;
      }

      if (pdf) {
        pdfDocumentRef.current = pdf;
        setTotalPages(pdf.numPages);
        setPdfSource(displaySource);
        setUploadedPdfError(errorOccurred);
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

  // Render current PDF page
  useEffect(() => {
    if (!pdfDocumentRef.current || loading) return;

    let active = true;

    const renderPage = async () => {
      try {
        const pdf = pdfDocumentRef.current;
        // pageIndex is 0-based, pdfjs pages are 1-based
        const page = await pdf.getPage(pageIndex + 1);
        if (!active) return;

        // Extract PDF dimensions in points
        const view = page.view || [0, 0, 595.28, 841.89];
        const width = view[2] - view[0];
        const height = view[3] - view[1];
        setPdfWidth(width);
        setPdfHeight(height);

        const viewport = page.getViewport({ scale: zoom * 1.5 }); // base scale factor for crisp rendering
        const canvas = canvasRef.current;
        if (!canvas) return;

        const context = canvas.getContext("2d");
        if (!context) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        setRenderedWidth(viewport.width);
        setRenderedHeight(viewport.height);

        const renderContext = {
          canvasContext: context,
          viewport: viewport,
        };

        await page.render(renderContext).promise;
      } catch (err) {
        console.error("Error rendering PDF page:", err);
      }
    };

    renderPage();

    return () => {
      active = false;
    };
  }, [pageIndex, totalPages, zoom, loading]);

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
          if (binding) {
            labelKo = binding.labelKo;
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
    if (editorPreviewValues[field.id] !== undefined) {
      return editorPreviewValues[field.id];
    }
    if (field.isCustom) {
      const binding = getPdfFormDataBinding(entry.templateKey, field.bindingKey || "");
      if (binding) {
        return binding.sampleValue || binding.labelKo || field.bindingKey || field.fieldKey;
      }
    }
    const meta = getPdfFieldMetadata(entry.templateKey, field.fieldKey);
    return meta.sampleValue || meta.shortLabelKo || meta.labelKo || field.fieldKey;
  };

  // Handle direct coordinate updates
  const updateFieldCoords = (fieldId: string, x: number, y: number) => {
    if (!draftMapping) return;

    setDraftMapping((prev) => {
      if (!prev) return null;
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

    setDraftMapping((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        fields: prev.fields.map((f) => {
          if (f.id === fieldId) {
            return { ...f, [key]: value };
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

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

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

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      // Convert screen delta to PDF point delta
      const deltaPdfX = (deltaX / renderedWidth) * pdfWidth;
      const deltaPdfY = (deltaY / renderedHeight) * pdfHeight; // positive screen delta downward translates to positive height increase

      setDraftMapping((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          fields: prev.fields.map((f) => {
            if (f.id === fieldId) {
              const updated = { ...f };
              
              if (handleType === "right" || handleType === "corner") {
                let newWidth = initialMaxWidth;
                if (f.align === "center") {
                  newWidth = initialMaxWidth + 2 * deltaPdfX;
                } else {
                  newWidth = initialMaxWidth + deltaPdfX;
                }
                updated.maxWidth = Number(Math.max(1, newWidth).toFixed(2));
              }

              if (handleType === "bottom" || handleType === "corner") {
                let newHeight = initialMaxHeight + deltaPdfY;
                updated.maxHeight = Number(Math.max(1, newHeight).toFixed(2));
              }

              return updated;
            }
            return f;
          }),
        };
      });
    };

    const handlePointerUp = () => {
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

    if (!selectedFieldId || !draftMapping) return;

    // Only click to place if clicked directly on the canvas-container or canvas overlay,
    // not on field markers or sidebar elements
    const isTargetCanvas =
      (e.target as HTMLElement).classList.contains("pdf-canvas-overlay") ||
      (e.target as HTMLElement).tagName === "CANVAS";

    if (!isTargetCanvas) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;

    const { x, y } = screenToPdf(
      screenX,
      screenY,
      renderedWidth,
      renderedHeight,
      pdfWidth,
      pdfHeight
    );

    updateFieldCoords(selectedFieldId, x, y);
  };

  // Keyboard controls for fine tuning coordinates (1pt / 5pt with Shift)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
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
  }, [selectedFieldId, draftMapping, pdfWidth, pdfHeight, isPlacing]);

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
      labelKo = binding ? binding.labelKo : (selectedField.bindingKey || "사용자 추가 필드");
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
      const result = await saveMappingDraft(entry.templateKey, draftMapping);
      if (result.success) {
        setSavedMapping(JSON.parse(JSON.stringify(draftMapping)));
        setSaveSuccessMsg(`임시 좌표가 성공적으로 저장되었습니다. (버전: ${result.version})`);
        await fetchStatusInfo();
        setTimeout(() => setSaveSuccessMsg(null), 4000);
      } else {
        setSaveErrorMsg(result.error || "저장 중 오류가 발생했습니다.");
      }
    } catch (err: any) {
      setSaveErrorMsg(err.message || String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleReloadDraft = async () => {
    if (!window.confirm("저장되어 있는 임시 좌표를 다시 불러오시겠습니까? 현재 변경 사항은 모두 유실됩니다.")) {
      return;
    }
    setIsLoadingDraft(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);
    try {
      const savedDraft = await loadMappingDraft(entry.templateKey);
      if (savedDraft) {
        setDraftMapping(JSON.parse(JSON.stringify(savedDraft)));
        setSavedMapping(JSON.parse(JSON.stringify(savedDraft)));
        setSaveSuccessMsg("저장된 좌표를 성공적으로 다시 불러왔습니다.");
        await fetchStatusInfo();
        setTimeout(() => setSaveSuccessMsg(null), 4000);
      } else {
        const clonedBuiltIn = JSON.parse(JSON.stringify(entry.mapping)) as PdfTemplateMapping;
        setDraftMapping(clonedBuiltIn);
        setSavedMapping(clonedBuiltIn);
        setSaveSuccessMsg("저장된 좌표가 없어 기본 좌표를 불러왔습니다.");
        await fetchStatusInfo();
        setTimeout(() => setSaveSuccessMsg(null), 4000);
      }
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
      const url = BUILTIN_PDF_URLS[entry.templateKey] || entry.pdfPath;
      let pdfBytes: ArrayBuffer;
      
      // Try to load primary if available
      let primaryUrl = "";
      const writePdfFile = entry.files?.find((f: any) => f.fileCategory === "write_pdf");
      if (writePdfFile) {
        if (writePdfFile.driveFileId) {
          primaryUrl = `/api/drive-action?action=GET_IMAGE&fileId=${writePdfFile.driveFileId}`;
        } else if (writePdfFile.fileData) {
          primaryUrl = writePdfFile.fileData;
        }
      }

      if (primaryUrl && pdfSource === "write_pdf" && !useManualFallback) {
         try {
             const res = await fetch(primaryUrl);
             if (res.ok) {
                 pdfBytes = await res.arrayBuffer();
             } else {
                 pdfBytes = await fetch(url).then(r => r.arrayBuffer());
             }
         } catch {
             pdfBytes = await fetch(url).then(r => r.arrayBuffer());
         }
      } else {
         pdfBytes = await fetch(url).then(r => r.arrayBuffer());
      }

      const pdfDoc = await PDFDocument.load(pdfBytes);
      pdfDoc.registerFontkit(fontkit);

      const fontRes = await fetch(`/font/Batang.ttf?v=${Date.now()}`, { cache: 'no-store' });
      const fontBytes = await fontRes.arrayBuffer();
      const customFont = await pdfDoc.embedFont(fontBytes);

      const pages = pdfDoc.getPages();
      const fieldValues: Record<string, string> = {};
      
      // Populate field values from preview or fallback
      draftMapping.fields.forEach(f => {
         let fallbackVal = f.fieldKey;
         if (f.isCustom) {
           const binding = getPdfFormDataBinding(entry.templateKey, f.bindingKey || "");
           fallbackVal = binding?.sampleValue || binding?.labelKo || f.fieldKey;
         } else {
           const meta = getPdfFieldMetadata(entry.templateKey, f.fieldKey);
           fallbackVal = meta.sampleValue || meta.shortLabelKo || meta.labelKo || f.fieldKey;
         }
         const isSelected = f.id === selectedFieldId;
         const onlySelectedTest = displayMode === "selected" && testPdfMode === "selected";

         if (onlySelectedTest && !isSelected) {
            fieldValues[f.fieldKey] = "";
         } else {
            let val = editorPreviewValues[f.id] !== undefined
              ? editorPreviewValues[f.id]
              : fallbackVal;
            fieldValues[f.fieldKey] = val;
         }
      });

      renderPdfMappings(pages, draftMapping.fields, fieldValues, customFont);
      const savedBytes = await pdfDoc.save();
      
      const blob = new Blob([savedBytes], { type: 'application/pdf' });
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

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-neutral-100 dark:bg-neutral-950 font-sans text-neutral-900 dark:text-neutral-100">
      {/* 1. Header Toolbar */}
      <header className="flex items-center justify-between px-6 py-4 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-xl">
            <Settings size={20} />
          </div>
          <div>
            <h2 className="text-md font-bold tracking-tight">서식 좌표 미리보기 편집기</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {entry.displayName} ({entry.pdfPath.split("/").pop()})
            </p>
          </div>
        </div>

        {/* Center: status indicators and success/error messages */}
        <div className="hidden md:flex items-center gap-3">
          {isLoadingDraft && (
            <div className="flex items-center gap-1.5 text-xs text-neutral-500">
              <RefreshCw size={14} className="animate-spin text-blue-500" />
              <span>좌표를 불러오는 중...</span>
            </div>
          )}
          {isSaving && (
            <div className="flex items-center gap-1.5 text-xs text-neutral-500">
              <RefreshCw size={14} className="animate-spin text-blue-500" />
              <span>좌표 저장 중...</span>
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
              <span>변경 사항 있음 (저장되지 않음)</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleReloadDraft}
            disabled={isLoadingDraft || isSaving}
            className="flex items-center gap-1.5 px-3 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs font-bold rounded-xl border border-neutral-200 dark:border-neutral-700 transition-colors disabled:opacity-50"
            title="저장된 좌표 다시 불러오기"
          >
            <RefreshCw size={14} className={isLoadingDraft ? "animate-spin" : ""} />
            저장본 불러오기
          </button>
          
          <button
            onClick={handleResetAllFields}
            disabled={isLoadingDraft || isSaving}
            className="flex items-center gap-1.5 px-3 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400 text-xs font-bold rounded-xl border border-red-200/30 dark:border-red-900/40 transition-colors disabled:opacity-50"
            title="기본 좌표로 초기화"
          >
            <RotateCw size={14} />
            기본값 복원
          </button>

          <button
            onClick={handleSaveDraft}
            disabled={isLoadingDraft || isSaving || !isDirty}
            className={cn(
              "flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl transition-all disabled:opacity-50",
              isDirty
                ? "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-500/20 cursor-pointer"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 border border-neutral-200 dark:border-neutral-700 cursor-not-allowed"
            )}
            title="임시 좌표 저장"
          >
            <Save size={14} />
            임시 좌표 저장
          </button>

          <div className="w-px h-6 bg-neutral-200 dark:bg-neutral-800 mx-1" />

          {/* Display Mode Selection Control */}
          <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl gap-1 border border-neutral-200/50 dark:border-neutral-700/50">
            <button
              onClick={() => setDisplayMode("selected")}
              className={cn(
                "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1",
                displayMode === "selected"
                  ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
              )}
            >
              <Eye size={13} />
              <span>선택 필드만 보기</span>
            </button>
            <button
              onClick={() => setDisplayMode("all")}
              className={cn(
                "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1",
                displayMode === "all"
                  ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
              )}
            >
              <Sliders size={13} />
              <span>전체 필드 보기</span>
            </button>
          </div>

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
            title={isLeftPanelOpen ? "왼쪽 패널 닫기" : "왼쪽 패널 열기"}
            aria-label={isLeftPanelOpen ? "왼쪽 패널 닫기" : "왼쪽 패널 열기"}
          >
            {isLeftPanelOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>

          {/* Right panel toggle */}
          <button
            onClick={() => setIsRightPanelOpen(!isRightPanelOpen)}
            className={cn(
              "p-2 rounded-xl transition-all border",
              isRightPanelOpen
                ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 border-blue-200/50 dark:border-blue-900/30"
                : "text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700"
            )}
            title={isRightPanelOpen ? "오른쪽 패널 닫기" : "오른쪽 패널 열기"}
            aria-label={isRightPanelOpen ? "오른쪽 패널 닫기" : "오른쪽 패널 열기"}
          >
            {isRightPanelOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
          </button>

          <div className="w-px h-6 bg-neutral-200 dark:bg-neutral-800 mx-1" />

          <button
            onClick={handleXClose}
            className="p-2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all"
            title="변경사항을 저장하지 않고 닫기"
            aria-label="변경사항을 저장하지 않고 닫기"
          >
            <X size={20} />
          </button>
        </div>
      </header>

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
          {isAddingField ? (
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
                    onClick={() => {
                      setIsAddingField(true);
                      setSelectedBindingKey(null);
                      setSelectedMappingType(null);
                      setBindingSearchQuery("");
                    }}
                    className="px-2 py-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/20 rounded-lg transition-colors border border-blue-200 dark:border-blue-900/45"
                  >
                    + 좌표 필드 추가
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
                    if (binding) {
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
                          ? "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-400 font-bold"
                          : "bg-transparent hover:bg-neutral-50 dark:hover:bg-neutral-800/50 border-transparent text-neutral-700 dark:text-neutral-300"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className={cn("text-[12px] truncate max-w-[130px]", isSelected ? "text-blue-700 dark:text-blue-400 font-bold" : "text-neutral-900 dark:text-neutral-100 font-semibold")}>
                            {labelKo}
                          </p>
                          {field.isCustom && (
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
          {isPlacing && (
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
              <span className="text-[11px] font-semibold text-neutral-400 dark:text-neutral-500">현재 보기:</span>
              {pdfSource === "write_pdf" ? (
                <span className="text-[11px] px-2 py-1 bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold rounded-lg border border-emerald-200/50 dark:border-emerald-800/30 flex items-center gap-1">
                  <Check size={12} className="text-emerald-600" />
                  작성용 PDF
                </span>
              ) : (
                <span className="text-[11px] px-2 py-1 bg-neutral-100 dark:bg-neutral-800/60 text-neutral-700 dark:text-neutral-300 font-bold rounded-lg border border-neutral-300 dark:border-neutral-700 flex items-center gap-1">
                  기본 PDF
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

          {/* PDF Viewer Box */}
          <div className="flex-1 overflow-auto p-8 flex items-start justify-center" ref={containerRef}>
            {loading ? (
              <div className="flex flex-col items-center justify-center p-20 space-y-4">
                <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs text-neutral-500 dark:text-neutral-400">PDF 문서를 렌더링하는 중입니다...</p>
              </div>
            ) : errorMsg ? (
              <div className="flex flex-col items-center justify-center p-8 text-red-500 max-w-md text-center bg-red-50 dark:bg-red-950/20 rounded-xl border border-red-200/50 dark:border-red-900/30">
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
                className="relative bg-white shadow-xl select-none"
                style={{ width: renderedWidth, height: renderedHeight }}
                onClick={handleCanvasContainerClick}
              >
                <canvas ref={canvasRef} className="block shadow-sm" />

                {/* PDF Interactive Click Area and Marker Overlay Layer */}
                <div className={cn("absolute inset-0 pdf-canvas-overlay", isPlacing ? "cursor-crosshair z-40" : "cursor-default")}>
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

                    const isCompatibleForWrap = field.type === undefined || field.type === "text" || field.type === "text-array";
                    const isWrapActive = field.maxWidth !== undefined && field.maxHeight !== undefined && isCompatibleForWrap;

                    const textVal = getFieldPreviewText(field);
                    const wrappedLines = wrapText(
                      textVal,
                      field.autoWrap ? field.maxWidth : undefined,
                      field.fontSize || 11,
                      browserFontMeasurer
                    );

                    const availableLines = getAvailableLines(
                      field.maxHeight,
                      field.fontSize || 11,
                      field.lineHeight || 12
                    );

                    let outputAreaRect = null;
                    let wrappingLeft = screenX;
                    if (isWrapActive && isSelected) {
                      const pdfTop = field.y + (field.fontSize || 11);
                      let pdfLeft = field.x;
                      if (field.align === "center") {
                        pdfLeft = field.x - field.maxWidth! / 2;
                      } else if (field.align === "right") {
                        pdfLeft = field.x - field.maxWidth!;
                      }

                      const { x: sLeft, y: sTop } = pdfToScreen(
                        pdfLeft,
                        pdfTop,
                        renderedWidth,
                        renderedHeight,
                        pdfWidth,
                        pdfHeight
                      );
                      wrappingLeft = sLeft;

                      const sWidth = (field.maxWidth! / pdfWidth) * renderedWidth;
                      const sHeight = (field.maxHeight! / pdfHeight) * renderedHeight;
                      const isOverflow = wrappedLines.length > availableLines;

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
                          className={cn(
                            "border-2 border-dashed transition-colors",
                            isOverflow
                              ? "border-red-500 bg-red-500/[0.04]"
                              : "border-blue-500/60 bg-blue-500/[0.03] dark:border-blue-400/60 dark:bg-blue-400/[0.03]"
                          )}
                        >
                          {/* Wrapped Text Content */}
                          <div
                            style={{
                              width: "100%",
                              height: "100%",
                              boxSizing: "border-box",
                              padding: "2px",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: (() => {
                                if (field.align === "center") return "center";
                                if (field.align === "right") return "end";
                                return "start";
                              })(),
                              textAlign: field.align || "left",
                              fontSize: `${(field.fontSize || 11) * zoom}px`,
                              lineHeight: `${(field.lineHeight || 12) * zoom}px`,
                              color: isOverflow ? "#dc2626" : "#2563eb",
                              overflow: "hidden",
                              pointerEvents: "none",
                            }}
                            className="font-mono leading-none"
                          >
                            {wrappedLines.map((line, idx) => (
                              <div key={idx} style={{ height: `${(field.lineHeight || 12) * zoom}px`, whiteSpace: "nowrap" }}>
                                {line}
                              </div>
                            ))}
                          </div>

                          {/* Drag Handles */}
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
                        </div>
                      );
                    }

                    return (
                      <React.Fragment key={field.id}>
                        {/* 0. Output-Area Rectangle */}
                        {outputAreaRect}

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

                        {/* 4. Draggable Anchor Point */}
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
                            isSelected ? "opacity-100" : "opacity-45 hover:opacity-100"
                          )}
                          title={[
                            `한글명: ${
                              field.isCustom
                                ? (getPdfFormDataBinding(entry.templateKey, field.bindingKey || "")?.labelKo || field.bindingKey || "사용자 추가")
                                : getPdfFieldMetadata(entry.templateKey, field.fieldKey).labelKo
                            }`,
                            `필드 키: ${field.fieldKey}`,
                            `좌표: X=${field.x}, Y=${field.y}`,
                            `정렬: ${field.align || "left"}`,
                            `폰트 크기: ${field.fontSize || 11}pt`
                          ].join("\n")}
                        >
                          {/* Circle Handle */}
                          <div
                            className={cn(
                              "w-4 h-4 rounded-full border-2 bg-white flex items-center justify-center transition-all duration-150 shadow-md",
                              isSelected
                                ? "border-blue-600 scale-125 ring-4 ring-blue-100 dark:ring-blue-900/30"
                                : "border-neutral-450 hover:border-blue-500 hover:scale-110",
                              !field.enabled && "border-red-400 bg-red-50 dark:bg-red-950/20 border-dashed"
                            )}
                          >
                            {/* Inner dot representing actual micro-point precision */}
                            <div
                              className={cn(
                                "w-1 h-1 rounded-full",
                                isSelected ? "bg-blue-600" : "bg-neutral-500",
                                !field.enabled && "bg-red-500"
                              )}
                            />
                          </div>

                          {/* Floating Side Label (positioned securely beside anchor point) */}
                          <div
                            style={{
                              position: "absolute",
                              left: "14px",
                              top: "-10px",
                              whiteSpace: "nowrap",
                            }}
                            className={cn(
                              "px-1.5 py-0.5 rounded text-[10px] font-bold select-none shadow-sm border pointer-events-none transition-all flex items-center gap-1",
                              isSelected
                                ? "bg-blue-600 text-white border-blue-700 opacity-100"
                                : "bg-neutral-50 dark:bg-neutral-800 text-neutral-500 border-neutral-200 dark:border-neutral-700 opacity-0 group-hover/anchor:opacity-100 transition-opacity"
                            )}
                          >
                            <span>
                              {(() => {
                                if (field.isCustom) {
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
                        </div>

                        {/* 4.5. Text-Start Indicator for Output Area */}
                        {isWrapActive && isSelected && (
                          <div
                            style={{
                              position: "absolute",
                              left: wrappingLeft,
                              top: screenY,
                              transform: "translate(-50%, -50%)",
                              pointerEvents: "none",
                              zIndex: 42,
                            }}
                            className="w-[3px] h-3.5 bg-blue-600 dark:bg-blue-400 rounded-sm shadow-md animate-pulse"
                            title="글자 시작점 (Text Start)"
                          />
                        )}

                        {/* 5. Live Sample Preview & Text-Start Indicator */}
                        {showLivePreview &&
                          !(isSelected && isWrapActive) &&
                          (field.type === undefined ||
                            field.type === "text" ||
                            field.type === "text-array" ||
                            field.type === "numbered-list" ||
                            field.type === "table") && (
                            <div
                              style={{
                                position: "absolute",
                                left: screenX,
                                top: screenY,
                                transform: (() => {
                                  const align = field.align || "left";
                                  if (align === "center") return "translate(-50%, -50%)";
                                  if (align === "right") return "translate(-100%, -50%)";
                                  return "translate(0%, -50%)";
                                })(),
                                fontSize: `${(field.fontSize || 11) * zoom}px`,
                                pointerEvents: "none",
                                whiteSpace: "nowrap",
                                zIndex: isSelected ? 25 : 15,
                              }}
                              title={[
                                `한글명: ${getPdfFieldMetadata(entry.templateKey, field.fieldKey).labelKo}`,
                                `필드 키: ${field.fieldKey}`,
                                `좌표: X=${field.x}, Y=${field.y}`,
                                `정렬: ${field.align || "left"}`,
                                `폰트 크기: ${field.fontSize || 11}pt`
                              ].join("\n")}
                              className={cn(
                                "font-mono transition-all select-none flex items-center relative",
                                isSelected
                                  ? (!field.enabled
                                      ? "text-red-600 dark:text-red-400 font-medium"
                                      : "text-blue-600 dark:text-blue-400 font-medium")
                                  : "text-neutral-700/80 dark:text-neutral-300/80"
                              )}
                            >
                              {/* Text Start Indicator */}
                              <div
                                className={cn(
                                  "absolute top-1/2 -translate-y-1/2 w-[2px] h-[1.2em] rounded-sm",
                                  isSelected ? "bg-blue-600 dark:bg-blue-400 animate-pulse" : "bg-neutral-400"
                                )}
                                style={{
                                  left: 0,
                                  transform: "translate(-50%, -50%)",
                                }}
                                title="글자 시작점 (Text Start)"
                              />
                              <span>
                                {getFieldPreviewText(field)}
                              </span>
                            </div>
                          )}

                        {/* 6. Live Check Preview */}
                        {showLivePreview && field.type === "check" && (
                          <div
                            style={{
                              position: "absolute",
                              left: screenX,
                              top: screenY,
                              transform: "translate(0, -50%)",
                              fontSize: `${Math.max(12, (field.fontSize || 12) * zoom)}px`,
                              pointerEvents: "none",
                            }}
                            className={cn(
                              "font-bold select-none text-emerald-600 dark:text-emerald-400 z-20",
                              isSelected ? "scale-125" : "opacity-70"
                            )}
                          >
                            {editorPreviewValues[field.id] === "true" ? "✓" : ""}
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Right Panel: Coordinate & Property Editor */}
        <aside className={cn("bg-white dark:bg-neutral-900 flex flex-col shrink-0 overflow-y-auto transition-all", isRightPanelOpen ? "w-80 border-l border-neutral-200 dark:border-neutral-800" : "w-0 overflow-hidden border-l-0")}>
          {/* 1. Production Publish Control & Status */}
          <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500 flex items-center gap-1.5">
              <Info size={14} />
              실제 출력 게시 관리
            </h3>

            {/* Status Card */}
            <div className="p-3 bg-white dark:bg-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-700/60 text-xs space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-neutral-400 dark:text-neutral-500">임시 저장 버전</span>
                <span className="font-mono font-bold bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 rounded text-[11px]">
                  v{statusInfo?.mappingDraftVersion || 0}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-neutral-400 dark:text-neutral-500">실제 적용 버전</span>
                <span className="font-mono font-bold bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded text-[11px] border border-blue-200/20">
                  v{statusInfo?.mappingPublishedVersion || 0}
                </span>
              </div>

              {/* Difference Indicator */}
              <div className="pt-1.5 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between">
                <span className="text-neutral-400 dark:text-neutral-500">출력 일치 여부</span>
                {(() => {
                  if (!statusInfo) return <span className="text-[10px] text-neutral-400">조회 중...</span>;
                  const isDraftSameAsPublished = statusInfo.mappingPublished 
                    ? (JSON.stringify(draftMapping) === JSON.stringify(statusInfo.mappingPublished))
                    : false;

                  if (isDraftSameAsPublished) {
                    return (
                      <span className="inline-flex items-center gap-1 text-[10px] text-green-600 dark:text-green-400 font-bold bg-green-50 dark:bg-green-950/20 px-1.5 py-0.5 rounded border border-green-200/20">
                        현재 실제 출력과 동일
                      </span>
                    );
                  } else {
                    return (
                      <span className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 font-bold bg-amber-50 dark:bg-amber-950/20 px-1.5 py-0.5 rounded border border-amber-200/20 animate-pulse">
                        실제 출력과 차이 있음
                      </span>
                    );
                  }
                })()}
              </div>

              <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/80 text-[10px] text-neutral-400 dark:text-neutral-500 space-y-1">
                <div>
                  <span className="block font-medium">마지막 게시 일시</span>
                  <span className="font-mono text-neutral-600 dark:text-neutral-300">
                    {statusInfo?.mappingPublishedAt 
                      ? new Date(statusInfo.mappingPublishedAt).toLocaleString("ko-KR")
                      : "게시 이력 없음"}
                  </span>
                </div>
                <div>
                  <span className="block font-medium">게시자 ID</span>
                  <span className="font-mono text-neutral-600 dark:text-neutral-300 break-all">
                    {statusInfo?.mappingPublishedBy || "-"}
                  </span>
                </div>
              </div>
            </div>

            {/* Actions Panel */}
            <div className="space-y-2">
              <button
                onClick={handlePublishMapping}
                disabled={isSaving || isLoadingDraft}
                className={cn(
                  "w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-bold rounded-xl transition-all shadow-sm border",
                  isDirty
                    ? "bg-amber-500 hover:bg-amber-600 text-white border-amber-600/20 cursor-not-allowed"
                    : "bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-700/20 cursor-pointer disabled:opacity-50"
                )}
                title={isDirty ? "변경 사항을 먼저 '임시 좌표 저장'해야 게시할 수 있습니다." : "현재 저장된 임시 좌표를 실제 인쇄/출력에 즉시 반영합니다."}
              >
                <Send size={14} />
                실제 출력에 적용 (게시)
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleLoadPublishedMapping}
                  disabled={isLoadingDraft || isSaving || !statusInfo?.mappingPublished}
                  className="flex items-center justify-center gap-1.5 py-2 px-1 text-[11px] font-bold bg-white dark:bg-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-700/80 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 rounded-xl transition-colors disabled:opacity-50"
                  title="현재 실제 인쇄에 적용된 게시 좌표를 편집기로 불러옵니다."
                >
                  <ArrowDownToLine size={13} />
                  게시 좌표 불러오기
                </button>

                <button
                  onClick={handleRollbackMapping}
                  disabled={isLoadingDraft || isSaving || !statusInfo?.hasPreviousPublished}
                  className="flex items-center justify-center gap-1.5 py-2 px-1 text-[11px] font-bold bg-red-50 dark:bg-red-950/25 hover:bg-red-100 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400 border border-red-200/30 dark:border-red-900/30 rounded-xl transition-colors disabled:opacity-50"
                  title="바로 이전의 실제 출시 좌표 버전으로 롤백합니다."
                >
                  <Undo2 size={13} />
                  이전 버전 복원
                </button>
              </div>

              {/* Test PDF Section */}
              <div className="mt-3 p-3 bg-neutral-50 dark:bg-neutral-850/40 rounded-xl border border-neutral-200/50 dark:border-neutral-700/30 text-xs space-y-2.5">
                <span className="block font-bold text-[10px] text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                  테스트 PDF 미리보기
                </span>
                
                {displayMode === "selected" && (
                  <div className="space-y-1">
                    <label className="text-[10px] text-neutral-400 block font-medium">테스트 범위</label>
                    <div className="grid grid-cols-2 gap-1 p-0.5 bg-neutral-100 dark:bg-neutral-800 rounded-lg border border-neutral-200/30 dark:border-neutral-700/20">
                      <button
                        type="button"
                        onClick={() => setTestPdfMode("selected")}
                        className={cn(
                          "py-1 text-[10px] font-bold rounded transition-all",
                          testPdfMode === "selected"
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-neutral-500 hover:text-neutral-700"
                        )}
                      >
                        선택 필드만 테스트
                      </button>
                      <button
                        type="button"
                        onClick={() => setTestPdfMode("all")}
                        className={cn(
                          "py-1 text-[10px] font-bold rounded transition-all",
                          testPdfMode === "all"
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-neutral-500 hover:text-neutral-700"
                        )}
                      >
                        전체 필드 테스트
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleTestPdfPreview}
                  disabled={isSaving || isLoadingDraft}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all shadow-sm shadow-blue-500/10 cursor-pointer"
                >
                  <Eye size={14} />
                  테스트 PDF 미리보기
                </button>
              </div>
            </div>
          </div>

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
                <span className="text-[10px] bg-blue-50 dark:bg-blue-950/40 border border-blue-200/50 dark:border-blue-900/30 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-md font-mono font-bold inline-block">
                  {selectedField.id}
                </span>
                <h4 className="text-sm font-bold truncate font-mono">{selectedField.fieldKey}</h4>
                <p className="text-[11px] text-neutral-400">
                  타입: <span className="font-bold font-mono">{selectedField.type || "text"}</span>
                </p>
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
                  if (binding) {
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
                          <span>왼쪽 정렬</span>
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
                          <span>가운데 정렬</span>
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
                          <span>오른쪽 정렬</span>
                        </button>
                      </div>
                    </div>

                    {/* Auto Wrap and Output Area Dimensions */}
                    {(() => {
                      const isCompatibleForWrap = selectedField.type === undefined || selectedField.type === "text" || selectedField.type === "text-array";
                      if (!isCompatibleForWrap) return null;

                      const textVal = getFieldPreviewText(selectedField);
                      const wLines = wrapText(textVal, selectedField.autoWrap ? selectedField.maxWidth : undefined, selectedField.fontSize || 11, browserFontMeasurer);
                      const aLines = getAvailableLines(selectedField.maxHeight, selectedField.fontSize || 11, selectedField.lineHeight || 12);
                      const isOver = selectedField.maxHeight !== undefined && wLines.length > aLines;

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
                            "p-2.5 rounded-xl border text-[11px] space-y-1",
                            isOver
                              ? "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900/30 animate-pulse"
                              : "bg-neutral-50 dark:bg-neutral-800/30 border-neutral-200/50 dark:border-neutral-700/30"
                          )}>
                            <div className="flex justify-between">
                              <span className="text-neutral-400 dark:text-neutral-500">필요한 줄 수 (Required):</span>
                              <span className="font-bold text-neutral-700 dark:text-neutral-300">{wLines.length} 줄</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-neutral-400 dark:text-neutral-500">출력 가능한 줄 수 (Available):</span>
                              <span className="font-bold text-neutral-700 dark:text-neutral-300">
                                {aLines === Infinity ? "제한 없음" : `${aLines} 줄`}
                              </span>
                            </div>
                            {isOver && (
                              <p className="text-red-600 dark:text-red-400 font-bold text-[10px] pt-1 border-t border-dashed border-red-200/50 dark:border-red-900/20">
                                ⚠️ 입력 내용이 설정된 출력영역 높이를 초과합니다.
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

                {/* PDF Canvas View area */}
                <div className="flex-1 overflow-auto bg-neutral-200 dark:bg-neutral-800 p-6 flex justify-center items-start animate-fade-in">
                  {testPdfBlob && (
                    <div className="relative inline-block transition-transform duration-100">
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
    </div>
  );
}
