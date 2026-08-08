import React, { useRef, useEffect } from "react";

interface CropPreviewProps {
  imageUrl: string | null;
  rect: { x: number; y: number; width: number; height: number };
  intrinsicDimensions: { width: number; height: number } | null;
}

export function CropPreview({ imageUrl, rect, intrinsicDimensions }: CropPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!imageUrl || !intrinsicDimensions || !canvasRef.current) return;

    let isAborted = false;
    const img = new Image();

    img.onload = () => {
      if (isAborted) return;

      const canvas = canvasRef.current;
      if (!canvas) return;

      const srcW = intrinsicDimensions.width;
      const srcH = intrinsicDimensions.height;

      // Calculate integer pixel coordinates on the source image
      const sourceX = Math.round(rect.x * srcW);
      const sourceY = Math.round(rect.y * srcH);
      const sourceW = Math.round(rect.width * srcW);
      const sourceH = Math.round(rect.height * srcH);

      if (sourceW <= 0 || sourceH <= 0) return;

      // Set canvas display width/height to match crop size or fit in container
      canvas.width = sourceW;
      canvas.height = sourceH;

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, sourceW, sourceH);
        ctx.drawImage(
          img,
          sourceX, sourceY, sourceW, sourceH, // source rect
          0, 0, sourceW, sourceH             // dest rect
        );
      }
    };

    img.src = imageUrl;

    return () => {
      isAborted = true;
    };
  }, [imageUrl, rect.x, rect.y, rect.width, rect.height, intrinsicDimensions]);

  if (!imageUrl) {
    return (
      <div className="flex flex-col items-center justify-center h-48 border-2 border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl bg-neutral-50 dark:bg-neutral-900/30 text-neutral-400 text-xs">
        <span>여권 이미지를 선택하면</span>
        <span>여기에 크롭 미리보기가 표시됩니다.</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <h5 className="text-xs font-bold text-neutral-500 dark:text-neutral-400">선택 영역 미리보기</h5>
      <div className="flex items-center justify-center p-3 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden min-h-[140px]">
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-[180px] object-contain shadow-xs rounded-lg border border-neutral-200 dark:border-neutral-800"
        />
      </div>
    </div>
  );
}
