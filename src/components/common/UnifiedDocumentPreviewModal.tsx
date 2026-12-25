import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Printer,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
  AlertCircle,
} from "lucide-react";
import {
  DocumentPreviewItem,
  closeDocumentPreview,
  getDocumentPreviewState,
  subscribeDocumentPreview,
} from "../../utils/documentPreviewStore";
import {
  downloadAuthenticatedDriveFile,
  extractGoogleDriveFileId,
  fetchAuthenticatedDriveBlob,
  isProtectedDriveUrl,
} from "../../utils/apiAuthClient";

if (typeof window !== "undefined" && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

type PreviewKind = "loading" | "pdf" | "image" | "unsupported" | "error";

const MIME_EXTENSION_MAP: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/bmp": ".bmp",
  "image/svg+xml": ".svg",
  "image/avif": ".avif",
  "image/heic": ".heic",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/x-hwp": ".hwp",
  "application/haansofthwp": ".hwp",
  "application/vnd.hancom.hwp": ".hwp",
  "application/vnd.hancom.hwpx": ".hwpx",
  "application/zip": ".zip",
  "text/csv": ".csv",
  "text/plain": ".txt",
};

function looksLikeRandomDriveId(str: string): boolean {
  const s = str.trim();
  if (!s || s.includes(".") || s.includes(" ") || s.includes("/")) return false;
  return /^[a-zA-Z0-9_-]{20,}$/.test(s);
}

function sanitizeDisplayName(candidate?: string | null): string | undefined {
  if (!candidate) return undefined;
  const trimmed = candidate.trim();
  if (!trimmed) return undefined;
  if (/^(blob:|data:|https?:\/\/|\/api\/)/i.test(trimmed)) return undefined;
  if (looksLikeRandomDriveId(trimmed)) return undefined;
  return trimmed;
}

function extractCleanNameFromUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (/^(blob:|data:)/i.test(trimmed)) return undefined;
  if (isProtectedDriveUrl(trimmed) || extractGoogleDriveFileId(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed, typeof window !== "undefined" ? window.location.origin : "http://localhost");
    const lastSeg = parsed.pathname.split("/").filter(Boolean).pop();
    if (!lastSeg) return undefined;
    const decoded = decodeURIComponent(lastSeg);
    if (!decoded.includes(".")) return undefined;
    return sanitizeDisplayName(decoded);
  } catch {
    return undefined;
  }
}

function ensureExtension(fileName: string, mimeType?: string): string {
  const clean = fileName.replace(/[\\/:*?"<>|]+/g, "_").trim() || "document";
  if (/\.[a-zA-Z0-9]{2,6}$/.test(clean)) return clean;
  const normalizedMime = (mimeType || "").split(";")[0].trim().toLowerCase();
  const ext = MIME_EXTENSION_MAP[normalizedMime];
  return ext ? `${clean}${ext}` : clean;
}

async function sniffBlobMime(blob: Blob): Promise<string | undefined> {
  try {
    const headerBuf = await blob.slice(0, 32).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    if (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    ) {
      return "application/pdf";
    }
    if (
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return "image/png";
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
    if (
      bytes.length >= 4 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    ) {
      return "image/gif";
    }
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return "image/webp";
    }
    if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
      return "image/bmp";
    }
    const textHead = new TextDecoder("utf-8", { fatal: false }).decode(bytes).trimStart();
    if (textHead.startsWith("<svg") || (textHead.startsWith("<?xml") && textHead.includes("svg"))) {
      return "image/svg+xml";
    }
  } catch {
    // ignore sniffing error
  }
  return undefined;
}

function detectPreviewKind(mimeType?: string, fileName?: string): "pdf" | "image" | "unsupported" {
  const mime = (mimeType || "").split(";")[0].trim().toLowerCase();
  const name = (fileName || "").trim().toLowerCase();

  if (mime === "application/pdf" || /\.pdf$/i.test(name)) {
    return "pdf";
  }
  if (
    mime.startsWith("image/") ||
    /\.(jpe?g|png|gif|webp|bmp|svg|avif|ico)$/i.test(name)
  ) {
    return "image";
  }
  return "unsupported";
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }, 15000);
}

