import React, { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";

export interface UploadLockOverlayProps {
  /** Whether the full-modal interaction lock is active */
  open: boolean;
  /** When true, displays overall 0~100% progress and "업로드 중..."; otherwise hides % and shows "저장 중..." */
  hasFiles?: boolean;
  /** Overall upload progress (0~100). Reaches 100 only after DB saving finishes. */
  progress?: number;
  /** Optional custom status label */
  label?: string;
  /** Optional custom helper message */
  sublabel?: string;
  /** Optional className override (defaults to absolute inset-0 covering the modal) */
  className?: string;
}

/**
 * Full-window / full-modal blocking overlay shown during save & Drive upload.
 *
 * Vertical centered stack:
 *   1. Small rotating spinner
 *   2. Overall progress percentage (e.g. "40%") — hidden when there are no files
 *   3. Status text ("업로드 중..." or "저장 중...")
 *   4. Helper text ("완료될 때까지 잠시만 기다려 주세요")
 *
 * While open:
 *   - Blocks all pointer/click/touch interactions behind the overlay
 *   - Captures & blocks keyboard events (Esc, Tab, Enter, Space, arrows, etc.)
 *   - Registers window beforeunload warning for refresh / tab close
 */
export const UploadLockOverlay: React.FC<UploadLockOverlayProps> = ({
  open,
  hasFiles = false,
  progress = 0,
  label,
  sublabel = "완료될 때까지 잠시만 기다려 주세요",
  className = "",
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    // Move focus onto the overlay so keyboard input cannot hit fields underneath
    const prevFocused = document.activeElement as HTMLElement | null;
    containerRef.current?.focus();

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "업로드 및 저장이 진행 중입니다. 완료될 때까지 창을 닫지 마세요.";
      return e.returnValue;
    };

    const handleKeyDownCapture = (e: KeyboardEvent) => {
      // Allow browser reload shortcut so beforeunload warning works properly, block everything else
      const isReload =
        (e.ctrlKey || e.metaKey) && (e.key === "r" || e.key === "R");
      if (isReload) return;

      e.preventDefault();
      e.stopPropagation();
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("keydown", handleKeyDownCapture, true);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("keydown", handleKeyDownCapture, true);
      if (prevFocused && typeof prevFocused.focus === "function" && document.contains(prevFocused)) {
        try {
          prevFocused.focus();
        } catch {
          // Ignore focus restore errors
        }
      }
    };
  }, [open]);

  if (!open) return null;

  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));
  const statusText = label || (hasFiles ? "업로드 중..." : "저장 중...");

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="alertdialog"
      aria-modal="true"
      aria-busy="true"
      aria-label={statusText}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onTouchStart={(e) => {
        e.stopPropagation();
      }}
      className={`absolute inset-0 z-[120] bg-white/80 dark:bg-neutral-900/85 backdrop-blur-xs flex flex-col items-center justify-center select-none pointer-events-auto outline-none ${className}`}
    >
      <div className="flex flex-col items-center justify-center text-center px-6 py-5 max-w-xs">
        <Loader2
          size={28}
          className="animate-spin text-blue-600 dark:text-blue-400 shrink-0"
        />
        {hasFiles && (
          <span className="mt-3 text-3xl font-extrabold tabular-nums tracking-tight text-neutral-900 dark:text-white leading-none">
            {clampedProgress}%
          </span>
        )}
        <span className="mt-2.5 text-sm font-bold text-neutral-800 dark:text-neutral-100">
          {statusText}
        </span>
        <span className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
          {sublabel}
        </span>
      </div>
    </div>
  );
};

export default UploadLockOverlay;
