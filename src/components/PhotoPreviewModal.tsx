import React, { useEffect, useState } from 'react';
import { X, User } from 'lucide-react';
import { AuthDriveImage } from './common/AuthDriveImage';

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
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [photoUrl, isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !photoUrl) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="relative flex flex-col items-center justify-center max-w-[90vw] max-h-[85vh] bg-neutral-900/95 rounded-2xl p-2 border border-neutral-700/50 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 상단 제목 및 닫기 버튼 */}
        <div className="w-full flex items-center justify-between px-3 py-2 border-b border-neutral-800 mb-2">
          <div className="flex flex-col text-left min-w-0 pr-4">
            {title && (
              <span className="text-sm font-semibold text-white truncate">
                {title}
              </span>
            )}
            {subtitle && (
              <span className="text-xs text-neutral-400 truncate">
                {subtitle}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }}
            className="p-1.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white transition-colors shrink-0 ml-auto"
            title="닫기 (ESC)"
          >
            <X size={20} />
          </button>
        </div>

        {/* 이미지 표기 영역 */}
        <div className="flex items-center justify-center w-full overflow-hidden min-w-[220px] min-h-[220px] max-w-[90vw] max-h-[75vh] p-2">
          {!hasError ? (
            <AuthDriveImage
              src={photoUrl}
              alt={title || '프로필 사진 확대'}
              onError={() => setHasError(true)}
              className="max-w-full max-h-[75vh] object-contain rounded-xl shadow-lg select-none"
            />
          ) : (
            <div className="flex flex-col items-center justify-center p-12 text-neutral-400 gap-3">
              <div className="p-4 bg-neutral-800 rounded-full text-neutral-400">
                <User size={48} />
              </div>
              <p className="text-xs text-neutral-400 font-medium">프로필 사진을 불러올 수 없습니다.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PhotoPreviewModal;
