import React, { useState, useEffect, useRef } from "react";
import ReactDOM from "react-dom";
import { getPassportOcrRegion } from "../../config/passportOcrRegionRegistry";
import { PassportOcrRegionKey } from "../../types/passportOcrRegions";
import { CropPreview } from "./CropPreview";
import { X, Upload, RotateCw, Trash2, Settings, Info, Image as ImageIcon } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface PassportOcrRegionEditorProps {
  isOpen: boolean;
  onClose: () => void;
  initialDraft: Record<PassportOcrRegionKey, { x: number; y: number; width: number; height: number }> | null;
  onSave: (draft: Record<PassportOcrRegionKey, { x: number; y: number; width: number; height: number }>) => void;
}

type HandleType = "move" | "tl" | "t" | "tr" | "r" | "br" | "b" | "bl" | "l";

export function PassportOcrRegionEditor({ isOpen, onClose, initialDraft, onSave }: PassportOcrRegionEditorProps) {
  const keys: PassportOcrRegionKey[] = ["mrz", "labelAndDate", "narrowRow", "expanded"];

  const initDraft = () => {
    const res = {} as Record<PassportOcrRegionKey, { x: number; y: number; width: number; height: number }>;
    keys.forEach((key) => {
      res[key] = initialDraft ? { ...initialDraft[key] } : { ...getPassportOcrRegion(key) };
    });
    return res;
  };

  const [draft, setDraft] = useState<Record<PassportOcrRegionKey, { x: number; y: number; width: number; height: number }>>(initDraft);
  const [selectedKey, setSelectedKey] = useState<PassportOcrRegionKey>("mrz");
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const [renderedDimensions, setRenderedDimensions] = useState<{ width: number; height: number } | null>(null);
  const [textInputs, setTextInputs] = useState({ x: "", y: "", width: "", height: "" });
  const [validationMsg, setValidationMsg] = useState<string | null>(null);
  const [showConfirmClose, setShowConfirmClose] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Sync draft from props when opened
  useEffect(() => {
    if (isOpen) {
      setDraft(initDraft());
      setSelectedKey("mrz");
      setValidationMsg(null);
      setShowConfirmClose(false);
    }
  }, [isOpen]);

  // Sync text inputs when the selected key or draft changes
  const activeRect = draft[selectedKey];
  useEffect(() => {
    if (activeRect) {
      setTextInputs({
        x: activeRect.x.toFixed(4),
        y: activeRect.y.toFixed(4),
        width: activeRect.width.toFixed(4),
        height: activeRect.height.toFixed(4),
      });
    }
  }, [selectedKey, activeRect]);

  // Object URL lifecycle
  useEffect(() => {
    if (selectedImage) {
      const url = URL.createObjectURL(selectedImage);
      setImageUrl(url);

      const img = new Image();
      img.onload = () => {
        setImageDimensions({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.src = url;

      return () => {
        URL.revokeObjectURL(url);
      };
    } else {
      setImageUrl(null);
      setImageDimensions(null);
    }
  }, [selectedImage]);

  // ResizeObserver to track container/rendered size of image
  useEffect(() => {
    if (!imgRef.current || !imageUrl) return;

    const updateRenderedDimensions = () => {
      if (imgRef.current) {
        setRenderedDimensions({
          width: imgRef.current.clientWidth,
          height: imgRef.current.clientHeight,
        });
      }
    };

    updateRenderedDimensions();

    const observer = new ResizeObserver(() => {
      updateRenderedDimensions();
    });
    observer.observe(imgRef.current);

    window.addEventListener("resize", updateRenderedDimensions);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateRenderedDimensions);
    };
  }, [imageUrl]);

  if (!isOpen) return null;

  const hasUnsavedEdits = () => {
    return keys.some((key) => {
      const compareTo = initialDraft ? initialDraft[key] : getPassportOcrRegion(key);
      const current = draft[key];
      return (
        Math.abs(compareTo.x - current.x) > 1e-6 ||
        Math.abs(compareTo.y - current.y) > 1e-6 ||
        Math.abs(compareTo.width - current.width) > 1e-6 ||
        Math.abs(compareTo.height - current.height) > 1e-6
      );
    });
  };

  const requestClose = () => {
    if (hasUnsavedEdits()) {
      setShowConfirmClose(true);
    } else {
      onClose();
    }
  };

  // Handle Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (showConfirmClose) {
          setShowConfirmClose(false);
        } else {
          requestClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [draft, showConfirmClose, initialDraft]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedImage(e.target.files[0]);
    }
  };

  const handlePointerDown = (e: React.PointerEvent, handleType: HandleType) => {
    e.preventDefault();
    e.stopPropagation();

    if (!renderedDimensions) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const initRect = { ...draft[selectedKey] };

    const target = e.currentTarget as HTMLElement;
    try {
      target.setPointerCapture(e.pointerId);
    } catch (_) {}

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaX = (moveEvent.clientX - startX) / renderedDimensions.width;
      const deltaY = (moveEvent.clientY - startY) / renderedDimensions.height;

      let newRect = { ...initRect };
      const MIN_SIZE = 0.005;

      if (handleType === "move") {
        let x = initRect.x + deltaX;
        let y = initRect.y + deltaY;

        x = Math.max(0, Math.min(1 - initRect.width, x));
        y = Math.max(0, Math.min(1 - initRect.height, y));

        newRect = {
          ...initRect,
          x,
          y,
        };
      } else {
        let currentLeft = initRect.x;
        let currentTop = initRect.y;
        let currentRight = initRect.x + initRect.width;
        let currentBottom = initRect.y + initRect.height;

        if (handleType.includes("l")) currentLeft += deltaX;
        if (handleType.includes("r")) currentRight += deltaX;
        if (handleType.includes("t")) currentTop += deltaY;
        if (handleType.includes("b")) currentBottom += deltaY;

        if (handleType.includes("l")) {
          currentLeft = Math.max(0, Math.min(currentRight - MIN_SIZE, currentLeft));
        }
        if (handleType.includes("r")) {
          currentRight = Math.max(currentLeft + MIN_SIZE, Math.min(1, currentRight));
        }
        if (handleType.includes("t")) {
          currentTop = Math.max(0, Math.min(currentBottom - MIN_SIZE, currentTop));
        }
        if (handleType.includes("b")) {
          currentBottom = Math.max(currentTop + MIN_SIZE, Math.min(1, currentBottom));
        }

        newRect = {
          x: currentLeft,
          y: currentTop,
          width: currentRight - currentLeft,
          height: currentBottom - currentTop,
        };
      }

      setDraft((prev) => ({
        ...prev,
        [selectedKey]: newRect,
      }));
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      try {
        target.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const handleInputChange = (field: "x" | "y" | "width" | "height", valStr: string) => {
    setTextInputs((prev) => ({ ...prev, [field]: valStr }));
    setValidationMsg(null);

    const val = parseFloat(valStr);
    if (isNaN(val)) return;

    let clampedVal = val;
    const MIN_SIZE = 0.005;

    if (field === "x") {
      clampedVal = Math.max(0, Math.min(1 - activeRect.width, val));
    } else if (field === "y") {
      clampedVal = Math.max(0, Math.min(1 - activeRect.height, val));
    } else if (field === "width") {
      clampedVal = Math.max(MIN_SIZE, Math.min(1 - activeRect.x, val));
    } else if (field === "height") {
      clampedVal = Math.max(MIN_SIZE, Math.min(1 - activeRect.y, val));
    }

    setDraft((prev) => ({
      ...prev,
      [selectedKey]: {
        ...prev[selectedKey],
        [field]: clampedVal,
      },
    }));
  };

  const handleInputBlur = (field: "x" | "y" | "width" | "height") => {
    const valStr = textInputs[field];
    const val = parseFloat(valStr);
    if (isNaN(val) || val < 0 || val > 1) {
      setValidationMsg("0과 1 사이의 유효한 숫자를 입력해 주세요.");
    }
    const currentVal = draft[selectedKey][field];
    setTextInputs((prev) => ({ ...prev, [field]: currentVal.toFixed(4) }));
  };

  const handleCurrentReset = () => {
    const builtin = getPassportOcrRegion(selectedKey);
    setDraft((prev) => ({
      ...prev,
      [selectedKey]: { ...builtin },
    }));
    setValidationMsg(null);
  };

  const handleFullReset = () => {
    const hasChangesFromBuiltin = keys.some((key) => {
      const builtin = getPassportOcrRegion(key);
      const current = draft[key];
      return (
        Math.abs(builtin.x - current.x) > 1e-6 ||
        Math.abs(builtin.y - current.y) > 1e-6 ||
        Math.abs(builtin.width - current.width) > 1e-6 ||
        Math.abs(builtin.height - current.height) > 1e-6
      );
    });

    if (hasChangesFromBuiltin) {
      const confirmReset = window.confirm("모든 영역을 기본 설정값으로 복원하시겠습니까?");
      if (!confirmReset) return;
    }

    const res = {} as Record<PassportOcrRegionKey, { x: number; y: number; width: number; height: number }>;
    keys.forEach((key) => {
      res[key] = { ...getPassportOcrRegion(key) };
    });
    setDraft(res);
    setValidationMsg(null);
  };

  const handleSaveClick = () => {
    // Validate bounds
    for (const key of keys) {
      const rect = draft[key];
      if (
        rect.x < 0 ||
        rect.y < 0 ||
        rect.width <= 0 ||
        rect.height <= 0 ||
        rect.x + rect.width > 1.0001 ||
        rect.y + rect.height > 1.0001
      ) {
        setValidationMsg("모든 영역의 좌표는 유효 범위 [0, 1] 내에 있어야 합니다.");
        return;
      }
    }

    onSave(draft);
    onClose();
  };

  const regionLabels: Record<PassportOcrRegionKey, string> = {
    mrz: "MRZ 영역",
    labelAndDate: "발급일자 영역",
    narrowRow: "중국 여권 발급일자 좁은 영역",
    expanded: "중국 여권 발급일자 확장 영역",
  };

  // Computed layout style for the overlay box
  const boxStyle = renderedDimensions && activeRect
    ? {
        left: `${activeRect.x * 100}%`,
        top: `${activeRect.y * 100}%`,
        width: `${activeRect.width * 100}%`,
        height: `${activeRect.height * 100}%`,
      }
    : { display: "none" };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.98 }}
        className="relative bg-white dark:bg-neutral-900 w-full max-w-6xl rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden flex flex-col my-8 max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-neutral-100 dark:border-neutral-800">
          <div>
            <div className="flex items-center gap-3">
              <h3 className="text-xl font-bold dark:text-white">여권 OCR 영역 설정</h3>
              <span className={`px-2.5 py-0.5 text-xs font-bold rounded-full ${initialDraft ? "bg-amber-50 text-amber-600 border border-amber-200/50" : "bg-neutral-50 text-neutral-500 border border-neutral-200"}`}>
                {initialDraft ? "로컬 미리보기" : "기본 설정"}
              </span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              여권 이미지를 불러와 문자 인식에 사용할 영역을 조정합니다.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-500 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0">
          
          {/* Left Column: Image Area & Local Select (8 cols) */}
          <div className="lg:col-span-8 flex flex-col space-y-4 min-h-0">
            {/* Notice */}
            <div className="flex items-start gap-2.5 p-3.5 bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30 rounded-2xl">
              <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-blue-800 dark:text-blue-300 leading-relaxed">
                이 좌표는 현재 브라우저 화면에서만 유지되며 실제 여권 OCR에는 적용되지 않습니다.
              </p>
            </div>

            {/* Local Image Picker */}
            <div className="flex items-center gap-3">
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/png, image/jpeg, image/webp"
                onChange={handleFileChange}
              />
              {!imageUrl ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs"
                >
                  <Upload size={14} />
                  여권 이미지 선택
                </button>
              ) : (
                <div className="flex items-center justify-between w-full bg-neutral-50 dark:bg-neutral-800/40 p-3 rounded-2xl border border-neutral-100 dark:border-neutral-800/60">
                  <div className="flex items-center gap-2 min-w-0">
                    <ImageIcon className="w-4 h-4 text-neutral-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate dark:text-neutral-200">{selectedImage?.name}</p>
                      <p className="text-[10px] text-neutral-400 font-mono">
                        {imageDimensions ? `${imageDimensions.width} × ${imageDimensions.height} px` : "로딩 중..."}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 text-xs font-semibold text-neutral-600 bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition"
                    >
                      이미지 변경
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedImage(null)}
                      className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg transition"
                      title="이미지 제거"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Interactive Image Sandbox */}
            <div className="flex-1 flex items-center justify-center bg-neutral-100 dark:bg-neutral-950 rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden relative min-h-[300px]">
              {imageUrl ? (
                <div className="relative select-none max-w-full max-h-full flex items-center justify-center p-4">
                  <img
                    ref={imgRef}
                    src={imageUrl}
                    alt="Passport editor preview"
                    className="max-w-full max-h-[50vh] object-contain pointer-events-none select-none rounded-lg"
                  />
                  
                  {/* Draggable & Resizable Overlay Canvas Area */}
                  {renderedDimensions && (
                    <div
                      className="absolute top-0 left-0 w-full h-full pointer-events-none"
                      style={{
                        width: `${renderedDimensions.width}px`,
                        height: `${renderedDimensions.height}px`,
                        left: `${(imgRef.current?.offsetLeft || 0)}px`,
                        top: `${(imgRef.current?.offsetTop || 0)}px`,
                      }}
                    >
                      {/* Crop Box overlay */}
                      <div
                        className="absolute border-2 border-dashed border-blue-600 bg-blue-500/10 shadow-lg cursor-move pointer-events-auto select-none"
                        style={boxStyle}
                        onPointerDown={(e) => handlePointerDown(e, "move")}
                      >
                        {/* Center Tag / Label */}
                        <div className="absolute top-1 left-1 px-1.5 py-0.5 bg-blue-600 text-white text-[9px] font-bold rounded-sm pointer-events-none select-none">
                          {regionLabels[selectedKey]}
                        </div>

                        {/* Handles - corners */}
                        <div
                          className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-full cursor-nwse-resize z-20"
                          onPointerDown={(e) => handlePointerDown(e, "tl")}
                        />
                        <div
                          className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-full cursor-nesw-resize z-20"
                          onPointerDown={(e) => handlePointerDown(e, "tr")}
                        />
                        <div
                          className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-full cursor-nwse-resize z-20"
                          onPointerDown={(e) => handlePointerDown(e, "br")}
                        />
                        <div
                          className="absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-full cursor-nesw-resize z-20"
                          onPointerDown={(e) => handlePointerDown(e, "bl")}
                        />

                        {/* Handles - edges */}
                        <div
                          className="absolute top-0 bottom-0 -left-1 w-2 cursor-ew-resize"
                          onPointerDown={(e) => handlePointerDown(e, "l")}
                        />
                        <div
                          className="absolute top-0 bottom-0 -right-1 w-2 cursor-ew-resize"
                          onPointerDown={(e) => handlePointerDown(e, "r")}
                        />
                        <div
                          className="absolute left-0 right-0 -top-1 h-2 cursor-ns-resize"
                          onPointerDown={(e) => handlePointerDown(e, "t")}
                        />
                        <div
                          className="absolute left-0 right-0 -bottom-1 h-2 cursor-ns-resize"
                          onPointerDown={(e) => handlePointerDown(e, "b")}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center space-y-2 text-neutral-400 p-6 text-center">
                  <ImageIcon size={36} className="text-neutral-300 dark:text-neutral-700" />
                  <p className="text-xs font-bold">등록된 이미지가 없습니다.</p>
                  <p className="text-[10px] text-neutral-400">
                    상단의 "여권 이미지 선택" 버튼을 눌러 테스트용 이미지를 등록해 주세요.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Settings Panel (4 cols) */}
          <div className="lg:col-span-4 flex flex-col space-y-6 min-h-0">
            
            {/* Region Selector */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">설정 대상 영역 선택</label>
              <div className="flex flex-col gap-1.5">
                {keys.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedKey(key)}
                    className={`w-full flex justify-between items-center px-4 py-3 rounded-xl text-left text-xs font-bold transition border ${selectedKey === key ? "bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-900/50" : "bg-neutral-50 dark:bg-neutral-800/20 text-neutral-600 dark:text-neutral-300 border-neutral-100 dark:border-neutral-800 hover:bg-neutral-100/60"}`}
                  >
                    <span>{regionLabels[key]}</span>
                    <span className="text-[10px] text-neutral-400 font-mono">
                      X:{draft[key].x.toFixed(2)} Y:{draft[key].y.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Coordinates Manual Numeric Editor */}
            <div className="space-y-3 p-4 bg-neutral-50 dark:bg-neutral-800/30 rounded-2xl border border-neutral-100 dark:border-neutral-800/60">
              <h4 className="text-xs font-bold text-neutral-700 dark:text-neutral-300">정밀 좌표 설정</h4>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-neutral-400">X 시작점 (0.0~1.0)</label>
                  <input
                    type="text"
                    value={textInputs.x}
                    onChange={(e) => handleInputChange("x", e.target.value)}
                    onBlur={() => handleInputBlur("x")}
                    className="w-full text-xs font-mono px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-neutral-400">Y 시작점 (0.0~1.0)</label>
                  <input
                    type="text"
                    value={textInputs.y}
                    onChange={(e) => handleInputChange("y", e.target.value)}
                    onBlur={() => handleInputBlur("y")}
                    className="w-full text-xs font-mono px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-neutral-400">가로 너비 (0.0~1.0)</label>
                  <input
                    type="text"
                    value={textInputs.width}
                    onChange={(e) => handleInputChange("width", e.target.value)}
                    onBlur={() => handleInputBlur("width")}
                    className="w-full text-xs font-mono px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-neutral-400">세로 높이 (0.0~1.0)</label>
                  <input
                    type="text"
                    value={textInputs.height}
                    onChange={(e) => handleInputChange("height", e.target.value)}
                    onBlur={() => handleInputBlur("height")}
                    className="w-full text-xs font-mono px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              {validationMsg && (
                <p className="text-[10px] text-rose-500 leading-tight font-medium mt-1">{validationMsg}</p>
              )}

              <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/50 flex justify-end">
                <button
                  type="button"
                  onClick={handleCurrentReset}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-neutral-200 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl text-[10px] font-bold transition"
                >
                  <RotateCw size={10} />
                  현재 영역 초기화
                </button>
              </div>
            </div>

            {/* Crop Preview Panel */}
            <div className="flex-1 min-h-0">
              <CropPreview
                imageUrl={imageUrl}
                rect={activeRect}
                intrinsicDimensions={imageDimensions}
              />
            </div>
          </div>
        </div>

        {/* Action Footer */}
        <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0 bg-neutral-50 dark:bg-neutral-800/10">
          <button
            type="button"
            onClick={handleFullReset}
            className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs font-bold transition"
          >
            <RotateCw size={13} />
            전체 기본값 복원
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={requestClose}
              className="px-4 py-2.5 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs font-bold transition"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleSaveClick}
              className="flex items-center justify-center gap-1.5 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-blue-100 dark:shadow-none"
            >
              <Settings size={13} />
              로컬 미리보기 저장
            </button>
          </div>
        </div>

        {/* Confirmation modal on top */}
        <AnimatePresence>
          {showConfirmClose && (
            <div className="absolute inset-0 z-[300] bg-black/70 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl p-6 max-w-sm w-full space-y-4 border border-neutral-100 dark:border-neutral-800 text-center"
              >
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                  변경사항을 저장하지 않고 닫으시겠습니까?
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  조정한 여권 OCR 영역이 사라집니다.
                </p>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowConfirmClose(false)}
                    className="flex-1 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition"
                  >
                    계속 편집
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowConfirmClose(false);
                      onClose();
                    }}
                    className="flex-1 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition shadow-xs"
                  >
                    저장하지 않고 닫기
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>,
    document.body
  );
}
