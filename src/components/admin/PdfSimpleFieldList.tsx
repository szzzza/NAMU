import React, { useState, useMemo } from "react";
import { Search, CheckCircle2, Plus, Sparkles, Tag, HelpCircle } from "lucide-react";
import { cn } from "../../lib/utils";
import { getPdfFormDataBindings, PdfFormDataBindingDefinition } from "../../config/pdfFormDataBindingCatalog";
import { PdfFieldMapping } from "../../types/pdfMapping";

interface PdfSimpleFieldListProps {
  templateKey: string;
  placedFields: PdfFieldMapping[];
  activePlacingBinding: PdfFormDataBindingDefinition | null;
  onSelectBindingForPlacement: (binding: PdfFormDataBindingDefinition | null) => void;
  onSelectExistingField: (fieldId: string) => void;
  selectedFieldId: string | null;
  currentPageIndex: number;
}

export default function PdfSimpleFieldList({
  templateKey,
  placedFields,
  activePlacingBinding,
  onSelectBindingForPlacement,
  onSelectExistingField,
  selectedFieldId,
  currentPageIndex,
}: PdfSimpleFieldListProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const allBindings = useMemo(() => {
    return getPdfFormDataBindings(templateKey);
  }, [templateKey]);

  // Extract unique categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    allBindings.forEach((b) => {
      if (b.categoryKo) set.add(b.categoryKo);
    });
    return ["all", ...Array.from(set)];
  }, [allBindings]);

  // Filter bindings by category and search query
  const filteredBindings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return allBindings.filter((b) => {
      if (selectedCategory !== "all" && b.categoryKo !== selectedCategory) {
        return false;
      }
      if (!query) return true;
      return (
        (b.labelKo || "").toLowerCase().includes(query) ||
        (b.categoryKo || "").toLowerCase().includes(query) ||
        (b.sampleValue || "").toLowerCase().includes(query) ||
        (b.descriptionKo || "").toLowerCase().includes(query) ||
        (b.key || "").toLowerCase().includes(query)
      );
    });
  }, [allBindings, selectedCategory, searchQuery]);

  // Map of binding keys to placed fields
  const placedBindingMap = useMemo(() => {
    const map = new Map<string, PdfFieldMapping[]>();
    placedFields.forEach((field) => {
      const key = field.bindingKey || field.fieldKey;
      if (key) {
        const list = map.get(key) || [];
        list.push(field);
        map.set(key, list);
      }
    });
    return map;
  }, [placedFields]);

  return (
    <div className="flex flex-col h-full bg-white dark:bg-neutral-900 border-r border-neutral-200 dark:border-neutral-800 select-none">
      {/* 1. Header & Guide */}
      <div className="p-3.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/70 shrink-0">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
            <Sparkles size={14} className="text-blue-600 dark:text-blue-400" />
            연결할 필드 목록
          </h3>
          <span className="text-[11px] font-medium text-neutral-500 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-2 py-0.5 rounded-full">
            총 {allBindings.length}개
          </span>
        </div>

        {/* Step Guide Tooltip */}
        <div className="p-2 bg-blue-50 dark:bg-blue-950/40 border border-blue-200/60 dark:border-blue-900/40 rounded-lg text-[11px] text-blue-800 dark:text-blue-300 leading-relaxed flex items-start gap-1.5">
          <HelpCircle size={14} className="shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
          <span>
            <b>연결 방법:</b> <b>+ 배치하기</b> 또는 <b>+ 추가하기</b>를 누른 후, 오른쪽 PDF의 빈칸을 <b>마우스로 드래그</b>하세요. (날짜, 성명 등 동일한 항목을 여러 곳에 중복 출력 가능)
          </span>
        </div>

        {/* Search Bar */}
        <div className="relative mt-2.5">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            placeholder="필드명 또는 내용 검색 (예: 성명, 연락처, 주소)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-neutral-900 dark:text-white placeholder-neutral-400"
          />
        </div>
      </div>

      {/* 2. Category Filter Pills */}
      <div className="px-3 py-2 border-b border-neutral-100 dark:border-neutral-800 flex items-center gap-1.5 overflow-x-auto shrink-0 no-scrollbar">
        {categories.map((cat) => {
          const isSelected = selectedCategory === cat;
          const label = cat === "all" ? "전체" : cat;
          return (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={cn(
                "px-2.5 py-1 text-[11px] font-semibold rounded-full shrink-0 transition-colors border",
                isSelected
                  ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                  : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* 3. Field Items List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {filteredBindings.map((binding) => {
          const isPlacingThis = activePlacingBinding?.key === binding.key;
          const matchedFields = placedBindingMap.get(binding.key) || [];
          const isPlaced = matchedFields.length > 0;
          const isCurrentPagePlaced = matchedFields.some((f) => f.pageIndex === currentPageIndex);
          const isSelectedFieldMatch = matchedFields.some((f) => f.id === selectedFieldId);

          return (
            <div
              key={binding.key}
              onClick={() => {
                if (isPlacingThis) {
                  onSelectBindingForPlacement(null);
                } else if (!isPlaced) {
                  onSelectBindingForPlacement(binding);
                } else if (matchedFields[0]) {
                  onSelectExistingField(matchedFields[0].id);
                }
              }}
              className={cn(
                "w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer relative group",
                isPlacingThis
                  ? "bg-blue-50 dark:bg-blue-950/60 border-blue-500 ring-2 ring-blue-500/30 shadow-md"
                  : isSelectedFieldMatch
                  ? "bg-blue-50/50 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800"
                  : "bg-white dark:bg-neutral-850 hover:bg-neutral-50 dark:hover:bg-neutral-800 border-neutral-200/80 dark:border-neutral-800 shadow-xs"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  {/* Field Korean Label */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-neutral-900 dark:text-white">
                      {binding.labelKo}
                    </span>
                    {binding.categoryKo && (
                      <span className="text-[10px] text-neutral-500 bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.2 rounded font-medium">
                        {binding.categoryKo}
                      </span>
                    )}
                  </div>

                  {/* Sample Value Preview */}
                  {binding.sampleValue && (
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1 truncate flex items-center gap-1">
                      <span className="text-[10px] text-neutral-400">샘플:</span>
                      <span className="font-mono text-neutral-700 dark:text-neutral-300 font-medium truncate">
                        {binding.sampleValue}
                      </span>
                    </div>
                  )}
                </div>

                {/* Placement status badge / Buttons */}
                <div className="shrink-0 flex flex-col items-end gap-1.5">
                  {isPlaced ? (
                    <>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (matchedFields[0]) {
                              const currentIndex = matchedFields.findIndex((f) => f.id === selectedFieldId);
                              const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % matchedFields.length : 0;
                              onSelectExistingField(matchedFields[nextIndex].id);
                            }
                          }}
                          className={cn(
                            "inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border transition-all hover:scale-105 cursor-pointer",
                            isCurrentPagePlaced
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                              : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400 border-neutral-300 dark:border-neutral-700"
                          )}
                          title="클릭 시 배치된 좌표로 이동하여 선택합니다"
                        >
                          <CheckCircle2 size={11} className="text-emerald-600 dark:text-emerald-400" />
                          {matchedFields.length > 1 ? `${matchedFields.length}곳 연결` : "연결됨"}
                        </button>
                      </div>

                      {/* '+ 추가하기' button to place another instance with the same bindingKey */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isPlacingThis) {
                            onSelectBindingForPlacement(null);
                          } else {
                            onSelectBindingForPlacement(binding);
                          }
                        }}
                        className={cn(
                          "text-[10px] font-bold px-2 py-0.5 rounded-full transition-all flex items-center gap-0.5 border cursor-pointer",
                          isPlacingThis
                            ? "bg-blue-600 text-white border-blue-600 animate-pulse shadow-xs"
                            : "bg-blue-50/80 hover:bg-blue-600 hover:text-white dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-900/60 shadow-2xs"
                        )}
                        title="다른 위치(예: 날짜, 서명란 등)에 동일한 값을 추가로 배치합니다"
                      >
                        <Plus size={10} />
                        {isPlacingThis ? "드래그 대기" : "추가하기"}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isPlacingThis) {
                          onSelectBindingForPlacement(null);
                        } else {
                          onSelectBindingForPlacement(binding);
                        }
                      }}
                      className={cn(
                        "text-[10px] font-bold px-2.5 py-1 rounded-full transition-all flex items-center gap-0.5 border cursor-pointer",
                        isPlacingThis
                          ? "bg-blue-600 text-white border-blue-600 animate-pulse shadow-xs"
                          : "bg-neutral-50 dark:bg-neutral-800 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-900 hover:bg-blue-600 hover:text-white hover:border-blue-600 shadow-2xs"
                      )}
                      title="PDF 상에 드래그하여 이 필드를 배치합니다"
                    >
                      <Plus size={11} />
                      {isPlacingThis ? "드래그 대기" : "배치하기"}
                    </button>
                  )}
                </div>
              </div>

              {/* Placement Active Instruction Bar */}
              {isPlacingThis && (
                <div className="mt-2 pt-2 border-t border-blue-200 dark:border-blue-900/60 text-[10px] text-blue-700 dark:text-blue-300 flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-ping" />
                    PDF 빈칸을 드래그하세요
                  </span>
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectBindingForPlacement(null);
                    }}
                    className="text-[10px] text-blue-500 hover:underline cursor-pointer"
                  >
                    취소
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {filteredBindings.length === 0 && (
          <div className="py-12 text-center text-xs text-neutral-400">
            검색 결과가 없습니다.
          </div>
        )}
      </div>
    </div>
  );
}
