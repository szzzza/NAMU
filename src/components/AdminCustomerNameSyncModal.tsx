import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  ArrowRight,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
} from 'lucide-react';
import { cn } from '../lib/utils';
import type { UserProfile } from '../types';
import {
  applyCustomerNameSyncItems,
  scanCustomerNameMismatches,
  type CustomerNameMismatchItem,
} from '../services/customerNameSyncService';

interface AdminCustomerNameSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile;
  setToast: (toast: { message: string; type: 'success' | 'error' | 'info' } | null) => void;
}

function formatKstDateTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '날짜 없음';
  try {
    const d = new Date(ms);
    const parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  }
}

export const AdminCustomerNameSyncModal: React.FC<AdminCustomerNameSyncModalProps> = ({
  isOpen,
  onClose,
  profile,
  setToast,
}) => {
  const isAdmin = profile?.role === 'admin';
  const [isScanning, setIsScanning] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [items, setItems] = useState<CustomerNameMismatchItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedStats, setScannedStats] = useState<{
    customers: number;
    tasks: number;
  } | null>(null);

  const runScan = useCallback(async () => {
    if (!isAdmin) return;
    setIsScanning(true);
    setScanError(null);
    setSelectedIds(new Set());
    try {
      const result = await scanCustomerNameMismatches();
      setItems(result.items);
      setScannedStats({
        customers: result.scannedCustomersCount,
        tasks: result.scannedTasksCount,
      });
    } catch (err: any) {
      console.error('[AdminCustomerNameSyncModal] Scan failed:', err);
      setScanError(err?.message || '고객 이름 비교 목록을 불러오지 못했습니다.');
    } finally {
      setIsScanning(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isOpen && isAdmin) {
      runScan();
    }
  }, [isOpen, isAdmin, runScan]);

  if (!isOpen || !isAdmin) return null;

  const allSelected = items.length > 0 && selectedIds.size === items.length;

  const handleToggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((item) => item.customerId)));
    }
  };

  const handleToggleItem = (customerId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(customerId)) {
        next.delete(customerId);
      } else {
        next.add(customerId);
      }
      return next;
    });
  };

  const handleApplySelected = async () => {
    const selectedItems = items.filter((item) => selectedIds.has(item.customerId));
    if (selectedItems.length === 0 || isApplying) return;

    setIsApplying(true);
    try {
      const result = await applyCustomerNameSyncItems(selectedItems);
      const failedIdSet = new Set(result.errors.map((e) => e.customerId));
      const appliedIdSet = new Set(
        selectedItems
          .filter((item) => !failedIdSet.has(item.customerId))
          .map((item) => item.customerId)
      );

      setItems((prev) => prev.filter((item) => !appliedIdSet.has(item.customerId)));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of appliedIdSet) next.delete(id);
        return next;
      });

      if (result.errors.length > 0) {
        setToast({
          message: `${result.appliedCount}명 적용 완료, ${result.errors.length}건 실패했습니다.`,
          type: 'error',
        });
      } else {
        setToast({
          message: `${result.appliedCount}명의 고객 이름을 맞췄습니다. (업무 ${result.updatedTasksCount}건, 구직자 ${result.updatedSeekersCount}건 반영)`,
          type: 'success',
        });
      }
    } catch (err: any) {
      console.error('[AdminCustomerNameSyncModal] Apply failed:', err);
      setToast({
        message: `고객 이름 맞추기 중 오류가 발생했습니다: ${err?.message || err}`,
        type: 'error',
      });
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={() => {
        if (!isApplying) onClose();
      }}
    >
      <div
        className="w-full max-w-3xl max-h-[85vh] bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <UserCheck size={20} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                고객 이름 맞추기
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                고객 이름과 가장 최근에 수정한 업무의 이름이 다른 항목만 표시합니다. 체크한 고객만 적용됩니다.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={runScan}
              disabled={isScanning || isApplying}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors disabled:opacity-50"
            >
              <RefreshCw size={14} className={isScanning ? 'animate-spin' : ''} />
              다시 조회
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isApplying}
              className="p-2 rounded-xl text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
              aria-label="닫기"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Toolbar */}
        {!isScanning && !scanError && items.length > 0 && (
          <div className="flex items-center justify-between px-6 py-3 bg-neutral-50 dark:bg-neutral-800/40 border-b border-neutral-100 dark:border-neutral-800">
            <label className="flex items-center gap-2.5 text-sm font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={handleToggleAll}
                disabled={isApplying}
                className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500"
              />
              전체 선택 ({selectedIds.size} / {items.length}건)
            </label>
            {scannedStats && (
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                검사 대상: 고객 {scannedStats.customers}명 · 업무 {scannedStats.tasks}건
              </span>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {isScanning ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-neutral-500 dark:text-neutral-400">
              <Loader2 size={28} className="animate-spin text-blue-600" />
              <p className="text-sm font-medium">고객과 최근 수정 업무의 이름을 비교하고 있습니다...</p>
            </div>
          ) : scanError ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
              <AlertTriangle size={28} className="text-red-500" />
              <p className="text-sm font-semibold text-red-600 dark:text-red-400">{scanError}</p>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
              <CheckCircle2 size={32} className="text-emerald-500" />
              <p className="text-sm font-bold text-neutral-800 dark:text-neutral-100">
                이름이 다른 고객이 없습니다.
              </p>
              {scannedStats && (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  고객 {scannedStats.customers}명과 업무 {scannedStats.tasks}건을 확인했습니다.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => {
                const isChecked = selectedIds.has(item.customerId);
                const isClearingKor = Boolean(item.currentNameKor && !item.nextNameKor);
                return (
                  <label
                    key={item.customerId}
                    className={cn(
                      'flex items-start gap-3.5 p-4 rounded-2xl border transition-colors cursor-pointer select-none',
                      isChecked
                        ? 'bg-blue-50/60 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800'
                        : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => handleToggleItem(item.customerId)}
                      disabled={isApplying}
                      className="mt-1 w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-neutral-700 dark:text-neutral-300 break-all">
                          {item.currentDisplay}
                        </span>
                        <ArrowRight size={15} className="text-neutral-400 shrink-0" />
                        <span className="font-bold text-blue-600 dark:text-blue-400 break-all">
                          {item.nextDisplay}
                        </span>
                        {isClearingKor && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
                            한글명 비움
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                        <span>
                          기준 업무: {item.latestTaskSerialNumber || item.latestTaskId}
                        </span>
                        <span>
                          {item.latestTaskTimestampSource === 'updatedAt'
                            ? '수정일'
                            : item.latestTaskTimestampSource === 'createdAt'
                              ? '등록일'
                              : '날짜'}
                          : {formatKstDateTime(item.latestTaskTimestampMs)}
                        </span>
                        <span>연결 업무 {item.totalTasksCount}건 (완료 포함)</span>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-neutral-100 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-900">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            서류 연결, 저장된 PDF, 드라이브 파일은 변경하지 않습니다.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isApplying}
              className="px-4 py-2.5 rounded-xl text-sm font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors disabled:opacity-50"
            >
              닫기
            </button>
            <button
              type="button"
              onClick={handleApplySelected}
              disabled={selectedIds.size === 0 || isApplying || isScanning}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isApplying && <Loader2 size={16} className="animate-spin" />}
              선택 항목 적용 ({selectedIds.size}건)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminCustomerNameSyncModal;
