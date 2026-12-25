import React, { useState } from "react";
import {
  Trash2,
  RefreshCw,
  Minus,
  Plus,
  Type,
  Check,
  ChevronDown,
  X,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyEnd,
} from "lucide-react";
import { cn } from "../../lib/utils";
import { getPdfFormDataBindings, getPdfFormDataBinding, PdfFormDataBindingDefinition } from "../../config/pdfFormDataBindingCatalog";
import { getPdfFieldMetadata } from "../../config/pdfFieldMetadata";
import { PdfFieldMapping } from "../../types/pdfMapping";

interface PdfFloatingFieldToolbarProps {
  field: PdfFieldMapping;
  templateKey: string;
  onUpdateField: (updated: Partial<PdfFieldMapping>) => void;
  onDeleteField: () => void;
  onDuplicateField: () => void;
  zoom: number;
  style?: React.CSSProperties;
  className?: string;
}

export default function PdfFloatingFieldToolbar({
  field,
  templateKey,
  onUpdateField,
  onDeleteField,
  onDuplicateField,
  zoom,
  style,
  className,
}: PdfFloatingFieldToolbarProps) {
  const [isBindingPickerOpen, setIsBindingPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const allBindings = getPdfFormDataBindings(templateKey);

  let currentLabelKo = "미지정 필드";
  if (field.isCustom) {
    const binding = getPdfFormDataBinding(templateKey, field.bindingKey || "");
    currentLabelKo = field.labelKo || binding?.labelKo || field.bindingKey || "사용자 추가 필드";
  } else {
    const meta = getPdfFieldMetadata(templateKey, field.fieldKey);
    currentLabelKo = meta.shortLabelKo || meta.labelKo || field.fieldKey;
  }

  const filteredBindings = allBindings.filter((b) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      b.labelKo.toLowerCase().includes(q) ||
      (b.categoryKo && b.categoryKo.toLowerCase().includes(q)) ||
      b.key.toLowerCase().includes(q)
    );
  });

  const handleFontSizeChange = (delta: number) => {
    const current = field.fontSize || 10;
    const next = Math.max(6, Math.min(36, current + delta));
    onUpdateField({ fontSize: next });
  };

  const handleAlignToggle = () => {
    const nextAlign =
      field.align === "left" || !field.align ? "center" : field.align === "center" ? "right" : "left";
    onUpdateField({ align: nextAlign });
  };

  const handleVerticalAlignToggle = () => {
    const nextVAlign =
      field.verticalAlign === "middle" || !field.verticalAlign
        ? "top"
        : field.verticalAlign === "top"
        ? "bottom"
        : "middle";
    onUpdateField({ verticalAlign: nextVAlign });
  };

  return (
    <div
      style={{
        position: "absolute",
        left: "50%",
        top: "-42px",
        transform: "translateX(-50%)",
        zIndex: 60,
        ...style,
      }}
      className={cn(
        "flex items-center gap-1 bg-neutral-900/90 hover:bg-neutral-900 text-white px-2 py-1 rounded-lg shadow-xl border border-neutral-700/80 text-[11px] whitespace-nowrap select-none backdrop-blur-md animate-in fade-in zoom-in-95 duration-100",
        className
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* 1. Field Label & Swap Button */}
      <div className="relative">
        <button
          onClick={() => setIsBindingPickerOpen(!isBindingPickerOpen)}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-neutral-800 text-blue-300 font-bold transition-colors"
          title="클릭하여 다른 데이터 필드로 변경"
        >
          <span className="max-w-[120px] truncate">{currentLabelKo}</span>
          <ChevronDown size={12} className="opacity-70" />
        </button>

        {/* Binding Swap Popover */}
        {isBindingPickerOpen && (
          <div className="absolute left-0 top-full mt-1.5 w-60 max-h-64 bg-white dark:bg-neutral-850 text-neutral-900 dark:text-white rounded-xl shadow-2xl border border-neutral-200 dark:border-neutral-700 p-2 z-[70] flex flex-col">
            <div className="flex items-center justify-between pb-1.5 border-b border-neutral-100 dark:border-neutral-800 mb-1.5">
              <span className="text-[11px] font-bold text-neutral-500">필드 연결 변경</span>
              <button
                onClick={() => setIsBindingPickerOpen(false)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-white"
              >
                <X size={13} />
              </button>
            </div>

            <input
              type="text"
              placeholder="필드명 검색..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full px-2 py-1 text-xs bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg outline-none mb-1.5"
              autoFocus
            />

            <div className="overflow-y-auto flex-1 space-y-1 max-h-40">
              {filteredBindings.map((b) => (
                <button
                  key={b.key}
                  onClick={() => {
                    onUpdateField({
                      bindingKey: b.key,
                      type: b.defaultMappingType as any,
                      isCustom: true,
                      labelKo: b.labelKo,
                      isCustomInput: false,
                      ...(field.aiConfidence === "low" ? { aiConfidence: "high" } : {}),
                    });
                    setIsBindingPickerOpen(false);
                  }}
                  className="w-full text-left px-2 py-1 rounded text-[11px] hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:text-blue-600 flex items-center justify-between"
                >
                  <span className="font-medium truncate">{b.labelKo}</span>
                  {b.categoryKo && (
                    <span className="text-[9px] text-neutral-400 shrink-0 ml-1">
                      {b.categoryKo}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="w-[1px] h-3 bg-neutral-700 mx-0.5" />

      {/* 2. Font Size Quick Adjust */}
      <div className="flex items-center gap-0.5">
        <button
          onClick={() => handleFontSizeChange(-1)}
          className="p-1 rounded hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
          title="글자 크기 축소 (-1pt)"
        >
          <Minus size={11} />
        </button>
        <span className="font-mono text-[10px] font-bold px-1 min-w-[20px] text-center text-neutral-200">
          {field.fontSize || 10}
        </span>
        <button
          onClick={() => handleFontSizeChange(1)}
          className="p-1 rounded hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
          title="글자 크기 확대 (+1pt)"
        >
          <Plus size={11} />
        </button>
      </div>

      <div className="w-[1px] h-3 bg-neutral-700 mx-0.5" />

      {/* 3. Text Alignment Toggle */}
      <button
        onClick={handleAlignToggle}
        className="p-1 rounded hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
        title={`가로 정렬 변경 (현재: ${field.align === "center" ? "가운데" : field.align === "right" ? "우측" : "좌측"})`}
      >
        {field.align === "center" ? (
          <AlignCenter size={12} />
        ) : field.align === "right" ? (
          <AlignRight size={12} />
        ) : (
          <AlignLeft size={12} />
        )}
      </button>

      {/* 3.1 Vertical Alignment Toggle */}
      {field.type !== "check" && (
        <button
          onClick={handleVerticalAlignToggle}
          className="p-1 rounded hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
          title={`세로 정렬 변경 (현재: ${field.verticalAlign === "top" ? "위쪽" : field.verticalAlign === "bottom" ? "아래쪽" : "가운데"})`}
        >
          {field.verticalAlign === "top" ? (
            <AlignVerticalJustifyStart size={12} />
          ) : field.verticalAlign === "bottom" ? (
            <AlignVerticalJustifyEnd size={12} />
          ) : (
            <AlignVerticalJustifyCenter size={12} />
          )}
        </button>
      )}

      {field.aiConfidence === "low" && (
        <>
          <div className="w-[1px] h-3 bg-neutral-700 mx-0.5" />
          <button
            type="button"
            onClick={() => onUpdateField({ aiConfidence: "high" })}
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold text-[10px] transition-colors cursor-pointer"
            title="위치와 연결 항목을 확인 완료로 표시합니다"
          >
            <Check size={11} />
            확인
          </button>
        </>
      )}

      <div className="w-[1px] h-3 bg-neutral-700 mx-0.5" />

      {/* 4. Delete button */}
      <button
        onClick={onDeleteField}
        className="p-1 rounded hover:bg-red-500/30 text-red-400 hover:text-red-300 transition-colors"
        title="필드 삭제"
      >
        <Trash2 size={12} />
      </button>
    </div>
  );
}