/**
 * Prints an ordered list of image data URLs / blob URLs fitted cleanly to A4 pages
 * via a hidden iframe so ONLY the document prints (never the app chrome).
 */
async function printImagePagesA4(pageImageUrls: string[], title: string): Promise<void> {
  if (pageImageUrls.length === 0) return;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const cleanup = () => {
    try {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    } catch {
      // ignore
    }
  };

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      cleanup();
      return;
    }

    const escapedTitle = title
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

    const pagesHtml = pageImageUrls
      .map(
        (src, idx) =>
          `<div class="print-page"><img src="${src}" alt="page-${idx + 1}" /></div>`
      )
      .join("");

    doc.open();
    doc.write(`<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <title>${escapedTitle}</title>
  <style>
    @page {
      size: A4;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      width: 210mm;
    }
    .print-page {
      width: 210mm;
      height: 297mm;
      padding: 4mm;
      display: flex;
      align-items: center;
      justify-content: center;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
      background: #ffffff;
    }
    .print-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .print-page img {
      max-width: 100%;
      max-height: 100%;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
    }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`);
    doc.close();

    // Wait for all images inside iframe to fully decode before printing
    const imgs = Array.from(doc.querySelectorAll("img"));
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
              resolve();
              return;
            }
            const done = () => resolve();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            setTimeout(done, 5000);
          })
      )
    );

    await new Promise<void>((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        resolve();
      };
      win.addEventListener("afterprint", finish, { once: true });
      win.focus();
      win.print();
      // Fallback cleanup for browsers that do not reliably fire afterprint on iframes
      setTimeout(finish, 120000);
    });
  } finally {
    setTimeout(cleanup, 500);
  }
}

async function renderRotatedImageToDataUrl(imageSrc: string, rotation: number): Promise<string> {
  if (rotation % 360 === 0) return imageSrc;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const rad = ((rotation % 360) * Math.PI) / 180;
        const swap = Math.abs(rotation % 180) === 90;
        const w = swap ? img.naturalHeight : img.naturalWidth;
        const h = swap ? img.naturalWidth : img.naturalHeight;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(imageSrc);
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(rad);
        ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
        resolve(canvas.toDataURL("image/png"));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => resolve(imageSrc);
    img.src = imageSrc;
  });
}

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  totalPages: number;
  targetWidth: number;
  rotation: number;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = React.memo(
  ({ pdfDoc, pageNumber, totalPages, targetWidth, rotation }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);

    useEffect(() => {
      let cancelled = false;
      let renderTask: pdfjsLib.RenderTask | null = null;

      (async () => {
        try {
          const page = await pdfDoc.getPage(pageNumber);
          if (cancelled) return;

          const baseRotation = (page.rotate + rotation) % 360;
          const baseViewport = page.getViewport({ scale: 1, rotation: baseRotation });
          const cssScale = Math.max(0.2, targetWidth / baseViewport.width);
          const displayViewport = page.getViewport({ scale: cssScale, rotation: baseRotation });

          const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
          const renderViewport = page.getViewport({
            scale: cssScale * dpr,
            rotation: baseRotation,
          });

          setDimensions({
            width: Math.round(displayViewport.width),
            height: Math.round(displayViewport.height),
          });

          const canvas = canvasRef.current;
          if (!canvas || cancelled) return;

          const ctx = canvas.getContext("2d");
          if (!ctx) return;

          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));
          canvas.style.width = `${Math.round(displayViewport.width)}px`;
          canvas.style.height = `${Math.round(displayViewport.height)}px`;

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          renderTask = page.render({
            canvasContext: ctx,
            viewport: renderViewport,
            canvas,
          });

          await renderTask.promise;
        } catch (err: any) {
          if (err?.name !== "RenderingCancelledException" && !cancelled) {
            console.error(`[UnifiedDocumentPreviewModal] PDF page ${pageNumber} render failed:`, err);
          }
        }
      })();

      return () => {
        cancelled = true;
        if (renderTask) {
          try {
            renderTask.cancel();
          } catch {
            // ignore
          }
        }
      };
    }, [pdfDoc, pageNumber, targetWidth, rotation]);

    return (
      <div className="flex flex-col items-center gap-2 shrink-0">
        <div
          className="bg-white shadow-2xl ring-1 ring-black/20 overflow-hidden"
          style={
            dimensions
              ? { width: dimensions.width, height: dimensions.height }
              : { width: Math.round(targetWidth), minHeight: Math.round(targetWidth * 1.414) }
          }
        >
          <canvas ref={canvasRef} className="block" />
        </div>
        {totalPages > 1 && (
          <span className="text-[11px] font-medium text-neutral-400 select-none">
            {pageNumber} / {totalPages}쪽
          </span>
        )}
      </div>
    );
  }
);

