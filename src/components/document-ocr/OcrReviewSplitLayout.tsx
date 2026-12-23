import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  FileText,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Hand,
  Maximize2,
  Loader2,
  AlertCircle,
  RefreshCw,
  X,
  Save,
} from "lucide-react";
import { cn } from "../../lib/utils";
import { OcrBox2D } from "../../types/ocr";

export interface OcrViewerImage {
  id: string;
  url: string;
  label?: string;
  fileName?: string;
}

export interface OcrHighlightBox {
  fieldKey: string;
  label: string;
  valuePreview?: string;
  imageIndex: number;
  box_2d: OcrBox2D; // [ymin, xmin, ymax, xmax] 0~1000
}

export interface OcrReviewSplitLayoutProps {
  images: OcrViewerImage[];
  activeImageIndex: number;
  onActiveImageIndexChange: (index: number) => void;
  boxes: OcrHighlightBox[];
  activeFieldKey: string | null;
  hoveredFieldKey?: string | null;
  onSelectField: (fieldKey: string, source: "box" | "field") => void;
  onHoverField?: (fieldKey: string | null) => void;
  isRecognizing?: boolean;
  recognizingTitle?: string;
  recognizingMessage?: string;
  recognizingProgress?: number;
  errorOverlay?: {
    title: string;
    message: string;
    onRetry?: () => void;
    retryLabel?: string;
  } | null;
  toolbarLeftExtra?: React.ReactNode;
  rightPaneHeader?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared split OCR review viewer used identically across:
 * - ResidenceCardUploadModal
 * - OcrReviewModal (Passport)
 * - WorkChecklistUploadOcrModal (Checklist)
 *
 * Desktop: Left image pane (45%) + Right scrollable input list (55%).
 * Mobile: Fixed/pinned image pane on top + scrollable input list below.
 */
export const OcrReviewSplitLayout: React.FC<OcrReviewSplitLayoutProps> = ({
  images,
  activeImageIndex,
  onActiveImageIndexChange,
  boxes,
  activeFieldKey,
  hoveredFieldKey = null,
  onSelectField,
  onHoverField,
  isRecognizing = false,
  recognizingTitle = "문서 분석 중...",
  recognizingMessage,
  recognizingProgress,
  errorOverlay,
  toolbarLeftExtra,
  rightPaneHeader,
  children,
}) => {
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [isPanActive, setIsPanActive] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isFullscreenOpen, setIsFullscreenOpen] = useState<boolean>(false);
  const [modalZoom, setModalZoom] = useState<number>(1);
  const [modalPanActive, setModalPanActive] = useState<boolean>(false);
  const [isModalDragging, setIsModalDragging] = useState<boolean>(false);

