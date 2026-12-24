import React, { useState, useCallback, useEffect } from 'react';
import {
  Users,
  Search,
  Download,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Loader2,
  ChevronDown,
  ChevronUp,
  History,
  ArrowRight,
  ShieldAlert,
  FolderInput,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { cn, formatDate } from '../lib/utils';
import type { Customer, UserProfile } from '../types';
import ConfirmModal from './ConfirmModal';
import {
  CUSTOMER_REFERENCE_COLLECTIONS,
  scanDuplicateCustomerGroups,
  getMergeDiffFields,
  buildDefaultChosenFields,
  buildCustomerDriveMovePreview,
  buildMergeBackupPayload,
  applyCustomerMerge,
  retryFailedDriveMoves,
  retryFailedDriveUndo,
  listCustomerMergeHistory,
  undoCustomerMerge,
  type DuplicateCustomerGroup,
  type DriveMovePreview,
  type CustomerMergeHistoryEntry,
} from '../services/customerMergeService';

interface AdminCustomerMergePanelProps {
  profile: UserProfile;
  setToast: (toast: { message: string; type: 'success' | 'error' | 'info' } | null) => void;
}

interface GroupWorkflowState {
  keepId: string;
  chosenFields: Record<string, any>;
  previewOpen: boolean;
  isLoadingDrivePreview: boolean;
  drivePreview: DriveMovePreview | null;
  backupDownloaded: boolean;
  confirmed: boolean;
  isExportingBackup: boolean;
  isApplying: boolean;
}

function formatCustomerDate(value?: string): string {
  if (!value) return '-';
  const formatted = formatDate(value);
  return formatted || value.slice(0, 10);
}

function formatFieldValue(val: any): string {
  if (val === undefined || val === null || String(val).trim() === '') return '(빈 값)';
  if (typeof val === 'boolean') return val ? '예' : '아니오';
  if (val === 'male') return '남성';
  if (val === 'female') return '여성';
  if (val === 'domestic') return '내국인';
  if (val === 'foreigner') return '외국인';
  return String(val);
}

function getDriveItemKindLabel(kind: string): string {
  if (kind === 'common_file') return '공통서류';
  if (kind === 'task_folder') return '업무 폴더';
  if (kind === 'seeker_folder') return '구직자 폴더';
  return '하위 폴더';
}

function triggerJsonDownload(payload: Record<string, any>, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const AdminCustomerMergePanel: React.FC<AdminCustomerMergePanelProps> = ({
  profile,
  setToast,
}) => {
  const isAdmin = profile?.role === 'admin';

  const [isScanning, setIsScanning] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [groups, setGroups] = useState<DuplicateCustomerGroup[]>([]);
  const [workflows, setWorkflows] = useState<Record<string, GroupWorkflowState>>({});

  const [history, setHistory] = useState<CustomerMergeHistoryEntry[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);
  const [retryingUndoLogId, setRetryingUndoLogId] = useState<string | null>(null);
  const [undoTarget, setUndoTarget] = useState<CustomerMergeHistoryEntry | null>(null);
  const [isUndoing, setIsUndoing] = useState(false);

  const loadHistory = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoadingHistory(true);
    try {
      const items = await listCustomerMergeHistory();
      setHistory(items);
    } catch (err: any) {
      console.error('Failed to load customer merge history:', err);
      setToast({
        message: `합치기 이력을 불러오지 못했습니다: ${err?.message || err}`,
        type: 'error',
      });
    } finally {
      setIsLoadingHistory(false);
    }
  }, [isAdmin, setToast]);

  useEffect(() => {
    if (showHistory && isAdmin && history.length === 0) {
      loadHistory();
    }
  }, [showHistory, isAdmin, history.length, loadHistory]);

  if (!isAdmin) {
    return (
      <div className="bg-white dark:bg-neutral-900 p-8 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm text-center">
        <ShieldAlert className="mx-auto text-red-500 mb-3" size={32} />
        <p className="font-bold text-neutral-800 dark:text-neutral-100">관리자 전용 기능입니다.</p>
      </div>
    );
  }

  const handleScan = async () => {
    setIsScanning(true);
    try {
      const foundGroups = await scanDuplicateCustomerGroups();
      setGroups(foundGroups);
      setHasScanned(true);

      const nextWorkflows: Record<string, GroupWorkflowState> = {};
      for (const g of foundGroups) {
        nextWorkflows[g.groupId] = {
          keepId: g.defaultKeepId,
          chosenFields: buildDefaultChosenFields(g.customers, g.defaultKeepId),
          previewOpen: false,
          isLoadingDrivePreview: false,
          drivePreview: null,
          backupDownloaded: false,
          confirmed: false,
          isExportingBackup: false,
          isApplying: false,
        };
      }
      setWorkflows(nextWorkflows);

      setToast({
        message:
          foundGroups.length > 0
            ? `중복 의심 고객 묶음 ${foundGroups.length}개를 찾았습니다.`
            : '중복 의심 고객이 없습니다.',
        type: foundGroups.length > 0 ? 'info' : 'success',
      });
    } catch (err: any) {
      console.error('Failed to scan duplicate customers:', err);
      setToast({
        message: `중복 검사 중 오류가 발생했습니다: ${err?.message || err}`,
        type: 'error',
      });
    } finally {
      setIsScanning(false);
    }
  };

  const updateWorkflow = (groupId: string, patch: Partial<GroupWorkflowState>) => {
    setWorkflows((prev) => ({
      ...prev,
      [groupId]: {
        ...prev[groupId],
        ...patch,
      },
    }));
  };

  const loadDrivePreviewForGroup = async (group: DuplicateCustomerGroup, targetKeepId: string) => {
    updateWorkflow(group.groupId, { isLoadingDrivePreview: true });
    try {
      const preview = await buildCustomerDriveMovePreview(group, targetKeepId);
      setWorkflows((prev) => {
        const current = prev[group.groupId];
        if (!current || current.keepId !== targetKeepId) return prev;
        return {
          ...prev,
          [group.groupId]: {
            ...current,
            drivePreview: preview,
            isLoadingDrivePreview: false,
          },
        };
      });
    } catch (err: any) {
      console.error('Failed to preview Drive move:', err);
      updateWorkflow(group.groupId, { isLoadingDrivePreview: false });
      setToast({
        message: `드라이브 이동 미리보기 조회에 실패했습니다: ${err?.message || err}`,
        type: 'error',
      });
    }
  };

  const handleTogglePreview = async (group: DuplicateCustomerGroup) => {
    const wf = workflows[group.groupId];
    if (!wf) return;
    const nextOpen = !wf.previewOpen;
    updateWorkflow(group.groupId, { previewOpen: nextOpen });
    if (nextOpen && !wf.drivePreview && !wf.isLoadingDrivePreview) {
      await loadDrivePreviewForGroup(group, wf.keepId);
    }
  };

  const handleSelectKeep = (group: DuplicateCustomerGroup, nextKeepId: string) => {
    const wf = workflows[group.groupId];
    if (!wf || wf.keepId === nextKeepId) return;
    updateWorkflow(group.groupId, {
      keepId: nextKeepId,
      chosenFields: buildDefaultChosenFields(group.customers, nextKeepId),
      drivePreview: null,
      backupDownloaded: false,
      confirmed: false,
    });
    if (wf.previewOpen) {
      void loadDrivePreviewForGroup(group, nextKeepId);
    }
  };

  const handleSelectFieldValue = (groupId: string, fieldKey: string, value: any) => {
    setWorkflows((prev) => {
      const wf = prev[groupId];
      if (!wf) return prev;
      return {
        ...prev,
        [groupId]: {
          ...wf,
          chosenFields: {
            ...wf.chosenFields,
            [fieldKey]: value,
          },
          backupDownloaded: false,
          confirmed: false,
        },
      };
    });
  };

  const handleDownloadBackup = async (group: DuplicateCustomerGroup) => {
    const wf = workflows[group.groupId];
    if (!wf) return;
    updateWorkflow(group.groupId, { isExportingBackup: true });
    try {
      const previewToUse =
        wf.drivePreview ?? (await buildCustomerDriveMovePreview(group, wf.keepId));
      const payload = await buildMergeBackupPayload(
        group,
        wf.keepId,
        wf.chosenFields,
        previewToUse
      );
      const keepCustomer = group.customers.find((c) => c.id === wf.keepId);
      const safeName = String(keepCustomer?.nameKor || keepCustomer?.name || 'customer')
        .replace(/[^a-zA-Z0-9가-힣_-]/g, '_')
        .slice(0, 30);
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      triggerJsonDownload(payload, `customer_merge_backup_${safeName}_${ts}.json`);
      updateWorkflow(group.groupId, {
        drivePreview: previewToUse,
        backupDownloaded: true,
        isExportingBackup: false,
      });
      setToast({
        message: '원래 드라이브 폴더 위치가 포함된 백업 JSON 파일을 내려받았습니다.',
        type: 'success',
      });
    } catch (err: any) {
      console.error('Failed to build backup JSON:', err);
      updateWorkflow(group.groupId, { isExportingBackup: false });
      setToast({
        message: `백업 파일 생성에 실패했습니다: ${err?.message || err}`,
        type: 'error',
      });
    }
  };

  const handleApplyMerge = async (group: DuplicateCustomerGroup) => {
    const wf = workflows[group.groupId];
    if (!wf || !wf.previewOpen || !wf.backupDownloaded || !wf.confirmed) return;

    updateWorkflow(group.groupId, { isApplying: true });
    try {
      const entry = await applyCustomerMerge(
        group,
        wf.keepId,
        wf.chosenFields,
        {
          uid: profile.uid,
          displayName: profile.displayName || profile.email || '관리자',
        },
        wf.drivePreview
      );
      setGroups((prev) => prev.filter((g) => g.groupId !== group.groupId));
      setHistory((prev) => [entry, ...prev]);
      setShowHistory(true);

      const movedDriveCount = entry.movedDriveItems?.length ?? 0;
      const failedDriveCount = entry.failedDriveItems?.length ?? 0;
      if (failedDriveCount > 0) {
        setToast({
          message: `'${entry.keepName}' 고객 합치기 완료 (드라이브 이동 ${movedDriveCount}건 성공, ${failedDriveCount}건 실패). 아래 이력에서 다시 시도해 주세요.`,
          type: 'error',
        });
      } else {
        setToast({
          message: `'${entry.keepName}' 고객으로 ${entry.mergedIds.length}건을 합쳤습니다. (연결 문서 ${entry.movedDocs.length}건, 드라이브 이동 ${movedDriveCount}건)`,
          type: 'success',
        });
      }
    } catch (err: any) {
      console.error('Failed to apply customer merge:', err);
      updateWorkflow(group.groupId, { isApplying: false });
      setToast({
        message: `중복 합치기에 실패했습니다: ${err?.message || err}`,
        type: 'error',
      });
    }
  };

  const handleRetryFailedDriveMoves = async (entry: CustomerMergeHistoryEntry) => {
    setRetryingLogId(entry.id);
    try {
      const res = await retryFailedDriveMoves(entry.id);
      setHistory((prev) =>
        prev.map((item) => (item.id === entry.id ? res.updatedEntry : item))
      );
      if (res.failedDriveItems.length === 0) {
        setToast({
          message: `실패했던 드라이브 항목 ${res.succeededCount}건을 모두 이동했습니다.`,
          type: 'success',
        });
      } else {
        setToast({
          message: `${res.succeededCount}건 이동 성공, ${res.failedDriveItems.length}건은 계속 실패했습니다.`,
          type: 'error',
        });
      }
    } catch (err: any) {
      console.error('Failed to retry Drive moves:', err);
      setToast({
        message: `드라이브 이동 재시도 실패: ${err?.message || err}`,
        type: 'error',
      });
    } finally {
      setRetryingLogId(null);
    }
  };

  const handleRetryFailedDriveUndo = async (entry: CustomerMergeHistoryEntry) => {
    setRetryingUndoLogId(entry.id);
    try {
      const res = await retryFailedDriveUndo(entry.id);
      setHistory((prev) =>
        prev.map((item) => (item.id === entry.id ? res.updatedEntry : item))
      );
      if (res.failedDriveUndoItems.length === 0) {
        setToast({
          message: `실패했던 드라이브 되돌리기 항목 ${res.succeededCount}건을 모두 원래 폴더로 복원했습니다.`,
          type: 'success',
        });
      } else {
        setToast({
          message: `${res.succeededCount}건 복원 성공, ${res.failedDriveUndoItems.length}건은 계속 실패했습니다.`,
          type: 'error',
        });
      }
    } catch (err: any) {
      console.error('Failed to retry Drive undo:', err);
      setToast({
        message: `드라이브 되돌리기 재시도 실패: ${err?.message || err}`,
        type: 'error',
      });
    } finally {
      setRetryingUndoLogId(null);
    }
  };

  const handleConfirmUndo = async () => {
    if (!undoTarget) return;
    setIsUndoing(true);
    try {
      const { driveUndoFailures, updatedEntry } = await undoCustomerMerge(undoTarget.id);
      setHistory((prev) =>
        prev.map((item) => (item.id === undoTarget.id ? updatedEntry : item))
      );
      if (driveUndoFailures.length > 0) {
        setToast({
          message: `'${undoTarget.keepName}' 고객 기록은 되돌렸으나, 드라이브 ${driveUndoFailures.length}건(${driveUndoFailures[0].name} 등)을 원래 폴더로 옮기지 못했습니다. 아래에서 실패 항목만 다시 시도해 주세요.`,
          type: 'error',
        });
      } else {
        setToast({
          message: `'${undoTarget.keepName}' 합치기 작업과 드라이브 위치를 되돌렸습니다.`,
          type: 'success',
        });
      }
      setUndoTarget(null);
      if (hasScanned) {
        await handleScan();
      }
    } catch (err: any) {
      console.error('Failed to undo customer merge:', err);
      setToast({
        message: `되돌리기에 실패했습니다: ${err?.message || err}`,
        type: 'error',
      });
    } finally {
      setIsUndoing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-neutral-900 p-8 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2.5">
              <Users className="text-blue-600 dark:text-blue-400" size={22} />
              <h2 className="text-xl font-bold text-neutral-900 dark:text-white">
                중복 고객 합치기
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-1.5">
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                등록번호, 여권번호, 또는 이름+연락처가 같은 고객을 묶어 확인합니다. 이름만 같은 고객은 묶지 않습니다.
              </p>
              <button
                type="button"
                onClick={() => setShowDetails((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
              >
                자세히
                <ChevronDown
                  size={13}
                  className={cn('transition-transform duration-150', showDetails && 'rotate-180')}
                />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !showHistory;
                setShowHistory(next);
                if (next) loadHistory();
              }}
              className="px-4 py-2.5 rounded-2xl border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 font-bold text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors flex items-center gap-2"
            >
              <History size={16} />
              합치기 이력 / 되돌리기
            </button>
            <button
              type="button"
              onClick={handleScan}
              disabled={isScanning}
              className="px-5 py-2.5 rounded-2xl bg-blue-600 text-white font-bold text-sm hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {isScanning ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
              {isScanning ? '검사 중...' : '중복 고객 검사'}
            </button>
          </div>
        </div>

        {/* Collapsible details & reference collections summary */}
        {showDetails && (
          <div className="bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/70 rounded-2xl p-4 mb-6 space-y-3">
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              적용 시 8개 컬렉션의 <code className="px-1 py-0.5 bg-white dark:bg-neutral-900 rounded">customerId</code>를 옮기고,
              드라이브 공통서류는 남길 고객의 <code className="px-1 py-0.5 bg-white dark:bg-neutral-900 rounded">공통서류</code> 폴더로, 업무·구직자 폴더는 폴더째 남길 고객 폴더 아래로 이동(ID 유지, 복사 없음)합니다.
              같은 이름 파일은 둘 다 남기며 비게 된 옛 폴더는 삭제하지 않습니다.
            </p>
            <div>
              <div className="text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-2">
                합치기 시 <code className="px-1 py-0.5 bg-white dark:bg-neutral-900 rounded">customerId</code>를 옮기는 컬렉션 ({CUSTOMER_REFERENCE_COLLECTIONS.length}개)
              </div>
              <div className="flex flex-wrap gap-2">
                {CUSTOMER_REFERENCE_COLLECTIONS.map((spec) => (
                  <span
                    key={spec.collection}
                    className="text-xs px-2.5 py-1 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300"
                  >
                    {spec.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {!hasScanned && !isScanning && (
          <div className="text-center py-12 text-neutral-500 dark:text-neutral-400">
            <Users className="mx-auto mb-3 opacity-40" size={40} />
            <p className="font-medium">상단의 &apos;중복 고객 검사&apos; 버튼을 눌러 검사를 시작하세요.</p>
            <p className="text-xs mt-1 text-neutral-400">
              자동으로 실행되지 않으며, 미리보기 → 백업 JSON 내려받기 → 확인 → 적용 순서로만 진행됩니다.
            </p>
          </div>
        )}

        {hasScanned && !isScanning && groups.length === 0 && (
          <div className="text-center py-12 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="mx-auto mb-3" size={40} />
            <p className="font-bold">중복 의심 고객 묶음이 없습니다.</p>
          </div>
        )}

        {/* Duplicate groups */}
        <div className="space-y-6">
          {groups.map((group, groupIdx) => {
            const wf = workflows[group.groupId];
            if (!wf) return null;
            const diffs = getMergeDiffFields(group.customers);
            const keepCustomer = group.customers.find((c) => c.id === wf.keepId);
            const canDownloadBackup =
              wf.previewOpen &&
              !wf.isLoadingDrivePreview &&
              !wf.isExportingBackup &&
              !wf.isApplying;
            const canConfirm = wf.previewOpen && wf.backupDownloaded && !wf.isApplying;
            const canApply = wf.previewOpen && wf.backupDownloaded && wf.confirmed && !wf.isApplying;

            return (
              <div
                key={group.groupId}
                className="border border-neutral-200 dark:border-neutral-700 rounded-3xl overflow-hidden bg-white dark:bg-neutral-900"
              >
                {/* Group Header */}
                <div className="px-6 py-4 bg-neutral-50 dark:bg-neutral-800/70 border-b border-neutral-200 dark:border-neutral-700 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-neutral-900 dark:text-white">
                      묶음 #{groupIdx + 1} ({group.customers.length}명)
                    </span>
                    {group.reasons.map((r) => (
                      <span
                        key={r}
                        className="text-xs font-bold px-2.5 py-1 rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                    기본 선택: 연결 자료가 가장 많은 고객
                  </div>
                </div>

                {/* Customers Table */}
                <div className="p-6 space-y-5">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 text-xs">
                          <th className="py-2.5 pr-3">남길 고객</th>
                          <th className="py-2.5 px-3">이름</th>
                          <th className="py-2.5 px-3">등록일</th>
                          <th className="py-2.5 px-3">등록번호 / 여권번호</th>
                          <th className="py-2.5 px-3">연락처</th>
                          <th className="py-2.5 px-3">연결 자료 (합계)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {group.customers.map((c: Customer) => {
                          const counts = group.countsByCustomerId[c.id];
                          const isKeep = wf.keepId === c.id;
                          return (
                            <tr
                              key={c.id}
                              onClick={() => handleSelectKeep(group, c.id)}
                              className={cn(
                                'cursor-pointer transition-colors',
                                isKeep
                                  ? 'bg-blue-50/70 dark:bg-blue-900/20'
                                  : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                              )}
                            >
                              <td className="py-3 pr-3 whitespace-nowrap">
                                <label className="inline-flex items-center gap-2 cursor-pointer">
                                  <input
                                    type="radio"
                                    name={`keep-${group.groupId}`}
                                    checked={isKeep}
                                    onChange={() => handleSelectKeep(group, c.id)}
                                    className="w-4 h-4 text-blue-600"
                                  />
                                  <span
                                    className={cn(
                                      'text-xs font-bold',
                                      isKeep
                                        ? 'text-blue-700 dark:text-blue-300'
                                        : 'text-neutral-400'
                                    )}
                                  >
                                    {isKeep ? '유지' : '병합 대상'}
                                  </span>
                                </label>
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-bold text-neutral-900 dark:text-white">
                                  {c.nameKor || c.name || '(이름 없음)'}
                                  {c.nameKor && c.name && c.nameKor !== c.name && (
                                    <span className="ml-1.5 font-normal text-neutral-500">
                                      ({c.name})
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-neutral-400 font-mono">{c.id}</div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap text-neutral-600 dark:text-neutral-300">
                                {formatCustomerDate(c.createdAt)}
                              </td>
                              <td className="py-3 px-3 text-neutral-600 dark:text-neutral-300">
                                <div>{c.registrationNumber || '-'}</div>
                                {c.passportNumber && (
                                  <div className="text-xs text-neutral-400">
                                    여권: {c.passportNumber}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap text-neutral-600 dark:text-neutral-300">
                                {c.contact || '-'}
                              </td>
                              <td className="py-3 px-3">
                                <div className="flex flex-wrap gap-1.5 text-xs">
                                  <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 font-bold">
                                    총 {counts?.total ?? 0}건
                                  </span>
                                  <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                                    업무 {counts?.tasks ?? 0}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                                    구직자 {counts?.seekers ?? 0}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                                    서류 {counts?.docs ?? 0}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                                    서명 {counts?.signatures ?? 0}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                                    재무 {counts?.finance ?? 0}
                                  </span>
                                  {(counts?.consultations ?? 0) > 0 && (
                                    <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                                      상담 {counts.consultations}
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Step 1: Preview Diff & Drive Move Preview */}
                  {wf.previewOpen && (
                    <div className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-900/10 p-5 space-y-5">
                      {/* Drive move count preview */}
                      <div className="rounded-xl border border-blue-200/80 dark:border-blue-800/70 bg-white dark:bg-neutral-900 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-bold text-sm text-neutral-900 dark:text-white flex items-center gap-2">
                            <FolderInput size={16} className="text-blue-600 dark:text-blue-400" />
                            드라이브 이동 미리보기 (복사 없음 · 파일 ID 유지)
                          </div>
                          {wf.isLoadingDrivePreview && (
                            <span className="inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 font-bold">
                              <Loader2 size={13} className="animate-spin" />
                              파일 수 확인 중...
                            </span>
                          )}
                        </div>

                        {wf.drivePreview && !wf.isLoadingDrivePreview && (
                          <div className="space-y-3 text-xs">
                            <div className="flex flex-wrap gap-2">
                              <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200 font-bold">
                                총 옮길 파일 {wf.drivePreview.totalFiles}개
                              </span>
                              <span className="px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200">
                                공통서류 파일 {wf.drivePreview.totalCommonFiles}개 → 남길 고객 &apos;공통서류&apos; 폴더
                              </span>
                              <span className="px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200">
                                업무·구직자 폴더 {wf.drivePreview.totalFolders}개 (내부 파일 {wf.drivePreview.totalFilesInFolders}개) → 폴더째 이동
                              </span>
                            </div>

                            {wf.drivePreview.folders.length > 0 && (
                              <div className="text-neutral-600 dark:text-neutral-300 space-y-1">
                                <div className="font-bold text-neutral-700 dark:text-neutral-200">
                                  이동할 폴더
                                </div>
                                <ul className="space-y-0.5 pl-4 list-disc">
                                  {wf.drivePreview.folders.slice(0, 10).map((f) => (
                                    <li key={f.driveFileId}>
                                      [{getDriveItemKindLabel(f.kind)}] {f.name} (파일 {f.fileCount}개)
                                    </li>
                                  ))}
                                  {wf.drivePreview.folders.length > 10 && (
                                    <li>외 {wf.drivePreview.folders.length - 10}개 폴더</li>
                                  )}
                                </ul>
                              </div>
                            )}

                            {wf.drivePreview.docVersionMerges.length > 0 && (
                              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/70 space-y-1">
                                <div className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                                  <FileText size={13} />
                                  같은 종류 서류 정리 (가장 최근 것만 현재 서류로 유지)
                                </div>
                                <ul className="space-y-0.5 pl-4 list-disc text-amber-800 dark:text-amber-300">
                                  {wf.drivePreview.docVersionMerges.map((dv) => (
                                    <li key={dv.documentType}>
                                      {dv.label} {dv.totalCount}건 → 최신{' '}
                                      <span className="font-bold">{dv.latestFileName}</span>(현재 서류), 나머지 {dv.archivedCount}건은 이전 서류로 보관
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {wf.drivePreview.warnings.length > 0 && (
                              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 space-y-1">
                                {wf.drivePreview.warnings.map((w, idx) => (
                                  <div key={idx}>• {w}</div>
                                ))}
                              </div>
                            )}

                            <p className="text-[11px] text-neutral-400">
                              이름이 같은 파일도 덮어쓰지 않고 둘 다 남깁니다. 비게 된 옛 고객·공통서류 폴더는 삭제하지 않습니다.
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Side-by-side field diff */}
                      <div className="space-y-3">
                        <div className="font-bold text-sm text-blue-900 dark:text-blue-200 flex items-center gap-2">
                          <AlertTriangle size={16} />
                          미리보기: 값이 다른 항목 선택 (유지할 고객: {keepCustomer?.nameKor || keepCustomer?.name || wf.keepId})
                        </div>

                        {diffs.length === 0 ? (
                          <p className="text-sm text-neutral-600 dark:text-neutral-300">
                            서로 다른 항목 값이 없습니다. 연결된 자료와 드라이브 파일만 선택한 고객으로 모읍니다.
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left border-collapse">
                              <thead>
                                <tr className="border-b border-blue-200 dark:border-blue-800/60 text-neutral-500 dark:text-neutral-400">
                                  <th className="py-2 pr-3 w-32">항목</th>
                                  {group.customers.map((c) => (
                                    <th key={c.id} className="py-2 px-3">
                                      {c.nameKor || c.name || c.id}
                                      {c.id === wf.keepId ? ' (유지)' : ' (병합)'}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-blue-100 dark:divide-blue-900/30">
                                {diffs.map((diff) => {
                                  const currentSelected = wf.chosenFields[diff.key];
                                  return (
                                    <tr key={String(diff.key)}>
                                      <td className="py-2.5 pr-3 font-bold text-neutral-700 dark:text-neutral-200">
                                        {diff.label}
                                      </td>
                                      {group.customers.map((c) => {
                                        const val = diff.valuesByCustomerId[c.id];
                                        const isSelected =
                                          String(currentSelected ?? '') === String(val ?? '');
                                        return (
                                          <td key={c.id} className="py-2 px-3">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleSelectFieldValue(
                                                  group.groupId,
                                                  String(diff.key),
                                                  val
                                                )
                                              }
                                              className={cn(
                                                'w-full text-left px-3 py-1.5 rounded-xl border transition-colors break-all',
                                                isSelected
                                                  ? 'bg-blue-600 text-white border-blue-600 font-bold'
                                                  : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:border-blue-400'
                                              )}
                                            >
                                              {formatFieldValue(val)}
                                            </button>
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Step Workflow Bar: 미리보기 → 백업 JSON 내려받기 → 확인 → 적용 */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                      <button
                        type="button"
                        onClick={() => void handleTogglePreview(group)}
                        className={cn(
                          'px-4 py-2 rounded-xl font-bold text-sm border transition-colors flex items-center gap-1.5',
                          wf.previewOpen
                            ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                            : 'bg-white dark:bg-neutral-800 border-neutral-300 dark:border-neutral-600 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50'
                        )}
                      >
                        {wf.previewOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        1. 미리보기
                      </button>

                      <ArrowRight size={14} className="text-neutral-300" />

                      <button
                        type="button"
                        onClick={() => handleDownloadBackup(group)}
                        disabled={!canDownloadBackup}
                        className={cn(
                          'px-4 py-2 rounded-xl font-bold text-sm border transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed',
                          wf.backupDownloaded
                            ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                            : 'bg-white dark:bg-neutral-800 border-neutral-300 dark:border-neutral-600 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50'
                        )}
                      >
                        {wf.isExportingBackup ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <Download size={15} />
                        )}
                        2. 백업 JSON 내려받기
                        {wf.backupDownloaded && <CheckCircle2 size={14} />}
                      </button>

                      <ArrowRight size={14} className="text-neutral-300" />

                      <label
                        className={cn(
                          'inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-bold',
                          canConfirm
                            ? 'cursor-pointer bg-white dark:bg-neutral-800 border-neutral-300 dark:border-neutral-600 text-neutral-700 dark:text-neutral-200'
                            : 'opacity-40 cursor-not-allowed bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-400'
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={wf.confirmed}
                          disabled={!canConfirm}
                          onChange={(e) =>
                            updateWorkflow(group.groupId, { confirmed: e.target.checked })
                          }
                          className="w-4 h-4 text-blue-600"
                        />
                        3. 확인
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleApplyMerge(group)}
                      disabled={!canApply}
                      className="px-5 py-2.5 rounded-xl bg-blue-600 text-white font-bold text-sm hover:bg-blue-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
                    >
                      {wf.isApplying && <Loader2 size={15} className="animate-spin" />}
                      4. 적용
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Merge History, Failed Drive Move Retry & Undo */}
      {showHistory && (
        <div className="bg-white dark:bg-neutral-900 p-8 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
              <History size={18} />
              합치기 이력 (드라이브 재시도 / 되돌리기)
            </h3>
            <button
              type="button"
              onClick={loadHistory}
              disabled={isLoadingHistory}
              className="text-xs font-bold px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center gap-1"
            >
              {isLoadingHistory ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <RotateCcw size={13} />
              )}
              새로고침
            </button>
          </div>

          {isLoadingHistory ? (
            <div className="py-8 text-center text-neutral-500">
              <Loader2 className="mx-auto animate-spin mb-2" size={24} />
              이력을 불러오는 중...
            </div>
          ) : history.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400 py-6 text-center">
              아직 실행한 합치기 이력이 없습니다.
            </p>
          ) : (
            <div className="space-y-3">
              {history.map((entry) => {
                const failedItems = entry.failedDriveItems || [];
                const failedUndoItems = entry.failedDriveUndoItems || [];
                const movedDriveCount = entry.movedDriveItems?.length ?? 0;
                const isRetrying = retryingLogId === entry.id;
                const isRetryingUndo = retryingUndoLogId === entry.id;
                const isUndoCompleted = entry.undone || entry.status === '되돌림 완료';
                const isUndoInProgress = !isUndoCompleted && (entry.status === '되돌림 진행 중' || failedUndoItems.length > 0);

                return (
                  <div
                    key={entry.id}
                    className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-700 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-neutral-900 dark:text-white">
                            {entry.keepName}
                          </span>
                          <span className="text-xs text-neutral-500">
                            ← {entry.mergedNames.join(', ')} ({entry.mergedIds.length}명 병합)
                          </span>
                          {isUndoCompleted ? (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300">
                              되돌림 완료
                            </span>
                          ) : isUndoInProgress ? (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                              되돌림 진행 중
                            </span>
                          ) : entry.status === '진행 중' ? (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                              진행 중
                            </span>
                          ) : (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                              완료
                            </span>
                          )}
                          {!isUndoCompleted && !isUndoInProgress && failedItems.length > 0 && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
                              드라이브 이동 실패 {failedItems.length}건
                            </span>
                          )}
                          {!isUndoCompleted && failedUndoItems.length > 0 && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
                              드라이브 되돌리기 실패 {failedUndoItems.length}건
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-neutral-400 mt-1">
                          실행: {formatCustomerDate(entry.createdAt)} · 담당: {entry.executedByName} · 연결 문서: {entry.movedDocs?.length ?? 0}건 · 드라이브 이동: {movedDriveCount}건
                        </div>
                      </div>
                      {!isUndoCompleted && (
                        <div className="flex items-center gap-2 shrink-0">
                          {isUndoInProgress ? (
                            failedUndoItems.length > 0 && (
                              <button
                                type="button"
                                disabled={isRetryingUndo}
                                onClick={() => void handleRetryFailedDriveUndo(entry)}
                                className="px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-300 font-bold text-xs hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                              >
                                {isRetryingUndo ? (
                                  <Loader2 size={14} className="animate-spin" />
                                ) : (
                                  <RefreshCw size={14} />
                                )}
                                되돌리기 실패 항목 다시 시도
                              </button>
                            )
                          ) : (
                            <>
                              {failedItems.length > 0 && (
                                <button
                                  type="button"
                                  disabled={isRetrying}
                                  onClick={() => void handleRetryFailedDriveMoves(entry)}
                                  className="px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-300 font-bold text-xs hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  {isRetrying ? (
                                    <Loader2 size={14} className="animate-spin" />
                                  ) : (
                                    <RefreshCw size={14} />
                                  )}
                                  실패 항목 다시 시도
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setUndoTarget(entry)}
                                className="px-4 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 font-bold text-xs hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors flex items-center gap-1.5"
                              >
                                <RotateCcw size={14} />
                                되돌리기
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {!isUndoCompleted && !isUndoInProgress && failedItems.length > 0 && (
                      <div className="rounded-xl bg-rose-50/70 dark:bg-rose-900/15 border border-rose-200 dark:border-rose-800/70 p-3 space-y-1.5 text-xs">
                        <div className="font-bold text-rose-800 dark:text-rose-200">
                          이동 실패한 드라이브 항목 ({failedItems.length}건)
                        </div>
                        <ul className="space-y-1 text-rose-700 dark:text-rose-300">
                          {failedItems.map((fi) => (
                            <li key={fi.driveFileId} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                              <span>
                                [{getDriveItemKindLabel(fi.kind)}] <span className="font-bold">{fi.name}</span>{' '}
                                <span className="text-[11px] opacity-70 font-mono">({fi.driveFileId})</span>
                              </span>
                              <span className="text-[11px] opacity-85">{fi.error}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {!isUndoCompleted && failedUndoItems.length > 0 && (
                      <div className="rounded-xl bg-rose-50/70 dark:bg-rose-900/15 border border-rose-200 dark:border-rose-800/70 p-3 space-y-1.5 text-xs">
                        <div className="font-bold text-rose-800 dark:text-rose-200">
                          되돌리기 실패한 드라이브 항목 ({failedUndoItems.length}건)
                        </div>
                        <ul className="space-y-1 text-rose-700 dark:text-rose-300">
                          {failedUndoItems.map((fi) => (
                            <li key={fi.driveFileId} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                              <span>
                                [{getDriveItemKindLabel(fi.kind)}] <span className="font-bold">{fi.name}</span>{' '}
                                <span className="text-[11px] opacity-70 font-mono">({fi.driveFileId})</span>
                              </span>
                              <span className="text-[11px] opacity-85">{fi.error}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(undoTarget)}
        title="고객 합치기 되돌리기"
        message={
          undoTarget
            ? `'${undoTarget.keepName}' 고객으로 합쳤던 ${undoTarget.mergedIds.length}명의 고객, 연결 문서 ${undoTarget.movedDocs?.length ?? 0}건, 드라이브 항목 ${undoTarget.movedDriveItems?.length ?? 0}건을 원래 위치로 되돌리시겠습니까?`
            : ''
        }
        confirmText={isUndoing ? '되돌리는 중...' : '되돌리기'}
        cancelText="취소"
        onConfirm={handleConfirmUndo}
        onCancel={() => {
          if (!isUndoing) setUndoTarget(null);
        }}
      />
    </div>
  );
};

export default AdminCustomerMergePanel;
