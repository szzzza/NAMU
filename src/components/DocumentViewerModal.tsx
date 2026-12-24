import React, { useMemo, useState, useEffect } from "react";
import { UnifiedDocumentPreviewModal } from "./common/UnifiedDocumentPreviewModal";
import type { DocumentPreviewItem } from "../utils/documentPreviewStore";

interface DocumentViewerModalProps {
  files: any[];
  initialIndex?: number;
  onClose: () => void;
}

export default function DocumentViewerModal({
  files,
  initialIndex = 0,
  onClose,
}: DocumentViewerModalProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  useEffect(() => {
    setCurrentIndex(initialIndex);
  }, [initialIndex, files]);

  const items: DocumentPreviewItem[] = useMemo(() => {
    if (!Array.isArray(files)) return [];
    return files.filter(Boolean).map((file) => {
      const name = file.name || file.fileName || file.title || undefined;
      const mimeType = file.type || file.mimeType || undefined;
      const driveFileId = file.driveFileId || undefined;
      const url = file.url || file.data || file.fileData || file.webViewLink || undefined;
      const isBlob = typeof Blob !== "undefined" && file.blob instanceof Blob;
      const isFile = typeof File !== "undefined" && file instanceof File;
      return {
        name: name || (isFile ? file.name : undefined),
        mimeType: mimeType || (isFile ? file.type : undefined),
        driveFileId,
        url: isFile ? undefined : url,
        blob: isFile ? file : isBlob ? file.blob : undefined,
        fallbackUrl: file.webViewLink || undefined,
        downloadOnly: file.useFor === "download" || file.downloadOnly === true,
        allowDownload: file.useFor === "preview" ? false : file.allowDownload !== false,
      };
    });
  }, [files]);

  if (items.length === 0) return null;

  return (
    <UnifiedDocumentPreviewModal
      isOpen={items.length > 0}
      items={items}
      currentIndex={currentIndex}
      onIndexChange={setCurrentIndex}
      onClose={onClose}
    />
  );
}
