import React, { useState, useEffect } from 'react';
import {
  Plus,
  Trash2,
  Edit2,
  Check,
  X,
  RotateCcw,
  Save,
  ArrowUp,
  ArrowDown,
  Search,
  Sparkles,
  DollarSign,
  TrendingDown,
  TrendingUp,
  Layers
} from 'lucide-react';
import { cn } from '../lib/utils';
import {
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_EXPENSE_CATEGORIES,
  FinanceCategoriesConfig,
  getFinanceCategories,
  saveFinanceCategories,
  resetFinanceCategoriesToDefault,
  subscribeFinanceCategories
} from '../services/financeCategoryService';

export interface AdminFinanceCategoriesSettingsProps {
  onToast?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  currentUserEmail?: string;
}

type CategoryType = 'income' | 'expense';

export default function AdminFinanceCategoriesSettings({
  onToast,
  currentUserEmail
}: AdminFinanceCategoriesSettingsProps) {
  const [activeTab, setActiveTab] = useState<CategoryType>('income');
  const [incomeList, setIncomeList] = useState<string[]>([]);
  const [expenseList, setExpenseList] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  
  // Filter search
  const [searchQuery, setSearchQuery] = useState('');

  // New category input
  const [newCategoryName, setNewCategoryName] = useState('');

  // In-line editing
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');

  // Delete modal
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);

  // Reset confirmation modal
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);

    const unsubscribe = subscribeFinanceCategories((config: FinanceCategoriesConfig) => {
      if (isMounted) {
        setIncomeList(config.incomeCategories || [...DEFAULT_INCOME_CATEGORIES]);
        setExpenseList(config.expenseCategories || [...DEFAULT_EXPENSE_CATEGORIES]);
        setIsLoading(false);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const currentList = activeTab === 'income' ? incomeList : expenseList;

  const setCurrentList = (updater: (prev: string[]) => string[]) => {
    if (activeTab === 'income') {
      setIncomeList(prev => {
        const next = updater(prev);
        setHasChanges(true);
        return next;
      });
    } else {
      setExpenseList(prev => {
        const next = updater(prev);
        setHasChanges(true);
        return next;
      });
    }
  };

  // Add new category
  const handleAddCategory = () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      onToast?.('카테고리 이름을 입력해 주세요.', 'warning');
      return;
    }
    if (currentList.includes(trimmed)) {
      onToast?.('이미 존재하는 카테고리 이름입니다.', 'warning');
      return;
    }

    setCurrentList(prev => [...prev, trimmed]);
    setNewCategoryName('');
    onToast?.(`'${trimmed}' 카테고리가 추가되었습니다.`, 'success');
  };

  // Start inline editing
  const handleStartEdit = (idx: number, name: string) => {
    setEditingIndex(idx);
    setEditingName(name);
  };

  // Confirm inline editing
  const handleConfirmEdit = () => {
    if (editingIndex === null) return;
    const trimmed = editingName.trim();
    if (!trimmed) {
      onToast?.('카테고리 이름을 입력해 주세요.', 'warning');
      return;
    }
    if (currentList.some((c, i) => i !== editingIndex && c === trimmed)) {
      onToast?.('이미 존재하는 카테고리 이름입니다.', 'warning');
      return;
    }

    setCurrentList(prev => {
      const next = [...prev];
      next[editingIndex] = trimmed;
      return next;
    });

    setEditingIndex(null);
    setEditingName('');
    onToast?.('카테고리명이 변경되었습니다.', 'success');
  };

  // Cancel inline editing
  const handleCancelEdit = () => {
    setEditingIndex(null);
    setEditingName('');
  };

  // Delete category
  const handleDeleteCategory = (idx: number) => {
    const targetName = currentList[idx];
    setCurrentList(prev => prev.filter((_, i) => i !== idx));
    setDeleteIndex(null);
    onToast?.(`'${targetName}' 카테고리가 삭제되었습니다.`, 'info');
  };

  // Move up
  const handleMoveUp = (idx: number) => {
    if (idx <= 0) return;
    setCurrentList(prev => {
      const next = [...prev];
      const temp = next[idx - 1];
      next[idx - 1] = next[idx];
      next[idx] = temp;
      return next;
    });
  };

  // Move down
  const handleMoveDown = (idx: number) => {
    if (idx >= currentList.length - 1) return;
    setCurrentList(prev => {
      const next = [...prev];
      const temp = next[idx + 1];
      next[idx + 1] = next[idx];
      next[idx] = temp;
      return next;
    });
  };

  // Save all changes to Firestore
  const handleSaveAll = async () => {
    try {
      setIsSaving(true);
      await saveFinanceCategories({
        incomeCategories: incomeList,
        expenseCategories: expenseList,
        updatedBy: currentUserEmail || 'admin'
      });
      setHasChanges(false);
      onToast?.('수입/지출 카테고리 설정이 성공적으로 저장되었습니다.', 'success');
    } catch (err) {
      console.error('Failed to save categories:', err);
      onToast?.('카테고리 저장 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Reset to default
  const handleResetToDefault = async () => {
    try {
      setIsSaving(true);
      const res = await resetFinanceCategoriesToDefault(currentUserEmail || 'admin');
      setIncomeList(res.incomeCategories);
      setExpenseList(res.expenseCategories);
      setHasChanges(false);
      setShowResetConfirm(false);
      onToast?.('기본 카테고리 목록으로 복원되었습니다.', 'success');
    } catch (err) {
      console.error('Failed to reset categories:', err);
      onToast?.('기본값 복원 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Filtered view
  const filteredList = currentList
    .map((name, index) => ({ name, originalIndex: index }))
    .filter(item => !searchQuery.trim() || item.name.toLowerCase().includes(searchQuery.toLowerCase().trim()));

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-gradient-to-r from-blue-50/50 via-white to-indigo-50/30 dark:from-neutral-900 dark:via-neutral-900 dark:to-neutral-900 p-5 sm:p-6 rounded-2xl border border-blue-100 dark:border-neutral-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="p-1.5 bg-blue-600 text-white rounded-lg shadow-sm">
              <Layers size={18} />
            </span>
            <h4 className="text-lg font-bold text-neutral-900 dark:text-white">
              수입 / 지출 카테고리 설정
            </h4>
            <span className="px-2.5 py-0.5 text-xs font-semibold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 rounded-full">
              회계 관리 연동
            </span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
            수입 및 지출 내역 등록, 조회, 통계 필터에 사용되는 카테고리 목록을 추가, 수정, 정렬합니다.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowResetConfirm(true)}
            disabled={isSaving}
            className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors flex items-center gap-1.5 disabled:opacity-50"
            title="기본 카테고리로 복원"
          >
            <RotateCcw size={14} />
            기본값 복원
          </button>

          <button
            type="button"
            onClick={handleSaveAll}
            disabled={isSaving}
            className={cn(
              "px-4 py-2 text-xs font-bold rounded-xl text-white transition-all flex items-center gap-1.5 shadow-sm",
              hasChanges
                ? "bg-blue-600 hover:bg-blue-700 shadow-blue-200 dark:shadow-none ring-2 ring-blue-400/40"
                : "bg-neutral-800 hover:bg-neutral-700 dark:bg-neutral-700 dark:hover:bg-neutral-600"
            )}
          >
            <Save size={14} />
            {isSaving ? '저장 중...' : hasChanges ? '변경사항 저장 *' : '저장 완료'}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-3">
        <div className="flex items-center gap-2 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setActiveTab('income');
              setSearchQuery('');
              setEditingIndex(null);
            }}
            className={cn(
              "px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2",
              activeTab === 'income'
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm"
                : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
            )}
          >
            <TrendingUp size={15} />
            수입 카테고리 (Income)
            <span className={cn(
              "px-2 py-0.5 rounded-full text-[11px] font-bold",
              activeTab === 'income'
                ? "bg-blue-50 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300"
                : "bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300"
            )}>
              {incomeList.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('expense');
              setSearchQuery('');
              setEditingIndex(null);
            }}
            className={cn(
              "px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2",
              activeTab === 'expense'
                ? "bg-white dark:bg-neutral-900 text-rose-600 dark:text-rose-400 shadow-sm"
                : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
            )}
          >
            <TrendingDown size={15} />
            지출 카테고리 (Expense)
            <span className={cn(
              "px-2 py-0.5 rounded-full text-[11px] font-bold",
              activeTab === 'expense'
                ? "bg-rose-50 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300"
                : "bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300"
            )}>
              {expenseList.length}
            </span>
          </button>
        </div>

        {/* Search within tab */}
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={15} />
          <input
            type="text"
            placeholder="카테고리명 검색..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-8 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Add New Category Box */}
      <div className="bg-neutral-50 dark:bg-neutral-800/40 p-3 sm:p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row items-center gap-2 sm:gap-3">
        <div className="relative flex-1 w-full">
          <input
            type="text"
            placeholder={`새 ${activeTab === 'income' ? '수입' : '지출'} 카테고리명 입력... (예: ${activeTab === 'income' ? '컨설팅 수임료' : '차량유지비'})`}
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCategory();
              }
            }}
            className="w-full px-3.5 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs sm:text-sm dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <button
          type="button"
          onClick={handleAddCategory}
          className="w-full sm:w-auto px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shrink-0 shadow-sm"
        >
          <Plus size={16} />
          추가
        </button>
      </div>

      {/* Category List */}
      <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden shadow-sm">
        <div className="p-4 bg-neutral-50/70 dark:bg-neutral-800/50 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400 font-bold">
          <span>
            {activeTab === 'income' ? '수입' : '지출'} 카테고리 목록 ({filteredList.length}개)
          </span>
          <span className="text-[11px] font-normal text-neutral-400 hidden sm:inline">
            화살표를 클릭하여 정렬 순서를 변경할 수 있습니다.
          </span>
        </div>

        {isLoading ? (
          <div className="py-12 text-center text-xs text-neutral-400">
            카테고리 목록을 불러오는 중...
          </div>
        ) : filteredList.length === 0 ? (
          <div className="py-12 text-center text-xs text-neutral-400">
            {searchQuery ? '검색된 카테고리가 없습니다.' : '등록된 카테고리가 없습니다.'}
          </div>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {filteredList.map((item, displayIdx) => {
              const { name, originalIndex } = item;
              const isEditing = editingIndex === originalIndex;
              const isDefault = (activeTab === 'income' ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES).includes(name);

              return (
                <div
                  key={`cat-item-${activeTab}-${originalIndex}-${name}`}
                  className="p-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-3 hover:bg-neutral-50/60 dark:hover:bg-neutral-800/40 transition-colors"
                >
                  {/* Left: Index badge & Name */}
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <span className="w-6 h-6 shrink-0 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 font-mono text-xs flex items-center justify-center font-bold">
                      {originalIndex + 1}
                    </span>

                    {isEditing ? (
                      <div className="flex items-center gap-2 flex-1 max-w-md">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleConfirmEdit();
                            if (e.key === 'Escape') handleCancelEdit();
                          }}
                          autoFocus
                          className="flex-1 px-3 py-1.5 bg-white dark:bg-neutral-800 border border-blue-500 rounded-lg text-xs dark:text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleConfirmEdit}
                          className="p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                          title="확인"
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          className="p-1.5 bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300 rounded-lg hover:bg-neutral-300 transition-colors"
                          title="취소"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 truncate">
                        <span className="text-xs sm:text-sm font-bold text-neutral-800 dark:text-neutral-100 truncate">
                          {name}
                        </span>
                        {isDefault ? (
                          <span className="px-2 py-0.5 text-[10px] font-semibold bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 rounded-md">
                            기본
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-md">
                            사용자 추가
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right: Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    {/* Move Up */}
                    <button
                      type="button"
                      onClick={() => handleMoveUp(originalIndex)}
                      disabled={originalIndex === 0}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-20 disabled:hover:bg-transparent transition-colors"
                      title="위로 이동"
                    >
                      <ArrowUp size={14} />
                    </button>

                    {/* Move Down */}
                    <button
                      type="button"
                      onClick={() => handleMoveDown(originalIndex)}
                      disabled={originalIndex === currentList.length - 1}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-20 disabled:hover:bg-transparent transition-colors"
                      title="아래로 이동"
                    >
                      <ArrowDown size={14} />
                    </button>

                    <div className="w-[1px] h-3.5 bg-neutral-200 dark:bg-neutral-800 mx-1" />

                    {/* Edit */}
                    <button
                      type="button"
                      onClick={() => handleStartEdit(originalIndex, name)}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
                      title="카테고리명 수정"
                    >
                      <Edit2 size={14} />
                    </button>

                    {/* Delete */}
                    <button
                      type="button"
                      onClick={() => setDeleteIndex(originalIndex)}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors"
                      title="카테고리 삭제"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteIndex !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <h4 className="text-base font-bold text-neutral-900 dark:text-white">
              카테고리 삭제 확인
            </h4>
            <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              정말로 <span className="font-bold text-neutral-900 dark:text-white">'{currentList[deleteIndex]}'</span> 카테고리를 목록에서 삭제하시겠습니까?
              <br />
              <span className="text-[11px] text-neutral-400 mt-1 block">
                * 이미 등록된 기존 거래 내역의 카테고리는 그대로 유지됩니다.
              </span>
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteIndex(null)}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => handleDeleteCategory(deleteIndex)}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-700 text-white transition-colors"
              >
                삭제
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Confirmation Modal */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h4 className="text-base font-bold text-neutral-900 dark:text-white flex items-center gap-2">
              <RotateCcw size={18} className="text-amber-500" />
              기본 카테고리 초기화
            </h4>
            <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              현재 설정된 수입 및 지출 카테고리를 시스템 최초 기본값으로 초기화하시겠습니까?
              <br />
              사용자가 직접 추가한 카테고리는 초기화 시 삭제됩니다.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleResetToDefault}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-700 text-white transition-colors"
              >
                초기화 확인
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
