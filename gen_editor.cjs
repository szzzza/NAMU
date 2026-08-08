const fs = require('fs');

const editorCode = `import React, { useState, useEffect, useRef } from "react";
import ReactDOM from "react-dom";
import { X, Upload, RotateCw, Settings, Info, Image as ImageIcon } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { OcrRegion, ResidenceDocumentType, ResidenceDocumentSide, getResidenceRegions } from "../../config/residenceCardOcrRegions";
import { CropPreview } from "./CropPreview";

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
}

type HandleType = "move" | "tl" | "t" | "tr" | "r" | "br" | "b" | "bl" | "l";

export function ResidenceCardOcrRegionEditor({ isOpen, onClose, docType, side, initialRegions, onSave }: ResidenceCardOcrRegionEditorProps) {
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
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const [renderedDimensions, setRenderedDimensions] = useState<{ width: number; height: number } | null>(null);
  const [textInputs, setTextInputs] = useState({ x: "", y: "", width: "", height: "" });
  const [validationMsg, setValidationMsg] = useState<string | null>(null);
  const [showConfirmClose, setShowConfirmClose] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (selectedImage) {
      const url = URL.createObjectURL(selectedImage);
      setImageUrl(url);
      return () => URL.revokeObjectURL(url);
    } else {
      setImageUrl(null);
    }
  }, [selectedImage]);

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
      const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
      if (validTypes.includes(f.type)) {
        setSelectedImage(f);
      } else {
        alert("PNG, JPG, JPEG, WEBP 이미지만 지원합니다.");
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
    const def = getResidenceRegions(docType, side).find(r => r.field === selectedKey);
    if (def) {
      setDraft(p => ({ ...p, [selectedKey]: { ...def } }));
    }
  };

  const handleFullReset = () => {
    const defs = getResidenceRegions(docType, side);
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
    <div className="fixed inset-0 z-[400] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm font-sans" onClick={requestClose}>
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl max-h-[90vh] bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-neutral-200 dark:border-neutral-800"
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
          <button onClick={requestClose} className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors"><X size={24} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 min-h-0">
          <div className="lg:col-span-8 flex flex-col space-y-4">
            <div className="flex items-center justify-between bg-neutral-50 dark:bg-neutral-800/50 p-3 rounded-2xl border border-neutral-100 dark:border-neutral-800/80">
              <div className="text-sm font-bold text-neutral-700 dark:text-neutral-300 pl-2">레퍼런스 이미지 업로드 (브라우저 임시)</div>
              <div>
                <input type="file" accept="image/png, image/jpeg, image/jpg, image/webp" ref={fileInputRef} onChange={handleFileChange} className="hidden" />
                <button onClick={() => fileInputRef.current?.click()} className="flex items-center gap-1.5 px-4 py-2 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 text-xs font-bold transition">
                  <Upload size={14} /> 이미지 선택
                </button>
              </div>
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
                        const boxStyle = { left: \`\${rect.x * 100}%\`, top: \`\${rect.y * 100}%\`, width: \`\${rect.width * 100}%\`, height: \`\${rect.height * 100}%\` };
                        return (
                          <div key={key} className="absolute border border-neutral-400/50 bg-neutral-500/10 pointer-events-none" style={boxStyle}>
                            <div className="absolute -top-5 left-0 px-1 py-0.5 bg-neutral-500 text-white text-[9px] font-bold rounded-sm whitespace-nowrap">{REGION_LABELS[key]}</div>
                          </div>
                        );
                      })}

                      <div
                        className="absolute border-2 border-dashed border-blue-600 bg-blue-500/10 shadow-lg cursor-move pointer-events-auto select-none"
                        style={{ left: \`\${activeRect.x * 100}%\`, top: \`\${activeRect.y * 100}%\`, width: \`\${activeRect.width * 100}%\`, height: \`\${activeRect.height * 100}%\` }}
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
              ) : (
                <div className="flex flex-col items-center justify-center space-y-2 text-neutral-400 p-6 text-center">
                  <ImageIcon size={36} className="text-neutral-300 dark:text-neutral-700" />
                  <p className="text-xs font-bold">등록된 이미지가 없습니다.</p>
                  <p className="text-[10px] text-neutral-400">상단의 "이미지 선택" 버튼을 눌러 테스트용 이미지를 등록해 주세요.</p>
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
                    className={\`w-full flex justify-between items-center px-4 py-3 rounded-xl text-left text-xs font-bold transition border \${selectedKey === key ? "bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-900/50" : "bg-neutral-50 dark:bg-neutral-800/20 text-neutral-600 dark:text-neutral-300 border-neutral-100 dark:border-neutral-800 hover:bg-neutral-100/60"}\`}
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

            <div className="flex-1 min-h-0">
              <CropPreview imageUrl={imageUrl} rect={activeRect} intrinsicDimensions={imageDimensions} />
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
`;

fs.writeFileSync('src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', editorCode, 'utf8');
console.log('Done generating editor');