  const viewerContainerRef = useRef<HTMLDivElement | null>(null);
  const rightScrollRef = useRef<HTMLDivElement | null>(null);
  const boxRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number }>({
    x: 0,
    y: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });
  const modalViewerRef = useRef<HTMLDivElement | null>(null);
  const modalDragStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number }>({
    x: 0,
    y: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  const safeIndex = images.length > 0 ? Math.min(Math.max(0, activeImageIndex), images.length - 1) : 0;
  const activeImage = images[safeIndex] || null;
  const activeImageBoxes = boxes.filter((b) => b.imageIndex === safeIndex);

  // When activeFieldKey changes, switch to its image page (if different) and scroll the box into view
  useEffect(() => {
    if (!activeFieldKey) return;
    const targetBox = boxes.find((b) => b.fieldKey === activeFieldKey);
    if (!targetBox) return;

    if (targetBox.imageIndex !== safeIndex && targetBox.imageIndex >= 0 && targetBox.imageIndex < images.length) {
      onActiveImageIndexChange(targetBox.imageIndex);
    }

    const timer = window.setTimeout(() => {
      const boxEl = boxRefs.current[activeFieldKey];
      const container = viewerContainerRef.current;
      if (boxEl && container) {
        const boxRect = boxEl.getBoundingClientRect();
        const contRect = container.getBoundingClientRect();
        const deltaTop = boxRect.top - contRect.top - (contRect.height - boxRect.height) / 2;
        const deltaLeft = boxRect.left - contRect.left - (contRect.width - boxRect.width) / 2;
        container.scrollBy({
          top: deltaTop,
          left: deltaLeft,
          behavior: "smooth",
        });
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [activeFieldKey, safeIndex, boxes, images.length, onActiveImageIndexChange]);

  const handleBoxClick = (fieldKey: string) => {
    onSelectField(fieldKey, "box");
    const rowEl =
      rightScrollRef.current?.querySelector(`#ocr-field-row-${CSS.escape(fieldKey)}`) ||
      document.getElementById(`ocr-field-row-${fieldKey}`);
    if (rowEl instanceof HTMLElement) {
      rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
      const input = rowEl.querySelector("input:not([type='radio']):not([type='checkbox']), textarea");
      if (input instanceof HTMLElement) {
        window.setTimeout(() => {
          try {
            input.focus({ preventScroll: true });
          } catch {
            input.focus();
          }
        }, 120);
      }
    }
  };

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

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left Pane (Top-pinned on mobile): Interactive Document Image Viewer with Yellow Bounding Boxes */}
      <div className="w-full lg:w-[45%] h-[270px] sm:h-[320px] lg:h-auto bg-neutral-900 border-b lg:border-b-0 lg:border-r border-neutral-800 flex flex-col relative overflow-hidden shrink-0">
        {/* Viewer Controls Toolbar */}
        <div className="px-3 py-2 bg-neutral-900/95 backdrop-blur-sm border-b border-neutral-800 flex items-center justify-between gap-2 text-xs text-neutral-300 z-10 shrink-0">
          <div className="flex items-center gap-2 font-medium min-w-0">
            <FileText size={14} className="text-amber-400 shrink-0" />
            <span className="truncate max-w-[110px] sm:max-w-[160px]" title={activeImage?.fileName || activeImage?.label}>
              {activeImage?.fileName || activeImage?.label || "업로드 문서"}
            </span>
            {toolbarLeftExtra}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setZoomLevel((prev) => Math.max(0.5, +(prev - 0.2).toFixed(2)))}
              className="p-1.5 hover:bg-neutral-800 rounded-lg transition-colors text-neutral-400 hover:text-neutral-100 cursor-pointer"
              title="축소"
              aria-label="축소"
            >
              <ZoomOut size={15} />
            </button>
            <span className="text-[11px] font-mono font-bold px-1 text-neutral-300 min-w-[40px] text-center">
              {Math.round(zoomLevel * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoomLevel((prev) => Math.min(3, +(prev + 0.2).toFixed(2)))}
              className="p-1.5 hover:bg-neutral-800 rounded-lg transition-colors text-neutral-400 hover:text-neutral-100 cursor-pointer"
              title="확대"
              aria-label="확대"
            >
              <ZoomIn size={15} />
            </button>
            <button
              type="button"
              onClick={() => setZoomLevel(1)}
              className="p-1.5 hover:bg-neutral-800 rounded-lg transition-colors text-neutral-400 hover:text-neutral-100 ml-0.5 cursor-pointer"
              title="원래 크기 (100%)"
              aria-label="원래 크기"
            >
              <RotateCw size={14} />
            </button>
            <button
              type="button"
              onClick={() => setIsPanActive((v) => !v)}
              className={cn(
                "p-1.5 rounded-lg transition-all border ml-0.5 cursor-pointer",
                isPanActive
                  ? "bg-amber-500 text-white border-amber-400 shadow-sm"
                  : "bg-neutral-800 text-neutral-400 hover:text-neutral-100 border-neutral-700 hover:bg-neutral-700"
              )}
              title="드래그 이동 모드"
              aria-label="드래그 이동 모드"
            >
              <Hand size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                setModalZoom(1);
                setModalPanActive(false);
                setIsFullscreenOpen(true);
              }}
              disabled={!activeImage?.url}
              className="p-1.5 hover:bg-neutral-800 rounded-lg transition-colors text-neutral-400 hover:text-neutral-100 ml-0.5 cursor-pointer disabled:opacity-40"
              title="크게 보기"
              aria-label="크게 보기"
            >
              <Maximize2 size={14} />
            </button>
          </div>
        </div>

        {/* Multi-image / Page / Side Switcher Tabs */}
        {images.length > 1 && (
          <div className="px-3 py-1.5 bg-neutral-900 border-b border-neutral-800 flex items-center gap-1.5 overflow-x-auto shrink-0 z-10">
            {images.map((img, idx) => {
              const isSelected = idx === safeIndex;
              const hasActiveBox = Boolean(
                activeFieldKey &&
                  boxes.some((b) => b.fieldKey === activeFieldKey && b.imageIndex === idx)
              );
              return (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => onActiveImageIndexChange(idx)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors border cursor-pointer flex items-center gap-1",
                    isSelected
                      ? "bg-amber-500 text-white border-amber-400"
                      : "bg-neutral-800 text-neutral-300 border-neutral-700 hover:bg-neutral-700"
                  )}
                >
                  <span>{img.label || `${idx + 1}페이지`}</span>
                  {hasActiveBox && !isSelected && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Scrollable Image Canvas + Yellow Bounding Box Overlay */}
        <div
          ref={viewerContainerRef}
          onMouseDown={handleViewerMouseDown}
          onMouseMove={handleViewerMouseMove}
          onMouseUp={handleViewerMouseUp}
          onMouseLeave={handleViewerMouseUp}
          className={cn(
            "flex-1 overflow-auto p-3 sm:p-4 flex items-start justify-center relative bg-neutral-950/70 select-none",
            isPanActive
              ? isDragging
                ? "cursor-grabbing"
                : "cursor-grab"
              : "cursor-default"
          )}
        >
          {activeImage?.url ? (
            <div
              className="relative shadow-2xl rounded-lg overflow-hidden border border-neutral-800 shrink-0 my-1"
              style={{
                width: `${zoomLevel * 100}%`,
                maxWidth: zoomLevel <= 1 ? "100%" : "none",
              }}
            >
              <img
                referrerPolicy="no-referrer"
                src={activeImage.url}
                alt={activeImage.label || "업로드 문서"}
                className="w-full h-auto block pointer-events-none select-none"
                draggable={false}
              />

              {/* Bounding Boxes Overlay */}
              {activeImageBoxes.map((b) => {
                const [ymin, xmin, ymax, xmax] = b.box_2d;
                const isFocused = activeFieldKey === b.fieldKey;
                const isHovered = hoveredFieldKey === b.fieldKey;
                const isCurrent = isFocused || isHovered;
                return (
                  <div
                    key={`${b.fieldKey}_${b.imageIndex}`}
                    ref={(el) => {
                      if (isFocused || !boxRefs.current[b.fieldKey]) {
                        boxRefs.current[b.fieldKey] = el;
                      }
                    }}
                    role="button"
                    tabIndex={-1}
                    onMouseEnter={() => onHoverField?.(b.fieldKey)}
                    onMouseLeave={() => onHoverField?.(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleBoxClick(b.fieldKey);
                    }}
                    style={{
                      top: `${ymin / 10}%`,
                      left: `${xmin / 10}%`,
                      width: `${(xmax - xmin) / 10}%`,
                      height: `${(ymax - ymin) / 10}%`,
                    }}
                    className={cn(
                      "absolute cursor-pointer transition-all duration-150 rounded border",
                      isCurrent
                        ? "bg-amber-400/35 border-amber-300 border-2 z-30 shadow-lg ring-2 ring-amber-400/40"
                        : "bg-transparent border-transparent hover:bg-amber-400/15 hover:border-amber-300/60 z-10"
                    )}
                    title={`${b.label}: ${b.valuePreview || "(공란)"}`}
                  />
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-neutral-500 text-xs gap-2">
              <FileText size={28} className="opacity-40" />
              <span>표시할 문서 이미지가 없습니다.</span>
            </div>
          )}
        </div>

        {/* Progress Overlay during recognition */}
        {isRecognizing && (
          <div className="absolute inset-0 bg-neutral-950/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 z-40 text-white select-none">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center mb-3 border border-amber-500/30">
              <Loader2 size={28} className="animate-spin text-amber-400" />
            </div>
            <p className="text-sm font-bold text-white text-center">{recognizingTitle}</p>
            {recognizingMessage && (
              <p className="text-xs text-neutral-300 mt-1 text-center">{recognizingMessage}</p>
            )}
            {typeof recognizingProgress === "number" && recognizingProgress > 0 && (
              <div className="w-44 h-1.5 bg-neutral-800 rounded-full overflow-hidden mt-3">
                <div
                  className="h-full bg-amber-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, recognizingProgress))}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* Error Overlay */}
        {errorOverlay && !isRecognizing && (
          <div className="absolute inset-0 bg-neutral-950/88 backdrop-blur-xs flex flex-col items-center justify-center p-6 z-40 text-white select-none">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center mb-3 border border-rose-500/30">
              <AlertCircle size={28} className="text-rose-400" />
            </div>
            <p className="text-sm font-bold text-white mb-1 text-center">{errorOverlay.title}</p>
            <p className="text-xs text-rose-200 text-center max-w-sm leading-relaxed mb-4">
              {errorOverlay.message}
            </p>
            {errorOverlay.onRetry && (
              <button
                type="button"
                onClick={errorOverlay.onRetry}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 transition-colors shadow-md cursor-pointer"
              >
                <RefreshCw size={14} />
                <span>{errorOverlay.retryLabel || "재인식"}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right Pane (Scrollable below on mobile): Fields Review & Edit */}
      <div className="flex-1 flex flex-col min-h-0 bg-neutral-50/50 dark:bg-neutral-900/50 overflow-hidden">
        <div ref={rightScrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
          {rightPaneHeader}
          {children}
        </div>
      </div>

      {/* Fullscreen Preview Lightbox */}
      {isFullscreenOpen &&
        activeImage?.url &&
        createPortal(
          <div
            className="fixed inset-0 z-[260] bg-black/92 backdrop-blur-sm flex flex-col"
            onClick={() => setIsFullscreenOpen(false)}
          >
            <div
              className="px-5 py-3 bg-neutral-900 border-b border-neutral-800 flex items-center justify-between shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="text-amber-400 shrink-0" size={18} />
                <span className="text-sm font-bold text-white truncate">
                  {activeImage.fileName || activeImage.label || "문서 원본"}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setModalZoom((prev) => Math.max(0.5, +(prev - 0.2).toFixed(2)))}
                  className="p-1.5 hover:bg-neutral-800 rounded-lg text-neutral-300 hover:text-white cursor-pointer"
                  title="축소"
                >
                  <ZoomOut size={17} />
                </button>
                <span className="text-xs font-mono font-bold text-amber-400 min-w-[44px] text-center">
                  {Math.round(modalZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setModalZoom((prev) => Math.min(3, +(prev + 0.2).toFixed(2)))}
                  className="p-1.5 hover:bg-neutral-800 rounded-lg text-neutral-300 hover:text-white cursor-pointer"
                  title="확대"
                >
                  <ZoomIn size={17} />
                </button>
                <button
                  type="button"
                  onClick={() => setModalZoom(1)}
                  className="p-1.5 hover:bg-neutral-800 rounded-lg text-neutral-300 hover:text-white cursor-pointer"
                  title="원래 크기 (100%)"
                >
                  <RotateCw size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setModalPanActive((v) => !v)}
                  className={cn(
                    "p-1.5 rounded-lg border cursor-pointer ml-1",
                    modalPanActive
                      ? "bg-amber-500 text-white border-amber-400"
                      : "bg-neutral-800 text-neutral-300 border-neutral-700 hover:bg-neutral-700"
                  )}
                  title="드래그 이동 모드"
                >
                  <Hand size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullscreenOpen(false)}
                  className="p-1.5 hover:bg-neutral-800 rounded-lg text-neutral-300 hover:text-white ml-2 cursor-pointer"
                  title="닫기"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div
              ref={modalViewerRef}
              onClick={(e) => e.stopPropagation()}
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
                "flex-1 overflow-auto p-6 flex items-start justify-center bg-neutral-950 select-none",
                modalPanActive
                  ? isModalDragging
                    ? "cursor-grabbing"
                    : "cursor-grab"
                  : "cursor-default"
              )}
            >
              <div
                className="relative shadow-2xl rounded-lg overflow-hidden border border-neutral-800 shrink-0 my-auto"
                style={{
                  width: `${modalZoom * 100}%`,
                  maxWidth: modalZoom <= 1 ? "960px" : "none",
                }}
              >
                <img
                  referrerPolicy="no-referrer"
                  src={activeImage.url}
                  alt={activeImage.label || "문서 확대 보기"}
                  className="w-full h-auto block pointer-events-none select-none"
                  draggable={false}
                />
                {activeImageBoxes.map((b) => {
                  if (b.fieldKey !== activeFieldKey) return null;
                  const [ymin, xmin, ymax, xmax] = b.box_2d;
                  return (
                    <div
                      key={`fs_${b.fieldKey}`}
                      style={{
                        top: `${ymin / 10}%`,
                        left: `${xmin / 10}%`,
                        width: `${(xmax - xmin) / 10}%`,
                        height: `${(ymax - ymin) / 10}%`,
                      }}
                      className="absolute bg-amber-400/35 border-amber-300 border-2 rounded pointer-events-none"
                    />
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export const NoLocationBadge: React.FC = () => (
  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 border border-neutral-200/70 dark:border-neutral-700/70 shrink-0">
    위치 없음
  </span>
);

export interface OcrReviewFooterProps {
  leftContent?: React.ReactNode;
  showReRecognize?: boolean;
  onReRecognize?: () => void;
  reRecognizeDisabled?: boolean;
  isRecognizing?: boolean;
  onCancel: () => void;
  cancelDisabled?: boolean;
  onSave: () => void;
  saveDisabled?: boolean;
  isSaving?: boolean;
}

/**
 * Shared footer button layout & wording across all 3 OCR review modals:
 * Left: optional extra action (e.g. "파일만 저장", "OCR 결과만 저장")
 * Right: [재인식] (conditional), [취소], [저장]
 */
export const OcrReviewFooter: React.FC<OcrReviewFooterProps> = ({
  leftContent,
  showReRecognize = false,
  onReRecognize,
  reRecognizeDisabled = false,
  isRecognizing = false,
  onCancel,
  cancelDisabled = false,
  onSave,
  saveDisabled = false,
  isSaving = false,
}) => (
  <div className="px-4 sm:px-6 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shrink-0 flex flex-wrap items-center justify-between gap-2">
    <div className="flex items-center gap-2">{leftContent}</div>
    <div className="flex items-center gap-2 ml-auto">
      {showReRecognize && onReRecognize && (
        <button
          type="button"
          onClick={onReRecognize}
          disabled={reRecognizeDisabled || isRecognizing || isSaving}
          className="px-4 py-2 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/40 hover:bg-amber-200 dark:hover:bg-amber-800/60 border border-amber-300 dark:border-amber-700/60 rounded-xl transition-all disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw size={14} className={isRecognizing ? "animate-spin" : ""} />
          <span>재인식</span>
        </button>
      )}
      <button
        type="button"
        onClick={onCancel}
        disabled={cancelDisabled}
        className="px-4 py-2 text-xs font-bold text-neutral-600 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
      >
        취소
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={saveDisabled || isSaving}
        className="px-5 py-2 text-xs font-bold text-white bg-amber-500 hover:bg-amber-600 rounded-xl transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-1.5 min-w-[76px] justify-center"
      >
        {isSaving ? (
          <>
            <Loader2 size={14} className="animate-spin" />
            <span>저장 중...</span>
          </>
        ) : (
          <>
            <Save size={14} />
            <span>저장</span>
          </>
        )}
      </button>
    </div>
  </div>
);
