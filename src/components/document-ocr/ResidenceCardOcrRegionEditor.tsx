import React, { useState, useEffect, useRef } from "react";
import ReactDOM from "react-dom";
import { X, Upload, RotateCw, Settings, Info, Image as ImageIcon, Trash2, Maximize2, Minimize2, ChevronDown, ChevronUp, ChevronRight } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { OcrRegion, ResidenceDocumentType, ResidenceDocumentSide, ResidenceLayoutVersion, getResidenceRegions, DEFAULT_RESIDENCE_FRONT_REGIONS, DEFAULT_RESIDENCE_BACK_REGIONS } from "../../config/residenceCardOcrRegions";
import { CropPreview } from "./CropPreview";
import { correctResidenceCardPerspective, normalizeResidenceCardDimensions } from "../../services/ocr/residenceCardPerspectiveCorrection";
import { detectAndCropCard, renderPdfPageToBlob } from "./ResidenceCardUploadModal";
import { cropResidenceCardFields } from "../../services/ocr/residenceCardFieldCropper";
import { OcrSession } from "../../services/ocr/ocrWorkerService";
import { runRobustIssueDateOcr } from "../../services/ocr/robustIssueDateOcr";
import { runResidenceCardFrontOcr } from "../../services/ocr/residenceCardOcrPipeline";
import { useData } from "../../contexts/DataContext";

const REGION_LABELS: Record<string, string> = {
  alienRegistrationNumber: "외국인등록번호",
  fullName: "성명",
  nationality: "국적",
  gender: "성별",
  statusOfStay: "체류자격",
  issueDate: "발급일자",
  stayPeriodTable: "체류기간",
  addressHistoryTable: "체류지",
};

interface ResidenceCardOcrRegionEditorProps {
  isOpen: boolean;
  onClose: () => void;
  docType: ResidenceDocumentType;
  side: ResidenceDocumentSide;
  initialRegions: OcrRegion[];
  onSave: (regions: OcrRegion[]) => void;
  layoutVersion?: ResidenceLayoutVersion;
}

type HandleType = "move" | "tl" | "t" | "tr" | "r" | "br" | "b" | "bl" | "l";

