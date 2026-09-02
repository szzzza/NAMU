import React, { useState } from "react";
import {
  Plus,
  Trash2,
  Edit2,
  ChevronDown,
  ChevronUp,
  Calculator,
  Layers,
  Sparkles,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  FileText,
  HelpCircle,
  Tag,
  Hash,
} from "lucide-react";
import {
  PointsCalculatorItem,
  PointCategory,
  PointCategoryItem,
} from "../types";
import { DEFAULT_POINTS_CALCULATORS } from "../data/defaultPointsCalculators";

interface AdminPointsCalculatorSettingsProps {
  pointsCalculators: PointsCalculatorItem[];
  setPointsCalculators: React.Dispatch<
    React.SetStateAction<PointsCalculatorItem[]>
  >;
  onSaveToStorage?: (newCalculators: PointsCalculatorItem[]) => Promise<void> | void;
  addToast?: (toast: {
    id?: string;
    type?: "success" | "error" | "info" | "warning";
    message: string;
  }) => void;
}

export const AdminPointsCalculatorSettings: React.FC<
  AdminPointsCalculatorSettingsProps
> = ({
  pointsCalculators,
  setPointsCalculators,
  onSaveToStorage,
  addToast,
}) => {
  // Expand states
  const [expandedCalcItems, setExpandedCalcItems] = useState<{
    [key: string]: boolean;
  }>({
    "e-7-4": true,
  });
  const [expandedCategories, setExpandedCategories] = useState<{
    [key: string]: boolean;
  }>({});

  // Calculator Modals
  const [isAddCalcModalOpen, setIsAddCalcModalOpen] = useState(false);
  const [editingCalc, setEditingCalc] = useState<PointsCalculatorItem | null>(
    null
  );
  const [deleteCalcConfirmId, setDeleteCalcConfirmId] = useState<string | null>(
    null
  );
  const [calcFormData, setCalcFormData] = useState<
    Omit<PointsCalculatorItem, "id" | "updatedAt">
  >({
    visaCode: "E-7-4",
    title: "",
    description: "",
    passThreshold: 52,
    maxScore: 100,
    bonusLimit: 30,
    notice: "",
    categories: [],
  });

  // Category Modal
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategoryCalcId, setEditingCategoryCalcId] = useState<
    string | null
  >(null);
  const [editingCategory, setEditingCategory] = useState<PointCategory | null>(
    null
  );
  const [categoryFormData, setCategoryFormData] = useState<
    Omit<PointCategory, "id" | "items">
  >({
    name: "",
    type: "basic",
    description: "",
    maxPoints: undefined,
    selectionType: "single",
  });
  const [deleteCategoryConfirm, setDeleteCategoryConfirm] = useState<{
    calcId: string;
    categoryId: string;
    categoryName: string;
  } | null>(null);

  // Item Modal
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItemCalcId, setEditingItemCalcId] = useState<string | null>(
    null
  );
  const [editingItemCategoryId, setEditingItemCategoryId] = useState<
    string | null
  >(null);
  const [editingItem, setEditingItem] = useState<PointCategoryItem | null>(null);
  const [itemFormData, setItemFormData] = useState<
    Omit<PointCategoryItem, "id">
  >({
    name: "",
    points: 10,
    description: "",
  });
  const [deleteItemConfirm, setDeleteItemConfirm] = useState<{
    calcId: string;
    categoryId: string;
    itemId: string;
    itemName: string;
  } | null>(null);

  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  // Helper to persist changes
  const saveState = async (newList: PointsCalculatorItem[], msg?: string) => {
    setPointsCalculators(newList);
    try {
      localStorage.setItem("points_calculators", JSON.stringify(newList));
      if (onSaveToStorage) {
        await onSaveToStorage(newList);
      }
      if (addToast && msg) {
        addToast({
          id: String(Date.now()),
          type: "success",
          message: msg,
        });
      }
    } catch (e) {
      console.error("Failed to save points calculators:", e);
    }
  };

  // Toggle Accordions
  const toggleCalc = (id: string) => {
    setExpandedCalcItems((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleCategory = (calcId: string, categoryId: string) => {
    const key = `${calcId}_${categoryId}`;
    setExpandedCategories((prev) => ({
      ...prev,
      [key]: prev[key] === undefined ? false : !prev[key],
    }));
  };

  // Calculator CRUD Handlers
  const handleOpenAddCalc = () => {
    setEditingCalc(null);
    setCalcFormData({
      visaCode: "E-7-4",
      title: "",
      description: "",
      passThreshold: 52,
      maxScore: 100,
      bonusLimit: 30,
      notice: "",
      categories: [],
    });
    setIsAddCalcModalOpen(true);
  };

  const handleOpenEditCalc = (calc: PointsCalculatorItem) => {
    setEditingCalc(calc);
    setCalcFormData({
      visaCode: calc.visaCode,
      title: calc.title,
      description: calc.description || "",
      passThreshold: calc.passThreshold,
      maxScore: calc.maxScore || 100,
      bonusLimit: calc.bonusLimit || 0,
      notice: calc.notice || "",
      categories: calc.categories || [],
    });
    setIsAddCalcModalOpen(true);
  };

  const handleSaveCalc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calcFormData.title.trim()) return;

    let updated: PointsCalculatorItem[];
    if (editingCalc) {
      updated = pointsCalculators.map((c) =>
        c.id === editingCalc.id
          ? {
              ...c,
              ...calcFormData,
              updatedAt: new Date().toISOString(),
            }
          : c
      );
      await saveState(updated, "점수제 계산기가 수정되었습니다.");
    } else {
      const newCalc: PointsCalculatorItem = {
        id: `calc-${Date.now()}`,
        ...calcFormData,
        updatedAt: new Date().toISOString(),
        categories: [],
      };
      updated = [...pointsCalculators, newCalc];
      setExpandedCalcItems((prev) => ({ ...prev, [newCalc.id]: true }));
      await saveState(updated, "새 점수제 계산기가 추가되었습니다.");
    }

    setIsAddCalcModalOpen(false);
    setEditingCalc(null);
  };

  const handleDeleteCalc = async (id: string) => {
    const updated = pointsCalculators.filter((c) => c.id !== id);
    await saveState(updated, "점수제 계산기가 삭제되었습니다.");
    setDeleteCalcConfirmId(null);
  };

  // Category CRUD Handlers
  const handleOpenAddCategory = (calcId: string) => {
    setEditingCategoryCalcId(calcId);
    setEditingCategory(null);
    setCategoryFormData({
      name: "",
      type: "basic",
      description: "",
      maxPoints: undefined,
      selectionType: "single",
    });
    setIsCategoryModalOpen(true);
  };

  const handleOpenEditCategory = (calcId: string, cat: PointCategory) => {
    setEditingCategoryCalcId(calcId);
    setEditingCategory(cat);
    setCategoryFormData({
      name: cat.name,
      type: cat.type,
      description: cat.description || "",
      maxPoints: cat.maxPoints,
      selectionType: cat.selectionType || "single",
    });
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategoryCalcId || !categoryFormData.name.trim()) return;

    const updated = pointsCalculators.map((c) => {
      if (c.id !== editingCategoryCalcId) return c;
      const currentCategories = c.categories || [];
      let nextCategories: PointCategory[];

      if (editingCategory) {
        nextCategories = currentCategories.map((cat) =>
          cat.id === editingCategory.id
            ? {
                ...cat,
                ...categoryFormData,
              }
            : cat
        );
      } else {
        const newCat: PointCategory = {
          id: `cat-${Date.now()}`,
          ...categoryFormData,
          items: [],
        };
        nextCategories = [...currentCategories, newCat];
        setExpandedCategories((prev) => ({
          ...prev,
          [`${editingCategoryCalcId}_${newCat.id}`]: true,
        }));
      }

      return {
        ...c,
        categories: nextCategories,
        updatedAt: new Date().toISOString(),
      };
    });

    await saveState(
      updated,
      editingCategory
        ? "점수 유형이 수정되었습니다."
        : "새 점수 유형이 추가되었습니다."
    );
    setIsCategoryModalOpen(false);
    setEditingCategory(null);
    setEditingCategoryCalcId(null);
  };

  const handleDeleteCategory = async () => {
    if (!deleteCategoryConfirm) return;
    const { calcId, categoryId } = deleteCategoryConfirm;

    const updated = pointsCalculators.map((c) => {
      if (c.id !== calcId) return c;
      return {
        ...c,
        categories: (c.categories || []).filter((cat) => cat.id !== categoryId),
        updatedAt: new Date().toISOString(),
      };
    });

    await saveState(updated, "점수 유형이 삭제되었습니다.");
    setDeleteCategoryConfirm(null);
  };

  // Item CRUD Handlers
  const handleOpenAddItem = (calcId: string, categoryId: string) => {
    setEditingItemCalcId(calcId);
    setEditingItemCategoryId(categoryId);
    setEditingItem(null);
    setItemFormData({
      name: "",
      points: 10,
      description: "",
    });
    setIsItemModalOpen(true);
  };

  const handleOpenEditItem = (
    calcId: string,
    categoryId: string,
    item: PointCategoryItem
  ) => {
    setEditingItemCalcId(calcId);
    setEditingItemCategoryId(categoryId);
    setEditingItem(item);
    setItemFormData({
      name: item.name,
      points: item.points,
      description: item.description || "",
    });
    setIsItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !editingItemCalcId ||
      !editingItemCategoryId ||
      !itemFormData.name.trim()
    )
      return;

    const updated = pointsCalculators.map((c) => {
      if (c.id !== editingItemCalcId) return c;
      const nextCategories = (c.categories || []).map((cat) => {
        if (cat.id !== editingItemCategoryId) return cat;
        const currentItems = cat.items || [];
        let nextItems: PointCategoryItem[];

        if (editingItem) {
          nextItems = currentItems.map((it) =>
            it.id === editingItem.id
              ? {
                  ...it,
                  ...itemFormData,
                }
              : it
          );
        } else {
          const newItem: PointCategoryItem = {
            id: `item-${Date.now()}`,
            ...itemFormData,
          };
          nextItems = [...currentItems, newItem];
        }

        return {
          ...cat,
          items: nextItems,
        };
      });

      return {
        ...c,
        categories: nextCategories,
        updatedAt: new Date().toISOString(),
      };
    });

    await saveState(
      updated,
      editingItem
        ? "세부 항목이 수정되었습니다."
        : "새 세부 항목이 추가되었습니다."
    );
    setIsItemModalOpen(false);
    setEditingItem(null);
    setEditingItemCalcId(null);
    setEditingItemCategoryId(null);
  };

  const handleDeleteItem = async () => {
    if (!deleteItemConfirm) return;
    const { calcId, categoryId, itemId } = deleteItemConfirm;

    const updated = pointsCalculators.map((c) => {
      if (c.id !== calcId) return c;
      const nextCategories = (c.categories || []).map((cat) => {
        if (cat.id !== categoryId) return cat;
        return {
          ...cat,
          items: (cat.items || []).filter((it) => it.id !== itemId),
        };
      });

      return {
        ...c,
        categories: nextCategories,
        updatedAt: new Date().toISOString(),
      };
    });

    await saveState(updated, "세부 항목이 삭제되었습니다.");
    setDeleteItemConfirm(null);
  };

  // Reset to default
  const handleResetDefaults = async () => {
    await saveState(
      DEFAULT_POINTS_CALCULATORS,
      "기본 계산기(E-7-4, F-2-7) 설정으로 초기화되었습니다."
    );
    setIsResetConfirmOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div>
          <h3 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
            <Calculator className="text-blue-600 dark:text-blue-400" size={20} />
            비자 점수제 계산기 관리
          </h3>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            비자별 점수 계산기를 생성하고 각 점수 유형(기본/가점/감점) 및 세부 항목별 배점을 자유롭게 설정하세요.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setIsResetConfirmOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition-all cursor-pointer"
            title="기본 템플릿(E-7-4, F-2-7)으로 복원"
          >
            <RotateCcw size={14} />
            기본값 복원
          </button>
          <button
            type="button"
            onClick={handleOpenAddCalc}
            className="flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-sm shadow-blue-500/25 cursor-pointer"
          >
            <Plus size={16} />
            계산기 추가
          </button>
        </div>
      </div>

      {/* Calculator List */}
      <div className="space-y-4">
        {pointsCalculators.map((calc) => {
          const isExpanded = !!expandedCalcItems[calc.id];
          const calcDate = calc.updatedAt ? new Date(calc.updatedAt) : new Date();
          const dateStr = `${calcDate.getFullYear()}.${String(
            calcDate.getMonth() + 1
          ).padStart(2, "0")}.${String(calcDate.getDate()).padStart(
            2,
            "0"
          )} ${String(calcDate.getHours()).padStart(2, "0")}:${String(
            calcDate.getMinutes()
          ).padStart(2, "0")}`;

          const totalCategories = calc.categories?.length || 0;
          const totalItems = (calc.categories || []).reduce(
            (acc, cat) => acc + (cat.items?.length || 0),
            0
          );

          return (
            <div
              key={calc.id}
              className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900 shadow-sm transition-all"
            >
              {/* Header Bar */}
              <button
                type="button"
                onClick={() => toggleCalc(calc.id)}
                className="w-full flex items-center justify-between p-4 md:p-5 bg-neutral-50/90 dark:bg-neutral-800/60 hover:bg-neutral-100/90 dark:hover:bg-neutral-800/90 transition-all text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="px-2.5 py-1 text-xs font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 rounded-lg">
                    {calc.visaCode}
                  </span>
                  <span className="font-extrabold text-neutral-900 dark:text-white text-base md:text-lg">
                    {calc.title}
                  </span>
                  <span className="text-xs text-neutral-400 bg-neutral-200/60 dark:bg-neutral-700/60 px-2 py-0.5 rounded-full font-medium">
                    유형 {totalCategories}개 · 세부 항목 {totalItems}개
                  </span>
                </div>
                <div className="flex items-center gap-3 text-neutral-400">
                  <span className="text-xs md:text-sm font-normal text-neutral-400 hidden sm:inline">
                    최근 수정: {dateStr}
                  </span>
                  {isExpanded ? (
                    <ChevronUp size={20} className="text-neutral-500" />
                  ) : (
                    <ChevronDown size={20} className="text-neutral-500" />
                  )}
                </div>
              </button>

              {/* Expanded Section */}
              {isExpanded && (
                <div className="p-5 space-y-5 bg-white dark:bg-neutral-900 border-t border-neutral-200/80 dark:border-neutral-800">
                  {calc.description && (
                    <p className="text-xs md:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                      {calc.description}
                    </p>
                  )}

                  {/* Summary Metric Badges */}
                  <div className="grid grid-cols-3 gap-3 bg-neutral-50 dark:bg-neutral-800/40 p-3.5 rounded-xl border border-neutral-200/60 dark:border-neutral-700/60 text-center">
                    <div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mb-0.5">합격 기준점</div>
                      <div className="text-base font-bold text-blue-600 dark:text-blue-400">{calc.passThreshold}점</div>
                    </div>
                    <div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mb-0.5">총 만점</div>
                      <div className="text-base font-bold text-neutral-800 dark:text-neutral-200">{calc.maxScore || 100}점</div>
                    </div>
                    <div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mb-0.5">가점 상한</div>
                      <div className="text-base font-bold text-emerald-600 dark:text-emerald-400">{calc.bonusLimit || 0}점</div>
                    </div>
                  </div>

                  {calc.notice && (
                    <div className="p-3.5 bg-amber-50/80 dark:bg-amber-900/15 rounded-xl border border-amber-200/70 dark:border-amber-900/30 text-xs md:text-sm text-amber-900 dark:text-amber-300">
                      <span className="font-semibold block mb-1">💡 실무 유의사항</span>
                      <p className="leading-relaxed whitespace-pre-wrap">{calc.notice}</p>
                    </div>
                  )}

                  {/* Categories and Items Section */}
                  <div className="pt-3 border-t border-neutral-200/80 dark:border-neutral-800 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                          <Layers size={16} className="text-blue-600 dark:text-blue-400" />
                          점수 유형 및 세부 항목 설정
                        </h4>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                          점수 유형을 만들고 각 유형 아래에 세부 배점 항목을 추가할 수 있습니다.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenAddCategory(calc.id)}
                        className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-sm shadow-blue-500/20 cursor-pointer"
                      >
                        <Plus size={14} />
                        점수 유형 추가
                      </button>
                    </div>

                    {/* Category List */}
                    <div className="space-y-3 mt-2">
                      {(calc.categories || []).map((category) => {
                        const catKey = `${calc.id}_${category.id}`;
                        const isCatExpanded = expandedCategories[catKey] ?? true;
                        const typeBadge =
                          category.type === "bonus"
                            ? {
                                label: "가점항목",
                                color:
                                  "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
                              }
                            : category.type === "deduction"
                            ? {
                                label: "감점항목",
                                color:
                                  "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300 border-rose-200 dark:border-rose-800",
                              }
                            : {
                                label: "기본항목",
                                color:
                                  "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 border-blue-200 dark:border-blue-800",
                              };

                        const selectionBadge =
                          category.selectionType === "multiple"
                            ? "다중 선택"
                            : "단일 선택";

                        return (
                          <div
                            key={category.id}
                            className="border border-neutral-200 dark:border-neutral-700/80 rounded-xl overflow-hidden bg-neutral-50/40 dark:bg-neutral-800/40 shadow-sm"
                          >
                            {/* Category Header */}
                            <div className="flex items-center justify-between p-3 bg-neutral-100/70 dark:bg-neutral-800/80 border-b border-neutral-200/70 dark:border-neutral-700/70 flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => toggleCategory(calc.id, category.id)}
                                className="flex items-center gap-2 text-left flex-1 min-w-[200px] cursor-pointer"
                              >
                                <span
                                  className={`px-2 py-0.5 text-[11px] font-bold rounded-md border ${typeBadge.color}`}
                                >
                                  {typeBadge.label}
                                </span>
                                <span className="font-bold text-sm text-neutral-900 dark:text-white">
                                  {category.name}
                                </span>
                                <span className="text-[11px] text-neutral-500 dark:text-neutral-400 bg-neutral-200/60 dark:bg-neutral-700/60 px-1.5 py-0.5 rounded">
                                  {selectionBadge}
                                </span>
                                {category.maxPoints !== undefined &&
                                  category.maxPoints > 0 && (
                                    <span className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">
                                      (최대 {category.maxPoints}점)
                                    </span>
                                  )}
                                <span className="text-[11px] text-neutral-400 bg-neutral-200/50 dark:bg-neutral-700/40 px-1.5 py-0.5 rounded-full font-medium">
                                  {category.items?.length || 0}개 항목
                                </span>
                              </button>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenAddItem(calc.id, category.id)
                                  }
                                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-lg transition-colors cursor-pointer"
                                  title="세부 항목 추가"
                                >
                                  <Plus size={13} />
                                  항목 추가
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenEditCategory(calc.id, category)
                                  }
                                  className="p-1.5 text-neutral-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-neutral-200/50 dark:hover:bg-neutral-700 rounded-lg transition-colors cursor-pointer"
                                  title="유형 수정"
                                >
                                  <Edit2 size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteCategoryConfirm({
                                      calcId: calc.id,
                                      categoryId: category.id,
                                      categoryName: category.name,
                                    })
                                  }
                                  className="p-1.5 text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-neutral-200/50 dark:hover:bg-neutral-700 rounded-lg transition-colors cursor-pointer"
                                  title="유형 삭제"
                                >
                                  <Trash2 size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleCategory(calc.id, category.id)
                                  }
                                  className="p-1.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                                >
                                  {isCatExpanded ? (
                                    <ChevronUp size={16} />
                                  ) : (
                                    <ChevronDown size={16} />
                                  )}
                                </button>
                              </div>
                            </div>

                            {/* Category Items */}
                            {isCatExpanded && (
                              <div className="p-3 space-y-2 bg-white dark:bg-neutral-900/30">
                                {category.description && (
                                  <p className="text-xs text-neutral-500 dark:text-neutral-400 pb-2 border-b border-neutral-100 dark:border-neutral-800">
                                    {category.description}
                                  </p>
                                )}

                                {!category.items ||
                                category.items.length === 0 ? (
                                  <div className="py-4 text-center text-xs text-neutral-400 bg-neutral-50 dark:bg-neutral-800/30 rounded-lg border border-dashed border-neutral-200 dark:border-neutral-700">
                                    등록된 세부 항목이 없습니다. 상단의{" "}
                                    <strong>[+ 항목 추가]</strong> 버튼을 눌러
                                    점수 기준 항목을 추가해 주세요.
                                  </div>
                                ) : (
                                  <div className="space-y-1.5">
                                    {category.items.map((item) => {
                                      const isPositive = item.points >= 0;
                                      return (
                                        <div
                                          key={item.id}
                                          className="flex items-center justify-between p-2.5 rounded-lg bg-neutral-50/80 dark:bg-neutral-800/40 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/80 border border-neutral-200/50 dark:border-neutral-700/50 transition-all gap-2"
                                        >
                                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                            <span
                                              className={`shrink-0 px-2 py-0.5 text-xs font-extrabold rounded-md ${
                                                isPositive
                                                  ? category.type === "bonus"
                                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                                                    : "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
                                                  : "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300"
                                              }`}
                                            >
                                              {isPositive
                                                ? `+${item.points}점`
                                                : `${item.points}점`}
                                            </span>
                                            <div className="min-w-0 flex-1">
                                              <div className="text-xs sm:text-sm font-semibold text-neutral-800 dark:text-neutral-200 truncate">
                                                {item.name}
                                              </div>
                                              {item.description && (
                                                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                                                  {item.description}
                                                </div>
                                              )}
                                            </div>
                                          </div>

                                          <div className="flex items-center gap-1 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleOpenEditItem(
                                                  calc.id,
                                                  category.id,
                                                  item
                                                )
                                              }
                                              className="p-1.5 text-neutral-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white dark:hover:bg-neutral-700 rounded-md transition-colors cursor-pointer"
                                              title="항목 수정"
                                            >
                                              <Edit2 size={13} />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setDeleteItemConfirm({
                                                  calcId: calc.id,
                                                  categoryId: category.id,
                                                  itemId: item.id,
                                                  itemName: item.name,
                                                })
                                              }
                                              className="p-1.5 text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-white dark:hover:bg-neutral-700 rounded-md transition-colors cursor-pointer"
                                              title="항목 삭제"
                                            >
                                              <Trash2 size={13} />
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {(!calc.categories || calc.categories.length === 0) && (
                        <div className="text-center py-6 text-xs text-neutral-400 bg-neutral-50 dark:bg-neutral-800/30 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-700">
                          등록된 점수 유형이 없습니다.{" "}
                          <strong>[+ 점수 유형 추가]</strong> 버튼을 클릭하여
                          유형과 배점 항목을 추가해 보세요.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Calculator Footer Action Buttons */}
                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                    <button
                      type="button"
                      onClick={() => handleOpenEditCalc(calc)}
                      className="px-3.5 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit2 size={14} />
                      계산기 수정
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteCalcConfirmId(calc.id)}
                      className="px-3.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 size={14} />
                      계산기 삭제
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {pointsCalculators.length === 0 && (
          <div className="text-center py-12 text-neutral-500 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-800/30 rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-700">
            등록된 점수제 계산기가 없습니다. 상단의 <strong>[+ 계산기 추가]</strong> 버튼으로 추가해 보세요.
          </div>
        )}
      </div>

      {/* MODAL: Add / Edit Calculator */}
      {isAddCalcModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-4 flex items-center gap-2">
              <Calculator className="text-blue-600 dark:text-blue-400" size={20} />
              {editingCalc ? "점수제 계산기 수정" : "새 점수제 계산기 추가"}
            </h3>

            <form onSubmit={handleSaveCalc} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    비자 코드 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="예: E-7-4, F-2-7"
                    value={calcFormData.visaCode}
                    onChange={(e) =>
                      setCalcFormData({
                        ...calcFormData,
                        visaCode: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    합격 기준 점수 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={calcFormData.passThreshold}
                    onChange={(e) =>
                      setCalcFormData({
                        ...calcFormData,
                        passThreshold: parseInt(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  계산기 제목 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="예: E-7-4 숙련기능인력 점수제 계산기"
                  value={calcFormData.title}
                  onChange={(e) =>
                    setCalcFormData({ ...calcFormData, title: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    총 만점
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={calcFormData.maxScore}
                    onChange={(e) =>
                      setCalcFormData({
                        ...calcFormData,
                        maxScore: parseInt(e.target.value) || 100,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    가점 상한 한도
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={calcFormData.bonusLimit}
                    onChange={(e) =>
                      setCalcFormData({
                        ...calcFormData,
                        bonusLimit: parseInt(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  설명 / 안내 문구
                </label>
                <textarea
                  rows={2}
                  placeholder="계산기 상단에 표시될 안내 설명입니다."
                  value={calcFormData.description}
                  onChange={(e) =>
                    setCalcFormData({
                      ...calcFormData,
                      description: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  실무 유의사항
                </label>
                <textarea
                  rows={3}
                  placeholder="계산기 내부 노란색 주의 박스에 안내될 실무 유의사항입니다."
                  value={calcFormData.notice}
                  onChange={(e) =>
                    setCalcFormData({ ...calcFormData, notice: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setIsAddCalcModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-sm shadow-blue-500/25 cursor-pointer"
                >
                  {editingCalc ? "수정 저장" : "계산기 등록"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Delete Calculator Confirm */}
      {deleteCalcConfirmId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center mb-4">
              <Trash2 size={24} />
            </div>
            <h4 className="text-base font-bold text-neutral-900 dark:text-white mb-1">
              계산기를 삭제하시겠습니까?
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-6">
              포함된 모든 점수 유형과 세부 항목이 함께 삭제되며 복구할 수 없습니다.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setDeleteCalcConfirmId(null)}
                className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => handleDeleteCalc(deleteCalcConfirmId)}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-all shadow-sm shadow-rose-500/25 cursor-pointer"
              >
                삭제하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Add / Edit Category */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-neutral-900 dark:text-white mb-4 flex items-center gap-2">
              <Layers className="text-blue-600 dark:text-blue-400" size={18} />
              {editingCategory ? "점수 유형 수정" : "새 점수 유형 추가"}
            </h3>

            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  유형 구분 (기본 / 가점 / 감점) <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setCategoryFormData({ ...categoryFormData, type: "basic" })
                    }
                    className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                      categoryFormData.type === "basic"
                        ? "bg-blue-50 dark:bg-blue-900/40 border-blue-500 text-blue-700 dark:text-blue-300"
                        : "border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                    }`}
                  >
                    기본 항목
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCategoryFormData({ ...categoryFormData, type: "bonus" })
                    }
                    className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                      categoryFormData.type === "bonus"
                        ? "bg-emerald-50 dark:bg-emerald-900/40 border-emerald-500 text-emerald-700 dark:text-emerald-300"
                        : "border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                    }`}
                  >
                    가점 항목 (+)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCategoryFormData({
                        ...categoryFormData,
                        type: "deduction",
                      })
                    }
                    className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                      categoryFormData.type === "deduction"
                        ? "bg-rose-50 dark:bg-rose-900/40 border-rose-500 text-rose-700 dark:text-rose-300"
                        : "border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                    }`}
                  >
                    감점 항목 (-)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  유형 이름 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="예: 한국어 능력 (TOPIK / 사회통합프로그램)"
                  value={categoryFormData.name}
                  onChange={(e) =>
                    setCategoryFormData({
                      ...categoryFormData,
                      name: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    선택 방식
                  </label>
                  <select
                    value={categoryFormData.selectionType}
                    onChange={(e) =>
                      setCategoryFormData({
                        ...categoryFormData,
                        selectionType: e.target.value as "single" | "multiple",
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  >
                    <option value="single">단일 선택 (라디오/택1)</option>
                    <option value="multiple">다중 선택 (체크박스/중복)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    최대 인정 상한점 (선택)
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="제한 없을시 비움"
                    value={categoryFormData.maxPoints || ""}
                    onChange={(e) =>
                      setCategoryFormData({
                        ...categoryFormData,
                        maxPoints: e.target.value
                          ? parseInt(e.target.value)
                          : undefined,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  유형 설명 (선택)
                </label>
                <textarea
                  rows={2}
                  placeholder="해당 점수 유형에 대한 추가 설명이나 심사 기준을 적어주세요."
                  value={categoryFormData.description}
                  onChange={(e) =>
                    setCategoryFormData({
                      ...categoryFormData,
                      description: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-sm shadow-blue-500/25 cursor-pointer"
                >
                  {editingCategory ? "수정 저장" : "유형 추가"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Delete Category Confirm */}
      {deleteCategoryConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center mb-4">
              <Trash2 size={24} />
            </div>
            <h4 className="text-base font-bold text-neutral-900 dark:text-white mb-1">
              점수 유형을 삭제하시겠습니까?
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-6">
              <strong>"{deleteCategoryConfirm.categoryName}"</strong> 및 하위 세부
              항목들이 모두 삭제됩니다.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setDeleteCategoryConfirm(null)}
                className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleDeleteCategory}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-all shadow-sm shadow-rose-500/25 cursor-pointer"
              >
                삭제하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Add / Edit Item */}
      {isItemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800">
            <h3 className="text-base font-bold text-neutral-900 dark:text-white mb-4 flex items-center gap-2">
              <Sparkles className="text-blue-600 dark:text-blue-400" size={18} />
              {editingItem ? "세부 배점 항목 수정" : "새 세부 배점 항목 추가"}
            </h3>

            <form onSubmit={handleSaveItem} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  항목명 (기준 내용) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="예: TOPIK 5급 이상 또는 사회통합프로그램 5단계 이수"
                  value={itemFormData.name}
                  onChange={(e) =>
                    setItemFormData({ ...itemFormData, name: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  부여 점수 <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    required
                    placeholder="예: 20 (감점일 경우 음수 -5)"
                    value={itemFormData.points}
                    onChange={(e) =>
                      setItemFormData({
                        ...itemFormData,
                        points: parseInt(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white font-bold"
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-neutral-400">
                    점
                  </span>
                </div>
                <p className="text-[11px] text-neutral-400 mt-1">
                  가점/기본 점수는 양수(예: 15), 감점 항목은 음수(예: -10) 또는 양수를 입력하세요.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                  세부 설명 / 증빙서류 안내 (선택)
                </label>
                <textarea
                  rows={2}
                  placeholder="예: 성적증명서 또는 이수증 제출 필요"
                  value={itemFormData.description}
                  onChange={(e) =>
                    setItemFormData({
                      ...itemFormData,
                      description: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setIsItemModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-sm shadow-blue-500/25 cursor-pointer"
                >
                  {editingItem ? "수정 저장" : "항목 추가"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Delete Item Confirm */}
      {deleteItemConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center mb-4">
              <Trash2 size={24} />
            </div>
            <h4 className="text-base font-bold text-neutral-900 dark:text-white mb-1">
              세부 항목을 삭제하시겠습니까?
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-6">
              <strong>"{deleteItemConfirm.itemName}"</strong> 항목이 삭제됩니다.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setDeleteItemConfirm(null)}
                className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleDeleteItem}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-all shadow-sm shadow-rose-500/25 cursor-pointer"
              >
                삭제하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Reset Defaults Confirm */}
      {isResetConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 text-center">
            <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 mx-auto flex items-center justify-center mb-4">
              <AlertTriangle size={24} />
            </div>
            <h4 className="text-base font-bold text-neutral-900 dark:text-white mb-1">
              기본 계산기 설정으로 복원할까요?
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-6 leading-relaxed">
              현재 변경된 모든 점수 계산기 및 세부 항목이 법무부 기본 E-7-4 및 F-2-7 템플릿으로 초기화됩니다.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl transition-all shadow-sm shadow-amber-500/25 cursor-pointer"
              >
                복원하기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
