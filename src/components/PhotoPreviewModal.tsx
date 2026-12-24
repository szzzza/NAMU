import React, { useMemo } from "react";
import { UnifiedDocumentPreviewModal } from "./common/UnifiedDocumentPreviewModal";
import type { DocumentPreviewItem } from "../utils/documentPreviewStore";

interface PhotoPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  photoUrl?: string;
  title?: string;
  subtitle?: string;
}

export const PhotoPreviewModal: React.FC<PhotoPreviewModalProps> = ({
  isOpen,
  onClose,
  photoUrl,
  title,
  subtitle,
}) => {
  const items: DocumentPreviewItem[] = useMemo(() => {
    if (!photoUrl) return [];
    return [
      {
        url: photoUrl,
        name: title || "사진 미리보기",
        subtitle,
        mimeType: photoUrl.startsWith("data:image/")
          ? photoUrl.slice(5).split(";")[0]
          : undefined,
      },
    ];
  }, [photoUrl, title, subtitle]);

  if (!isOpen || items.length === 0) return null;

  return (
    <UnifiedDocumentPreviewModal
      isOpen={isOpen}
      items={items}
      onClose={onClose}
    />
  );
};

export default PhotoPreviewModal;