export function ResidenceCardOcrRegionEditor({ isOpen, onClose, docType, side, initialRegions, onSave, layoutVersion = "modern" }: ResidenceCardOcrRegionEditorProps) {
  const { nationalities } = useData();
  const initDraft = () => {
    const res: Record<string, OcrRegion> = {};
    initialRegions.forEach((r) => {
      res[r.field] = { ...r };
    });
    return res;
  };

  const [draft, setDraft] = useState<Record<string, OcrRegion>>(initDraft);
  const keys = Object.keys(draft);
  const [selectedKey, setSelectedKey] = useState<string>(keys[0]);
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [normalizedBlob, setNormalizedBlob] = useState<Blob | null>(null);
  const [diagnosticCrops, setDiagnosticCrops] = useState<{ fieldName: string; url: string; rect: { x: number, y: number, width: number, height: number } }[]>([]);
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const [renderedDimensions, setRenderedDimensions] = useState<{ width: number; height: number } | null>(null);
  const [textInputs, setTextInputs] = useState({ x: "", y: "", width: "", height: "" });
  const [validationMsg, setValidationMsg] = useState<string | null>(null);
  const [showConfirmClose, setShowConfirmClose] = useState<boolean>(false);
  const [fieldOcrResults, setFieldOcrResults] = useState<Record<string, { text: string; confidence: number; error?: string }>>({});
  const [isOcrTesting, setIsOcrTesting] = useState<boolean>(false);
  const [isMaximized, setIsMaximized] = useState<boolean>(false);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState<boolean>(true);

  const handleFrontFieldOcrTest = async () => {
    if (!normalizedBlob || side !== "front") return;
    setIsOcrTesting(true);
    setFieldOcrResults({});
    
    try {
      const regions = Object.values(draft);
      const ocrResult = await runResidenceCardFrontOcr({
        frontPreparedFile: normalizedBlob,
        docType,
        layoutVersion,
        regions,
        nationalities,
        checkCancelled: () => false
      });

      const results: Record<string, { text: string; confidence: number; error?: string }> = {};
      const fields = ["alienRegistrationNumber", "fullName", "nationality", "gender", "statusOfStay", "issueDate"];
      for (const fieldName of fields) {
        const diag = ocrResult.newDiagnostics[fieldName];
        if (diag) {
          results[fieldName] = {
            text: diag.parsedValue || diag.rawText || "",
            confidence: diag.confidence || 0,
            error: diag.error
          };
        }
      }
      
      setFieldOcrResults(results);
    } catch (err: any) {
      console.error("OCR session failed:", err);
      alert("OCR 세션 초기화에 실패했습니다: " + err?.message);
    } finally {
      setIsOcrTesting(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!normalizedBlob) {
      setDiagnosticCrops([]);
      return;
    }
    const run = async () => {
      try {
        const regions = Object.values(draft);
        const results = await cropResidenceCardFields(normalizedBlob, docType, side, regions);
        if (!active) return;
        const crops = results.map(r => ({
          fieldName: r.fieldName,
          url: URL.createObjectURL(r.blob),
          rect: r.rect
        }));
        setDiagnosticCrops(prev => {
          prev.forEach(p => URL.revokeObjectURL(p.url));
          return crops;
        });
      } catch (e) {
        console.error("Diagnostic crop failed", e);
      }
    };
    run();
    return () => {
      active = false;
      setDiagnosticCrops(prev => {
        prev.forEach(p => URL.revokeObjectURL(p.url));
        return [];
      });
    };
  }, [normalizedBlob, draft, docType, side]);
  const [processingStatus, setProcessingStatus] = useState<"idle" | "processing" | "corrected" | "fallback" | "failed">("idle");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setFieldOcrResults({});
  }, [side, docType, selectedImage]);

  useEffect(() => {
    let active = true;
    if (selectedImage) {
      setProcessingStatus("processing");
      setImageUrl(null);
      setImageDimensions(null);

      const processImage = async () => {
        try {
          let imageToProcess: Blob = selectedImage;
          if (selectedImage.type === "application/pdf" || selectedImage.name.toLowerCase().endsWith(".pdf")) {
            const pdfResult = await renderPdfPageToBlob(selectedImage, 1);
            if (!active) return;
            imageToProcess = pdfResult.blob;
          }

          const perspectiveResult = await correctResidenceCardPerspective(imageToProcess);
          if (!active) return;
          
          let finalBlob: Blob = imageToProcess;
          let isCropped = false;
          let isFallback = false;
          if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
            finalBlob = perspectiveResult.rectifiedBlob;
            isCropped = true;
          } else {
            isFallback = true;
            const detectResult = await detectAndCropCard(imageToProcess, side === "back");
            if (!active) return;
            finalBlob = detectResult.blob;
            isCropped = detectResult.isCropped;
          }

          if (!isCropped) {
            setProcessingStatus("failed");
            return;
          }

          finalBlob = await normalizeResidenceCardDimensions(finalBlob, side);
          if (!active) return;

          setNormalizedBlob(finalBlob);
          const url = URL.createObjectURL(finalBlob);
          setImageUrl(url);
          setProcessingStatus(isFallback ? "fallback" : "corrected");
        } catch (e) {
          if (active) setProcessingStatus("failed");
        }
      };
      
      processImage();
      
      return () => {
        active = false;
      };
    } else {
      setImageUrl(null);
      setNormalizedBlob(null);
      setProcessingStatus("idle");
    }
  }, [selectedImage, side]);

  useEffect(() => {
    if (draft[selectedKey]) {
      setTextInputs({
        x: draft[selectedKey].x.toFixed(4),
        y: draft[selectedKey].y.toFixed(4),
        width: draft[selectedKey].width.toFixed(4),
        height: draft[selectedKey].height.toFixed(4),
      });
      setValidationMsg(null);
    }
  }, [selectedKey, draft]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const requestClose = () => {
    let hasChanges = false;
    for (const key of keys) {
      const orig = initialRegions.find(r => r.field === key);
      if (orig && (draft[key].x !== orig.x || draft[key].y !== orig.y || draft[key].width !== orig.width || draft[key].height !== orig.height)) {
        hasChanges = true;
        break;
      }
    }
    if (hasChanges) {
      setShowConfirmClose(true);
    } else {
      onClose();
    }
  };

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    setImageDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    setRenderedDimensions({ width: img.width, height: img.height });
  };

  useEffect(() => {
    const handleResize = () => {
      if (imgRef.current && imgRef.current.complete) {
        setRenderedDimensions({ width: imgRef.current.width, height: imgRef.current.height });
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const f = e.target.files[0];
      const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp", "application/pdf"];
      if (validTypes.includes(f.type) || f.name.toLowerCase().endsWith(".pdf")) {
        setSelectedImage(f);
      } else {
        alert("PNG, JPG, JPEG, WEBP, PDF 파일만 지원합니다.");
      }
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
        newRect.x += deltaX;
        newRect.y += deltaY;
      } else {
        if (handleType.includes("l")) {
          newRect.x += deltaX;
          newRect.width -= deltaX;
        }
        if (handleType.includes("r")) {
          newRect.width += deltaX;
        }
        if (handleType.includes("t")) {
          newRect.y += deltaY;
          newRect.height -= deltaY;
        }
        if (handleType.includes("b")) {
          newRect.height += deltaY;
        }
      }

      if (newRect.width < MIN_SIZE) {
        if (handleType.includes("l")) newRect.x = initRect.x + initRect.width - MIN_SIZE;
        newRect.width = MIN_SIZE;
      }
      if (newRect.height < MIN_SIZE) {
        if (handleType.includes("t")) newRect.y = initRect.y + initRect.height - MIN_SIZE;
        newRect.height = MIN_SIZE;
      }

      if (newRect.x < 0) newRect.x = 0;
      if (newRect.y < 0) newRect.y = 0;
      if (newRect.x + newRect.width > 1) {
        if (handleType === "move") newRect.x = 1 - newRect.width;
        else newRect.width = 1 - newRect.x;
      }
      if (newRect.y + newRect.height > 1) {
        if (handleType === "move") newRect.y = 1 - newRect.height;
        else newRect.height = 1 - newRect.y;
      }

      setDraft((prev) => ({ ...prev, [selectedKey]: { ...newRect, field: selectedKey } }));
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      try {
        target.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const handleInputChange = (field: "x" | "y" | "width" | "height", val: string) => {
    setTextInputs(p => ({ ...p, [field]: val }));
  };

  const handleInputBlur = (field: "x" | "y" | "width" | "height") => {
    let num = parseFloat(textInputs[field]);
    if (isNaN(num)) {
      setValidationMsg("숫자만 입력 가능합니다.");
      setTextInputs(p => ({ ...p, [field]: draft[selectedKey][field].toFixed(4) }));
      return;
    }
    const current = draft[selectedKey];
    let newRect = { ...current };
    newRect[field] = num;

    if (newRect.width < 0.005) newRect.width = 0.005;
    if (newRect.height < 0.005) newRect.height = 0.005;
    if (newRect.x < 0) newRect.x = 0;
    if (newRect.y < 0) newRect.y = 0;
    if (newRect.x + newRect.width > 1) newRect.width = 1 - newRect.x;
    if (newRect.y + newRect.height > 1) newRect.height = 1 - newRect.y;

    setDraft(p => ({ ...p, [selectedKey]: newRect }));
    setValidationMsg(null);
  };

  const handleCurrentReset = () => {
    const def = (side === "front" ? DEFAULT_RESIDENCE_FRONT_REGIONS : DEFAULT_RESIDENCE_BACK_REGIONS).find(r => r.field === selectedKey);
    if (def) {
      setDraft(p => ({ ...p, [selectedKey]: { ...def } }));
    }
  };

  const handleFullReset = () => {
    const defs = side === "front" ? DEFAULT_RESIDENCE_FRONT_REGIONS : DEFAULT_RESIDENCE_BACK_REGIONS;
    const newDraft: Record<string, OcrRegion> = {};
    defs.forEach(r => newDraft[r.field] = { ...r });
    setDraft(newDraft);
  };

  const handleSaveClick = () => {
    const arr = Object.values(draft);
    onSave(arr);
  };

  if (!isOpen) return null;

  const activeRect = draft[selectedKey];

  return ReactDOM.createPortal(
    <div 
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-black/80 backdrop-blur-sm font-sans transition-all ${isMaximized ? "p-0" : "p-4"}`} 
      onClick={requestClose}
    >
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
        className={`bg-white dark:bg-neutral-900 flex flex-col overflow-hidden transition-all duration-200 ${
          isMaximized 
            ? "w-screen h-screen max-h-screen rounded-none" 
            : "w-full max-w-7xl h-[90vh] max-h-[90vh] rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800"
        }`}
      >
        <div className="flex justify-between items-center p-6 border-b border-neutral-100 dark:border-neutral-800 shrink-0">
          <div>
            <h2 className="text-xl font-bold text-neutral-800 dark:text-neutral-100 flex items-center gap-2">
              <Settings className="w-5 h-5 text-blue-500" />
              등록증 OCR 영역 설정 - {side === "front" ? "앞면" : "뒷면"} ({docType})
            </h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
              드래그하거나 우측에서 좌표를 입력하여 OCR 인식 영역을 변경합니다.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMaximized(!isMaximized)}
              title={isMaximized ? "창 크기 복원" : "전체화면 최대화"}
              className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors flex items-center justify-center cursor-pointer"
            >
              {isMaximized ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
            </button>
            <button 
              type="button" 
              onClick={requestClose} 
              title="닫기" 
              className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors flex items-center justify-center cursor-pointer"
            >
              <X size={24} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 min-h-0">
          <div className="lg:col-span-8 flex flex-col space-y-4">
            {/* Notice */}
            <div className="flex items-start gap-2.5 p-3.5 bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30 rounded-2xl">
              <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-blue-800 dark:text-blue-300 leading-relaxed">
                이 좌표는 현재 브라우저 화면에서만 유지되며 실제 등록증 OCR에는 적용되지 않습니다.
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
              {!selectedImage ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs"
                >
                  <Upload size={14} />
                  등록증 이미지 선택
                </button>
              ) : (
                <div className="flex items-center justify-between w-full bg-neutral-50 dark:bg-neutral-800/40 p-3 rounded-2xl border border-neutral-100 dark:border-neutral-800/60">
                  <div className="flex items-center gap-2 min-w-0">
                    <ImageIcon className="w-4 h-4 text-neutral-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate dark:text-neutral-200">{selectedImage?.name}</p>
                      <p className="text-[10px] text-neutral-400 font-mono flex items-center gap-2">
                        {processingStatus === "processing" ? "처리 중..." : imageDimensions ? `${imageDimensions.width} × ${imageDimensions.height} px` : "크기 계산 중..."}
                        {processingStatus === "corrected" && <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-700 rounded-sm">원근 보정 완료</span>}
                        {processingStatus === "fallback" && <span className="px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded-sm">자동 크롭 완료</span>}
                        {processingStatus === "failed" && <span className="px-1.5 py-0.5 bg-rose-100 text-rose-700 rounded-sm">등록증 영역 인식 실패</span>}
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

            <div className="flex-1 bg-neutral-100 dark:bg-neutral-950 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-center overflow-hidden min-h-[400px]">
              {imageUrl ? (
                <div className="relative inline-flex max-w-full max-h-full">
                  <img src={imageUrl} alt="Reference" className="max-w-full max-h-full object-contain select-none" onLoad={handleImageLoad} ref={imgRef} />
                  {renderedDimensions && (
                    <div className="absolute inset-0 z-10 overflow-hidden pointer-events-none">
                      {keys.map((key) => {
                        const rect = draft[key];
                        if (key === selectedKey) return null;
                        const boxStyle = { left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.width * 100}%`, height: `${rect.height * 100}%` };
                        return (
                          <div key={key} className="absolute border border-neutral-400/50 bg-neutral-500/10 pointer-events-none" style={boxStyle}>
                            <div className="absolute -top-5 left-0 px-1 py-0.5 bg-neutral-500 text-white text-[9px] font-bold rounded-sm whitespace-nowrap">{REGION_LABELS[key]}</div>
                          </div>
                        );
                      })}

                      <div
                        className="absolute border-2 border-dashed border-blue-600 bg-blue-500/10 shadow-lg cursor-move pointer-events-auto select-none"
                        style={{ left: `${activeRect.x * 100}%`, top: `${activeRect.y * 100}%`, width: `${activeRect.width * 100}%`, height: `${activeRect.height * 100}%` }}
                        onPointerDown={(e) => handlePointerDown(e, "move")}
                      >
                        <div className="absolute top-1 left-1 px-1.5 py-0.5 bg-blue-600 text-white text-[9px] font-bold rounded-sm pointer-events-none select-none">{REGION_LABELS[selectedKey]}</div>
                        <div className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-full cursor-nwse-resize z-20" onPointerDown={(e) => handlePointerDown(e, "tl")} />
                        <div className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-full cursor-nesw-resize z-20" onPointerDown={(e) => handlePointerDown(e, "tr")} />
                        <div className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-full cursor-nwse-resize z-20" onPointerDown={(e) => handlePointerDown(e, "br")} />
                        <div className="absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-full cursor-nesw-resize z-20" onPointerDown={(e) => handlePointerDown(e, "bl")} />
                        <div className="absolute top-0 bottom-0 -left-1 w-2 cursor-ew-resize" onPointerDown={(e) => handlePointerDown(e, "l")} />
                        <div className="absolute top-0 bottom-0 -right-1 w-2 cursor-ew-resize" onPointerDown={(e) => handlePointerDown(e, "r")} />
                        <div className="absolute left-0 right-0 -top-1 h-2 cursor-ns-resize" onPointerDown={(e) => handlePointerDown(e, "t")} />
                        <div className="absolute left-0 right-0 -bottom-1 h-2 cursor-ns-resize" onPointerDown={(e) => handlePointerDown(e, "b")} />
                      </div>
                    </div>
                  )}
                </div>
              ) : processingStatus === "processing" ? (
                <div className="flex flex-col items-center justify-center space-y-2 text-neutral-400 p-6 text-center">
                  <p className="text-xs font-bold">처리 중...</p>
                </div>
              ) : processingStatus === "failed" ? (
                <div className="flex flex-col items-center justify-center space-y-2 text-rose-500 p-6 text-center">
                  <p className="text-xs font-bold">등록증 영역 인식 실패</p>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center space-y-2 text-neutral-400 p-6 text-center">
                  <ImageIcon size={36} className="text-neutral-300 dark:text-neutral-700" />
                  <p className="text-xs font-bold">등록된 이미지가 없습니다.</p>
                  <p className="text-[10px] text-neutral-400">상단의 "등록증 이미지 선택" 버튼을 눌러 테스트용 이미지를 등록해 주세요.</p>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-col space-y-6 min-h-0">
            <div className="space-y-2">
              <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">설정 대상 영역 선택</label>
              <div className="flex flex-col gap-1.5">
                {keys.map((key) => (
                  <button
                    key={key} type="button" onClick={() => setSelectedKey(key)}
                    className={`w-full flex justify-between items-center px-4 py-3 rounded-xl text-left text-xs font-bold transition border ${selectedKey === key ? "bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-900/50" : "bg-neutral-50 dark:bg-neutral-800/20 text-neutral-600 dark:text-neutral-300 border-neutral-100 dark:border-neutral-800 hover:bg-neutral-100/60"}`}
                  >
                    <span>{REGION_LABELS[key] || key}</span>
                    <span className="text-[10px] text-neutral-400 font-mono">
                      X:{draft[key].x.toFixed(2)} Y:{draft[key].y.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 p-4 bg-neutral-50 dark:bg-neutral-800/30 rounded-2xl border border-neutral-100 dark:border-neutral-800/60">
              <h4 className="text-xs font-bold text-neutral-700 dark:text-neutral-300">정밀 좌표 설정</h4>
              <div className="grid grid-cols-2 gap-3">
                {["x", "y", "width", "height"].map((f) => (
                  <div key={f} className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-400">{f.toUpperCase()} (0.0~1.0)</label>
                    <input type="text" value={textInputs[f as keyof typeof textInputs]} onChange={(e) => handleInputChange(f as any, e.target.value)} onBlur={() => handleInputBlur(f as any)} className="w-full text-xs font-mono px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500" />
                  </div>
                ))}
              </div>
              {validationMsg && <p className="text-[10px] text-rose-500 leading-tight font-medium mt-1">{validationMsg}</p>}
              <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/50 flex justify-end">
                <button type="button" onClick={handleCurrentReset} className="flex items-center gap-1.5 px-3 py-1.5 bg-neutral-200 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl text-[10px] font-bold transition">
                  <RotateCw size={10} /> 현재 영역 초기화
                </button>
              </div>
            </div>

          </div>

          {/* 영역 인식 진단 및 필드 미리보기 (전체 너비) */}
          <div className="col-span-1 lg:col-span-12 flex flex-col space-y-4 pt-4 border-t border-neutral-100 dark:border-neutral-800/60 shrink-0">
            <div className="border border-neutral-200 dark:border-neutral-800/80 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900 shadow-sm">
              <button
                type="button"
                onClick={() => setIsPreviewExpanded(!isPreviewExpanded)}
                className="w-full flex items-center justify-between px-5 py-4 bg-neutral-50 dark:bg-neutral-800/30 font-bold text-sm text-neutral-800 dark:text-neutral-200 cursor-pointer hover:bg-neutral-100/50 dark:hover:bg-neutral-800/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-4.5 h-4.5 text-blue-500" />
                  <span>실시간 영역 및 필드별 OCR 진단 대시보드</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-neutral-500">
                  <span className="bg-neutral-200/60 dark:bg-neutral-800 px-2.5 py-1 rounded-lg text-[10px] text-neutral-700 dark:text-neutral-300">상세 보기</span>
                  {isPreviewExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </div>
              </button>

              {isPreviewExpanded && (
                <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-100 dark:border-neutral-800">
                  {!imageUrl ? (
                    <div className="py-12 flex flex-col items-center justify-center text-center space-y-2">
                      <ImageIcon className="w-10 h-10 text-neutral-300 dark:text-neutral-700" />
                      <p className="text-xs font-bold text-neutral-400">등록된 이미지가 없습니다.</p>
                      <p className="text-[10px] text-neutral-400">이미지를 선택하면 영역 크롭 미리보기와 개별 필드 OCR 진단 도구가 활성화됩니다.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 min-h-0">
                      {/* 1. 선택 영역 미리보기 (xl:col-span-4) */}
                      <div className="xl:col-span-4 flex flex-col space-y-2 min-h-0">
                        <h5 className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                          현재 선택 필드 크롭: <span className="text-blue-600 dark:text-blue-400 font-extrabold">{REGION_LABELS[selectedKey] || selectedKey}</span>
                        </h5>
                        <div className="bg-neutral-50 dark:bg-neutral-950 rounded-2xl border border-neutral-200 dark:border-neutral-800/60 p-4 flex items-center justify-center min-h-[220px] max-h-[300px] overflow-auto">
                          <CropPreview imageUrl={imageUrl} rect={activeRect} intrinsicDimensions={imageDimensions} />
                        </div>
                      </div>

                      {/* 2. 영역 인식 진단 미리보기 (xl:col-span-4) */}
                      <div className="xl:col-span-4 flex flex-col space-y-2 min-h-0">
                        <h5 className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
                          전체 필드 크롭 이미지 진단
                        </h5>
                        <div className="border border-neutral-200 dark:border-neutral-800/60 rounded-2xl p-4 bg-neutral-50 dark:bg-neutral-950/20 max-h-[300px] overflow-y-auto space-y-2 scrollbar-thin">
                           {diagnosticCrops.length === 0 ? (
                             <p className="text-[10px] text-neutral-500 italic">이미지 로딩 중입니다...</p>
                           ) : (
                             <div className="grid grid-cols-2 gap-2">
                               {diagnosticCrops.map(c => (
                                 <div key={c.fieldName} className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-2.5 bg-white dark:bg-neutral-900 flex flex-col justify-between hover:shadow-xs transition">
                                   <p className="text-[10px] font-bold text-neutral-500 mb-1.5 truncate">{REGION_LABELS[c.fieldName] || c.fieldName}</p>
                                   {c.rect.width < 10 || c.rect.height < 10 ? (
                                      <p className="text-[9px] text-rose-500 font-bold bg-rose-50 dark:bg-rose-900/30 p-1.5 rounded">영역이 너무 작거나 비어있습니다.</p>
                                   ) : (
                                      <div className="bg-neutral-50 dark:bg-neutral-800/50 rounded flex items-center justify-center overflow-hidden border border-neutral-200 dark:border-neutral-800/80 p-1.5 min-h-[50px]">
                                         <img src={c.url} alt={c.fieldName} className="max-w-full max-h-12 object-contain" />
                                      </div>
                                   )}
                                   <p className="text-[8px] font-mono text-neutral-400 mt-2 text-right">
                                     {c.rect.width}x{c.rect.height}px
                                   </p>
                                 </div>
                               ))}
                             </div>
                           )}
                        </div>
                      </div>

                      {/* 3. OCR 진단 결과 (xl:col-span-4) */}
                      <div className="xl:col-span-4 flex flex-col space-y-2 min-h-0">
                        <div className="flex justify-between items-center h-5">
                          <h5 className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                            Tesseract 실시간 필드 OCR 진단
                          </h5>
                          {side === "front" && (
                            <button
                              type="button"
                              disabled={isOcrTesting}
                              onClick={handleFrontFieldOcrTest}
                              className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-[10px] font-bold rounded-lg transition shadow-xs flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              {isOcrTesting ? "인식 중..." : "앞면 필드 OCR 테스트"}
                            </button>
                          )}
                        </div>
                        <div className="border border-neutral-200 dark:border-neutral-800/60 rounded-2xl p-4 bg-neutral-50 dark:bg-neutral-950/20 max-h-[300px] overflow-y-auto space-y-2 scrollbar-thin">
                          {side !== "front" ? (
                            <div className="py-8 text-center">
                              <p className="text-[11px] text-neutral-400 italic">뒷면은 필드 OCR 진단 기능이 활성화되지 않습니다.</p>
                              <p className="text-[10px] text-neutral-400 mt-1">앞면 탭에서 외국인등록번호, 성명 등을 테스트해 보세요.</p>
                            </div>
                          ) : Object.keys(fieldOcrResults).length > 0 ? (
                            <div className="space-y-2 pr-1">
                              {Object.entries(fieldOcrResults).map(([fieldName, res]) => (
                                <div key={fieldName} className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-2.5 bg-white dark:bg-neutral-900 flex flex-col gap-1 hover:shadow-xs transition">
                                  <div className="flex justify-between items-center">
                                    <span className="text-[10px] font-bold text-neutral-500">{REGION_LABELS[fieldName] || fieldName}</span>
                                    {res.error ? (
                                      <span className="text-[9px] text-rose-500 font-semibold bg-rose-50 dark:bg-rose-950/30 px-1.5 py-0.5 rounded">실패</span>
                                    ) : (
                                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${res.confidence >= 80 ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400" : "bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400"}`}>
                                        신뢰도: {Math.round(res.confidence)}%
                                      </span>
                                    )}
                                  </div>
                                  {res.error ? (
                                    <p className="text-[11px] text-rose-500 font-medium">{res.error}</p>
                                  ) : (
                                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-2 rounded border border-neutral-100 dark:border-neutral-800/50 font-mono text-xs text-neutral-800 dark:text-neutral-200 break-all whitespace-pre-wrap">
                                      {res.text || <span className="text-neutral-400 italic">감지된 텍스트 없음</span>}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="py-8 text-center space-y-1">
                              <p className="text-[10px] text-neutral-500">인식 결과가 없습니다.</p>
                              <p className="text-[9px] text-neutral-400 leading-relaxed">
                                우측 상단의 <strong className="text-blue-500">"앞면 필드 OCR 테스트"</strong> 버튼을 클릭하면<br />
                                현재 조정한 실시간 영역에 기초한 필드 OCR을 개별 실행합니다.
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0 bg-neutral-50 dark:bg-neutral-800/10">
          <button type="button" onClick={handleFullReset} className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs font-bold transition">
            <RotateCw size={13} /> 전체 기본값 복원
          </button>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={requestClose} className="px-4 py-2.5 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs font-bold transition">
              변경 취소
            </button>
            <button type="button" onClick={handleSaveClick} className="flex items-center justify-center gap-1.5 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-blue-100 dark:shadow-none">
              <Settings size={13} /> 저장
            </button>
          </div>
        </div>

        <AnimatePresence>
          {showConfirmClose && (
            <div className="absolute inset-0 z-[300] bg-black/70 flex items-center justify-center p-4">
              <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl p-6 max-w-sm w-full space-y-4 border border-neutral-100 dark:border-neutral-800 text-center">
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">변경사항을 저장하지 않고 닫으시겠습니까?</h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">조정한 영역이 사라집니다.</p>
                <div className="flex gap-2 pt-2">
                  <button type="button" onClick={() => setShowConfirmClose(false)} className="flex-1 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition">계속 편집</button>
                  <button type="button" onClick={() => { setShowConfirmClose(false); onClose(); }} className="flex-1 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition shadow-xs">저장하지 않고 닫기</button>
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
