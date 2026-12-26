import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  UserPlus, 
  Edit2, 
  Folder, 
  Maximize2, 
  Minimize2, 
  X, 
  FileText, 
  Loader2, 
  Trash2, 
  MapPin 
} from 'lucide-react';
import DaumPostcodeEmbed from 'react-daum-postcode';
import { doc, onSnapshot, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { cn } from '../lib/utils';
import { useData } from '../contexts/DataContext';
import ForeignJobSeekerFormFields from './ForeignJobSeekerFormFields';
import JobSeekerPdfAutoFillModal from './JobSeekerPdfAutoFillModal';
import { 
  getSeekerStatus, 
  getSeekerStatusDate, 
  getSeekerStatusBadgeStyle 
} from './ImmigrationTasksForeigners';
import { syncJobSeekerStatusToTasks, syncJobSeekerToTasks } from '../services/jobSeekerTaskSyncService';
import { syncJobSeekerFeesToIncome } from '../services/incomeSyncService';
import { syncFromJobSeeker } from '../utils/entitySync';
import {
  type SharedPersonFieldKey,
  type SharedPersonSyncMeta,
  extractSharedPersonSnapshot,
  getChangedSharedPersonKeys,
} from '../utils/sharedPersonFields';
import { JobSeekerTypeItem } from '../services/jobSeekerStatusMappingService';
import { useFullStatusConfig } from '../hooks/useFullStatusConfig';
import { getJobSeekerStatusBadgeColor } from '../utils/statusColors';
import {
  saveOrUpdateJobSeeker,
  formatUploadFailureToast,
  type FailedUploadFile,
} from '../services/jobSeekerRegistrationService';
import UploadLockOverlay from './common/UploadLockOverlay';
import ConfirmModal from './ConfirmModal';
import { UserProfile } from '../types';
import { RolePermissionsMap } from '../utils/menuPermissionUtils';

interface ForeignJobSeekerDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  seekerId?: string | null;
  initialSeeker?: any;
  initialViewMode?: boolean;
  profile?: UserProfile;
  rolePermissionsMap?: RolePermissionsMap;
  onSeekerUpdated?: (updatedSeeker: any) => void;
  onSeekerDeleted?: (deletedSeekerId: string) => void;
  onToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export default function ForeignJobSeekerDetailModal({
  isOpen,
  onClose,
  seekerId,
  initialSeeker,
  initialViewMode = true,
  profile,
  rolePermissionsMap,
  onSeekerUpdated,
  onSeekerDeleted,
  onToast
}: ForeignJobSeekerDetailModalProps) {
  const { customers, tasks } = useData();

  const [formData, setFormData] = useState<any>(() => initialSeeker || {});
  const [isViewMode, setIsViewMode] = useState<boolean>(initialViewMode);
  const [isMaximized, setIsMaximized] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = React.useRef(false);
  const [saveUploadProgress, setSaveUploadProgress] = useState(0);
  const [saveHasFiles, setSaveHasFiles] = useState(false);
  const [failedUploadDetails, setFailedUploadDetails] = useState<FailedUploadFile[]>([]);
  const [isUnsavedCloseConfirmOpen, setIsUnsavedCloseConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [uploadStatusMsg, setUploadStatusMsg] = useState<string>('');
  const [hasChanges, setHasChanges] = useState(false);
  const initialSharedSnapshotRef = useRef<Partial<Record<SharedPersonFieldKey, any>>>(
    extractSharedPersonSnapshot('seeker', initialSeeker || {})
  );

  // Status configuration options (live subscription to Admin Settings)
  const liveStatusConfig = useFullStatusConfig();
  const seekerTypeItems: JobSeekerTypeItem[] = liveStatusConfig.seekerTypes;
  const currentStatusOptions = useMemo(
    () =>
      seekerTypeItems.length > 0
        ? seekerTypeItems.map((s) => s.name)
        : ['서류', '면접', '진행', '완료', '보류', '취소'],
    [seekerTypeItems]
  );

  // Modals inside form
  const [isPdfAutoFillModalOpen, setIsPdfAutoFillModalOpen] = useState(false);
  const [pdfAutoFillMode, setPdfAutoFillMode] = useState<'auto' | 'manual'>('manual');
  const [postcodeTarget, setPostcodeTarget] = useState<{ type: 'residence' | 'currentWorkplace' | 'prevWorkplace'; index?: number } | null>(null);

  // Files
  const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
  const [passportFile, setPassportFile] = useState<File | null>(null);
  const [arcFile, setArcFile] = useState<File | null>(null);
  const [checklistFile, setChecklistFile] = useState<File | null>(null);
  const [additionalFiles, setAdditionalFiles] = useState<{ file: File; name: string; id?: string }[]>([]);
  const [existingFiles, setExistingFiles] = useState<any[]>([]);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);

  const effectiveId = seekerId || initialSeeker?.id || formData?.id;

  // Sync initialSeeker when props change
  useEffect(() => {
    if (initialSeeker) {
      setFormData(initialSeeker);
      initialSharedSnapshotRef.current = extractSharedPersonSnapshot('seeker', initialSeeker);
      setIsViewMode(initialViewMode);
    }
  }, [initialSeeker, initialViewMode]);

  // Real-time listener on the Firestore document (Single source of truth)
  useEffect(() => {
    if (!isOpen || !effectiveId) return;

    const unsub = onSnapshot(doc(db, 'foreign_job_seekers', effectiveId), (snap) => {
      if (snap.exists()) {
        const data = { ...snap.data(), id: snap.id };
        if (isViewMode || !hasChanges) {
          initialSharedSnapshotRef.current = extractSharedPersonSnapshot('seeker', data);
        }
        setFormData((prev: any) => {
          // If user is actively typing in edit mode with unsaved changes, keep dirty fields
          if (!isViewMode && hasChanges) {
            return { ...data, ...prev };
          }
          return data;
        });
      }
    }, (err) => {
      console.warn('Error listening to foreign_job_seeker document:', err);
    });

    return () => unsub();
  }, [isOpen, effectiveId, isViewMode, hasChanges]);

  // Handle status change from header dropdown
  const handleSeekerStatusChange = async (newStatus: string) => {
    if (!effectiveId || !newStatus) return;
    const nowIso = new Date().toISOString();

    setFormData((prev: any) => ({
      ...prev,
      status: newStatus,
      statusUpdatedAt: nowIso
    }));

    try {
      await updateDoc(doc(db, 'foreign_job_seekers', effectiveId), {
        status: newStatus,
        statusUpdatedAt: nowIso,
        updatedAt: serverTimestamp()
      });

      const syncPayload = {
        ...formData,
        id: effectiveId,
        status: newStatus
      };
      await syncJobSeekerStatusToTasks(syncPayload, newStatus);
      onToast?.(`구직자 상태가 '${newStatus}'(으)로 변경되었습니다.`, 'success');
    } catch (err) {
      console.error('Failed to update seeker status:', err);
      onToast?.('구직자 상태 변경 중 오류가 발생했습니다.', 'error');
    }
  };

  const hasPendingFiles = Boolean(
    profilePhotoFile ||
      passportFile ||
      arcFile ||
      checklistFile ||
      additionalFiles.length > 0
  );

  const handleRequestClose = () => {
    if (submittingRef.current || submitting) return;
    if (hasPendingFiles && !isViewMode) {
      setIsUnsavedCloseConfirmOpen(true);
      return;
    }
    setFailedUploadDetails([]);
    onClose();
  };

  // Handle saving form edits + uploading queued files together
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!effectiveId) return;
    if (submittingRef.current || submitting) return;

    const missingExpensePayer = (formData.itemizedFees || []).find(
      (item: any) =>
        item.feeType === 'EXPENSE' &&
        item._isNewExpense &&
        (!item.expensePayerType || (item.expensePayerType === 'EMPLOYEE' && !item.expensePayerId))
    );
    if (missingExpensePayer) {
      onToast?.('신규 지출/정산 항목의 비용 부담자를 선택해주세요.', 'error');
      return;
    }

    submittingRef.current = true;
    const uploadingAnyFiles = hasPendingFiles;
    setSaveHasFiles(uploadingAnyFiles);
    setSaveUploadProgress(0);
    setFailedUploadDetails([]);
    setSubmitting(true);
    setUploadStatusMsg(uploadingAnyFiles ? '파일 업로드 및 저장 중...' : '구직자 정보를 저장하고 있습니다...');

    try {
      const nowIso = new Date().toISOString();
      const cleanedItemizedFees = Array.isArray(formData.itemizedFees)
        ? formData.itemizedFees.map((item: any) => {
            const { _isNewExpense, ...rest } = item;
            return rest;
          })
        : formData.itemizedFees;
      const sanitizedFormData = {
        ...formData,
        id: effectiveId,
        itemizedFees: cleanedItemizedFees,
        statusUpdatedAt: formData.statusUpdatedAt || nowIso,
      };

      const currentSharedSnapshot = extractSharedPersonSnapshot('seeker', sanitizedFormData);
      const changedSharedKeys = getChangedSharedPersonKeys(
        'seeker',
        initialSharedSnapshotRef.current,
        sanitizedFormData
      );
      const sharedPersonSyncMeta: SharedPersonSyncMeta = {
        mode: 'existing-source',
        changedKeys: changedSharedKeys,
        allowClearing: true,
      };

      if (uploadingAnyFiles) {
        const result = await saveOrUpdateJobSeeker(
          sanitizedFormData,
          {
            profilePhotoFile,
            passportFile,
            arcFrontFile: null,
            arcBackFile: null,
            arcFile,
            checklistFile,
            commonFiles: [],
            additionalFiles,
          },
          existingFiles,
          profile?.uid || '',
          profile?.displayName || '담당자',
          customers || [],
          profile?.uid || '',
          profile?.displayName || '담당자',
          (msg) => setUploadStatusMsg(msg),
          {
            previousManagementNo: initialSeeker?.managementNo || formData?.managementNo,
            onByteProgress: (pct) => setSaveUploadProgress(pct),
            sharedPersonSyncMeta,
          }
        );

        const failedFiles = result.failedFiles || [];
        if (failedFiles.length > 0) {
          const failedSlots = new Set(failedFiles.map((f) => f.slot).filter(Boolean));
          const failedAdditionalIndices = new Set(
            failedFiles
              .filter((f) => f.slot === 'additionalFile' && typeof f.itemIndex === 'number')
              .map((f) => f.itemIndex as number)
          );
          if (!failedSlots.has('profilePhotoFile')) setProfilePhotoFile(null);
          if (!failedSlots.has('passportFile')) setPassportFile(null);
          if (!failedSlots.has('arcFile')) setArcFile(null);
          if (!failedSlots.has('checklistFile')) setChecklistFile(null);
          setAdditionalFiles((prev) => prev.filter((_, idx) => failedAdditionalIndices.has(idx)));
          setFailedUploadDetails(failedFiles);
          onToast?.(formatUploadFailureToast(failedFiles), 'error');
          return;
        }

        setProfilePhotoFile(null);
        setPassportFile(null);
        setArcFile(null);
        setChecklistFile(null);
        setAdditionalFiles([]);
        setFailedUploadDetails([]);
      } else {
        const updates: any = {
          ...sanitizedFormData,
          updatedAt: serverTimestamp(),
          statusUpdatedAt: sanitizedFormData.statusUpdatedAt || nowIso,
        };
        delete updates.id;
        if (
          !(typeof updates.nameKor === 'string' && updates.nameKor.trim()) &&
          !changedSharedKeys.includes('nameKor')
        ) {
          delete updates.nameKor;
        }

        await updateDoc(doc(db, 'foreign_job_seekers', effectiveId), updates);

        await syncJobSeekerToTasks(effectiveId, {
          ...sanitizedFormData,
          id: effectiveId,
          sharedPersonSyncMeta,
        });
        await syncJobSeekerFeesToIncome({
          ...sanitizedFormData,
          id: effectiveId,
        });
        await syncFromJobSeeker({
          ...sanitizedFormData,
          id: effectiveId,
          sharedPersonSyncMeta,
        });
      }

      initialSharedSnapshotRef.current = currentSharedSnapshot;
      setHasChanges(false);
      setIsViewMode(true);
      onSeekerUpdated?.({ ...formData, id: effectiveId });
      onToast?.('구직자 정보가 성공적으로 수정 및 저장되었습니다.', 'success');
    } catch (err) {
      console.error('Failed to save seeker edits:', err);
      onToast?.('구직자 정보 저장 중 오류가 발생했습니다.', 'error');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setSaveUploadProgress(0);
      setSaveHasFiles(false);
      setUploadStatusMsg('');
    }
  };

  // Handle deleting job seeker
  const handleDeleteJobSeeker = async () => {
    if (!effectiveId) return;
    if (!window.confirm(`'${formData.name || '구직자'}' 님의 정보를 정말 삭제하시겠습니까?`)) return;

    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'foreign_job_seekers', effectiveId));
      onSeekerDeleted?.(effectiveId);
      onToast?.('구직자 정보가 삭제되었습니다.', 'info');
      onClose();
    } catch (err) {
      console.error('Failed to delete job seeker:', err);
      onToast?.('구직자 정보 삭제 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Postcode Complete
  const handleAddressComplete = (data: any) => {
    let fullAddress = data.address;
    let extraAddress = '';
    if (data.addressType === 'R') {
      if (data.bname !== '') extraAddress += data.bname;
      if (data.buildingName !== '') extraAddress += extraAddress !== '' ? `, ${data.buildingName}` : data.buildingName;
      fullAddress += extraAddress !== '' ? ` (${extraAddress})` : '';
    }

    if (postcodeTarget) {
      if (postcodeTarget.type === 'residence') {
        setFormData((prev: any) => ({
          ...prev,
          residence: fullAddress,
          postalCode: data.zonecode || prev.postalCode || '',
        }));
      } else if (postcodeTarget.type === 'currentWorkplace') {
        setFormData((prev: any) => ({ ...prev, currentWorkplaceAddress: fullAddress }));
      } else if (postcodeTarget.type === 'prevWorkplace' && typeof postcodeTarget.index === 'number') {
        setFormData((prev: any) => {
          const list = [...(prev.prevWorkplaces || [])];
          if (list[postcodeTarget.index!]) {
            list[postcodeTarget.index!] = { ...list[postcodeTarget.index!], address: fullAddress };
          }
          return { ...prev, prevWorkplaces: list };
        });
      }
    }
    setPostcodeTarget(null);
    setHasChanges(true);
  };

  if (!isOpen) return null;

  const currentStatus = getSeekerStatus(formData);
  const statusDateStr = getSeekerStatusDate(formData);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-hidden">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "relative w-full bg-white dark:bg-neutral-900 shadow-2xl flex flex-col overflow-hidden transition-all duration-200 border border-neutral-200 dark:border-neutral-800",
            isMaximized
              ? "w-full h-full max-w-none max-h-none rounded-none"
              : "max-w-4xl max-h-[90vh] rounded-2xl"
          )}
        >
          {/* Loading / Saving Overlay */}
          <UploadLockOverlay
            open={submitting}
            hasFiles={saveHasFiles}
            progress={saveUploadProgress}
          />

          {/* Modal Header */}
          <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
            <h3 className="text-xl font-bold dark:text-white flex items-center gap-2">
              <UserPlus className="text-blue-500" size={24} />
              {isViewMode ? '구직 외국인 상세정보' : (formData.id ? '구직 외국인 정보 수정' : '신규 구직 외국인 등록')}
            </h3>

            <div className="flex items-center gap-2">
              {/* Status Date and Dropdown */}
              <div className="flex items-end gap-1.5">
                {statusDateStr && (
                  <span className="text-[11px] font-mono text-neutral-400 dark:text-neutral-500 font-medium pb-1 select-none">
                    {statusDateStr}
                  </span>
                )}
                <select
                  value={currentStatus}
                  onChange={(e) => handleSeekerStatusChange(e.target.value)}
                  className={cn(
                    "text-xs font-bold px-3 py-2 rounded-lg border focus:outline-none cursor-pointer transition-all shadow-xs",
                    getJobSeekerStatusBadgeColor(
                      currentStatus,
                      liveStatusConfig.mappings,
                      liveStatusConfig.seekerTypes,
                      { withBorder: true }
                    )
                  )}
                  title="구직자 상태 변경 (연계 업무 자동 동기화)"
                >
                  {currentStatusOptions.map((opt, optIdx) => (
                    <option key={`status-opt-${opt}-${optIdx}`} value={opt} className="bg-white dark:bg-neutral-900 text-neutral-800 dark:text-white">
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              {/* PDF 자동작성 버튼 */}
              <button
                type="button"
                onClick={() => {
                  setPdfAutoFillMode('manual');
                  setIsPdfAutoFillModalOpen(true);
                }}
                className="px-2.5 py-1.5 text-xs font-bold text-blue-600 bg-blue-50 dark:bg-blue-900/20 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 border border-blue-200 dark:border-blue-800/60 rounded-lg transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer"
                title="구직자 정보 PDF 자동작성"
              >
                <FileText size={15} />
                <span className="hidden sm:inline">PDF 자동작성</span>
              </button>

              {/* Edit Mode Toggle Button */}
              {isViewMode && (
                <button
                  type="button"
                  onClick={() => setIsViewMode(false)}
                  className="p-2 text-blue-600 bg-blue-50 dark:bg-blue-900/20 dark:text-blue-400 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors cursor-pointer"
                  title="수정하기"
                >
                  <Edit2 size={18} />
                </button>
              )}

              {/* Google Drive Folder Link Button */}
              {(formData.driveFolderWebViewLink || formData.driveFolderId) && (
                <a
                  href={formData.driveFolderWebViewLink || `https://drive.google.com/drive/folders/${formData.driveFolderId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 text-amber-600 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-400 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800/60 rounded-lg transition-colors flex items-center justify-center cursor-pointer shadow-xs"
                  title="Google Drive 전용 폴더 열기"
                >
                  <Folder size={18} />
                </a>
              )}

              {/* Maximize / Minimize Button */}
              <button
                type="button"
                onClick={() => setIsMaximized(prev => !prev)}
                className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500 cursor-pointer"
                title={isMaximized ? "창 크기 복원" : "전체화면 최대화"}
              >
                {isMaximized ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
              </button>

              {/* Close Button */}
              <button 
                type="button"
                disabled={submitting}
                onClick={handleRequestClose}
                className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Modal Form Body */}
          <div className="flex-1 overflow-y-auto p-6 relative">
            <form id="foreign-job-seeker-detail-form" onSubmit={handleSubmit} className="space-y-8">
              <ForeignJobSeekerFormFields
                profile={profile}
                rolePermissionsMap={rolePermissionsMap}
                formData={formData}
                setFormData={(newVal) => {
                  setFormData(newVal);
                  setHasChanges(true);
                }}
                isViewMode={isViewMode || submitting}
                isReadOnly={isViewMode || submitting}
                isEmbedded={false}
                customers={customers}
                onCustomerSelect={(customerId) => {
                  const cust = customers?.find(c => c.id === customerId);
                  if (cust) {
                    setFormData((prev: any) => ({
                      ...prev,
                      customerId: cust.id,
                      name: cust.name || prev.name,
                      contact: cust.contact || prev.contact,
                      nationality: cust.nationality || prev.nationality,
                      registrationNumber: cust.registrationNumber || prev.registrationNumber
                    }));
                    setHasChanges(true);
                  }
                }}
                profilePhotoFile={profilePhotoFile}
                setProfilePhotoFile={(v) => { setProfilePhotoFile(v); setHasChanges(true); }}
                passportFile={passportFile}
                setPassportFile={(v) => { setPassportFile(v); setHasChanges(true); }}
                arcFile={arcFile}
                setArcFile={(v) => { setArcFile(v); setHasChanges(true); }}
                checklistFile={checklistFile}
                setChecklistFile={(v) => { setChecklistFile(v); setHasChanges(true); }}
                additionalFiles={additionalFiles}
                setAdditionalFiles={(v) => { setAdditionalFiles(v); setHasChanges(true); }}
                existingFiles={existingFiles}
                handleDeleteSingleFile={(fileRecord) => {
                  setExistingFiles(prev => prev.filter(f => f.id !== fileRecord.id));
                }}
                deletingFileId={deletingFileId}
                isDriveConnected={Boolean(formData.driveFolderId || formData.driveFolderWebViewLink)}
                isSyncingDrive={false}
                onOpenPostcode={(target) => setPostcodeTarget(target)}
                onOpenChecklistOcr={() => {}}
                onOpenPdfAutoFill={() => {
                  setPdfAutoFillMode('manual');
                  setIsPdfAutoFillModalOpen(true);
                }}
              />
            </form>
          </div>

          {/* Modal Footer */}
          <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex flex-col gap-3 shrink-0 bg-neutral-50 dark:bg-neutral-900">
            {failedUploadDetails.length > 0 && !isViewMode && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-bold text-red-700 dark:text-red-300">
                    정보는 저장되었지만 아래 파일 {failedUploadDetails.length}건 업로드에 실패했습니다.
                  </p>
                  <div className="space-y-0.5 max-h-24 overflow-y-auto">
                    {failedUploadDetails.map((f, i) => (
                      <p key={`detail-fail-${i}`} className="text-xs text-red-600 dark:text-red-400 truncate">
                        • {f.name}: {f.message || '업로드 실패'}
                      </p>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSubmit()}
                  disabled={submitting}
                  className="shrink-0 px-3 py-1.5 text-xs font-bold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  다시 올리기
                </button>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {formData.id && !isViewMode && (
                <button
                  type="button"
                  onClick={handleDeleteJobSeeker}
                  disabled={isDeleting || submitting}
                  className="px-3.5 py-2.5 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl transition-colors font-medium flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>{isDeleting ? '삭제 중...' : '구직자 삭제'}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={handleRequestClose}
                className="px-5 py-2.5 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl hover:bg-white dark:hover:bg-neutral-800 transition-colors font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {isViewMode ? '닫기' : '취소'}
              </button>

              {(!isViewMode && (hasChanges || hasPendingFiles || submitting)) && (
                <button
                  form="foreign-job-seeker-detail-form"
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium text-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm animate-in fade-in zoom-in-95 duration-150 cursor-pointer"
                >
                  {submitting && <Loader2 size={16} className="animate-spin" />}
                  <span>{submitting ? (uploadStatusMsg || '저장 중...') : '저장하기'}</span>
                </button>
              )}
            </div>
            </div>
          </div>
        </motion.div>

        {/* PDF Auto Fill Modal */}
        {isPdfAutoFillModalOpen && (
          <JobSeekerPdfAutoFillModal
            isOpen={isPdfAutoFillModalOpen}
            onClose={() => setIsPdfAutoFillModalOpen(false)}
            jobSeeker={formData}
            mode={pdfAutoFillMode}
          />
        )}

        {/* Daum Postcode Modal */}
        {postcodeTarget && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col"
            >
              <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg">
                    <MapPin size={18} />
                  </div>
                  <h4 className="font-bold text-sm text-neutral-900 dark:text-white">
                    우편번호 및 도로명 주소 검색
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setPostcodeTarget(null)}
                  className="p-1 rounded-full text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-2">
                <DaumPostcodeEmbed
                  onComplete={handleAddressComplete}
                  autoClose={false}
                  style={{ height: '440px' }}
                />
              </div>
            </motion.div>
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={isUnsavedCloseConfirmOpen}
        title="저장하지 않고 닫기"
        message="저장 대기 중인 파일이 있습니다. 저장하지 않고 닫으면 대기 중인 파일이 사라집니다. 닫으시겠습니까?"
        confirmText="닫기"
        cancelText="계속 작성"
        type="warning"
        onConfirm={() => {
          setIsUnsavedCloseConfirmOpen(false);
          setFailedUploadDetails([]);
          setProfilePhotoFile(null);
          setPassportFile(null);
          setArcFile(null);
          setChecklistFile(null);
          setAdditionalFiles([]);
          onClose();
        }}
        onCancel={() => setIsUnsavedCloseConfirmOpen(false)}
      />
    </AnimatePresence>
  );
}