PdfPageCanvas.displayName = "PdfPageCanvas";

export interface UnifiedDocumentPreviewModalProps {
  isOpen: boolean;
  items: DocumentPreviewItem[];
  initialIndex?: number;
  currentIndex?: number;
  onIndexChange?: (newIndex: number) => void;
  onClose: () => void;
}

export const UnifiedDocumentPreviewModal: React.FC<UnifiedDocumentPreviewModalProps> = ({
  isOpen,
  items,
  initialIndex = 0,
  currentIndex: controlledIndex,
  onIndexChange,
  onClose,
}) => {
  const [internalIndex, setInternalIndex] = useState(initialIndex);
  const activeIndex =
    typeof controlledIndex === "number"
      ? Math.max(0, Math.min(controlledIndex, Math.max(0, items.length - 1)))
      : Math.max(0, Math.min(internalIndex, Math.max(0, items.length - 1)));

  useEffect(() => {
    if (isOpen && typeof controlledIndex !== "number") {
      setInternalIndex(Math.max(0, Math.min(initialIndex, Math.max(0, items.length - 1))));
    }
  }, [isOpen, initialIndex, items.length, controlledIndex]);

  const setActiveIndex = useCallback(
    (next: number) => {
      if (items.length <= 1) return;
      const wrapped = ((next % items.length) + items.length) % items.length;
      if (onIndexChange) {
        onIndexChange(wrapped);
      } else {
        setInternalIndex(wrapped);
      }
    },
    [items.length, onIndexChange]
  );

  const currentItem = items[activeIndex];

  const [kind, setKind] = useState<PreviewKind>("loading");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [resolvedName, setResolvedName] = useState<string>("서류 미리보기");
  const [resolvedMime, setResolvedMime] = useState<string>("");
  const [loadedBlob, setLoadedBlob] = useState<Blob | null>(null);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [imageNaturalSize, setImageNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfNumPages, setPdfNumPages] = useState<number>(0);

  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 960, h: 720 });

  // Panning state for zoomed content
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });
  const [isDraggingPan, setIsDraggingPan] = useState(false);

  // Two-finger pinch state
  const pinchStateRef = useRef<{ initialDistance: number; initialZoom: number } | null>(null);

  // Measure viewport container
  useEffect(() => {
    if (!isOpen) return;
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: rect.width, h: rect.height });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isOpen]);

  // Reset zoom/rotation when switching files or opening
  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setImageNaturalSize(null);
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
      viewportRef.current.scrollLeft = 0;
    }
  }, [activeIndex, isOpen, currentItem]);

  // Load current item blob / PDF / image
  useEffect(() => {
    if (!isOpen || !currentItem) return;

    const controller = new AbortController();
    let cancelled = false;
    let createdObjectUrl: string | null = null;
    let loadedPdfDoc: pdfjsLib.PDFDocumentProxy | null = null;

    setKind("loading");
    setErrorMessage("");
    setLoadedBlob(null);
    setImageSrc(null);
    setPdfDoc(null);
    setPdfNumPages(0);

    const initialName =
      sanitizeDisplayName(currentItem.name) ||
      (currentItem.blob instanceof File ? sanitizeDisplayName(currentItem.blob.name) : undefined) ||
      extractCleanNameFromUrl(currentItem.url) ||
      "서류 미리보기";
    setResolvedName(initialName);
    setResolvedMime(currentItem.mimeType || "");

    const load = async () => {
      try {
        let blob: Blob | null = null;
        let fetchedMime = currentItem.mimeType || "";
        let fetchedFileName: string | undefined;

        const driveId =
          currentItem.driveFileId ||
          extractGoogleDriveFileId(currentItem.url) ||
          (currentItem.fallbackUrl ? extractGoogleDriveFileId(currentItem.fallbackUrl) : null);

        if (currentItem.blob) {
          blob = currentItem.blob;
          fetchedMime = fetchedMime || blob.type || "";
          if (blob instanceof File) {
            fetchedFileName = sanitizeDisplayName(blob.name);
          }
        } else if (driveId || isProtectedDriveUrl(currentItem.url)) {
          const target = isProtectedDriveUrl(currentItem.url) ? currentItem.url! : driveId!;
          const result = await fetchAuthenticatedDriveBlob(target, controller.signal);
          blob = result.blob;
          fetchedMime = result.contentType || fetchedMime || blob.type || "";
          fetchedFileName = sanitizeDisplayName(result.fileName);
        } else if (currentItem.url) {
          const rawUrl = currentItem.url.trim();
          if (rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) {
            const res = await fetch(rawUrl, { signal: controller.signal });
            blob = await res.blob();
            fetchedMime = fetchedMime || blob.type || "";
          } else {
            // Try direct fetch; if cross-origin image blocks CORS, fall back to direct <img>
            try {
              const res = await fetch(rawUrl, { signal: controller.signal });
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              blob = await res.blob();
              fetchedMime =
                (res.headers.get("content-type") || "").split(";")[0].trim() ||
                fetchedMime ||
                blob.type ||
                "";
            } catch (fetchErr) {
              if (cancelled || controller.signal.aborted) return;
              const guessedKind = detectPreviewKind(fetchedMime, initialName);
              if (guessedKind === "image") {
                setImageSrc(rawUrl);
                setKind("image");
                return;
              }
              throw fetchErr;
            }
          }
        } else {
          throw new Error("미리볼 파일 정보가 없습니다.");
        }

        if (cancelled) return;

        const finalName =
          sanitizeDisplayName(currentItem.name) ||
          fetchedFileName ||
          extractCleanNameFromUrl(currentItem.url) ||
          "서류 미리보기";

        let effectiveMime = fetchedMime;
        if (blob) {
          const sniffed = await sniffBlobMime(blob);
          if (cancelled) return;
          if (sniffed) {
            effectiveMime = sniffed;
          } else if (!effectiveMime && blob.type) {
            effectiveMime = blob.type;
          }
        }

        setResolvedName(finalName);
        setResolvedMime(effectiveMime);
        setLoadedBlob(blob);

        if (currentItem.downloadOnly) {
          setKind("unsupported");
          return;
        }

        const detected = detectPreviewKind(effectiveMime, finalName);

        if (detected === "pdf" && blob) {
          const arrayBuffer = await blob.arrayBuffer();
          if (cancelled) return;
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const doc = await loadingTask.promise;
          if (cancelled) {
            doc.destroy().catch(() => {});
            return;
          }
          loadedPdfDoc = doc;
          setPdfDoc(doc);
          setPdfNumPages(doc.numPages);
          setKind("pdf");
          return;
        }

        if (detected === "image" && blob) {
          createdObjectUrl = URL.createObjectURL(blob);
          setImageSrc(createdObjectUrl);
          setKind("image");
          return;
        }

        setKind("unsupported");
      } catch (err: any) {
        if (cancelled || controller.signal.aborted) return;
        console.error("[UnifiedDocumentPreviewModal] load error:", err);
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "파일을 불러오지 못했습니다."
        );
        setKind("error");
      }
    };

    load();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdObjectUrl) {
        try {
          URL.revokeObjectURL(createdObjectUrl);
        } catch {
          // ignore
        }
      }
      if (loadedPdfDoc) {
        loadedPdfDoc.destroy().catch(() => {});
      }
    };
  }, [isOpen, currentItem]);

  // Keyboard shortcuts (capture phase so Esc closes ONLY this preview modal)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (items.length > 1) {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          setActiveIndex(activeIndex - 1);
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          setActiveIndex(activeIndex + 1);
          return;
        }
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
        } else if (e.key === "-") {
          e.preventDefault();
          setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))));
        } else if (e.key === "0") {
          e.preventDefault();
          setZoom(1);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, onClose, items.length, activeIndex, setActiveIndex]);

  // Ctrl+Wheel zoom inside viewport
  useEffect(() => {
    if (!isOpen) return;
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = -e.deltaY * 0.0025;
        setZoom((prev) => {
          const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev + delta));
          return Math.round(next * 100) / 100;
        });
      }
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [isOpen]);

  // Touch two-finger pinch zoom
  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStateRef.current = {
        initialDistance: Math.hypot(dx, dy) || 1,
        initialZoom: zoom,
      };
    }
  }, [zoom]);

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStateRef.current) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / pinchStateRef.current.initialDistance;
      const next = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, pinchStateRef.current.initialZoom * ratio)
      );
      setZoom(Math.round(next * 100) / 100);
    }
  }, []);

  const handleTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current = null;
    }
  }, []);

  // Mouse drag-to-pan when zoomed in
  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || zoom <= 1) return;
    const el = viewportRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
    setIsDraggingPan(true);
  }, [zoom]);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const el = viewportRef.current;
    if (!el) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    el.scrollLeft = dragStateRef.current.scrollLeft - dx;
    el.scrollTop = dragStateRef.current.scrollTop - dy;
  }, []);

  const handleMouseUp = useCallback(() => {
    if (dragStateRef.current.active) {
      dragStateRef.current.active = false;
      setIsDraggingPan(false);
    }
  }, []);

  const handleZoomOut = () => {
    setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - ZOOM_STEP) * 100) / 100));
  };

  const handleZoomIn = () => {
    setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + ZOOM_STEP) * 100) / 100));
  };

  const handleFit = () => {
    setZoom(1);
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
      viewportRef.current.scrollLeft = 0;
    }
  };

  const handleRotate = () => {
    setRotation((r) => (r + 90) % 360);
  };

  const downloadFileName = useMemo(
    () => ensureExtension(resolvedName, resolvedMime || loadedBlob?.type),
    [resolvedName, resolvedMime, loadedBlob?.type]
  );

  const handleDownload = useCallback(async () => {
    if (!currentItem || isDownloading) return;
    setIsDownloading(true);
    try {
      if (loadedBlob) {
        triggerBlobDownload(loadedBlob, downloadFileName);
        return;
      }
      const driveId =
        currentItem.driveFileId ||
        extractGoogleDriveFileId(currentItem.url) ||
        (currentItem.fallbackUrl ? extractGoogleDriveFileId(currentItem.fallbackUrl) : null);

      if (driveId || isProtectedDriveUrl(currentItem.url)) {
        await downloadAuthenticatedDriveFile(
          driveId || currentItem.url,
          downloadFileName,
          currentItem.fallbackUrl
        );
        return;
      }

      if (currentItem.url) {
        const res = await fetch(currentItem.url);
        const blob = await res.blob();
        triggerBlobDownload(blob, downloadFileName);
      }
    } catch (err) {
      console.error("[UnifiedDocumentPreviewModal] download failed:", err);
    } finally {
      setIsDownloading(false);
    }
  }, [currentItem, isDownloading, loadedBlob, downloadFileName]);

  const handlePrint = useCallback(async () => {
    if (isPrinting) return;
    if (kind !== "pdf" && kind !== "image") return;

    setIsPrinting(true);
    try {
      if (kind === "pdf" && pdfDoc) {
        const pageDataUrls: string[] = [];
        for (let pageNo = 1; pageNo <= pdfDoc.numPages; pageNo++) {
          const page = await pdfDoc.getPage(pageNo);
          const pageRotation = (page.rotate + rotation) % 360;
          const viewport = page.getViewport({ scale: 2.0, rotation: pageRotation });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport, canvas }).promise;
            pageDataUrls.push(canvas.toDataURL("image/png"));
          }
        }
        await printImagePagesA4(pageDataUrls, downloadFileName);
      } else if (kind === "image" && imageSrc) {
        const printableSrc = await renderRotatedImageToDataUrl(imageSrc, rotation);
        await printImagePagesA4([printableSrc], downloadFileName);
      }
    } catch (err) {
      console.error("[UnifiedDocumentPreviewModal] print failed:", err);
    } finally {
      setIsPrinting(false);
    }
  }, [isPrinting, kind, pdfDoc, rotation, imageSrc, downloadFileName]);

  // Compute fitted image display box (accounts for 90°/270° rotation!)
  const imageLayout = useMemo(() => {
    const padX = 48;
    const padY = 48;
    const availW = Math.max(200, viewportSize.w - padX);
    const availH = Math.max(200, viewportSize.h - padY);

    if (!imageNaturalSize) {
      return {
        wrapperW: Math.round(availW * zoom),
        wrapperH: Math.round(availH * zoom),
        imgW: undefined as number | undefined,
        imgH: undefined as number | undefined,
      };
    }

    const swapped = rotation % 180 !== 0;
    const effW = swapped ? imageNaturalSize.h : imageNaturalSize.w;
    const effH = swapped ? imageNaturalSize.w : imageNaturalSize.h;

    const fitScale = Math.min(availW / effW, availH / effH, 1.5);
    const baseImgW = imageNaturalSize.w * fitScale;
    const baseImgH = imageNaturalSize.h * fitScale;

    const scaledImgW = Math.round(baseImgW * zoom);
    const scaledImgH = Math.round(baseImgH * zoom);

    return {
      wrapperW: swapped ? scaledImgH : scaledImgW,
      wrapperH: swapped ? scaledImgW : scaledImgH,
      imgW: scaledImgW,
      imgH: scaledImgH,
    };
  }, [viewportSize.w, viewportSize.h, imageNaturalSize, rotation, zoom]);

  // Compute fitted PDF base page width
  const pdfTargetWidth = useMemo(() => {
    const fitBaseWidth = Math.min(Math.max(280, viewportSize.w - 64), 900);
    return Math.round(fitBaseWidth * zoom);
  }, [viewportSize.w, zoom]);

  if (!isOpen || !currentItem) return null;

  const hasMultiple = items.length > 1;
  const canDownload = currentItem.allowDownload !== false;
  const isRenderable = kind === "pdf" || kind === "image";

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex flex-col bg-neutral-950/92 backdrop-blur-sm select-none"
      role="dialog"
      aria-modal="true"
      aria-label={resolvedName}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Top Unified Toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 h-14 bg-neutral-900/95 border-b border-white/10 shrink-0 text-white">
        {/* Left: Filename + multi-file nav + PDF page count */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {kind === "image" ? (
            <ImageIcon size={18} className="text-sky-400 shrink-0" />
          ) : (
            <FileText size={18} className="text-blue-400 shrink-0" />
          )}
          <div className="min-w-0 flex flex-col">
            <span className="text-sm font-semibold truncate" title={resolvedName}>
              {resolvedName}
            </span>
            {currentItem.subtitle && (
              <span className="text-[11px] text-neutral-400 truncate">
                {currentItem.subtitle}
              </span>
            )}
          </div>

          {hasMultiple && (
            <div className="flex items-center gap-1 ml-2 shrink-0 bg-white/10 rounded-lg px-1.5 py-0.5">
              <button
                type="button"
                onClick={() => setActiveIndex(activeIndex - 1)}
                className="p-1 rounded hover:bg-white/15 text-neutral-200 hover:text-white transition-colors cursor-pointer"
                title="이전 파일 (←)"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-xs font-medium px-1 tabular-nums text-neutral-200">
                {activeIndex + 1} / {items.length}
              </span>
              <button
                type="button"
                onClick={() => setActiveIndex(activeIndex + 1)}
                className="p-1 rounded hover:bg-white/15 text-neutral-200 hover:text-white transition-colors cursor-pointer"
                title="다음 파일 (→)"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}

          {kind === "pdf" && pdfNumPages > 0 && (
            <span className="hidden md:inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded bg-white/10 text-neutral-300 shrink-0">
              총 {pdfNumPages}쪽
            </span>
          )}
        </div>

        {/* Center/Right: Zoom, Fit, Rotate, Download, Print, Close */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {isRenderable && (
            <>
              <div className="flex items-center gap-0.5 bg-white/8 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={zoom <= MIN_ZOOM}
                  className="p-1.5 rounded-md hover:bg-white/15 disabled:opacity-35 text-neutral-200 hover:text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
                  title="축소 (Ctrl + -)"
                >
                  <ZoomOut size={16} />
                </button>
                <span className="text-xs font-semibold w-12 text-center tabular-nums text-neutral-100">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={zoom >= MAX_ZOOM}
                  className="p-1.5 rounded-md hover:bg-white/15 disabled:opacity-35 text-neutral-200 hover:text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
                  title="확대 (Ctrl + +)"
                >
                  <ZoomIn size={16} />
                </button>
              </div>

              <button
                type="button"
                onClick={handleFit}
                className="px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-neutral-100 transition-colors cursor-pointer flex items-center gap-1"
                title="화면 맞춤 (Ctrl + 0)"
              >
                <Maximize2 size={14} className="hidden sm:inline" />
                <span>맞춤</span>
              </button>

              <button
                type="button"
                onClick={handleRotate}
                className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-neutral-100 transition-colors cursor-pointer flex items-center gap-1"
                title="90° 회전"
              >
                <RotateCw size={15} />
                <span className="hidden lg:inline">회전</span>
              </button>

              <div className="w-px h-5 bg-white/15 mx-0.5 sm:mx-1" />
            </>
          )}

          {canDownload && (
            <button
              type="button"
              onClick={handleDownload}
              disabled={isDownloading}
              title="다운로드"
              aria-label="다운로드"
              className="flex items-center justify-center p-2 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              {isDownloading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Download size={16} />
              )}
            </button>
          )}

          {isRenderable && (
            <button
              type="button"
              onClick={handlePrint}
              disabled={isPrinting}
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
              title="A4 인쇄"
            >
              {isPrinting ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Printer size={15} />
              )}
              <span className="hidden sm:inline">
                {isPrinting ? "인쇄 준비 중..." : "인쇄"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="ml-0.5 p-1.5 rounded-lg text-neutral-300 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            title="닫기 (ESC)"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Main Content Stage */}
      <div className="relative flex-1 min-h-0 flex">
        {hasMultiple && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveIndex(activeIndex - 1);
            }}
            className="hidden sm:flex items-center justify-center absolute left-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-black/50 hover:bg-black/75 text-white border border-white/15 transition-colors cursor-pointer"
            title="이전 파일 (←)"
          >
            <ChevronLeft size={26} />
          </button>
        )}

        <div
          ref={viewportRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`flex-1 min-h-0 overflow-auto touch-pan-x touch-pan-y ${
            zoom > 1 ? (isDraggingPan ? "cursor-grabbing" : "cursor-grab") : ""
          }`}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {kind === "loading" && (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-neutral-300 p-8">
              <Loader2 size={36} className="animate-spin text-blue-400" />
              <p className="text-sm font-medium">파일을 불러오는 중...</p>
            </div>
          )}

          {kind === "error" && (
            <div className="w-full h-full flex flex-col items-center justify-center gap-4 text-neutral-200 p-8 text-center">
              <div className="w-16 h-16 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                <AlertCircle size={32} />
              </div>
              <div className="space-y-1 max-w-md">
                <p className="text-base font-bold">{resolvedName}</p>
                <p className="text-sm text-neutral-400">
                  {errorMessage || "파일을 불러오지 못했습니다."}
                </p>
              </div>
              {canDownload && (
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Download size={16} />
                  다운로드 시도
                </button>
              )}
            </div>
          )}

          {kind === "unsupported" && (
            <div className="w-full h-full flex flex-col items-center justify-center gap-5 text-white p-8 text-center">
              <div className="w-20 h-20 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center text-blue-400">
                <FileText size={40} />
              </div>
              <div className="space-y-1.5 max-w-md">
                <p className="text-base font-bold break-all">{resolvedName}</p>
                <p className="text-sm text-neutral-300">
                  {currentItem.downloadOnly
                    ? "미리보기가 비활성화된 서식입니다."
                    : "이 파일 형식은 미리보기를 지원하지 않습니다."}
                </p>
                <p className="text-xs text-neutral-400">
                  아래 버튼을 눌러 파일을 다운로드해 확인해 주세요.
                </p>
              </div>
              {canDownload && (
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  title="다운로드"
                  aria-label="다운로드"
                  className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                >
                  {isDownloading ? (
                    <Loader2 size={20} className="animate-spin" />
                  ) : (
                    <Download size={20} />
                  )}
                </button>
              )}
            </div>
          )}

          {kind === "image" && imageSrc && (
            <div
              className="w-fit min-w-full min-h-full flex p-6"
              onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
              }}
            >
              <div
                className="relative m-auto flex items-center justify-center shrink-0"
                style={
                  imageNaturalSize
                    ? { width: imageLayout.wrapperW, height: imageLayout.wrapperH }
                    : undefined
                }
              >
                <img
                  src={imageSrc}
                  alt={resolvedName}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setImageNaturalSize({
                        w: img.naturalWidth,
                        h: img.naturalHeight,
                      });
                    }
                  }}
                  onError={() => {
                    setErrorMessage("이미지를 표시할 수 없습니다.");
                    setKind("error");
                  }}
                  className="block rounded-lg shadow-2xl select-none max-w-none"
                  style={
                    imageNaturalSize && imageLayout.imgW && imageLayout.imgH
                      ? {
                          width: imageLayout.imgW,
                          height: imageLayout.imgH,
                          transform: rotation ? `rotate(${rotation}deg)` : undefined,
                          transition: isDraggingPan ? "none" : "transform 150ms ease",
                        }
                      : {
                          maxWidth: "calc(100vw - 64px)",
                          maxHeight: "calc(100vh - 120px)",
                          objectFit: "contain",
                        }
                  }
                />
              </div>
            </div>
          )}

          {kind === "pdf" && pdfDoc && pdfNumPages > 0 && (
            <div
              className="w-fit min-w-full min-h-full flex py-6 px-4 sm:px-8"
              onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
              }}
            >
              <div className="m-auto flex flex-col items-center gap-5 shrink-0">
                {Array.from({ length: pdfNumPages }, (_, idx) => (
                  <PdfPageCanvas
                    key={`${activeIndex}-${idx + 1}`}
                    pdfDoc={pdfDoc}
                    pageNumber={idx + 1}
                    totalPages={pdfNumPages}
                    targetWidth={pdfTargetWidth}
                    rotation={rotation}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {hasMultiple && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveIndex(activeIndex + 1);
            }}
            className="hidden sm:flex items-center justify-center absolute right-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-black/50 hover:bg-black/75 text-white border border-white/15 transition-colors cursor-pointer"
            title="다음 파일 (→)"
          >
            <ChevronRight size={26} />
          </button>
        )}
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};

/**
 * Global host mounted once at the root of App.tsx to serve openDocumentPreview() calls.
 */
export const UnifiedDocumentPreviewHost: React.FC = () => {
  const [state, setState] = useState(() => getDocumentPreviewState());

  useEffect(() => {
    return subscribeDocumentPreview(setState);
  }, []);

  return (
    <UnifiedDocumentPreviewModal
      isOpen={state.isOpen}
      items={state.items}
      initialIndex={state.initialIndex}
      onClose={closeDocumentPreview}
    />
  );
};

export default UnifiedDocumentPreviewModal;
