import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, ChevronLeft, ChevronRight, FileText, Download } from "lucide-react";
import {
  useAuthenticatedDriveUrl,
  isProtectedDriveUrl,
  downloadAuthenticatedDriveFile,
} from "../utils/apiAuthClient";

interface DocumentViewerModalProps {
  files: any[];
  onClose: () => void;
}

export default function DocumentViewerModal({
  files,
  onClose,
}: DocumentViewerModalProps) {
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (files.length > 1) {
        if (e.key === "ArrowLeft") {
          setCurrentIndex((prev) => (prev - 1 + files.length) % files.length);
        } else if (e.key === "ArrowRight") {
          setCurrentIndex((prev) => (prev + 1) % files.length);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [files.length]);

  const safeFiles = files || [];
  const currentFile = safeFiles[currentIndex] || {};
  const hasMultiple = safeFiles.length > 1;

  const navigateTo = (e: React.MouseEvent, offset: number) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev + offset + safeFiles.length) % safeFiles.length);
  };

  const driveFileId = currentFile.driveFileId;
  const fileName = currentFile.name || "";
  const isImageOrPdf =
    currentFile.type?.startsWith("image/") ||
    currentFile.type === "application/pdf" ||
    /\.(jpe?g|png|gif|webp|bmp|svg|pdf)$/i.test(fileName);

  let viewerUrl = "";
  if (driveFileId && isImageOrPdf) {
    viewerUrl = `/api/drive-action?action=GET_IMAGE&fileId=${encodeURIComponent(driveFileId)}`;
  } else {
    viewerUrl =
      currentFile.webViewLink ||
      currentFile.data ||
      currentFile.fileData ||
      (driveFileId ? `https://drive.google.com/file/d/${driveFileId}/view` : "");
    if (viewerUrl.includes("/view")) {
      viewerUrl = viewerUrl.replace("/view", "/preview");
    } else if (!viewerUrl.includes("preview") && viewerUrl.match(/drive\.google\.com\/.*\/d\/(.*)\//)) {
      viewerUrl = viewerUrl.replace(/\/view.*/, "/preview");
    }
  }

  const downloadUrl = driveFileId
    ? `/api/drive-action?action=GET_IMAGE&fileId=${encodeURIComponent(driveFileId)}&download=1`
    : (currentFile.webViewLink || currentFile.data || currentFile.fileData);

  const { resolvedSrc: resolvedViewerUrl } = useAuthenticatedDriveUrl(viewerUrl);
  const isDownloadOnly = currentFile.useFor === "download";
  const isPreviewOnly = currentFile.useFor === "preview";

  if (!files || files.length === 0) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/90 backdrop-blur-sm"
      onClick={onClose}
    >
      {hasMultiple && (
        <button
          className="absolute left-4 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white backdrop-blur-md transition-colors z-40 hidden sm:block"
          onClick={(e) => navigateTo(e, -1)}
          title="이전 (왼쪽 화살표)"
        >
          <ChevronLeft size={32} />
        </button>
      )}

      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="relative w-full h-full flex flex-col bg-neutral-900 overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 bg-black border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 text-white">
            <FileText size={20} className="text-blue-400" />
            <h3 className="font-bold truncate max-w-md">{currentFile.name}</h3>
            {hasMultiple && (
              <span className="text-xs font-medium bg-white/10 px-2 py-1 rounded text-neutral-300">
                {currentIndex + 1} / {files.length}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!isPreviewOnly && downloadUrl && (
              isProtectedDriveUrl(downloadUrl) ? (
                <button
                  type="button"
                  onClick={() => {
                    downloadAuthenticatedDriveFile(
                      driveFileId || downloadUrl,
                      currentFile.name,
                      currentFile.webViewLink
                    ).catch((err) => console.error("[DocumentViewerModal] download failed:", err));
                  }}
                  className="px-3 py-1.5 flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-lg transition-colors cursor-pointer"
                >
                  <Download size={16} />
                  다운로드
                </button>
              ) : (
                <a
                  href={downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={currentFile.name}
                  className="px-3 py-1.5 flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-lg transition-colors"
                >
                  <Download size={16} />
                  다운로드
                </a>
              )
            )}
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 rounded-full transition-all"
              title="닫기"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="flex-1 w-full bg-neutral-900 relative flex items-center justify-center">
          {isDownloadOnly ? (
            <div className="flex flex-col items-center justify-center gap-4 text-white">
              <FileText size={64} className="text-blue-500 opacity-80" />
              <p className="text-lg font-bold">
                미리보기가 비활성화된 서식입니다.
              </p>
              <p className="text-sm text-neutral-400">
                상단의 다운로드 버튼을 이용해 주세요.
              </p>
            </div>
          ) : resolvedViewerUrl ? (
            <iframe
              src={resolvedViewerUrl}
              className="w-full h-full border-0 rounded-b-2xl bg-white"
              allow="autoplay"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            />
          ) : viewerUrl ? (
            <div className="flex flex-col items-center justify-center gap-4 text-neutral-400">
              <FileText size={48} className="opacity-50 animate-pulse" />
              <p className="text-sm">파일을 불러오는 중...</p>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-4 text-neutral-400">
              <FileText size={64} className="opacity-50" />
              <p>미리보기를 지원하지 않는 형식입니다.</p>
            </div>
          )}
        </div>
      </motion.div>

      {hasMultiple && (
        <button
          className="absolute right-4 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white backdrop-blur-md transition-colors z-40 hidden sm:block"
          onClick={(e) => navigateTo(e, 1)}
          title="다음 (오른쪽 화살표)"
        >
          <ChevronRight size={32} />
        </button>
      )}
    </motion.div>
  );
}
