import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { AuthDriveImage } from './common/AuthDriveImage';

interface ImageViewerModalProps {
  selectedImage: { src: string; index: number; images: string[] } | null;
  onClose: () => void;
  onNavigate: (newIndex: number) => void;
}

export default function ImageViewerModal({ selectedImage, onClose, onNavigate }: ImageViewerModalProps) {
  const [showPageNumber, setShowPageNumber] = useState(false);
  const pageNumberTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [showZoomIndicator, setShowZoomIndicator] = useState(false);
  const zoomTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });

  const triggerZoomIndicator = useCallback(() => {
    setShowZoomIndicator(true);
    if (zoomTimerRef.current) {
      clearTimeout(zoomTimerRef.current);
    }
    zoomTimerRef.current = setTimeout(() => {
      setShowZoomIndicator(false);
    }, 1500);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (selectedImage && selectedImage.images.length > 1) {
        if (e.key === 'ArrowLeft') {
          const newLength = selectedImage.images.length;
          const nextIndex = (selectedImage.index - 1 + newLength) % newLength;
          onNavigate(nextIndex);
        } else if (e.key === 'ArrowRight') {
          const newLength = selectedImage.images.length;
          const nextIndex = (selectedImage.index + 1) % newLength;
          onNavigate(nextIndex);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedImage?.index, selectedImage?.images.length, onNavigate]);

  useEffect(() => {
    if (selectedImage) {
      setShowPageNumber(true);
      if (pageNumberTimerRef.current) {
        clearTimeout(pageNumberTimerRef.current);
      }
      pageNumberTimerRef.current = setTimeout(() => {
        setShowPageNumber(false);
      }, 1000);

      // Reset zoom/pan when image changes
      setScale(1);
      setPosition({ x: 0, y: 0 });
      setShowZoomIndicator(false);
    }
    return () => {
      if (pageNumberTimerRef.current) {
        clearTimeout(pageNumberTimerRef.current);
      }
      if (zoomTimerRef.current) {
        clearTimeout(zoomTimerRef.current);
      }
    };
  }, [selectedImage?.index]);

  const handleZoomIn = (e: React.MouseEvent) => {
    e.stopPropagation();
    setScale(prev => Math.min(prev + 0.5, 4));
    triggerZoomIndicator();
  };

  const handleZoomOut = (e: React.MouseEvent) => {
    e.stopPropagation();
    setScale(prev => Math.max(prev - 0.5, 0.5));
    triggerZoomIndicator();
  };

  const handleReset = (e: React.MouseEvent) => {
    e.stopPropagation();
    setScale(1);
    setPosition({ x: 0, y: 0 });
    triggerZoomIndicator();
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (scale !== 1) {
      setScale(1);
      setPosition({ x: 0, y: 0 });
      triggerZoomIndicator();
    }
  };

  const handleWheel = useCallback((e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      setScale(prev => {
        const newScale = prev - e.deltaY * 0.01;
        return Math.min(Math.max(newScale, 0.5), 4);
      });
      triggerZoomIndicator();
    }
  }, [triggerZoomIndicator]);

  useEffect(() => {
    if (selectedImage) {
      window.addEventListener('wheel', handleWheel, { passive: false });
    }
    return () => {
      window.removeEventListener('wheel', handleWheel);
    };
  }, [selectedImage, handleWheel]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale > 1) {
      setIsDragging(true);
      dragStartRef.current = { x: e.clientX - position.x, y: e.clientY - position.y };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging && scale > 1) {
      setPosition({
        x: e.clientX - dragStartRef.current.x,
        y: e.clientY - dragStartRef.current.y
      });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  if (!selectedImage) return null;

  const hasMultiple = selectedImage.images.length > 1;

  const navigateTo = (e: React.MouseEvent, offset: number) => {
    e.stopPropagation();
    const newLength = selectedImage.images.length;
    const nextIndex = (selectedImage.index + offset + newLength) % newLength;
    onNavigate(nextIndex);
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {hasMultiple && (
          <button
            className="absolute left-4 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white backdrop-blur-md transition-colors z-30 hidden sm:block"
            onClick={(e) => navigateTo(e, -1)}
          >
            <ChevronLeft size={32} />
          </button>
        )}

        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="relative max-w-[90vw] max-h-[90vh] group flex items-center justify-center"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={onClose}
            className="fixed top-4 right-4 sm:top-6 sm:right-6 w-10 h-10 sm:w-12 sm:h-12 bg-black/20 hover:bg-black/80 rounded-full flex items-center justify-center text-white/50 hover:text-white shadow-lg z-[210] transition-all opacity-100 sm:opacity-30 sm:hover:opacity-100"
          >
            <X size={24} />
          </button>

          {/* Zoom Controls */}
          <AnimatePresence>
            {showZoomIndicator && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-black/60 backdrop-blur-md px-3 py-2 rounded-full z-40 transition-all opacity-100"
              >
                <button onClick={handleZoomOut} className="p-1 text-white/70 hover:text-white transition-colors" title="축소">
                  <ZoomOut size={18} />
                </button>
                <span className="text-white text-xs font-medium w-10 text-center">{Math.round(scale * 100)}%</span>
                <button onClick={handleZoomIn} className="p-1 text-white/70 hover:text-white transition-colors" title="확대">
                  <ZoomIn size={18} />
                </button>
                <div className="w-px h-4 bg-white/20 mx-1" />
                <button onClick={handleReset} className="p-1 text-white/70 hover:text-white transition-colors" title="초기화">
                  <RotateCcw size={16} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <div 
            className={`transition-transform duration-200 ease-out ${isDragging ? 'cursor-grabbing duration-0' : scale > 1 ? 'cursor-grab' : ''}`}
            style={{ 
              transform: `translate(${position.x}px, ${position.y}px) scale(${scale})` 
            }}
            onMouseDown={handleMouseDown}
            onDoubleClick={handleDoubleClick}
          >
            <AuthDriveImage 
              src={selectedImage.src} 
              alt="Enlarged" 
              className="max-w-full max-h-[85vh] object-contain rounded-xl select-none marker"
              referrerPolicy="no-referrer"
              draggable={false}
            />
          </div>

          {/* Mobile navigation controls on the image itself */}
          {hasMultiple && scale === 1 && (
            <>
              <div 
                className="absolute inset-y-0 left-0 w-1/3 z-20 cursor-w-resize sm:hidden"
                onClick={(e) => navigateTo(e, -1)}
              />
              <div 
                className="absolute inset-y-0 right-0 w-1/3 z-20 cursor-e-resize sm:hidden"
                onClick={(e) => navigateTo(e, 1)}
              />
            </>
          )}

          {/* Page Indicators */}
          {hasMultiple && (
            <AnimatePresence>
              {showPageNumber && (
                <motion.div 
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="absolute top-4 left-1/2 -translate-x-1/2 bg-black/60 backdrop-blur-md text-white px-4 py-1.5 rounded-full text-sm z-30 pointer-events-none"
                >
                  {selectedImage.index + 1} / {selectedImage.images.length}
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </motion.div>

        {hasMultiple && (
          <button
            className="absolute right-4 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white backdrop-blur-md transition-colors z-30 hidden sm:block"
            onClick={(e) => navigateTo(e, 1)}
          >
            <ChevronRight size={32} />
          </button>
        )}
    </motion.div>
  );
}
