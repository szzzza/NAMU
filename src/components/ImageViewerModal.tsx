import React, { useMemo } from "react";
import { UnifiedDocumentPreviewModal } from "./common/UnifiedDocumentPreviewModal";
import type { DocumentPreviewItem } from "../utils/documentPreviewStore";

interface ImageViewerModalProps {
  selectedImage: { src: string; index: number; images: string[]; titles?: string[] } | null;
  onClose: () => void;
  onNavigate: (newIndex: number) => void;
}

export default function ImageViewerModal({
  selectedImage,
  onClose,
  onNavigate,
}: ImageViewerModalProps) {
  const items: DocumentPreviewItem[] = useMemo(() => {
    if (!selectedImage || !Array.isArray(selectedImage.images)) return [];
    return selectedImage.images.map((src, idx) => ({
      url: src,
      name:
        selectedImage.titles?.[idx] ||
        (selectedImage.images.length > 1 ? `이미지 ${idx + 1}` : "이미지 미리보기"),
      mimeType: src.startsWith("data:image/") ? src.slice(5).split(";")[0] : undefined,
    }));
  }, [selectedImage]);

  if (!selectedImage || items.length === 0) return null;

  return (
    <UnifiedDocumentPreviewModal
      isOpen={true}
      items={items}
      currentIndex={selectedImage.index}
      onIndexChange={onNavigate}
      onClose={onClose}
    />
  );
}
