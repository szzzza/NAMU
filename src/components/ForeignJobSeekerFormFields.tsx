import React, { useState, useEffect } from 'react';
import {
  Calendar,
  User,
  Trash2,
  Building2,
  ChevronDown,
  Sparkles,
  FileText,
  Folder,
  Upload,
  Image,
  FileCheck,
  Paperclip,
  Eye,
  BookOpen,
  Coins,
  Link,
  RefreshCw,
  X,
  Plus,
  Briefcase,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Film,
  File,
  AlertCircle,
  Search,
  UserCheck,
  Unlink,
  UserSearch,
  PenTool,
  Save,
  MapPin,
} from 'lucide-react';
import { CustomerSignatureModal } from './CustomerSignatureModal';
import DatePicker from 'react-datepicker';
import { format } from 'date-fns';
import PeriodPickerField, { parsePeriodString } from './PeriodPickerField';
import { cn, parseDate, formatPhoneNumber, formatRegistrationNumber, numberToKorean, normalizeBirthDate } from '../lib/utils';
import SearchableSelect from './SearchableSelect';
import DriveSyncStatusBadge from './DriveSyncStatusBadge';
import { useData } from '../contexts/DataContext';
import { useDriveSyncState } from '../services/driveAutoSyncService';
import { checkDriveStatus, getDriveFileStreamUrl } from '../services/googleApiService';
import { openAuthenticatedDriveFile } from '../utils/apiAuthClient';
import { openDocumentPreview } from '../utils/documentPreviewStore';
import {
  openCustomerDocumentPreview,
  toPreviewItemFromFile,
  type SortablePreviewItem,
} from '../utils/documentPreviewSort';
import { auth, db } from '../firebase';
import { getTaskStatusBadgeColor } from '../utils/statusColors';
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { syncJobSeekerFeesToIncome } from '../services/incomeSyncService';
import { syncFromJobSeeker } from '../utils/entitySync';
import { getCurrentStaffUid, isOwnTaskScope } from '../utils/scopedFirestoreQuery';
import { callEntitySyncApi } from '../services/entitySyncApiClient';
import LinkedExpenseAccordion from './LinkedExpenseAccordion';
import LinkedJobCompanyAccordion from './LinkedJobCompanyAccordion';
import ContactScheduleSection from './ContactScheduleSection';
import { ExpensePayerSelect } from './ExpensePayerSelect';
import { TaskSchedule, Customer, UserProfile } from '../types';
import { normalizeVisaType } from '../utils/visaNormalizer';
import { getTaskContentLabel } from '../utils/taskContentUtils';
import { DEFAULT_SEEKER_TYPES, resolveDownPaymentStatusUpdate } from '../services/jobSeekerStatusMappingService';
import { isDirectSeekerTaskLink } from '../services/jobSeekerTaskSyncService';
import {
  findAllMatchingCustomers,
  CustomerMatchCandidate,
  cleanDigits,
  cleanAlphaNum,
  compactName
} from '../utils/customerMatcher';
import { canAccessNavItem, RolePermissionsMap } from '../utils/menuPermissionUtils';
import { resolveChecklistVisaCode } from '../utils/checklistUtils';
import { usePointsCalculators } from '../hooks/usePointsCalculators';
import {
  findPointsCalculatorsForTask,
  PointsCalculatorMatch,
} from '../utils/pointsEngine';
import {
  buildAutoSelections,
  collectPointsAutoInputs,
  PointsAutoBuildResult,
} from '../utils/pointsAutoFill';
import PointsCalculatorModal, {
  PointsCalculatorTrigger,
  buildPointsAutoSummary,
} from './PointsCalculatorModal';

const SCHEDULE_TYPES = {
  meeting: '미팅',
  submission: '서류제출',
  supplement: '서류보완',
  deadline: '제출마감',
  receipt: '서류수령',
} as const;

export interface ExperienceEntry {
  id?: string;
  sourceType?: 'current' | 'prev' | 'manual';
  sourceLabel?: string;
  sourceIndex?: number;
  period?: string;
  startDate?: string;
  endDate?: string;
  jobTitle: string;
  companyName: string;
}

export interface PrevWorkplaceItem {
  id: string;
  companyName: string;
  ceo: string;
  job: string;
  contact: string;
  period: string;
  salary: string;
  address: string;
  detailAddress?: string;
  reasonForLeaving?: string;
}

interface ForeignJobSeekerFormFieldsProps {
  profile?: UserProfile;
  rolePermissionsMap?: RolePermissionsMap;
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  isViewMode?: boolean;
  isReadOnly?: boolean;
  isEmbedded?: boolean;
  hideSharedPersonFields?: boolean;
  linkedFieldNames?: string[];
  showCustomerSelect?: boolean;
  onExternalCustomerSelect?: (customerId: string) => void;
  linkedPostalCode?: string;
  linkedTaskContent?: string;
  linkedTargetVisaType?: string;
  seekerTypes?: { id: string; name: string; color?: string }[];
  onSeekerStatusChange?: (status: string) => void;
  onDownPaymentDateChange?: (dateStr: string) => void;
  customers?: any[];
  onCustomerSelect?: (customerId: string) => void;

  // File States & Setters
  profilePhotoFile: File | null;
  setProfilePhotoFile: (file: File | null) => void;
  passportFile: File | null;
  setPassportFile: (file: File | null) => void;
  arcFile: File | null;
  setArcFile: (file: File | null) => void;
  checklistFile: File | null;
  setChecklistFile: (file: File | null) => void;
  additionalFiles: { file: File; name: string; id?: string }[];
  setAdditionalFiles: React.Dispatch<React.SetStateAction<{ file: File; name: string; id?: string }[]>>;

  // Existing Files (Edit Mode)
  existingFiles: any[];
  handleDeleteSingleFile: (fileRecord: any) => void;
  deletingFileId?: string | null;

  // Drive/Sync States
  isDriveConnected?: boolean;
  isSyncingDrive?: boolean;
  handleDriveSync?: () => void;
  uploadStatusMsg?: string;

  // Postcode/OCR Triggers
  onOpenPostcode: (target: { type: 'residence' | 'currentWorkplace' | 'prevWorkplace'; index?: number }) => void;
  onOpenChecklistOcr: () => void;
  onOpenFilePreview?: (file: any) => void;
  onOpenPdfAutoFill?: () => void;
}

interface AdditionalFileItemProps {
  af: { file: File; name: string; id?: string };
  idx: number;
  onRename: (newName: string) => void;
  onRemove: () => void;
  onPreview: () => void;
  getFileIcon: (name: string) => React.ReactNode;
}

const AdditionalFileItem: React.FC<AdditionalFileItemProps> = ({
  af,
  onRename,
  onRemove,
  onPreview,
  getFileIcon,
}) => {
  const [localName, setLocalName] = useState(af.name);

  useEffect(() => {
    setLocalName(af.name);
  }, [af.name]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setLocalName(val);
    onRename(val);
  };

  const handleBlur = () => {
    const trimmed = localName.trim();
    if (!trimmed) {
      setLocalName(af.file.name);
      onRename(af.file.name);
    } else if (trimmed !== localName) {
      setLocalName(trimmed);
      onRename(trimmed);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing) return;
      e.currentTarget.blur();
    }
  };

  return (
    <div 
      className="p-2 bg-blue-50/60 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 text-xs border border-blue-200 dark:border-blue-800 transition-colors"
    >
      <div className="flex-1 min-w-0 flex items-center gap-2">
        <div 
          className="flex items-center gap-1.5 cursor-pointer shrink-0 text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-100"
          onClick={onPreview}
          title="클릭하여 미리보기"
        >
          {getFileIcon(localName)}
          <span className="shrink-0 font-semibold select-none">파일명:</span>
        </div>
        <input
          type="text"
          value={localName}
          onClick={(e) => e.stopPropagation()}
          onChange={handleChange}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          className="w-full px-2 py-1 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 rounded text-xs text-neutral-800 dark:text-neutral-100 outline-none focus:ring-1 focus:ring-blue-500 font-medium"
          placeholder="저장할 파일명 입력"
        />
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">
          저장 대기
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="p-1 text-blue-500 hover:text-red-500 shrink-0 transition-colors rounded"
          title="삭제"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
};

export default function ForeignJobSeekerFormFields({
  profile: profileProp,
  rolePermissionsMap,
  formData,
  setFormData,
  isViewMode = false,
  isReadOnly = false,
  isEmbedded = false,
  hideSharedPersonFields = false,
  linkedFieldNames,
  showCustomerSelect,
  onExternalCustomerSelect,
  linkedPostalCode,
  linkedTaskContent,
  linkedTargetVisaType,
  seekerTypes,
  onSeekerStatusChange,
  onDownPaymentDateChange,
  customers = [],
  onCustomerSelect,

  profilePhotoFile,
  setProfilePhotoFile,
  passportFile,
  setPassportFile,
  arcFile,
  setArcFile,
  checklistFile,
  setChecklistFile,
  additionalFiles,
  setAdditionalFiles,

  existingFiles,
  handleDeleteSingleFile,
  deletingFileId,

  isDriveConnected,
  isSyncingDrive = false,
  handleDriveSync,
  uploadStatusMsg,

  onOpenPostcode,
  onOpenChecklistOcr,
  onOpenFilePreview,
  onOpenPdfAutoFill
}: ForeignJobSeekerFormFieldsProps) {
  const { nationalities = [], visaTypes = [], tasks = [], users = [] } = useData();
  const driveSyncState = useDriveSyncState();
  const [driveCheckConnected, setDriveCheckConnected] = React.useState<boolean | null>(null);

  const effectiveProfile = React.useMemo(() => {
    if (profileProp) return profileProp;
    const uid = auth.currentUser?.uid;
    if (!uid) return undefined;
    return (users || []).find((u: any) => u.uid === uid) as UserProfile | undefined;
  }, [profileProp, users]);

  const { calculators: pointsCalculators } = usePointsCalculators();
  const canUsePointsCalc = React.useMemo(
    () =>
      !isEmbedded &&
      canAccessNavItem(
        effectiveProfile,
        'immigration-tasks-points-calculator',
        rolePermissionsMap
      ),
    [isEmbedded, effectiveProfile, rolePermissionsMap]
  );

  const standaloneTargetVisa = React.useMemo(
    () =>
      resolveChecklistVisaCode(
        '체류자격 변경',
        formData.visaType || '',
        formData.desiredVisaType || ''
      ),
    [formData.visaType, formData.desiredVisaType]
  );

  const standaloneCalcMatches = React.useMemo(() => {
    if (!canUsePointsCalc || !standaloneTargetVisa) return [];
    return findPointsCalculatorsForTask(
      pointsCalculators,
      '체류자격 변경',
      standaloneTargetVisa
    );
  }, [canUsePointsCalc, pointsCalculators, standaloneTargetVisa]);

  const standaloneAutoSummary = React.useMemo(() => {
    if (!canUsePointsCalc || standaloneCalcMatches.length === 0) return null;
    const primary = standaloneCalcMatches[0];
    const collected = collectPointsAutoInputs(null, formData);
    const autoRes = buildAutoSelections(primary.calculator, collected);
    return buildPointsAutoSummary(primary.calculator, autoRes, primary.switchOn);
  }, [
    canUsePointsCalc,
    standaloneCalcMatches,
    formData.birthDate,
    formData.annualIncome,
    formData.educationLevel,
    formData.topikLevel,
    formData.kiipLevel,
    formData.workPeriod,
    formData.residencePeriod,
    formData.hasDriverLicense,
  ]);

  const matchedLinkedTaskForIncome = React.useMemo(() => {
    if (linkedTaskContent !== undefined) return null;
    const list = tasks || [];
    return list.find((t: any) => isDirectSeekerTaskLink(formData, t)) || null;
  }, [
    linkedTaskContent,
    tasks,
    formData.id,
    formData.taskId,
    formData.taskSerialNumber,
    formData.managementNo,
  ]);

  const effectiveTaskContentForIncome = (
    linkedTaskContent !== undefined
      ? linkedTaskContent
      : (matchedLinkedTaskForIncome?.taskContent || formData.taskContent || '')
  ).trim();
  const normalizedCurrentVisaForIncome = normalizeVisaType((formData.visaType || '').trim());
  const normalizedLinkedTargetVisa = normalizeVisaType((linkedTargetVisaType || '').trim());
  const normalizedDesiredVisaForIncome = normalizeVisaType((formData.desiredVisaType || '').trim());
  const normalizedMatchedTaskTargetVisa = normalizeVisaType((matchedLinkedTaskForIncome?.targetVisaType || '').trim());
  const effectiveTargetVisaForIncome =
    linkedTaskContent !== undefined
      ? (normalizedLinkedTargetVisa || normalizedDesiredVisaForIncome)
      : (normalizedDesiredVisaForIncome || normalizedMatchedTaskTargetVisa);
  const isTargetE74 =
    effectiveTargetVisaForIncome === 'E-7-4' || effectiveTargetVisaForIncome === 'E-7-4R';
  const showTwoYearIncomeFields =
    isTargetE74 &&
    (effectiveTaskContentForIncome
      ? effectiveTaskContentForIncome.includes('체류자격 변경')
      : !normalizedCurrentVisaForIncome ||
        normalizedCurrentVisaForIncome !== effectiveTargetVisaForIncome);

  const formatIncomeDisplay = (val?: string | number) => {
    const digits = String(val ?? '').replace(/[^\d]/g, '');
    if (!digits) return '';
    return Number(digits).toLocaleString();
  };

  const [standalonePointsModal, setStandalonePointsModal] = useState<{
    match: PointsCalculatorMatch;
    autoResult: PointsAutoBuildResult;
  } | null>(null);

  const handleOpenStandalonePointsCalc = (match: PointsCalculatorMatch) => {
    const collected = collectPointsAutoInputs(null, formData);
    const autoResult = buildAutoSelections(match.calculator, collected);
    setStandalonePointsModal({ match, autoResult });
  };

  const [customerCandidates, setCustomerCandidates] = useState<Customer[]>([]);
  const [feeWarningMessage, setFeeWarningMessage] = useState<string>('');
  const [matchedCustomerInfo, setMatchedCustomerInfo] = useState<Customer | null>(null);
  const [isNewCustomerSelected, setIsNewCustomerSelected] = useState<boolean>(false);
  const [isCustomerSignatureModalOpen, setIsCustomerSignatureModalOpen] = useState<boolean>(false);
  const prevInputRef = React.useRef({ name: formData.name, nameKor: formData.nameKor, contact: formData.contact });

  // Task linking modal state
  const [isTaskLinkModalOpen, setIsTaskLinkModalOpen] = useState(false);
  const [taskLinkSearch, setTaskLinkSearch] = useState('');
  const [syncFeeWithSelectedTask, setSyncFeeWithSelectedTask] = useState(true);
  const [isRelinkingTask, setIsRelinkingTask] = useState(false);
  const [relinkSuccessMsg, setRelinkSuccessMsg] = useState<string | null>(null);

  const handleSelectTaskToLink = async (targetTask: any) => {
    setIsRelinkingTask(true);
    try {
      const updates: any = {
        taskId: targetTask.id,
        taskSerialNumber: targetTask.serialNumber || '',
        taskContent: getTaskContentLabel(targetTask.taskContent, targetTask.customTaskContent),
      };

      if (syncFeeWithSelectedTask) {
        updates.totalFee = targetTask.totalFee !== undefined ? targetTask.totalFee : 0;
        updates.downPayment = targetTask.downPayment !== undefined ? targetTask.downPayment : 0;
        updates.downPaymentDate = targetTask.downPaymentDate || '';
        updates.isDownPaymentPaid = !!targetTask.downPaymentDate;
        updates.balance = targetTask.balance !== undefined ? targetTask.balance : 0;
        updates.balanceDate = targetTask.balanceDate || '';
        updates.isBalancePaid = !!targetTask.balanceDate;
        updates.itemizedFees = targetTask.itemizedFees || [];
      }

      setFormData(prev => ({
        ...prev,
        ...updates,
      }));

      // If this seeker is an existing document in Firestore, persist immediately
      const seekerDocId = (formData as any).id;
      if (seekerDocId) {
        await updateDoc(doc(db, 'foreign_job_seekers', seekerDocId), updates);
        try {
          if (isOwnTaskScope() && (targetTask as any).assignedStaffId !== getCurrentStaffUid()) {
            await callEntitySyncApi('SYNC_JOB_SEEKER_TO_TASKS', {
              mode: 'linkedActiveOnly',
              seekerId: seekerDocId,
              seekerData: {
                id: seekerDocId,
                taskId: targetTask.id,
                managementNo: formData.managementNo,
              },
              updates: {
                foreignJobSeekerId: seekerDocId,
                jobSeekerId: seekerDocId,
                ...(formData.managementNo ? { managementNo: formData.managementNo } : {}),
              },
            });
          } else {
            await updateDoc(doc(db, 'tasks', targetTask.id), {
              foreignJobSeekerId: seekerDocId,
              jobSeekerId: seekerDocId,
              ...(formData.managementNo ? { managementNo: formData.managementNo } : {}),
            });
          }
        } catch (tErr) {
          console.warn('Failed to update task backlink:', tErr);
        }
      }

      setRelinkSuccessMsg(`연동 업무가 [${targetTask.serialNumber}] (${getTaskContentLabel(targetTask.taskContent, targetTask.customTaskContent)})로 변경되었습니다.`);
      setTimeout(() => {
        setRelinkSuccessMsg(null);
        setIsTaskLinkModalOpen(false);
      }, 1000);
    } catch (err) {
      console.error('Failed to relink task:', err);
      alert('업무 연동 변경 중 오류가 발생했습니다.');
    } finally {
      setIsRelinkingTask(false);
    }
  };

  const candidateTasks = React.useMemo(() => {
    const all = (tasks || []).filter((t: any) => !t.isDeleted);
    const search = taskLinkSearch.trim().toLowerCase();

    if (search) {
      return all.filter((t: any) => 
        (t.serialNumber && t.serialNumber.toLowerCase().includes(search)) ||
        (t.taskContent && t.taskContent.toLowerCase().includes(search)) ||
        (t.customTaskContent && t.customTaskContent.toLowerCase().includes(search)) ||
        (t.customerName && t.customerName.toLowerCase().includes(search)) ||
        (t.managementNo && t.managementNo.toLowerCase().includes(search))
      );
    }

    // Default: Tasks belonging to this customer, or with matching name/registrationNumber
    const customerId = formData.customerId;
    const name = formData.name?.trim().toLowerCase();
    const regNo = formData.registrationNumber?.replace(/-/g, '');

    const customerTasks = all.filter((t: any) => {
      if (customerId && t.customerId === customerId) return true;
      if (name && t.customerName && t.customerName.trim().toLowerCase() === name) return true;
      if (regNo && t.registrationNumber && t.registrationNumber.replace(/-/g, '') === regNo) return true;
      if (formData.managementNo && t.managementNo === formData.managementNo) return true;
      if ((formData as any).id && (t.foreignJobSeekerId === (formData as any).id || t.jobSeekerId === (formData as any).id)) return true;
      return false;
    });

    // Sort: most recent serial first
    return customerTasks.sort((a: any, b: any) => {
      const aSerial = a.serialNumber || '';
      const bSerial = b.serialNumber || '';
      return bSerial.localeCompare(aSerial);
    });
  }, [tasks, taskLinkSearch, formData.customerId, formData.name, formData.registrationNumber, formData.managementNo, (formData as any).id]);

  // Initial sync with existing customer if formData.customerId is already set
  useEffect(() => {
    if (!formData.customerId) {
      setMatchedCustomerInfo(null);
      return;
    }

    const existing = (customers || []).find(c => c.id === formData.customerId);
    if (existing) {
      setMatchedCustomerInfo(existing);
      return;
    }

    // Direct fallback fetch from firestore if customers list is still loading or missing
    let isSubscribed = true;
    getDoc(doc(db, 'customers', formData.customerId))
      .then(snap => {
        if (isSubscribed && snap.exists()) {
          setMatchedCustomerInfo({ id: snap.id, ...snap.data() } as Customer);
        }
      })
      .catch(err => {
        console.warn('[ForeignJobSeeker] Failed to fetch customer for ID:', formData.customerId, err);
      });

    return () => {
      isSubscribed = false;
    };
  }, [formData.customerId, customers]);

  // Reset isNewCustomerSelected when user changes name or contact
  useEffect(() => {
    if (
      prevInputRef.current.name !== formData.name ||
      prevInputRef.current.nameKor !== formData.nameKor ||
      prevInputRef.current.contact !== formData.contact
    ) {
      setIsNewCustomerSelected(false);
      prevInputRef.current = { name: formData.name, nameKor: formData.nameKor, contact: formData.contact };
    }
  }, [formData.name, formData.nameKor, formData.contact]);

  const applyMatchedCustomer = (cust: Customer) => {
    setFormData((prev: any) => ({
      ...prev,
      customerId: cust.id,
      name: cust.name || prev.name,
      nameKor: cust.nameKor || prev.nameKor,
      nationality: cust.nationality || prev.nationality,
      visaType: cust.visaType || prev.visaType,
      registrationNumber: cust.registrationNumber ? formatRegistrationNumber(cust.registrationNumber) : prev.registrationNumber,
      contact: cust.contact ? formatPhoneNumber(cust.contact) : prev.contact,
      birthDate: cust.birthDate || prev.birthDate,
      gender: cust.gender === 'female' ? 'female' : (cust.gender === 'male' ? 'male' : prev.gender),
      residence: cust.address || prev.residence,
      detailedResidence: cust.detailedAddress || prev.detailedResidence,
      postalCode: cust.zipCode || prev.postalCode,
      passportNumber: cust.passportNumber || prev.passportNumber,
      passportIssueDate: cust.passportIssueDate || prev.passportIssueDate,
      passportExpiryDate: cust.passportExpiryDate || prev.passportExpiryDate,
      visaExpiryDate: cust.visaExpiryDate || prev.visaExpiryDate,
      stayStartDate: cust.stayStartDate || prev.stayStartDate,
      currentWorkplace: cust.workplace || prev.currentWorkplace,
      bankName: cust.bankName || prev.bankName,
      accountNumber: cust.accountNumber || prev.accountNumber,
      email: cust.email || prev.email,
      schoolName: cust.schoolName || prev.schoolName,
      photoUrl: prev.photoUrl || cust.photoUrl || '',
    }));
    setMatchedCustomerInfo(cust);
    setCustomerCandidates([]);
    setIsNewCustomerSelected(false);
    if (onCustomerSelect) {
      onCustomerSelect(cust.id);
    }
  };

  const handleUnlinkCustomer = () => {
    if (onExternalCustomerSelect) {
      onExternalCustomerSelect('');
      setMatchedCustomerInfo(null);
      setCustomerCandidates([]);
      return;
    }
    setFormData((prev: any) => ({
      ...prev,
      customerId: '',
    }));
    setMatchedCustomerInfo(null);
    setCustomerCandidates([]);
    setIsNewCustomerSelected(true);
    if (onCustomerSelect) {
      onCustomerSelect('');
    }
  };

  // Auto-fill customer info when Name (English or Korean) + Contact match
  useEffect(() => {
    if (onExternalCustomerSelect) return;
    if (isViewMode || isReadOnly) return;
    if (isNewCustomerSelected) return;

    // If already confirmed with this customer
    if (formData.customerId && matchedCustomerInfo?.id === formData.customerId) {
      return;
    }

    const candName = formData.name?.trim();
    const candNameKor = formData.nameKor?.trim();
    const candContact = formData.contact?.trim();
    const cleanCandContactDigits = cleanDigits(candContact);

    const hasName = !!(candName && candName.length >= 2) || !!(candNameKor && candNameKor.length >= 1) || !!(candName && /[가-힣]/.test(candName) && candName.length >= 1);
    const hasContact = cleanCandContactDigits.length >= 8;
    const hasBirthDate = !!formData.birthDate && !!normalizeBirthDate(formData.birthDate);
    const hasRegNo = cleanAlphaNum(formData.registrationNumber).length >= 7;
    const hasPassport = cleanAlphaNum(formData.passportNumber).length >= 6;

    const canMatch = (hasName && hasContact) || (hasName && hasBirthDate) || hasRegNo || hasPassport;

    if (!canMatch) {
      setCustomerCandidates([]);
      return;
    }

    const timer = setTimeout(() => {
      const candidate: CustomerMatchCandidate = {
        name: candName,
        nameKor: candNameKor,
        contact: candContact,
        birthDate: formData.birthDate,
        registrationNumber: formData.registrationNumber,
        passportNumber: formData.passportNumber,
      };

      const matches = findAllMatchingCustomers(candidate, customers || []);

      if (matches.length === 0) {
        setCustomerCandidates([]);
      } else if (matches.length === 1) {
        const matched = matches[0];
        if (formData.customerId !== matched.id) {
          applyMatchedCustomer(matched);
        } else {
          setMatchedCustomerInfo(matched);
          setCustomerCandidates([]);
        }
      } else {
        setCustomerCandidates(matches);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [
    formData.name,
    formData.nameKor,
    formData.contact,
    formData.birthDate,
    formData.registrationNumber,
    formData.passportNumber,
    customers,
    isViewMode,
    isReadOnly,
    formData.customerId,
    matchedCustomerInfo,
    isNewCustomerSelected
  ]);

  const buildJobSeekerPreviewItems = (): SortablePreviewItem[] => {
    const items: SortablePreviewItem[] = [];

    const personName = (() => {
      const eng = (formData.name || '').trim();
      const kor = (formData.nameKor || '').trim();
      if (eng && kor) return `${eng}(${kor})`;
      if (eng) return eng;
      if (kor) return kor;
      return '외국인';
    })();

    const withExt = (base: string, file: File) => {
      const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
      return `${personName}_${base}${ext ? '.' + ext : ''}`;
    };

    // Unsaved local slot files take precedence over replaced existing files of the same category
    if (profilePhotoFile) {
      items.push(
        toPreviewItemFromFile(profilePhotoFile, {
          key: 'local:profilePhoto',
          name: withExt('프로필 사진', profilePhotoFile),
          category: '프로필사진',
        })
      );
    }
    if (checklistFile) {
      items.push(
        toPreviewItemFromFile(checklistFile, {
          key: 'local:checklist',
          name: withExt('체크리스트', checklistFile),
          category: '체크리스트',
        })
      );
    }
    if (arcFile) {
      items.push(
        toPreviewItemFromFile(arcFile, {
          key: 'local:arc',
          name: withExt('외국인등록증', arcFile),
          category: '외국인등록증',
        })
      );
    }
    if (passportFile) {
      items.push(
        toPreviewItemFromFile(passportFile, {
          key: 'local:passport',
          name: withExt('여권', passportFile),
          category: '여권',
        })
      );
    }

    // Existing saved files (skip any single-slot file replaced by a newly selected local File)
    existingFiles.forEach((f) => {
      if (!f) return;
      if (profilePhotoFile && f.category === '프로필사진') return;
      if (checklistFile && f.category === '체크리스트') return;
      if (
        arcFile &&
        ['외국인등록증', '외국인등록증_앞면', '외국인등록증_뒷면'].includes(f.category)
      ) {
        return;
      }
      if (
        passportFile &&
        (f.category === '여권' ||
          f.name?.includes('여권') ||
          f.name?.toLowerCase().includes('passport'))
      ) {
        return;
      }
      items.push(toPreviewItemFromFile(f));
    });

    // Newly selected additional attachments (unsaved)
    additionalFiles.forEach((af, idx) => {
      if (!af?.file) return;
      items.push(
        toPreviewItemFromFile(af.file, {
          key: af.id || `local:additional:${idx}`,
          name: af.name || af.file.name,
          category: '추가첨부',
        })
      );
    });

    // Fallback profile photo URL if not already present
    const fallbackPhotoUrl = (formData as any).photoUrl || (formData as any).profilePhotoUrl || '';
    if (fallbackPhotoUrl && !profilePhotoFile) {
      const hasPhotoItem = items.some((it) => {
        const label = `${it.category || ''} ${it.name || ''}`.toLowerCase();
        return label.includes('프로필') || label.includes('증명사진') || (it.url && it.url === fallbackPhotoUrl);
      });
      if (!hasPhotoItem) {
        items.push(
          toPreviewItemFromFile({
            key: 'fallback:profilePhoto',
            name: `${personName}_프로필 사진`,
            url: fallbackPhotoUrl,
            category: '프로필사진',
            mimeType: 'image/jpeg',
          })
        );
      }
    }

    return items;
  };

  const handlePreviewFileItem = (fileItem: any) => {
    if (!fileItem) return;
    const items = buildJobSeekerPreviewItems();
    const target = toPreviewItemFromFile(fileItem);
    if (items.length > 0) {
      const exists = items.some(
        (it) =>
          (target.key && it.key === target.key) ||
          (target.driveFileId && it.driveFileId === target.driveFileId) ||
          (target.url && it.url === target.url)
      );
      openCustomerDocumentPreview(exists ? items : [target, ...items], target);
      return;
    }
    if (onOpenFilePreview) {
      onOpenFilePreview(fileItem);
    }
  };

  const handlePreviewLocalFile = (file: File, targetKey?: string) => {
    if (!file) return;
    const items = buildJobSeekerPreviewItems();
    if (items.length > 0) {
      const target = targetKey
        ? items.find((it) => it.key === targetKey) || toPreviewItemFromFile(file)
        : items.find((it) => it.blob === file) || toPreviewItemFromFile(file);
      openCustomerDocumentPreview(items, target);
      return;
    }
    openDocumentPreview({
      blob: file,
      name: file.name,
      mimeType: file.type,
    });
  };

  React.useEffect(() => {
    let isMounted = true;
    checkDriveStatus()
      .then((connected) => {
        if (isMounted) setDriveCheckConnected(connected);
      })
      .catch(() => {
        if (isMounted) setDriveCheckConnected(false);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Drive 연결 상태 판정 (props와 실제 API 확인 결과 결합)
  const effectiveDriveConnected =
    typeof isDriveConnected === 'boolean'
      ? (isDriveConnected && driveCheckConnected !== false)
      : (driveCheckConnected === true);

  // 체류자격(현재/희망) 설정값 기준 자동 표준화 (예: E9 -> E-9, E74R -> E-7-4R)
  useEffect(() => {
    if (!visaTypes || visaTypes.length === 0) return;
    const normVisa = normalizeVisaType(formData.visaType, visaTypes);
    const normDesired = normalizeVisaType(formData.desiredVisaType, visaTypes);
    const needsVisaUpdate = !!(formData.visaType && normVisa && normVisa !== formData.visaType);
    const needsDesiredUpdate = !!(formData.desiredVisaType && normDesired && normDesired !== formData.desiredVisaType);

    if (needsVisaUpdate || needsDesiredUpdate) {
      setFormData((prev: any) => ({
        ...prev,
        ...(needsVisaUpdate ? { visaType: normVisa } : {}),
        ...(needsDesiredUpdate ? { desiredVisaType: normDesired } : {}),
      }));
    }
  }, [formData.visaType, formData.desiredVisaType, visaTypes, setFormData]);

  // 1. Drive 연결 실패 여부
  // - Drive 연결이 실패했거나 (props 또는 checkDriveStatus 결과 false)
  // - lastSyncError에 인증/토큰/권한/연결 관련 에러가 있는 경우
  const isConnectionFailed =
    !effectiveDriveConnected ||
    Boolean(
      driveSyncState.lastSyncError &&
      /auth|token|인증|연결|unauthenticated|permission/i.test(driveSyncState.lastSyncError)
    );

  // 2. 폴더 생성/조회 실패 여부
  const hasFolderError = Boolean(
    (formData as any)?.driveFolderError ||
    (formData as any)?.folderError ||
    formData?.driveFolderId === 'ERROR' ||
    (uploadStatusMsg && /폴더.*(실패|오류|error)|folder.*(fail|error)/i.test(uploadStatusMsg))
  );

  // 3. Drive 동기화 실패 여부
  const hasSyncError =
    driveSyncState.lastSyncStatus === 'ERROR' ||
    Boolean(driveSyncState.lastSyncError);

  // 4. syncStatus가 ERROR / MISSING / NEEDS_REVIEW 또는 isDriveMissing === true 여부
  const hasFileStatusError =
    Boolean(
      (existingFiles || []).some((f: any) => {
        const status = f?.syncStatus;
        const isMissing = Boolean(f?.isDriveMissing);
        return status === 'ERROR' || status === 'MISSING' || status === 'NEEDS_REVIEW' || isMissing;
      })
    ) ||
    Boolean(
      Array.isArray(formData?.files) &&
      formData.files.some((f: any) => {
        const status = f?.syncStatus;
        const isMissing = Boolean(f?.isDriveMissing);
        return status === 'ERROR' || status === 'MISSING' || status === 'NEEDS_REVIEW' || isMissing;
      })
    );

  // 5. 최근 Drive 작업에서 오류 발생 여부
  const hasRecentOperationError = Boolean(
    uploadStatusMsg && (/실패|오류|error|failed/i).test(uploadStatusMsg)
  );

  // 종합 hasDriveError (오류 배지 및 폴더 아이콘 색상 공통 기준)
  const hasDriveError = Boolean(
    isConnectionFailed ||
    hasFolderError ||
    hasSyncError ||
    hasFileStatusError ||
    hasRecentOperationError
  );

  const driveErrorMessage =
    (hasFolderError && ((formData as any)?.driveFolderError || (formData as any)?.folderError)) ||
    (hasRecentOperationError && uploadStatusMsg) ||
    driveSyncState.lastSyncError ||
    (hasFileStatusError ? '일부 서류 파일의 Drive 상태(오류/누락/확인필요)가 감지되었습니다.' : undefined) ||
    (isConnectionFailed ? 'Google Drive가 연결되지 않았거나 인증에 실패했습니다.' : undefined) ||
    'Drive 동기화 오류';

  // 파일 확장자별 아이콘 헬퍼
  const getFileIcon = (fileName?: string) => {
    if (!fileName) return <File size={13} className="text-neutral-400 shrink-0" />;
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) {
      return <Image size={13} className="text-emerald-500 shrink-0" />;
    }
    if (['mp4', 'mov', 'avi', 'mkv', 'webm', 'wmv'].includes(ext)) {
      return <Film size={13} className="text-purple-500 shrink-0" />;
    }
    if (['pdf'].includes(ext)) {
      return <FileText size={13} className="text-rose-500 shrink-0" />;
    }
    if (['hwp', 'hwpx', 'doc', 'docx', 'txt', 'rtf'].includes(ext)) {
      return <FileText size={13} className="text-blue-500 shrink-0" />;
    }
    return <File size={13} className="text-neutral-400 shrink-0" />;
  };

  // 추가 첨부파일: 자연스러운 한국어/숫자 이름순(가나다, 숫자 오름차순) 정렬
  const sortedAdditionalExistingFiles = React.useMemo(() => {
    return (existingFiles || [])
      .filter(
        (f) =>
          !['프로필사진', '외국인등록증', '외국인등록증_앞면', '외국인등록증_뒷면', '여권', '체크리스트', '공통서류'].includes(
            f.category
          )
      )
      .slice()
      .sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', 'ko', {
          numeric: true,
          sensitivity: 'base',
        })
      );
  }, [existingFiles]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    let formattedValue = value;
    if (name === 'registrationNumber') {
      formattedValue = formatRegistrationNumber(value);
    } else if (name === 'contact' || name === 'currentWorkplaceContact') {
      formattedValue = formatPhoneNumber(value);
    } else if (name === 'topikLevel' || name === 'kiipLevel' || name === 'desiredWorkDaysPerWeek') {
      formattedValue = value.replace(/[^0-9]/g, '');
    }
    setFormData((prev: any) => ({ ...prev, [name]: formattedValue }));
  };

  const STANDARD_HOLIDAY_OPTIONS = [
    '일요일',
    '매주 토요일',
    '격주 토요일',
    '공휴일(유급)',
    '공휴일(무급)',
  ] as const;

  const isHolidaySelected = (rawHolidays: string | undefined | null, option: string): boolean => {
    if (!rawHolidays) return false;
    const str = String(rawHolidays).trim();
    if (option === '일요일') {
      return str.includes('일요일');
    }
    if (option === '매주 토요일') {
      return str.includes('매주 토요일') || str.includes('매주토요일');
    }
    if (option === '격주 토요일') {
      return str.includes('격주 토요일') || str.includes('격주토요일');
    }
    if (option === '공휴일(유급)') {
      return str.includes('공휴일(유급)') || str.includes('공휴일 유급') || (str.includes('공휴일') && !str.includes('무급'));
    }
    if (option === '공휴일(무급)') {
      return str.includes('공휴일(무급)') || str.includes('공휴일 무급') || (str.includes('공휴일') && str.includes('무급'));
    }
    return false;
  };

  const extractCustomHolidays = (rawHolidays: string | undefined | null): string => {
    if (!rawHolidays) return '';
    const parts = String(rawHolidays)
      .split(/[,/·\n]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    const customParts = parts.filter((p) => {
      if (p === '일요일' || p.includes('일요일')) return false;
      if (p.includes('토요일')) return false;
      if (p.includes('공휴일')) return false;
      return true;
    });
    return customParts.join(', ');
  };

  const handleHolidayOptionToggle = (option: (typeof STANDARD_HOLIDAY_OPTIONS)[number]) => {
    const currentStr = formData.holidays || '';
    const isSelected = isHolidaySelected(currentStr, option);
    let active = STANDARD_HOLIDAY_OPTIONS.filter((opt) => isHolidaySelected(currentStr, opt));
    
    if (isSelected) {
      active = active.filter((opt) => opt !== option);
    } else {
      if (option === '공휴일(유급)') {
        active = active.filter((opt) => opt !== '공휴일(무급)');
      } else if (option === '공휴일(무급)') {
        active = active.filter((opt) => opt !== '공휴일(유급)');
      }
      active.push(option);
    }

    const custom = extractCustomHolidays(currentStr);
    const result: string[] = [...active];
    if (custom) result.push(custom);

    setFormData((prev: any) => ({
      ...prev,
      holidays: result.join(', '),
    }));
  };

  const handleCustomHolidaysChange = (customVal: string) => {
    const currentStr = formData.holidays || '';
    const active = STANDARD_HOLIDAY_OPTIONS.filter((opt) => isHolidaySelected(currentStr, opt));
    const result: string[] = [...active];
    const trimmed = customVal.trim();
    if (trimmed) {
      result.push(trimmed);
    }
    setFormData((prev: any) => ({
      ...prev,
      holidays: result.join(', '),
    }));
  };

  const getDormitorySelectValue = (val: string | undefined | null): string => {
    if (!val) return '';
    const s = String(val).trim();
    if (s === 'O' || s === 'O (희망)' || s === 'yes' || s === '유' || s === '희망' || s === 'Y') return 'O';
    if (s === 'X' || s === 'X (불필요)' || s === 'no' || s === '무' || s === '불필요' || s === 'N') return 'X';
    if (s === '관계없음' || s === '무관' || s === 'none' || s === '상관없음') return '관계없음';
    return s;
  };

  const handleAddPrevWorkplace = () => {
    setFormData((prev: any) => {
      const nextIndex = (prev.prevWorkplaces?.length || 0) + 1;
      const newItem: PrevWorkplaceItem = {
        id: `prev-${Date.now()}-${nextIndex}`,
        companyName: '',
        ceo: '',
        job: '',
        contact: '',
        period: '',
        salary: '',
        address: '',
        detailAddress: '',
        reasonForLeaving: ''
      };
      return {
        ...prev,
        prevWorkplaces: [...(prev.prevWorkplaces || []), newItem]
      };
    });
  };

  const handleRemovePrevWorkplace = (index: number) => {
    setFormData((prev: any) => {
      const updated = (prev.prevWorkplaces || []).filter((_: any, i: number) => i !== index);
      const fallbackList: PrevWorkplaceItem[] = updated.length > 0 ? updated : [{
        id: `prev-1`,
        companyName: '',
        ceo: '',
        job: '',
        contact: '',
        period: '',
        salary: '',
        address: '',
        detailAddress: '',
        reasonForLeaving: ''
      }];
      return {
        ...prev,
        prevWorkplaces: fallbackList,
        ...(index === 0 ? {
          prevWorkplace2Company: fallbackList[0]?.companyName || '',
          prevWorkplace2Ceo: fallbackList[0]?.ceo || '',
          prevWorkplace2Job: fallbackList[0]?.job || '',
          prevWorkplace2Contact: fallbackList[0]?.contact || '',
          prevWorkplace2Period: fallbackList[0]?.period || '',
          prevWorkplace2Salary: fallbackList[0]?.salary || '',
          prevWorkplace2Address: fallbackList[0]?.address || '',
          prevWorkplace2DetailAddress: fallbackList[0]?.detailAddress || '',
          prevWorkplace2ReasonForLeaving: fallbackList[0]?.reasonForLeaving || '',
        } : {})
      };
    });
  };

  const handlePrevWorkplaceChange = (index: number, field: keyof PrevWorkplaceItem, value: string) => {
    const formattedValue = field === 'contact' ? formatPhoneNumber(value) : value;
    setFormData((prev: any) => {
      const updated = [...(prev.prevWorkplaces || [])];
      if (updated[index]) {
        const itemUpdates: any = { [field]: formattedValue };
        if (field === 'ceo') itemUpdates.representative = formattedValue;
        if (field === 'job') itemUpdates.jobRole = formattedValue;
        if (field === 'address') itemUpdates.location = formattedValue;
        if (field === 'detailAddress') itemUpdates.detailedAddress = formattedValue;
        if (field === 'contact') itemUpdates.phone = formattedValue;

        updated[index] = { ...updated[index], ...itemUpdates };
      }
      return {
        ...prev,
        prevWorkplaces: updated,
        ...(index === 0 ? {
          prevWorkplace2Company: field === 'companyName' ? formattedValue : prev.prevWorkplace2Company,
          prevWorkplace2Ceo: field === 'ceo' ? formattedValue : prev.prevWorkplace2Ceo,
          prevWorkplace2Job: field === 'job' ? formattedValue : prev.prevWorkplace2Job,
          prevWorkplace2Contact: field === 'contact' ? formattedValue : prev.prevWorkplace2Contact,
          prevWorkplace2Period: field === 'period' ? formattedValue : prev.prevWorkplace2Period,
          prevWorkplace2Salary: field === 'salary' ? formattedValue : prev.prevWorkplace2Salary,
          prevWorkplace2Address: field === 'address' ? formattedValue : prev.prevWorkplace2Address,
          prevWorkplace2DetailAddress: field === 'detailAddress' ? formattedValue : prev.prevWorkplace2DetailAddress,
          prevWorkplace2ReasonForLeaving: field === 'reasonForLeaving' ? formattedValue : prev.prevWorkplace2ReasonForLeaving,
        } : {})
      };
    });
  };

  const handleAddManualExperience = () => {
    setFormData((prev: any) => ({
      ...prev,
      manualExperience: [
        ...(prev.manualExperience || []),
        { id: `manual-${Date.now()}`, period: '', jobTitle: '', companyName: '', startDate: '', endDate: '' }
      ]
    }));
  };

  const handleRemoveManualExperience = (idx: number) => {
    setFormData((prev: any) => ({
      ...prev,
      manualExperience: (prev.manualExperience || []).filter((_: any, i: number) => i !== idx)
    }));
  };

  const handleManualExperienceChange = (idx: number, field: 'period' | 'companyName' | 'jobTitle', value: string) => {
    setFormData((prev: any) => {
      const updated = [...(prev.manualExperience || [])];
      if (updated[idx]) {
        updated[idx] = { ...updated[idx], [field]: value };
        if (field === 'period') {
          const parsed = parsePeriodString(value);
          updated[idx].startDate = parsed.start ? format(parsed.start, 'yyyy-MM-dd') : '';
          updated[idx].endDate = parsed.end ? format(parsed.end, 'yyyy-MM-dd') : '';
        }
      }
      return { ...prev, manualExperience: updated };
    });
  };

  const handleAddAccount = () => {
    setFormData((prev: any) => {
      const currentAccounts = Array.isArray(prev.accounts)
        ? prev.accounts
        : [{ id: 'acc-1', title: '', username: '', password: '' }];
      const newAccount = {
        id: `acc-${Date.now()}-${currentAccounts.length + 1}`,
        title: '',
        username: '',
        password: ''
      };
      return {
        ...prev,
        accounts: [...currentAccounts, newAccount]
      };
    });
  };

  const handleAccountChange = (id: string, field: 'title' | 'username' | 'password', value: string) => {
    setFormData((prev: any) => {
      const currentAccounts = Array.isArray(prev.accounts)
        ? prev.accounts
        : [{ id: 'acc-1', title: '', username: '', password: '' }];
      const updated = currentAccounts.map((acc: any) => {
        if (acc.id === id) {
          return { ...acc, [field]: value };
        }
        return acc;
      });
      return { ...prev, accounts: updated };
    });
  };

  const handleRemoveAccount = (id: string) => {
    setFormData((prev: any) => {
      const currentAccounts = Array.isArray(prev.accounts)
        ? prev.accounts
        : [{ id: 'acc-1', title: '', username: '', password: '' }];
      return {
        ...prev,
        accounts: currentAccounts.filter((acc: any) => acc.id !== id)
      };
    });
  };

  const formatWithCommas = (num: number | undefined | null) => {
    if (num === undefined || num === null) return "";
    if (Object.is(num, -0) || (typeof num === 'string' && (num as any) === '-')) return "-";
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  };

  const parseCommas = (str: string) => {
    if (!str) return 0;
    const clean = str.replace(/,/g, "").trim();
    if (clean === "-" || clean === "-0") return -0;
    const n = Number(clean);
    return isNaN(n) ? 0 : n;
  };

  const addReceivableFee = () => {
    setFormData((prev: any) => {
      const newItem = {
        id: `fee-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        label: "미수금",
        amount: 0,
        date: "",
        feeType: "RECEIVABLE",
      };
      const currentItemized = [...(prev.itemizedFees || []), newItem];
      const sumItemized = currentItemized.filter((item: any) => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc: number, item: any) => acc + (item.amount || 0), 0);
      return {
        ...prev,
        itemizedFees: currentItemized,
        balance: Math.max(0, (prev.totalFee || 0) - (prev.downPayment || 0) - sumItemized),
      };
    });
  };

  const addExpenseFee = () => {
    setFormData((prev: any) => ({
      ...prev,
      itemizedFees: [
        ...(prev.itemizedFees || []),
        {
          id: `fee-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          label: "지출/정산",
          amount: 0,
          date: "",
          feeType: "EXPENSE",
          bankAccount: "",
          expensePayerType: "",
          expensePayerId: "",
          expensePayerName: "",
          memo: "",
          _isNewExpense: true,
        },
      ],
    }));
  };

  const addRefundFee = () => {
    setFormData((prev: any) => ({
      ...prev,
      itemizedFees: [
        ...(prev.itemizedFees || []),
        {
          id: `fee-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          label: "환불/매출조정",
          amount: 0,
          date: "",
          feeType: "REFUND",
          memo: "",
        },
      ],
    }));
  };

  const addItemizedFee = () => {
    setFormData((prev: any) => {
      const newItem = {
        id: `fee-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        label: "",
        amount: 0,
        date: "",
        feeType: "INCOME",
      };
      const currentItemized = [...(prev.itemizedFees || []), newItem];
      const sumItemized = currentItemized.filter((item: any) => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc: number, item: any) => acc + (item.amount || 0), 0);
      return {
        ...prev,
        itemizedFees: currentItemized,
        balance: Math.max(0, (prev.totalFee || 0) - (prev.downPayment || 0) - sumItemized),
      };
    });
  };

  const updateItemizedFeeItem = (
    id: string,
    updates: Partial<{
      label: string;
      amount: number;
      isPaid?: boolean;
      date?: string;
      feeType?: string;
      bankAccount?: string;
      expensePayerType?: 'COMPANY' | 'EMPLOYEE' | 'EXCLUDED' | '';
      expensePayerId?: string;
      expensePayerName?: string;
      memo?: string;
    }>
  ) => {
    setFormData((prev: any) => {
      let sanitizedUpdates = { ...updates };
      if (updates.amount !== undefined) {
        const targetItem = (prev.itemizedFees || []).find((item: any) => item.id === id);
        const isIncomeOrReceivable = !targetItem || targetItem.feeType === 'INCOME' || targetItem.feeType === 'RECEIVABLE' || !targetItem.feeType;
        if (isIncomeOrReceivable && updates.amount < 0) {
          sanitizedUpdates.amount = Math.abs(updates.amount);
          setFeeWarningMessage("지출 또는 환불 항목은 별도 기능을 이용해주세요.");
          setTimeout(() => setFeeWarningMessage(""), 3500);
        } else if (updates.amount < 0) {
          sanitizedUpdates.amount = Math.abs(updates.amount);
        }
      }

      const updatedList = (prev.itemizedFees || []).map((item: any) => {
        if (item.id === id) {
          const updated = { ...item, ...sanitizedUpdates };
          if (sanitizedUpdates.date !== undefined) {
            updated.isPaid = !!sanitizedUpdates.date;
          }
          return updated;
        }
        return item;
      });
      const sumItemized = updatedList.filter((item: any) => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce(
        (sum: number, item: any) => sum + (item.amount || 0),
        0
      );
      const total = prev.totalFee || 0;
      const down = prev.downPayment || 0;
      return {
        ...prev,
        itemizedFees: updatedList,
        balance: Math.max(0, total - down - sumItemized),
      };
    });
  };

  const removeItemizedFee = (id: string) => {
    setFormData((prev: any) => {
      const updatedList = (prev.itemizedFees || []).filter((item: any) => item.id !== id);
      const sumItemized = updatedList.filter((item: any) => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce(
        (sum: number, item: any) => sum + (item.amount || 0),
        0
      );
      const total = prev.totalFee || 0;
      const down = prev.downPayment || 0;
      return {
        ...prev,
        itemizedFees: updatedList,
        balance: Math.max(0, total - down - sumItemized),
      };
    });
  };

  const addSchedule = () => {
    const newSchedule: TaskSchedule = {
      id: crypto.randomUUID ? crypto.randomUUID() : `sched-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      label: '',
      date: format(new Date(), 'yyyy-MM-dd'),
      isAllDay: true,
      type: 'meeting',
      memo: '',
      createdById: auth.currentUser?.uid || '',
      createdByName: auth.currentUser?.displayName || '담당자',
      completed: false,
    };
    setFormData((prev: any) => ({
      ...prev,
      schedules: [...(prev.schedules || []), newSchedule],
    }));
  };

  const removeSchedule = (id: string) => {
    setFormData((prev: any) => ({
      ...prev,
      schedules: (prev.schedules || []).filter((s: any) => s.id !== id),
    }));
  };

  const updateSchedule = (
    id: string,
    field: keyof TaskSchedule,
    value: any,
  ) => {
    setFormData((prev: any) => ({
      ...prev,
      schedules: (prev.schedules || []).map((s: any) =>
        s.id === id ? { ...s, [field]: value } : s,
      ),
    }));
  };

  const isFormDisabled = isViewMode || isReadOnly;
  // 서류 및 첨부파일 이하(수임료, 일정 등)는 수정하기 버튼을 누르지 않아도 상시 수정 가능
  const canEditFee = true;

  // Memoized options for SearchableSelect to guarantee readable name even when customers list is delayed
  const customerSelectOptions = React.useMemo(() => {
    const list: { value: string; label: string; description?: string }[] = [
      { value: '', label: '직접 입력하기' }
    ];

    let hasMatchedCurrent = false;
    (customers || []).forEach(c => {
      if (c.id === formData.customerId) {
        hasMatchedCurrent = true;
      }
      const labelText = (c.name || '') + (c.nameKor ? ` (${c.nameKor})` : '');
      list.push({
        value: c.id,
        label: labelText.trim() || '이름 없음',
        description: c.contact || c.registrationNumber || ''
      });
    });

    // If formData.customerId exists but is not found in customers list yet,
    // generate a fallback option with seeker/customer name so the raw ID is never displayed
    if (formData.customerId && !hasMatchedCurrent) {
      const fallbackName = matchedCustomerInfo
        ? ((matchedCustomerInfo.name || '') + (matchedCustomerInfo.nameKor ? ` (${matchedCustomerInfo.nameKor})` : ''))
        : ([formData.name, formData.nameKor ? `(${formData.nameKor})` : ''].filter(Boolean).join(' '));

      const labelText = fallbackName.trim() || '연동된 고객 정보';
      list.push({
        value: formData.customerId,
        label: labelText,
        description: matchedCustomerInfo?.contact || formData.contact || ''
      });
    }

    return list;
  }, [customers, formData.customerId, matchedCustomerInfo, formData.name, formData.nameKor, formData.contact]);

  const linkedFieldSet = React.useMemo(
    () => new Set(linkedFieldNames || []),
    [linkedFieldNames]
  );

  const getFieldLabelProps = (fieldName: string, extraClass?: string) => {
    const isLinked = linkedFieldSet.has(fieldName);
    return {
      title: isLinked ? '위 고객 정보와 연결된 칸이에요' : undefined,
      className: cn(
        'block text-[13px] mb-1.5',
        isLinked
          ? 'text-blue-600 dark:text-blue-400 font-bold'
          : 'font-medium text-neutral-700 dark:text-neutral-300',
        extraClass
      ),
    };
  };

  const shouldShowCustomerSelect = (showCustomerSelect ?? !isEmbedded) && Boolean(onExternalCustomerSelect || onCustomerSelect);
  const showSeekerStatusField = hideSharedPersonFields || Boolean(onSeekerStatusChange);

  return (
    <div className="job-seeker-form-theme space-y-8">
      {/* 1~6 상단 섹션 (인적사항 ~ 계정): 수정 모드에서만 수정 가능하도록 fieldset 적용 */}
      <fieldset disabled={isFormDisabled} className={cn("space-y-8", isFormDisabled && "[&_input]:bg-neutral-100 dark:[&_input]:bg-neutral-800/50 [&_select]:bg-neutral-100 dark:[&_select]:bg-neutral-800/50 [&_textarea]:bg-neutral-100 dark:[&_textarea]:bg-neutral-800/50 [&_input]:opacity-70 [&_select]:opacity-70 [&_textarea]:opacity-70 [&_button]:opacity-70 [&_button]:pointer-events-none [&_input]:text-neutral-500 dark:[&_input]:text-neutral-400 [&_select]:text-neutral-500 dark:[&_select]:text-neutral-400 [&_textarea]:text-neutral-500 dark:[&_textarea]:text-neutral-400 [&_*]:cursor-default")}>
      
      {/* 1. 고객 불러오기 */}
      {shouldShowCustomerSelect && (
        <div className="mb-6 bg-blue-50/50 dark:bg-blue-900/10 p-4 rounded-xl border border-blue-100 dark:border-blue-800/30">
          <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">고객 불러오기 (선택)</label>
          <SearchableSelect disabled={isFormDisabled}
            options={customerSelectOptions}
            value={formData.customerId || ''}
            onChange={(val) => {
              if (onExternalCustomerSelect) {
                onExternalCustomerSelect(val || '');
                return;
              }
              if (val) {
                const found = (customers || []).find(c => c.id === val) || (matchedCustomerInfo?.id === val ? matchedCustomerInfo : null);
                if (found) {
                  applyMatchedCustomer(found);
                } else {
                  getDoc(doc(db, 'customers', val)).then(snap => {
                    if (snap.exists()) {
                      applyMatchedCustomer({ id: snap.id, ...snap.data() } as Customer);
                    }
                  }).catch(err => console.warn('[ForeignJobSeeker] getDoc error:', err));
                }
              } else {
                handleUnlinkCustomer();
              }
            }}
            placeholder="고객 검색..."
            inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
          />
        </div>
      )}

      {/* 상단 관리 및 신체조건 */}
      <div className="p-4 bg-purple-50/50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-800/30 rounded-xl space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-purple-900 dark:text-purple-300">구직자 기본 관리 정보</span>
          {onOpenPdfAutoFill && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenPdfAutoFill();
              }}
              className="px-2.5 py-1 text-xs font-semibold text-blue-600 bg-white dark:bg-neutral-800 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer pointer-events-auto select-none"
              title="선택한 서식에 구직자 정보를 자동 입력하여 PDF 미리보기 및 다운로드"
            >
              <FileText size={13} />
              <span>PDF 서식 자동작성</span>
            </button>
          )}
        </div>
        <div className={cn("grid gap-4", showSeekerStatusField ? "grid-cols-1 sm:grid-cols-2 md:grid-cols-5" : "grid-cols-1 sm:grid-cols-2 md:grid-cols-4")}>
          {showSeekerStatusField && (
            <div>
              <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">구직 상태</label>
              <select
                name="status"
                disabled={isFormDisabled}
                value={formData.status || '등록'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (onSeekerStatusChange) {
                    onSeekerStatusChange(val);
                  } else {
                    setFormData((prev: any) => ({ ...prev, status: val }));
                  }
                }}
                className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-purple-200 dark:border-purple-800 rounded-lg text-sm font-semibold text-purple-900 dark:text-purple-200 focus:ring-2 focus:ring-purple-500 outline-none"
              >
                {(seekerTypes && seekerTypes.length > 0 ? seekerTypes : DEFAULT_SEEKER_TYPES).map((st) => (
                  <option key={st.id || st.name} value={st.name}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">작성일자</label>
            <input type="text" name="fillDate" placeholder="2026.09.04" value={formData.fillDate || ''} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">관리번호</label>
            <input
              type="text"
              name="managementNo"
              placeholder="예: 260904-101"
              value={formData.managementNo || ''}
              onChange={handleInputChange}
              readOnly={Boolean((hideSharedPersonFields || isEmbedded) && formData.id)}
              title={(hideSharedPersonFields || isEmbedded) && formData.id ? '기존 구직자 관리번호는 변경되지 않습니다' : undefined}
              className={cn(
                "w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm font-mono font-medium",
                (hideSharedPersonFields || isEmbedded) && formData.id && "bg-neutral-100 dark:bg-neutral-800 text-neutral-500 cursor-not-allowed"
              )}
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">키 (cm)</label>
            <input type="text" name="height" placeholder="예: 165" value={formData.height || ''} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">체중 (kg)</label>
            <input type="text" name="weight" placeholder="예: 55" value={formData.weight || ''} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
          </div>
        </div>
      </div>

      {/* 인적사항 */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-700 pb-2">
          <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2">
            <User className="text-blue-500" size={20} /> {hideSharedPersonFields ? '구직 인적·자격 정보' : '인적사항'}
          </h4>
          {!isViewMode && (
            <button
              type="button"
              id="btn-checklist-ocr-trigger"
              onClick={onOpenChecklistOcr}
              className={cn(
                "flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer",
                checklistFile
                  ? "text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                  : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
              )}
              title={checklistFile ? "체크리스트 연결됨" : "체크리스트 업로드 및 정밀 인식"}
            >
              <Plus size={13} /> {checklistFile ? "체크리스트 연결됨" : "체크리스트"}
            </button>
          )}
        </div>

        {!hideSharedPersonFields && !onExternalCustomerSelect && matchedCustomerInfo && (
          <div className="flex items-center justify-between p-3 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs text-blue-800 dark:text-blue-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={16} className="text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                기존 등록 고객 <strong>{matchedCustomerInfo.name}{matchedCustomerInfo.nameKor ? ` (${matchedCustomerInfo.nameKor})` : ''}</strong>
                {matchedCustomerInfo.contact ? ` [${matchedCustomerInfo.contact}]` : ''} 정보가 자동으로 연결되었습니다.
              </span>
            </div>
            {!isViewMode && !isReadOnly && (
              <button
                type="button"
                onClick={handleUnlinkCustomer}
                className="text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200 text-[11px] underline ml-2 font-medium cursor-pointer"
              >
                고객 연결 해제
              </button>
            )}
          </div>
        )}

        {!hideSharedPersonFields && !onExternalCustomerSelect && customerCandidates.length > 1 && !isNewCustomerSelected && (
          <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl space-y-2.5">
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <AlertCircle size={15} className="shrink-0 text-amber-600" />
              일치하는 기존 고객이 {customerCandidates.length}명 검색되었습니다. 대상을 선택해 주세요:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
              {customerCandidates.map((cand, idx) => (
                <button
                  key={cand.id || idx}
                  type="button"
                  onClick={() => applyMatchedCustomer(cand)}
                  className="flex items-center justify-between p-2.5 text-left rounded-lg bg-white dark:bg-neutral-900 border border-amber-200 dark:border-neutral-800 hover:border-blue-500 dark:hover:border-blue-500 transition-all text-xs group cursor-pointer"
                >
                  <div>
                    <span className="font-bold text-neutral-800 dark:text-neutral-200">
                      {cand.name} {cand.nameKor ? `(${cand.nameKor})` : ''}
                    </span>
                    <div className="text-[11px] text-neutral-500 mt-0.5">
                      {cand.contact || '연락처 없음'} {cand.nationality ? `• ${cand.nationality}` : ''}
                    </div>
                  </div>
                  <span className="text-[11px] text-blue-600 dark:text-blue-400 font-bold group-hover:underline">
                    연결하기 →
                  </span>
                </button>
              ))}
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => {
                  setCustomerCandidates([]);
                  setIsNewCustomerSelected(true);
                }}
                className="px-2.5 py-1 text-xs font-semibold text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200 cursor-pointer"
              >
                신규 고객으로 직접 입력
              </button>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-x-5 gap-y-4">
          {!hideSharedPersonFields && (
          <>
          {/* 1행: 성명(영문), 성명(한글), 성별, 생년월일 */}
          <div className="md:col-span-3">
            <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1 min-h-[22px]">
              <div className="flex items-center gap-1.5 flex-wrap">
                <label {...getFieldLabelProps('name', 'mb-0')}>성명(영문)</label>
                {formData.customerId && (() => {
                  const linkedCust = (customers || []).find((c: Customer) => c.id === formData.customerId) || (matchedCustomerInfo?.id === formData.customerId ? matchedCustomerInfo : null);
                  const hasSignature = !!(linkedCust?.activeSignature?.fileId || (formData as any).activeSignature?.fileId);
                  const sigVersion = linkedCust?.activeSignature?.version || (formData as any).activeSignature?.version;
                  return (
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <span
                        title="기존 고객 연결됨"
                        aria-label="기존 고객 연결됨"
                        className="inline-flex items-center justify-center p-1 rounded-md text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 shrink-0 cursor-default"
                      >
                        <UserCheck size={12} />
                      </span>
                      {!isViewMode && !isReadOnly && (
                        <button
                          type="button"
                          onClick={handleUnlinkCustomer}
                          title="고객 연결 해제"
                          aria-label="고객 연결 해제"
                          className="inline-flex items-center justify-center p-1 rounded-md text-red-600 bg-red-50 dark:text-red-400 dark:bg-red-950/40 border border-red-200 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors shrink-0 cursor-pointer"
                        >
                          <Unlink size={12} />
                        </button>
                      )}
                      {!isViewMode && !isReadOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            handleUnlinkCustomer();
                            setIsNewCustomerSelected(false);
                          }}
                          title="다른 고객 찾기"
                          aria-label="다른 고객 찾기"
                          className="inline-flex items-center justify-center p-1 rounded-md text-blue-600 bg-blue-50 dark:text-blue-400 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors shrink-0 cursor-pointer"
                        >
                          <UserSearch size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomerSignatureModalOpen(true);
                        }}
                        title={
                          hasSignature
                            ? `전자서명 등록됨 (v${sigVersion || 1}) - 클릭하여 QR 서명 새로받기/확인`
                            : "전자서명 없음 - 클릭하여 QR 서명 요청"
                        }
                        aria-label={
                          hasSignature
                            ? `전자서명 등록됨 (v${sigVersion || 1})`
                            : "전자서명 요청"
                        }
                        className={`inline-flex items-center justify-center p-1 rounded-md border transition-colors shrink-0 cursor-pointer ${
                          hasSignature
                            ? "text-purple-600 bg-purple-50 dark:text-purple-400 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800 hover:bg-purple-100 dark:hover:bg-purple-900/50"
                            : "text-neutral-400 bg-neutral-100 dark:text-neutral-500 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 hover:text-neutral-700 dark:hover:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-700/70"
                        }`}
                      >
                        <PenTool size={12} />
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
            <input 
              type="text" 
              name="name" 
              required 
              placeholder="예: KHATRI PREM BAHADUR"
              value={formData.name || ''} 
              onChange={handleInputChange} 
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" 
            />
          </div>

          <div className="md:col-span-3">
            <label {...getFieldLabelProps('nameKor')}>성명(한글)</label>
            <input 
              type="text" 
              name="nameKor" 
              placeholder="예: 프램"
              value={formData.nameKor || ''} 
              onChange={handleInputChange} 
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" 
            />
          </div>
          
          <div className="md:col-span-3">
            <label {...getFieldLabelProps('gender')}>성별</label>
            <div className={cn("flex gap-1 p-1 bg-neutral-100 dark:bg-neutral-800 border rounded-lg h-[42px]", isViewMode ? "border-transparent opacity-70" : "border-neutral-200 dark:border-neutral-700")}>
              <button
                type="button"
                disabled={isViewMode}
                onClick={() => setFormData({ ...formData, gender: 'male' })}
                className={cn(
                  "flex-1 text-[13px] rounded-md transition-all flex items-center justify-center",
                  formData.gender === 'male' 
                    ? "font-bold bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                    : "font-medium text-neutral-500 dark:text-neutral-400" + (!isViewMode ? " hover:text-neutral-700 dark:hover:text-neutral-200" : "")
                )}
              >
                남성
              </button>
              <button
                type="button"
                disabled={isViewMode}
                onClick={() => setFormData({ ...formData, gender: 'female' })}
                className={cn(
                  "flex-1 text-[13px] rounded-md transition-all flex items-center justify-center",
                  formData.gender === 'female' 
                    ? "font-bold bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                    : "font-medium text-neutral-500 dark:text-neutral-400" + (!isViewMode ? " hover:text-neutral-700 dark:hover:text-neutral-200" : "")
                )}
              >
                여성
              </button>
            </div>
          </div>

          <div className="md:col-span-3">
            <label {...getFieldLabelProps('birthDate')}>생년월일</label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
              <DatePicker disabled={isViewMode}
                selected={parseDate(formData.birthDate)}
                onChange={(date: Date | null) => setFormData({ ...formData, birthDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                dateFormat="yyyy-MM-dd"
                locale="ko"
                placeholderText="YYYY-MM-DD"
                showYearDropdown
                showMonthDropdown
                dropdownMode="select"
                yearDropdownItemNumber={100}
                scrollableYearDropdown
                className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none text-sm"
              />
            </div>
          </div>

          {/* 2행: 외국인등록번호, 연락처, 국적 */}
          <div className="md:col-span-4">
            <label {...getFieldLabelProps('registrationNumber')}>외국인등록번호</label>
            <input
              type="text"
              name="registrationNumber"
              placeholder="000000-0000000"
              maxLength={14}
              disabled={isViewMode}
              value={formData.registrationNumber || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm"
            />
          </div>

          <div className="md:col-span-4">
            <label {...getFieldLabelProps('contact')}>연락처(휴대폰)</label>
            <input
              type="text"
              name="contact"
              placeholder="010-0000-0000"
              maxLength={13}
              disabled={isViewMode}
              value={formData.contact || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm"
            />
          </div>

          <div className="md:col-span-4">
            <label {...getFieldLabelProps('nationality')}>국적</label>
            <div className={cn("grid gap-2", (!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') ? "grid-cols-2" : "grid-cols-1")}>
              <SearchableSelect disabled={isFormDisabled}
                options={[
                  ...nationalities.map(n => ({ value: n.name, label: n.englishName ? `${n.name}(${n.englishName})` : n.name })),
                  { value: '기타', label: '기타' }
                ]}
                value={(nationalities.some(n => n.name === (formData.nationality || ''))) ? (formData.nationality || '') : (formData.nationality ? '기타' : '')}
                onChange={(val) => {
                  setFormData({ ...formData, nationality: val === '기타' ? '기타' : val });
                }}
                placeholder="국적 검색 또는 선택"
                inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
              />
              {(!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') && (
                <input 
                  type="text"
                  name="nationality"
                  value={formData.nationality === '기타' ? '' : formData.nationality}
                  onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                  placeholder="국적 직접 입력"
                  className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm"
                />
              )}
            </div>
          </div>
          </>
          )}

          {checklistFile && (
            <div className="md:col-span-12 flex items-center justify-between p-2.5 bg-white dark:bg-neutral-800 border border-emerald-200 dark:border-emerald-800/60 rounded-xl shadow-sm">
              <div className="flex items-center gap-2 overflow-hidden">
                <FileText size={14} className="text-emerald-500 shrink-0" />
                <span className="text-xs text-neutral-700 dark:text-neutral-200 truncate font-medium">
                  선택된 체크리스트: <strong>{checklistFile.name}</strong>
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onOpenChecklistOcr}
                  className="px-2 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200 dark:border-amber-800/40 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Sparkles size={11} /> 체크리스트 인식창 열기
                </button>
                {!isViewMode && (
                  <button
                    type="button"
                    onClick={() => setChecklistFile(null)}
                    className="p-1 text-neutral-400 hover:text-red-500 rounded transition-colors"
                    title="선택 해제"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 3행: 결혼여부, 현재 체류자격, 희망 체류자격 */}
          <div className={hideSharedPersonFields ? "md:col-span-6" : "md:col-span-4"}>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">결혼여부</label>
            <select name="maritalStatus" value={formData.maritalStatus || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
              <option value="">선택</option>
              <option value="single">미혼</option>
              <option value="married">결혼 (부인/자녀 등)</option>
            </select>
          </div>

          {!hideSharedPersonFields && (
          <div className="md:col-span-4">
            <label {...getFieldLabelProps('visaType')}>현재 체류자격</label>
            <SearchableSelect
              disabled={isFormDisabled}
              options={[
                ...visaTypes.map(v => ({
                  value: v.code,
                  label: v.name.includes(v.code) ? v.name : `${v.code} (${v.name})`,
                  description: v.description
                }))
              ]}
              value={normalizeVisaType(formData.visaType || '', visaTypes)}
              onChange={(val) => setFormData((prev: any) => ({ ...prev, visaType: normalizeVisaType(val, visaTypes) }))}
              placeholder="체류자격 검색 또는 선택"
              inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
            />
          </div>
          )}

          <div className={hideSharedPersonFields ? "md:col-span-6" : "md:col-span-4"}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300">희망 체류자격</label>
              {canUsePointsCalc && standaloneCalcMatches.length > 0 && (
                <PointsCalculatorTrigger
                  matches={standaloneCalcMatches}
                  variant="button"
                  onSelect={handleOpenStandalonePointsCalc}
                />
              )}
            </div>
            <SearchableSelect
              disabled={isFormDisabled}
              options={[
                ...visaTypes.map(v => ({
                  value: v.code,
                  label: v.name.includes(v.code) ? v.name : `${v.code} (${v.name})`,
                  description: v.description
                }))
              ]}
              value={normalizeVisaType(formData.desiredVisaType || '', visaTypes)}
              onChange={(val) => setFormData((prev: any) => ({ ...prev, desiredVisaType: normalizeVisaType(val, visaTypes) }))}
              placeholder="체류자격 검색 또는 선택"
              inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
            />
            {canUsePointsCalc && standaloneAutoSummary && (
              <p className="mt-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                {standaloneAutoSummary.summaryText}
              </p>
            )}
          </div>

          {/* 4행: 최종학력, 최종학교명 */}
          <div className="md:col-span-6">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">최종학력</label>
            <select
              name="educationLevel"
              value={
                formData.educationLevel === '고졸' ? 'high' :
                formData.educationLevel === '전문학사' ? 'associate' :
                formData.educationLevel === '학사' ? 'bachelor' :
                formData.educationLevel === '석사' ? 'master' :
                formData.educationLevel === '박사' ? 'doctor' :
                (formData.educationLevel || '')
              }
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm"
            >
              <option value="">선택</option>
              <option value="high">고졸</option>
              <option value="associate">전문학사</option>
              <option value="bachelor">학사</option>
              <option value="master">석사</option>
              <option value="doctor">박사</option>
            </select>
          </div>

          <div className="md:col-span-6">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">최종학교명</label>
            <input type="text" name="schoolName" placeholder="예: ISLAMIA GOVERNMENT COLLEGE" value={formData.schoolName || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
          </div>

          {/* 5행: 국내 체류기간, 체류기간 만료일, 구직기간 만료일 */}
          <div className={hideSharedPersonFields ? "md:col-span-6" : "md:col-span-4"}>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">국내 체류기간</label>
            <PeriodPickerField
              id="field-residence-period"
              value={formData.residencePeriod || ''}
              onChange={(val) => setFormData((prev: any) => ({ ...prev, residencePeriod: val }))}
              disabled={isViewMode}
              startPlaceholder="시작일자"
              endPlaceholder="종료일자"
            />
          </div>

          {!hideSharedPersonFields && (
          <div className="md:col-span-4">
            <label {...getFieldLabelProps('visaExpiryDate')}>체류기간 만료일</label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
              <DatePicker disabled={isViewMode}
                selected={parseDate(formData.visaExpiryDate)}
                onChange={(date: Date | null) => setFormData({ ...formData, visaExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                dateFormat="yyyy-MM-dd"
                locale="ko"
                placeholderText="만료일 선택"
                showYearDropdown
                showMonthDropdown
                dropdownMode="select"
                yearDropdownItemNumber={10}
                scrollableYearDropdown
                className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none text-sm"
              />
            </div>
          </div>
          )}

          <div className={hideSharedPersonFields ? "md:col-span-6" : "md:col-span-4"}>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">구직기간 만료일</label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
              <DatePicker disabled={isViewMode}
                selected={parseDate(formData.jobSeekExpiryDate)}
                onChange={(date: Date | null) => setFormData({ ...formData, jobSeekExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                dateFormat="yyyy-MM-dd"
                locale="ko"
                placeholderText="구직 만료일 선택"
                showYearDropdown
                showMonthDropdown
                dropdownMode="select"
                yearDropdownItemNumber={10}
                scrollableYearDropdown
                className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none text-sm"
              />
            </div>
          </div>

          {/* 6행: 국내 운전면허, 자격증 */}
          <div className="md:col-span-4">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">국내 운전면허</label>
            <select name="hasDriverLicense" value={formData.hasDriverLicense || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
              <option value="">선택</option>
              <option value="yes">유 (있음)</option>
              <option value="no">무 (없음)</option>
            </select>
          </div>

          <div className="md:col-span-8">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">자격증</label>
            <input type="text" name="certifications" placeholder="예: 지게차, 호이스트 등" value={formData.certifications || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
          </div>

          {/* 7행: 한국어능력 (TOPIK, KIIP, 종합평가) */}
          <div className="md:col-span-4">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">TOPIK</label>
            <div className="relative">
              <select 
                name="topikLevel" 
                value={formData.topikLevel || ''} 
                onChange={handleInputChange} 
                className="w-full pl-3 pr-8 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm appearance-none"
              >
                <option value="">선택</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
                <option value="5">5</option>
                <option value="6">6</option>
              </select>
              <span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">급</span>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />
            </div>
          </div>
          
          <div className="md:col-span-4">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">사회통합프로그램(KIIP)</label>
            <div className="relative">
              <select 
                name="kiipLevel" 
                value={formData.kiipLevel || ''} 
                onChange={handleInputChange} 
                className="w-full pl-3 pr-10 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm appearance-none"
              >
                <option value="">선택</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
                <option value="5">5</option>
              </select>
              <span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">단계</span>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />
            </div>
          </div>

          <div className="md:col-span-4">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">한국어 종합평가</label>
            <select name="koreanEvaluation" value={formData.koreanEvaluation || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
              <option value="">선택</option>
              <option value="high">상 (능숙)</option>
              <option value="mid">중 (보통)</option>
              <option value="low">하 (기초)</option>
            </select>
          </div>

          {showTwoYearIncomeFields && (
            <div className="md:col-span-12 grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
              <div className="min-w-0">
                <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                  전년도 소득
                </label>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="flex-1 min-w-0">
                    <input
                      type="text"
                      inputMode="numeric"
                      name="annualIncome"
                      placeholder="금액 입력"
                      value={formatIncomeDisplay(formData.annualIncome)}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^\d]/g, '');
                        setFormData((prev: any) => ({ ...prev, annualIncome: digits }));
                      }}
                      disabled={isFormDisabled}
                      className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 dark:text-white text-sm text-right focus:ring-2 focus:ring-blue-500 outline-none disabled:opacity-60"
                    />
                  </div>
                  <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
                    만원
                  </span>
                </div>
              </div>

              <div className="min-w-0">
                <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                  전전년도 소득
                </label>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="flex-1 min-w-0">
                    <input
                      type="text"
                      inputMode="numeric"
                      name="annualIncomePrevYear2"
                      placeholder="금액 입력"
                      value={formatIncomeDisplay(formData.annualIncomePrevYear2)}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^\d]/g, '');
                        setFormData((prev: any) => ({ ...prev, annualIncomePrevYear2: digits }));
                      }}
                      disabled={isFormDisabled}
                      className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 dark:text-white text-sm text-right focus:ring-2 focus:ring-blue-500 outline-none disabled:opacity-60"
                    />
                  </div>
                  <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
                    만원
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 8행: 거주지 주소 */}
          {!hideSharedPersonFields && (
          <div className="md:col-span-12 min-w-0 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-4 bg-neutral-50/50 dark:bg-neutral-800/30">
            <div>
              <label {...getFieldLabelProps('residence')}>거주지 주소</label>
              <div className="flex items-center gap-2 min-w-0">
                {linkedPostalCode !== undefined && (
                  <div className="w-24 shrink-0">
                    <input
                      type="text"
                      name="postalCode"
                      placeholder="우편번호"
                      value={formData.postalCode ?? linkedPostalCode ?? ''}
                      onChange={handleInputChange}
                      disabled={isFormDisabled}
                      title={linkedFieldNames?.includes('postalCode') ? "위 고객 정보와 연결된 칸이에요" : undefined}
                      className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                )}
                <div className="relative flex-1 min-w-0">
                  {linkedPostalCode !== undefined && (
                    <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600 pointer-events-none" size={16} />
                  )}
                  <input
                    type="text"
                    name="residence"
                    placeholder={linkedPostalCode !== undefined ? "도로명 주소 또는 지번 주소" : undefined}
                    value={formData.residence || ''}
                    onChange={handleInputChange}
                    className={cn(
                      "w-full py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm",
                      linkedPostalCode !== undefined ? "pl-9 pr-3" : "px-3"
                    )}
                  />
                </div>
                <button
                  type="button"
                  disabled={isFormDisabled}
                  onClick={() => onOpenPostcode({ type: 'residence' })}
                  title="주소 검색"
                  aria-label="주소 검색"
                  className="w-[42px] h-[42px] shrink-0 flex items-center justify-center bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Search size={18} />
                </button>
              </div>
            </div>

            <div>
              <label {...getFieldLabelProps('detailedResidence')}>상세주소</label>
              <input
                type="text"
                name="detailedResidence"
                placeholder={linkedPostalCode !== undefined ? "상세 주소 입력" : undefined}
                value={formData.detailedResidence || ''}
                onChange={handleInputChange}
                className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm"
              />
            </div>
          </div>
          )}
        </div>
      </section>

      {/* 직전 근무처 정보 */}
      <section className="space-y-4">
        <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
          <Building2 className="text-emerald-500" size={20} /> 직전 근무처 정보
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-emerald-50/30 dark:bg-emerald-950/10 p-4 border border-emerald-100 dark:border-emerald-800/30 rounded-xl">
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">업체명 (상호)</label>
            <input type="text" disabled={isViewMode} name="currentWorkplace" value={formData.currentWorkplace || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">대표자</label>
            <input type="text" disabled={isViewMode} name="currentManager" value={formData.currentManager || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">직무 (담당업무)</label>
            <input type="text" disabled={isViewMode} name="currentJobDescription" value={formData.currentJobDescription || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">연락처</label>
            <input
              type="text"
              disabled={isViewMode}
              name="currentWorkplaceContact"
              placeholder="010-0000-0000"
              maxLength={13}
              value={formData.currentWorkplaceContact || ''}
              onChange={(e) => setFormData((prev: any) => ({ ...prev, currentWorkplaceContact: formatPhoneNumber(e.target.value) }))}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">재직기간</label>
            <PeriodPickerField
              id="field-work-period"
              value={formData.workPeriod || ''}
              onChange={(val) => setFormData((prev: any) => ({ ...prev, workPeriod: val }))}
              disabled={isViewMode}
              startPlaceholder="시작일자"
              endPlaceholder="종료일자"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">급여 (만원)</label>
            <input type="text" disabled={isViewMode} name="currentSalary" value={formData.currentSalary || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
          </div>
          <div className="md:col-span-2 min-w-0">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">소재지 (주소)</label>
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  disabled={isViewMode}
                  name="currentWorkplaceAddress"
                  value={formData.currentWorkplaceAddress || ''}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                />
              </div>
              {!isViewMode && (
                <button
                  type="button"
                  onClick={() => onOpenPostcode({ type: 'currentWorkplace' })}
                  title="주소 검색"
                  aria-label="주소 검색"
                  className="w-[42px] h-[42px] shrink-0 flex items-center justify-center bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
                >
                  <Search size={18} />
                </button>
              )}
            </div>
          </div>
          <div className="md:col-span-1">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">상세주소</label>
            <input
              type="text"
              disabled={isViewMode}
              name="currentWorkplaceDetailAddress"
              value={formData.currentWorkplaceDetailAddress || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">이직사유</label>
            <input
              type="text"
              disabled={isViewMode}
              name="reasonForLeaving"
              value={formData.reasonForLeaving || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
              placeholder="예: 임금 체불, 계약 만료, 권고사직 등"
            />
          </div>
        </div>
      </section>

      {/* 이전 근무처 정보 */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-700 pb-2">
          <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2">
            <Building2 className="text-teal-500" size={20} /> 이전 근무처 정보
          </h4>
          {!isViewMode && (
            <button
              type="button"
              onClick={handleAddPrevWorkplace}
              title="이전 근무처 추가"
              aria-label="이전 근무처 추가"
              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
            >
              <Plus size={14} />
            </button>
          )}
        </div>

        <div className="space-y-4">
          {(formData.prevWorkplaces || []).map((pw: any, idx: number) => (
            <div key={pw.id ? `${pw.id}-${idx}` : `pw-${idx}`} className="bg-teal-50/30 dark:bg-teal-950/10 p-4 border border-teal-100 dark:border-teal-800/30 rounded-xl space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-teal-100 dark:border-teal-800/40">
                <span className="text-sm font-bold text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
                  <Building2 size={16} className="text-teal-600 dark:text-teal-400" />
                  이전 근무처 {idx + 1}
                </span>
                {(formData.prevWorkplaces || []).length > 1 && !isViewMode && (
                  <button
                    type="button"
                    onClick={() => handleRemovePrevWorkplace(idx)}
                    className="flex items-center gap-1 text-xs text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 px-2 py-1 rounded transition-colors"
                    title="근무처 삭제"
                  >
                    <Trash2 size={14} />
                    <span>삭제</span>
                  </button>
                )}
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">업체명 (상호)</label>
                  <input
                    type="text"
                    disabled={isViewMode}
                    value={pw.companyName || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'companyName', e.target.value)}
                    className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">대표자</label>
                  <input
                    type="text"
                    disabled={isViewMode}
                    value={pw.ceo || pw.representative || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'ceo', e.target.value)}
                    className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">직무 (담당업무)</label>
                  <input
                    type="text"
                    disabled={isViewMode}
                    value={pw.job || pw.jobRole || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'job', e.target.value)}
                    className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">연락처</label>
                  <input
                    type="text"
                    disabled={isViewMode}
                    placeholder="010-0000-0000"
                    maxLength={13}
                    value={pw.contact || pw.phone || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'contact', e.target.value)}
                    className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">재직기간</label>
                  <PeriodPickerField
                    id={`field-prev-period-${idx}`}
                    value={pw.period || (pw.startDate && pw.endDate ? `${pw.startDate} ~ ${pw.endDate}` : '') || ''}
                    onChange={(val) => handlePrevWorkplaceChange(idx, 'period', val)}
                    disabled={isViewMode}
                    startPlaceholder="시작일자"
                    endPlaceholder="종료일자"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">급여 (만원)</label>
                  <input
                    type="text"
                    disabled={isViewMode}
                    value={pw.salary || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'salary', e.target.value)}
                    className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                  />
                </div>
                <div className="md:col-span-2 min-w-0">
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">소재지 (주소)</label>
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        disabled={isViewMode}
                        value={pw.address || pw.location || ''}
                        onChange={(e) => handlePrevWorkplaceChange(idx, 'address', e.target.value)}
                        className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                      />
                    </div>
                    {!isViewMode && (
                      <button
                        type="button"
                        onClick={() => onOpenPostcode({ type: 'prevWorkplace', index: idx })}
                        title="주소 검색"
                        aria-label="주소 검색"
                        className="w-[42px] h-[42px] shrink-0 flex items-center justify-center bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
                      >
                        <Search size={18} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="md:col-span-1">
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">상세주소</label>
                  <input
                    type="text"
                    disabled={isViewMode}
                    value={pw.detailAddress || pw.detailedAddress || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'detailAddress', e.target.value)}
                    className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">이직사유</label>
                  <input
                    type="text"
                    disabled={isViewMode}
                    value={pw.reasonForLeaving || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'reasonForLeaving', e.target.value)}
                    className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                    placeholder="예: 임금 체불, 계약 만료, 권고사직 등"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 근무처 희망조건 */}
      <section className="space-y-4">
        <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
          <Briefcase className="text-amber-500" size={20} /> 근무처 희망조건
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          {/* 희망 근무지역 & 근무시작 가능일 (2 : 1) */}
          <div className="md:col-span-2">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 근무지역</label>
            <input
              type="text"
              name="desiredLocation"
              placeholder="예: 서울 / 경기 / 충남..."
              value={formData.desiredLocation || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">근무시작 가능일</label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
              <DatePicker
                disabled={isViewMode}
                selected={parseDate(formData.availableStartDate)}
                onChange={(date: Date | null) => setFormData({ ...formData, availableStartDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                dateFormat="yyyy-MM-dd"
                locale="ko"
                placeholderText="날짜 선택"
                showYearDropdown
                showMonthDropdown
                dropdownMode="select"
                className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none"
              />
            </div>
          </div>

          {/* 급여, 상여금, 희망 근무일수 (1 : 1 : 1) */}
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 급여 (단위: 만원)</label>
            <input
              type="text"
              name="desiredSalary"
              placeholder="예: 300"
              value={formData.desiredSalary || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상여금</label>
            <input
              type="text"
              name="desiredBonus"
              placeholder="예: 200%"
              value={formData.desiredBonus || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 근무일수 (주)</label>
            <div className="relative">
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                name="desiredWorkDaysPerWeek"
                placeholder="예: 5"
                value={formData.desiredWorkDaysPerWeek || ''}
                onChange={handleInputChange}
                className="w-full pl-3 pr-8 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">일</span>
            </div>
          </div>

          {/* 주/야 구분, 교대근무 가능여부, 기숙사 희망 (1 : 1 : 1) */}
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">주/야 구분</label>
            <select
              name="dayNightShift"
              value={formData.dayNightShift || ''}
              onChange={handleInputChange}
              disabled={isViewMode}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
            >
              <option value="">선택</option>
              <option value="day">주간</option>
              <option value="night">야간</option>
              <option value="none">관계없음</option>
            </select>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">교대근무 가능여부</label>
            <select
              name="shiftWorkPossible"
              value={formData.shiftWorkPossible || 'Y'}
              onChange={handleInputChange}
              disabled={isViewMode}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
            >
              <option value="Y">가능 (Y)</option>
              <option value="N">불가 (N)</option>
            </select>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">기숙사 희망</label>
            <select
              name="dormitoryProvided"
              disabled={isViewMode}
              value={getDormitorySelectValue(formData.dormitoryProvided)}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
            >
              <option value="">선택</option>
              <option value="O">O</option>
              <option value="X">X</option>
              <option value="관계없음">관계없음</option>
            </select>
          </div>

          {/* 식사 제공 희망 & 희망 직무/조건 특이사항 (1 : 2) */}
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">식사 제공 희망</label>
            <input
              type="text"
              name="mealsProvided"
              placeholder="예: 조식/중식/석식"
              value={formData.mealsProvided || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 직무/조건 특이사항</label>
            <input
              type="text"
              name="desiredJobNotes"
              placeholder="예: 화학, 용접, 무거운일 X, 깨끗한 회사 등"
              value={formData.desiredJobNotes || ''}
              onChange={handleInputChange}
              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
            />
          </div>

          {/* 휴일 희망 (전체 폭 Full Width: md:col-span-3) */}
          <div className="md:col-span-3">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span>휴일 희망</span>
                <span className="text-xs text-neutral-500 dark:text-neutral-400 font-normal">(다중 선택 가능)</span>
              </span>
              {formData.holidays && (
                <span className="text-xs text-blue-600 dark:text-blue-400 font-medium truncate max-w-[320px] bg-blue-50 dark:bg-blue-900/30 px-2.5 py-0.5 rounded-full border border-blue-200 dark:border-blue-800">
                  {formData.holidays}
                </span>
              )}
            </label>
            <div className="p-3.5 sm:p-4 bg-neutral-50/80 dark:bg-neutral-800/40 border border-neutral-200 dark:border-neutral-700 rounded-xl space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 sm:gap-2.5">
                {STANDARD_HOLIDAY_OPTIONS.map((option) => {
                  const isChecked = isHolidaySelected(formData.holidays, option);
                  return (
                    <button
                      key={option}
                      type="button"
                      disabled={isViewMode}
                      onClick={() => handleHolidayOptionToggle(option)}
                      className={cn(
                        "flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs sm:text-[13px] font-medium transition-all select-none cursor-pointer",
                        isChecked
                          ? "bg-blue-50 dark:bg-blue-900/40 border-blue-500 dark:border-blue-500 text-blue-700 dark:text-blue-200 font-semibold shadow-xs ring-1 ring-blue-500/30"
                          : "bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/70 dark:hover:bg-neutral-750 hover:border-neutral-300",
                        isViewMode && "cursor-default opacity-80"
                      )}
                    >
                      <div
                        className={cn(
                          "w-4 h-4 rounded flex items-center justify-center border transition-colors shrink-0",
                          isChecked
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900"
                        )}
                      >
                        {isChecked && <Check size={12} strokeWidth={3} />}
                      </div>
                      <span className="whitespace-nowrap truncate">{option}</span>
                    </button>
                  );
                })}
              </div>

              {/* 직접 입력 및 기타 휴일 조건 */}
              <div className="pt-2.5 border-t border-neutral-200/80 dark:border-neutral-700/80 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <span className="text-xs text-neutral-500 dark:text-neutral-400 shrink-0 font-medium">직접 입력/기타:</span>
                <input
                  type="text"
                  disabled={isViewMode}
                  placeholder="예: 평일 협의, 월 2회 토요일 등 기타 희망 조건"
                  value={extractCustomHolidays(formData.holidays)}
                  onChange={(e) => handleCustomHolidaysChange(e.target.value)}
                  className="flex-1 px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 dark:text-white"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 특이사항 및 상담 */}
      <section className="space-y-4">
        <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
          <Briefcase className="text-blue-500" size={20} /> 경력사항 및 특이사항 / 상담
        </h4>
        
        {/* 경력사항 한 줄 리스트 */}
        <div className="border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-3 bg-neutral-50/40 dark:bg-neutral-800/20">
          <div className="flex items-center justify-between pb-1">
            <div>
              <label className="block text-sm font-bold text-neutral-800 dark:text-neutral-200">경력사항</label>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                직전 근무처와 이전 근무처 정보가 자동으로 추가되며, 추가 경력이 있다면 등록할 수 있습니다.
              </p>
            </div>
            {!isViewMode && (
              <button
                type="button"
                onClick={handleAddManualExperience}
                title="추가 경력"
                aria-label="추가 경력"
                className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <Plus size={14} />
              </button>
            )}
          </div>

          {/* 헤더: 구분 | 재직기간 | 회사명 | 직무 */}
          <div className="hidden sm:grid grid-cols-12 gap-3 px-4 py-2 bg-neutral-100 dark:bg-neutral-800 text-[12px] font-bold text-neutral-600 dark:text-neutral-300 rounded-lg select-none">
            <div className="col-span-2">구분</div>
            <div className="col-span-4">재직기간</div>
            <div className="col-span-3">회사명</div>
            <div className="col-span-3">직무</div>
          </div>

          <div className="space-y-2.5">
            {/* 1. 직전 근무처 (자동 추가) */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center p-3 bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/40 rounded-xl">
              <div className="sm:col-span-2 flex items-center gap-1.5">
                <span className="inline-flex items-center text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60 px-2.5 py-1 rounded-md">
                  직전 근무처
                </span>
              </div>
              <div className="sm:col-span-4">
                <PeriodPickerField
                  id="field-career-work-period"
                  value={formData.workPeriod || ''}
                  onChange={(val) => setFormData((prev: any) => ({ ...prev, workPeriod: val }))}
                  disabled={isViewMode}
                  compact={true}
                  startPlaceholder="시작일자"
                  endPlaceholder="종료일자"
                />
              </div>
              <div className="sm:col-span-3">
                <input
                  type="text"
                  disabled={isViewMode}
                  placeholder="회사명"
                  value={formData.currentWorkplace || ''}
                  onChange={(e) => setFormData((prev: any) => ({ ...prev, currentWorkplace: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-emerald-500 dark:text-white"
                />
              </div>
              <div className="sm:col-span-3">
                <input
                  type="text"
                  disabled={isViewMode}
                  placeholder="직무"
                  value={formData.currentJobDescription || ''}
                  onChange={(e) => setFormData((prev: any) => ({ ...prev, currentJobDescription: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-emerald-500 dark:text-white"
                />
              </div>
            </div>

            {/* 2. 이전 근무처 1, 2, 3... (자동 추가) */}
            {(formData.prevWorkplaces || []).map((pw: any, idx: number) => (
              <div key={pw.id ? `${pw.id}-${idx}` : `pw-row-${idx}`} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center p-3 bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200/70 dark:border-teal-800/40 rounded-xl">
                <div className="sm:col-span-2 flex items-center gap-1.5">
                  <span className="inline-flex items-center text-[11px] font-bold text-teal-700 dark:text-teal-300 bg-teal-100 dark:bg-teal-900/60 px-2.5 py-1 rounded-md">
                    이전 근무처 {idx + 1}
                  </span>
                </div>
                <div className="sm:col-span-4">
                  <PeriodPickerField
                    id={`field-career-prev-period-${idx}`}
                    value={pw.period || ''}
                    onChange={(val) => handlePrevWorkplaceChange(idx, 'period', val)}
                    disabled={isViewMode}
                    compact={true}
                    startPlaceholder="시작일자"
                    endPlaceholder="종료일자"
                  />
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    disabled={isViewMode}
                    placeholder="회사명"
                    value={pw.companyName || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'companyName', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-teal-500 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    disabled={isViewMode}
                    placeholder="직무"
                    value={pw.job || ''}
                    onChange={(e) => handlePrevWorkplaceChange(idx, 'job', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-teal-500 dark:text-white"
                  />
                </div>
              </div>
            ))}

            {/* 3. 추가 수동 경력 */}
            {(formData.manualExperience || []).map((exp: any, idx: number) => (
              <div key={exp.id ? `${exp.id}-${idx}` : `exp-${idx}`} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center p-3 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl">
                <div className="sm:col-span-2 flex items-center justify-between">
                  <span className="inline-flex items-center text-[11px] font-bold text-neutral-600 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 px-2.5 py-1 rounded-md">
                    추가 경력 {idx + 1}
                  </span>
                  {!isViewMode && (
                    <button
                      type="button"
                      onClick={() => handleRemoveManualExperience(idx)}
                      className="sm:hidden p-1 text-neutral-400 hover:text-red-500 transition-colors"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
                <div className="sm:col-span-4">
                  <PeriodPickerField
                    id={`field-career-manual-period-${idx}`}
                    value={exp.period || (exp.startDate ? `${exp.startDate} ~ ${exp.endDate || ''}` : '')}
                    onChange={(val) => handleManualExperienceChange(idx, 'period', val)}
                    disabled={isViewMode}
                    compact={true}
                    startPlaceholder="시작일자"
                    endPlaceholder="종료일자"
                  />
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    disabled={isViewMode}
                    placeholder="회사명"
                    value={exp.companyName || ''}
                    onChange={(e) => handleManualExperienceChange(idx, 'companyName', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-3 flex items-center gap-2">
                  <input
                    type="text"
                    disabled={isViewMode}
                    placeholder="직무"
                    value={exp.jobTitle || ''}
                    onChange={(e) => handleManualExperienceChange(idx, 'jobTitle', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white"
                  />
                  {!isViewMode && (
                    <button
                      type="button"
                      onClick={() => handleRemoveManualExperience(idx)}
                      className="hidden sm:inline-flex p-1.5 text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors shrink-0"
                      title="삭제"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상담일자</label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
              <DatePicker disabled={isViewMode}
                selected={parseDate(formData.consultationDate)}
                onChange={(date: Date | null) => setFormData({ ...formData, consultationDate: date ? format(date, 'yyyy.MM.dd') : '' })}
                dateFormat="yyyy.MM.dd"
                locale="ko"
                placeholderText="YYYY.MM.DD"
                showYearDropdown
                showMonthDropdown
                dropdownMode="select"
                className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상담자</label>
            <input type="text" name="consultant" value={formData.consultant || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">특이사항 (비고)</label>
            <textarea name="notes" rows={4} value={formData.notes || ''} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
          </div>
        </div>
      </section>

      {/* 계정 정보 (EPS, 하이코리아 등) */}
      <section className="space-y-4 pt-2">
        <div className="flex items-center justify-between">
          <h4 className="text-base sm:text-lg font-bold text-neutral-800 dark:text-white">
            계정
          </h4>
          {!isReadOnly && (
            <button
              type="button"
              onClick={handleAddAccount}
              title="계정 추가"
              aria-label="계정 추가"
              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
            >
              <Plus size={14} />
            </button>
          )}
        </div>

        <div className="p-4 sm:p-5 bg-white dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-700 rounded-2xl space-y-3">
          {(() => {
            const accountsList: { id: string; title?: string; username?: string; password?: string }[] =
              formData.accounts !== undefined
                ? (Array.isArray(formData.accounts) ? formData.accounts : [])
                : [{ id: 'acc-1', title: '', username: '', password: '' }];

            if (accountsList.length === 0) {
              return (
                <div className="py-6 text-center text-xs text-neutral-400 dark:text-neutral-500 font-medium">
                  등록된 계정 정보가 없습니다. 우측 상단의 <strong>'+ 계정 추가'</strong> 버튼을 클릭하여 계정을 추가할 수 있습니다.
                </div>
              );
            }

            return accountsList.map((account, idx) => (
              <div key={account.id ? `${account.id}-${idx}` : `acc-${idx}`} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className={cn("sm:col-span-4")}>
                  <label className={cn("block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5", idx > 0 && "sm:sr-only")}>
                    항목
                  </label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={account.title || ''}
                    onChange={(e) => handleAccountChange(account.id, 'title', e.target.value)}
                    placeholder="예: EPS, 하이코리아"
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 dark:text-white placeholder-neutral-400"
                  />
                </div>
                <div className={cn(isReadOnly ? "sm:col-span-4" : "sm:col-span-3")}>
                  <label className={cn("block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5", idx > 0 && "sm:sr-only")}>
                    아이디
                  </label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={account.username || ''}
                    onChange={(e) => handleAccountChange(account.id, 'username', e.target.value)}
                    placeholder="아이디"
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 dark:text-white placeholder-neutral-400"
                  />
                </div>
                <div className={cn(isReadOnly ? "sm:col-span-4" : "sm:col-span-4")}>
                  <label className={cn("block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5", idx > 0 && "sm:sr-only")}>
                    비밀번호
                  </label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={account.password || ''}
                    onChange={(e) => handleAccountChange(account.id, 'password', e.target.value)}
                    placeholder="비밀번호"
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 dark:text-white placeholder-neutral-400"
                  />
                </div>
                {!isReadOnly && (
                  <div className="sm:col-span-1 flex items-end">
                    <button
                      type="button"
                      onClick={() => handleRemoveAccount(account.id)}
                      title="계정 삭제"
                      aria-label="계정 삭제"
                      className="w-full h-[42px] text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 dark:hover:text-rose-400 border border-neutral-200 dark:border-neutral-700 hover:border-rose-200 dark:hover:border-rose-900/50 rounded-xl transition-all flex items-center justify-center shrink-0"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>
            ));
          })()}
        </div>
      </section>
      </fieldset>

      {/* 서류 및 첨부파일 이하 (서류, 수임료, 일정): 수정하기 버튼을 누르지 않아도 상시 수정 가능 */}
      {/* 서류 및 첨부파일 (Google Drive 자동 연동) */}
      <section className="space-y-4 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2">
              <Folder className={hasDriveError ? "text-red-500" : "text-emerald-500"} size={20} /> 서류 및 첨부파일
            </h4>
          </div>
          <div className="flex items-center gap-3">
            {formData.driveFolderWebViewLink && (
              <a
                href={formData.driveFolderWebViewLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                <Folder size={14} className={hasDriveError ? "text-red-500" : "text-emerald-500"} />
                <span>구직자 드라이브 전용 폴더 열기</span>
                <ExternalLink size={12} className="inline ml-0.5" />
              </a>
            )}
            <DriveSyncStatusBadge hasError={hasDriveError} errorMessage={driveErrorMessage} />
            {(formData.driveFolderId || formData.customerId) && handleDriveSync && (
              <button
                type="button"
                onClick={handleDriveSync}
                disabled={isSyncingDrive}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 transition-colors"
              >
                {isSyncingDrive ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>동기화 중...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw size={13} />
                    <span>Drive 동기화</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>


        {uploadStatusMsg && (
          <div className="p-2.5 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg text-xs text-blue-700 dark:text-blue-300 flex items-center gap-2">
            <Loader2 size={14} className="animate-spin text-blue-600" />
            <span>{uploadStatusMsg}</span>
          </div>
        )}

        {/* 1. 기본 서류 & 2. 추가 첨부파일 (배치: 프로필 | 체크리스트, 외국인등록증 | 여권, 추가 첨부파일 전체 너비) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* [1행-좌] 프로필 사진 */}
          {(() => {
            const existing = existingFiles.find(f => f.category === '프로필사진');
            return (
              <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                    <Image size={14} className="text-emerald-500" /> 프로필 사진
                  </span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 font-medium">
                    공통서류
                  </span>
                </div>

                {existing && !profilePhotoFile && (
                  <div 
                    className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 border border-neutral-200 dark:border-neutral-700 cursor-pointer group hover:bg-neutral-100/80 dark:hover:bg-neutral-800 transition-colors"
                    onClick={() => handlePreviewFileItem(existing)}
                    title="클릭하여 미리보기"
                  >
                    <div className="min-w-0 flex-1 cursor-pointer">
                      <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate group-hover:font-bold group-hover:text-black dark:group-hover:text-white cursor-pointer">{existing.name}</p>
                      <p className="text-[10px] text-neutral-400">{(existing.size / 1024).toFixed(1)} KB • 드라이브 저장됨 (클릭 시 미리보기)</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isViewMode && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleDeleteSingleFile(existing); }}
                          disabled={deletingFileId === (existing.id || existing.driveFileId)}
                          className="p-1 text-neutral-400 hover:text-red-500 rounded disabled:opacity-50"
                          title="삭제(휴지통)"
                        >
                          {deletingFileId === (existing.id || existing.driveFileId) ? (
                            <Loader2 size={14} className="animate-spin text-red-500" />
                          ) : (
                            <Trash2 size={14} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {profilePhotoFile && (() => {
                  const ext = profilePhotoFile.name.includes('.') ? profilePhotoFile.name.split('.').pop() : '';
                  const personName = (() => {
                    const eng = (formData.name || '').trim();
                    const kor = (formData.nameKor || '').trim();
                    if (eng && kor) return `${eng}(${kor})`;
                    if (eng) return eng;
                    if (kor) return kor;
                    return '외국인';
                  })();
                  const autoFileName = `${personName}_프로필 사진${ext ? '.' + ext : ''}`;

                  return (
                    <div 
                      className="p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 border border-blue-200 dark:border-blue-800 transition-colors"
                    >
                      <div 
                        className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer group hover:opacity-90"
                        onClick={() => handlePreviewLocalFile(profilePhotoFile, 'local:profilePhoto')}
                        title="클릭하여 미리보기"
                      >
                        <div className="p-1 rounded text-blue-600 dark:text-blue-400 bg-blue-100/60 dark:bg-blue-900/40 shrink-0">
                          <Image size={16} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-blue-900 dark:text-blue-200 truncate">
                            {autoFileName}
                          </p>
                          <p className="text-[10px] text-blue-500 dark:text-blue-400">
                            {(profilePhotoFile.size / 1024).toFixed(1)} KB • 자동 고정 파일명 • 클릭 시 미리보기
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">
                          저장 대기
                        </span>
                        <button
                          type="button"
                          onClick={() => setProfilePhotoFile(null)}
                          className="p-1 text-blue-400 hover:text-red-500 transition-colors"
                          title="취소"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {isFormDisabled && !existing && !profilePhotoFile && (
                  <p className="text-xs text-neutral-400 dark:text-neutral-500 py-1.5">
                    등록된 파일 없음
                  </p>
                )}

                {!((hideSharedPersonFields || isEmbedded) && isViewMode) && (
                <label className="flex items-center justify-center gap-1.5 w-full py-2 px-3 border border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg text-xs text-neutral-600 dark:text-neutral-300 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition-colors">
                  <Upload size={13} className="text-neutral-400" />
                  <span>파일 선택</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setProfilePhotoFile(e.target.files[0]);
                      }
                    }}
                  />
                </label>
                )}
              </div>
            );
          })()}

          {/* [1행-우] 체크리스트 */}
          {(() => {
            const existing = existingFiles.find(f => f.category === '체크리스트');
            return (
              <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                    <FileText size={14} className="text-indigo-500" /> 체크리스트
                  </span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-medium">
                    관리번호
                  </span>
                </div>

                {existing && !checklistFile && (
                  <div 
                    className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 border border-neutral-200 dark:border-neutral-700 cursor-pointer group hover:bg-neutral-100/80 dark:hover:bg-neutral-800 transition-colors"
                    onClick={() => handlePreviewFileItem(existing)}
                    title="클릭하여 미리보기"
                  >
                    <div className="min-w-0 flex-1 cursor-pointer">
                      <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate group-hover:font-bold group-hover:text-black dark:group-hover:text-white cursor-pointer">{existing.name}</p>
                      <p className="text-[10px] text-neutral-400">{(existing.size / 1024).toFixed(1)} KB • 드라이브 저장됨 (클릭 시 미리보기)</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isViewMode && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleDeleteSingleFile(existing); }}
                          disabled={deletingFileId === (existing.id || existing.driveFileId)}
                          className="p-1 text-neutral-400 hover:text-red-500 rounded disabled:opacity-50"
                          title="삭제(휴지통)"
                        >
                          {deletingFileId === (existing.id || existing.driveFileId) ? (
                            <Loader2 size={14} className="animate-spin text-red-500" />
                          ) : (
                            <Trash2 size={14} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {checklistFile && (() => {
                  const ext = checklistFile.name.includes('.') ? checklistFile.name.split('.').pop() : '';
                  const personName = (() => {
                    const eng = (formData.name || '').trim();
                    const kor = (formData.nameKor || '').trim();
                    if (eng && kor) return `${eng}(${kor})`;
                    if (eng) return eng;
                    if (kor) return kor;
                    return '외국인';
                  })();
                  const autoFileName = `${personName}_체크리스트${ext ? '.' + ext : ''}`;

                  return (
                    <div 
                      className="p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 border border-blue-200 dark:border-blue-800 transition-colors"
                    >
                      <div 
                        className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer group hover:opacity-90"
                        onClick={() => handlePreviewLocalFile(checklistFile, 'local:checklist')}
                        title="클릭하여 미리보기"
                      >
                        <div className="p-1 rounded text-indigo-600 dark:text-indigo-400 bg-indigo-100/60 dark:bg-indigo-900/40 shrink-0">
                          <FileText size={16} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-indigo-900 dark:text-indigo-200 truncate">
                            {autoFileName}
                          </p>
                          <p className="text-[10px] text-indigo-500 dark:text-indigo-400">
                            {(checklistFile.size / 1024).toFixed(1)} KB • 자동 고정 파일명 • 클릭 시 미리보기
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">
                          저장 대기
                        </span>
                        <button
                          type="button"
                          onClick={() => setChecklistFile(null)}
                          className="p-1 text-indigo-400 hover:text-red-500 transition-colors"
                          title="취소"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {isFormDisabled && !existing && !checklistFile && (
                  <p className="text-xs text-neutral-400 dark:text-neutral-500 py-1.5">
                    등록된 파일 없음
                  </p>
                )}

                {!((hideSharedPersonFields || isEmbedded) && isViewMode) && (
                <label className="flex items-center justify-center gap-1.5 w-full py-2 px-3 border border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg text-xs text-neutral-600 dark:text-neutral-300 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition-colors">
                  <Upload size={13} className="text-neutral-400" />
                  <span>파일 선택</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setChecklistFile(e.target.files[0]);
                      }
                    }}
                  />
                </label>
                )}
              </div>
            );
          })()}

          {/* [2행-좌] 외국인등록증 */}
          {!hideSharedPersonFields && (() => {
            const existing = existingFiles.find(f => ['외국인등록증', '외국인등록증_앞면', '외국인등록증_뒷면'].includes(f.category));
            return (
              <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                    <FileCheck size={14} className="text-emerald-500" /> 외국인등록증
                  </span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-medium">
                    공통서류
                  </span>
                </div>

                {existing && !arcFile && (
                  <div 
                    className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 border border-neutral-200 dark:border-neutral-700 cursor-pointer group hover:bg-neutral-100/80 dark:hover:bg-neutral-800 transition-colors"
                    onClick={() => handlePreviewFileItem(existing)}
                    title="클릭하여 미리보기"
                  >
                    <div className="min-w-0 flex-1 cursor-pointer">
                      <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate group-hover:font-bold group-hover:text-black dark:group-hover:text-white cursor-pointer">{existing.name}</p>
                      <p className="text-[10px] text-neutral-400">{(existing.size / 1024).toFixed(1)} KB • 드라이브 저장됨 (클릭 시 미리보기)</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isViewMode && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleDeleteSingleFile(existing); }}
                          disabled={deletingFileId === (existing.id || existing.driveFileId)}
                          className="p-1 text-neutral-400 hover:text-red-500 rounded disabled:opacity-50"
                          title="삭제(휴지통)"
                        >
                          {deletingFileId === (existing.id || existing.driveFileId) ? (
                            <Loader2 size={14} className="animate-spin text-red-500" />
                          ) : (
                            <Trash2 size={14} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {arcFile && (() => {
                  const ext = arcFile.name.includes('.') ? arcFile.name.split('.').pop() : '';
                  const personName = (() => {
                    const eng = (formData.name || '').trim();
                    const kor = (formData.nameKor || '').trim();
                    if (eng && kor) return `${eng}(${kor})`;
                    if (eng) return eng;
                    if (kor) return kor;
                    return '외국인';
                  })();
                  const autoFileName = `${personName}_외국인등록증${ext ? '.' + ext : ''}`;

                  return (
                    <div 
                      className="p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 border border-blue-200 dark:border-blue-800 transition-colors"
                    >
                      <div 
                        className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer group hover:opacity-90"
                        onClick={() => handlePreviewLocalFile(arcFile, 'local:arc')}
                        title="클릭하여 미리보기"
                      >
                        <div className="p-1 rounded text-emerald-600 dark:text-emerald-400 bg-emerald-100/60 dark:bg-emerald-900/40 shrink-0">
                          <FileCheck size={16} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 truncate">
                            {autoFileName}
                          </p>
                          <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            {(arcFile.size / 1024).toFixed(1)} KB • 자동 고정 파일명 • 클릭 시 미리보기
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">
                          저장 대기
                        </span>
                        <button
                          type="button"
                          onClick={() => setArcFile(null)}
                          className="p-1 text-emerald-400 hover:text-red-500 transition-colors"
                          title="취소"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {isFormDisabled && !existing && !arcFile && (
                  <p className="text-xs text-neutral-400 dark:text-neutral-500 py-1.5">
                    등록된 파일 없음
                  </p>
                )}

                {!((hideSharedPersonFields || isEmbedded) && isViewMode) && (
                <label className="flex items-center justify-center gap-1.5 w-full py-2 px-3 border border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg text-xs text-neutral-600 dark:text-neutral-300 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition-colors">
                  <Upload size={13} className="text-neutral-400" />
                  <span>파일 선택</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setArcFile(e.target.files[0]);
                      }
                    }}
                  />
                </label>
                )}
              </div>
            );
          })()}

          {/* [2행-우] 여권 */}
          {!hideSharedPersonFields && (() => {
            const existing = existingFiles.find(f => f.category === '여권' || f.name.includes('여권') || f.name.toLowerCase().includes('passport'));
            return (
              <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                    <BookOpen size={14} className="text-blue-500" /> 여권
                  </span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-medium">
                    공통서류
                  </span>
                </div>

                {existing && !passportFile && (
                  <div 
                    className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 border border-neutral-200 dark:border-neutral-700 cursor-pointer group hover:bg-neutral-100/80 dark:hover:bg-neutral-800 transition-colors"
                    onClick={() => handlePreviewFileItem(existing)}
                    title="클릭하여 미리보기"
                  >
                    <div className="min-w-0 flex-1 cursor-pointer">
                      <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate group-hover:font-bold group-hover:text-black dark:group-hover:text-white cursor-pointer">{existing.name}</p>
                      <p className="text-[10px] text-neutral-400">{(existing.size / 1024).toFixed(1)} KB • 드라이브 저장됨 (클릭 시 미리보기)</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isViewMode && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleDeleteSingleFile(existing); }}
                          disabled={deletingFileId === (existing.id || existing.driveFileId)}
                          className="p-1 text-neutral-400 hover:text-red-500 rounded disabled:opacity-50"
                          title="삭제(휴지통)"
                        >
                          {deletingFileId === (existing.id || existing.driveFileId) ? (
                            <Loader2 size={14} className="animate-spin text-red-500" />
                          ) : (
                            <Trash2 size={14} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {passportFile && (() => {
                  const ext = passportFile.name.includes('.') ? passportFile.name.split('.').pop() : '';
                  const personName = (() => {
                    const eng = (formData.name || '').trim();
                    const kor = (formData.nameKor || '').trim();
                    if (eng && kor) return `${eng}(${kor})`;
                    if (eng) return eng;
                    if (kor) return kor;
                    return '외국인';
                  })();
                  const autoFileName = `${personName}_여권${ext ? '.' + ext : ''}`;

                  return (
                    <div 
                      className="p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 border border-blue-200 dark:border-blue-800 transition-colors"
                    >
                      <div 
                        className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer group hover:opacity-90"
                        onClick={() => handlePreviewLocalFile(passportFile, 'local:passport')}
                        title="클릭하여 미리보기"
                      >
                        <div className="p-1 rounded text-blue-600 dark:text-blue-400 bg-blue-100/60 dark:bg-blue-900/40 shrink-0">
                          <BookOpen size={16} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-blue-900 dark:text-blue-200 truncate">
                            {autoFileName}
                          </p>
                          <p className="text-[10px] text-blue-500 dark:text-blue-400">
                            {(passportFile.size / 1024).toFixed(1)} KB • 자동 고정 파일명 • 클릭 시 미리보기
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">
                          저장 대기
                        </span>
                        <button
                          type="button"
                          onClick={() => setPassportFile(null)}
                          className="p-1 text-blue-400 hover:text-red-500 transition-colors"
                          title="취소"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {isFormDisabled && !existing && !passportFile && (
                  <p className="text-xs text-neutral-400 dark:text-neutral-500 py-1.5">
                    등록된 파일 없음
                  </p>
                )}

                {!((hideSharedPersonFields || isEmbedded) && isViewMode) && (
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const dropped = e.dataTransfer?.files?.[0];
                    if (dropped && (dropped.type.startsWith('image/') || dropped.type === 'application/pdf' || /\.pdf$/i.test(dropped.name))) {
                      setPassportFile(dropped);
                    }
                  }}
                  className="flex items-center justify-center gap-1.5 w-full py-2 px-3 border border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg text-xs text-neutral-600 dark:text-neutral-300 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition-colors"
                >
                  <Upload size={13} className="text-neutral-400" />
                  <span>파일 선택</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setPassportFile(e.target.files[0]);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
                )}
              </div>
            );
          })()}

            {/* [3행] 추가 첨부파일 */}
          <div className="col-span-1 md:col-span-2 p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                <Paperclip size={14} className="text-blue-500" /> 추가 첨부파일
                <span className="text-[11px] font-normal text-neutral-500 dark:text-neutral-400">
                  (자격증, 경력증명서 등)
                </span>
                {sortedAdditionalExistingFiles.length > 0 && (
                  <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    · {sortedAdditionalExistingFiles.length}개 (이름순)
                  </span>
                )}
              </span>
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-medium">
                관리번호
              </span>
            </div>

            {/* 기존 추가 첨부파일 목록 (이름순/가나다·숫자순 정렬) */}
            {sortedAdditionalExistingFiles.length > 0 && (
              <div className="space-y-1.5">
                {sortedAdditionalExistingFiles.map((fileItem, fIdx) => (
                  <div 
                    key={`${fileItem.id || fileItem.driveFileId || 'file'}-${fileItem.name || 'f'}-${fIdx}`} 
                    className="p-2 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 text-xs border border-neutral-200 dark:border-neutral-700 cursor-pointer group hover:bg-neutral-100/80 dark:hover:bg-neutral-800 transition-colors"
                    onClick={() => handlePreviewFileItem(fileItem)}
                    title="클릭하여 미리보기"
                  >
                    <div className="flex items-center gap-2 truncate cursor-pointer flex-1 min-w-0">
                      {getFileIcon(fileItem.name)}
                      <span className="truncate font-medium text-neutral-700 dark:text-neutral-300 group-hover:font-bold group-hover:text-black dark:group-hover:text-white cursor-pointer">{fileItem.name}</span>
                      {(fileItem.syncStatus === 'MISSING' || fileItem.isDriveMissing) && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 font-bold shrink-0">
                          Drive에서 삭제됨
                        </span>
                      )}
                      {fileItem.syncStatus === 'NEEDS_REVIEW' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-800 font-bold shrink-0">
                          Drive 위치 변경됨
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isViewMode && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleDeleteSingleFile(fileItem); }}
                          disabled={deletingFileId === (fileItem.id || fileItem.driveFileId)}
                          className="p-1 text-neutral-400 hover:text-red-500 rounded disabled:opacity-50"
                          title="삭제(휴지통)"
                        >
                          {deletingFileId === (fileItem.id || fileItem.driveFileId) ? (
                            <Loader2 size={13} className="animate-spin text-red-500" />
                          ) : (
                            <Trash2 size={13} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 신규 선택된 추가 첨부파일 목록 */}
            {additionalFiles.length > 0 && (
              <div className="space-y-2">
                {additionalFiles.map((af, idx) => (
                  <AdditionalFileItem
                    key={af.id || `af-${af.file?.name}-${af.file?.size}-${idx}`}
                    af={af}
                    idx={idx}
                    onRename={(newName) => {
                      setAdditionalFiles(prev => prev.map((item, i) => i === idx ? { ...item, name: newName } : item));
                    }}
                    onRemove={() => {
                      setAdditionalFiles(prev => prev.filter((_, i) => i !== idx));
                    }}
                    onPreview={() => handlePreviewLocalFile(af.file, af.id || `local:additional:${idx}`)}
                    getFileIcon={getFileIcon}
                  />
                ))}
              </div>
            )}

            {!((hideSharedPersonFields || isEmbedded) && isViewMode) && (
            <label className="flex items-center justify-center gap-1.5 w-full py-2 px-3 border border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg text-xs text-neutral-600 dark:text-neutral-300 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition-colors">
              <Plus size={13} />
              <span>파일 선택</span>
              <input
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    const newFiles = Array.from(e.target.files).map(f => ({
                      file: f,
                      name: f.name,
                      id: `af-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
                    }));
                    setAdditionalFiles(prev => [...prev, ...newFiles]);
                    e.target.value = '';
                  }
                }}
              />
            </label>
            )}
          </div>
        </div>
      </section>

      {/* 6. 수임료 정보 */}
      {!isEmbedded && (() => {
        const linkedTask = (tasks || []).find((t: any) => 
          ((formData as any).taskId && t.id === (formData as any).taskId) ||
          ((formData as any).taskSerialNumber && t.serialNumber === (formData as any).taskSerialNumber)
        ) || (tasks || []).find((t: any) => 
          (formData.managementNo && t.managementNo === formData.managementNo) ||
          ((formData as any).id && (t.foreignJobSeekerId === (formData as any).id || t.jobSeekerId === (formData as any).id)) ||
          (formData.customerId && t.customerId === formData.customerId) ||
          (formData.name && t.customerName && t.customerName.trim() === formData.name.trim())
        );
        const serial = (formData as any).taskSerialNumber || linkedTask?.serialNumber;

        return (
          <section className="space-y-4 pt-4 border-t border-neutral-100 dark:border-neutral-800">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
              <div className="flex items-center gap-3 flex-wrap">
                <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2">
                  <Coins className="text-blue-500" size={20} /> 수임료 정보
                </h4>
                {serial ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 flex items-center gap-1.5">
                      <Link size={13} /> 연동 업무: {serial} {linkedTask?.taskContent ? `(${getTaskContentLabel(linkedTask.taskContent, linkedTask.customTaskContent)})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTaskLinkSearch('');
                        setIsTaskLinkModalOpen(true);
                      }}
                      className="text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/40 dark:hover:bg-blue-900/60 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-700 flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                      title="연동할 업무 카드를 변경합니다"
                    >
                      <RefreshCw size={11} className="text-blue-600 dark:text-blue-400" />
                      <span>연동 업무 변경</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTaskLinkSearch('');
                      setIsTaskLinkModalOpen(true);
                    }}
                    className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 px-2.5 py-1 rounded-lg border border-neutral-300 dark:border-neutral-600 flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                  >
                    <Link size={12} className="text-blue-500" />
                    <span>업무 연동하기</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={addReceivableFee}
                  className="text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-red-200 dark:border-red-900/40 transition-all shadow-xs cursor-pointer"
                >
                  <Plus size={14} /> 미수금
                </button>
                <button
                  type="button"
                  onClick={addExpenseFee}
                  className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-rose-200 dark:border-rose-900/40 transition-all shadow-xs cursor-pointer"
                >
                  <Plus size={14} /> 지출/정산
                </button>
                <button
                  type="button"
                  onClick={addRefundFee}
                  className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-amber-200 dark:border-amber-900/40 transition-all shadow-xs cursor-pointer"
                >
                  <Plus size={14} /> 환불/매출조정
                </button>
                <button
                  type="button"
                  onClick={addItemizedFee}
                  title="항목 추가"
                  aria-label="항목 추가"
                  className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            {feeWarningMessage && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <AlertCircle size={15} className="text-amber-600 shrink-0" />
                <span>{feeWarningMessage}</span>
              </div>
            )}

            <div className="space-y-4 p-5 rounded-2xl bg-neutral-50/50 dark:bg-neutral-800/50 border border-neutral-100 dark:border-neutral-700/50">
              {/* Row: 총 수임료 */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-2 first:pt-0">
                <div className="w-full sm:w-64 shrink-0 flex items-center gap-2">
                  <div className="h-2 w-2 rounded-full bg-blue-500 shrink-0" />
                  <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200">총 수임료</span>
                </div>
                
                <div className="flex-1 max-w-md">
                  <div className="relative">
                    <input
                      type="text"
                      disabled={!canEditFee}
                      className="w-full p-3 pr-8 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-sm dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                      value={formatWithCommas(formData.totalFee)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const val = parseCommas(e.target.value);
                        if (isNaN(val)) return;
                        const currentItemized = formData.itemizedFees || [];
                        const sumItemized = currentItemized.filter((item: any) => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc: number, item: any) => acc + (item.amount || 0), 0);
                        setFormData({
                          ...formData,
                          totalFee: val,
                          balance: Math.max(0, val - (formData.downPayment || 0) - sumItemized),
                        });
                      }}
                      placeholder="0"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 text-sm font-bold">
                      원
                    </span>
                  </div>
                  <p className="text-[10px] text-blue-600 dark:text-blue-400 font-bold mt-1 pl-1">
                    {numberToKorean(formData.totalFee || 0)}
                  </p>
                </div>

                {/* Divider */}
                <div className="hidden sm:block h-8 w-px bg-neutral-200 dark:bg-neutral-700 mx-2 shrink-0" />

                {/* Right slot */}
                <div className="flex-1 max-w-xs text-xs text-neutral-400 dark:text-neutral-500 pl-1 self-center">
                  전체 계약 보수 총액
                </div>
              </div>

              <div className="h-px bg-neutral-200/60 dark:bg-neutral-700/60" />

              {/* Row: 계약금 */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-2">
                <div className="w-full sm:w-64 shrink-0 flex items-center gap-2">
                  <div className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200">계약금</span>
                </div>

                <div className="flex-1 max-w-md">
                  <div className="relative">
                    <input
                      type="text"
                      disabled={!canEditFee}
                      className="w-full p-3 pr-8 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-sm dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                      value={formatWithCommas(formData.downPayment)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const val = parseCommas(e.target.value);
                        if (isNaN(val)) return;
                        const cappedVal = (formData.totalFee && formData.totalFee > 0) ? Math.min(val, formData.totalFee) : val;
                        const currentItemized = formData.itemizedFees || [];
                        const sumItemized = currentItemized.filter((item: any) => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc: number, item: any) => acc + (item.amount || 0), 0);
                        setFormData({
                          ...formData,
                          downPayment: cappedVal,
                          balance: Math.max(0, (formData.totalFee || 0) - cappedVal - sumItemized),
                        });
                      }}
                      placeholder="0"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 text-sm font-bold">
                      원
                    </span>
                  </div>
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold mt-1 pl-1">
                    {numberToKorean(formData.downPayment || 0)}
                  </p>
                </div>

                {/* Divider */}
                <div className="hidden sm:block h-8 w-px bg-neutral-200 dark:bg-neutral-700 mx-2 shrink-0" />

                {/* Right slot - DatePicker */}
                <div className="flex-1 max-w-xs">
                  <div className="relative">
                    <DatePicker
                      selected={parseDate(formData.downPaymentDate)}
                      onChange={(date: Date | null) => {
                        const dateStr = date ? format(date, "yyyy-MM-dd") : "";
                        if (onDownPaymentDateChange) {
                          onDownPaymentDateChange(dateStr);
                          return;
                        }
                        const isActualChange = dateStr !== (formData.downPaymentDate || "");
                        const resolved = isActualChange
                          ? resolveDownPaymentStatusUpdate({
                              newDownPaymentDate: dateStr,
                              currentSeekerStatus: formData.status,
                              isLinkedSeeker: true,
                            })
                          : null;
                        setFormData({
                          ...formData,
                          downPaymentDate: dateStr,
                          isDownPaymentPaid: !!dateStr,
                          ...(resolved && resolved.seekerStatusChanged && resolved.nextSeekerStatus
                            ? { status: resolved.nextSeekerStatus, statusUpdatedAt: new Date().toISOString() }
                            : {}),
                        });
                      }}
                      dateFormat="yyyy-MM-dd"
                      locale="ko"
                      disabled={!canEditFee}
                      className="w-full text-xs p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl outline-none dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                      placeholderText="입금일자 선택"
                    />
                    {formData.downPaymentDate && (
                      <CheckCircle2
                        size={14}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-green-500"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Row: 항목별 금액 (itemizedFees) */}
              {(formData.itemizedFees || []).map((item: any, feeIdx: number) => {
                const isExpense = item.feeType === 'EXPENSE';
                const isReceivable = item.feeType === 'RECEIVABLE';
                const isRefund = item.feeType === 'REFUND';
                return (
                  <div key={item.id ? `${item.id}-${feeIdx}` : `fee-${feeIdx}`} className="space-y-4">
                    <div className="h-px bg-neutral-200/60 dark:bg-neutral-700/60" />
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-2 relative group">
                      <div className="w-full sm:w-64 shrink-0 flex items-center gap-2">
                        <div className={`h-2 w-2 rounded-full shrink-0 ${
                          isExpense
                            ? 'bg-rose-500'
                            : isReceivable
                            ? 'bg-red-500'
                            : isRefund
                            ? 'bg-amber-500'
                            : 'bg-blue-500'
                        }`} />
                        <span className={`text-[10px] w-16 text-center py-1 rounded-md border font-bold shrink-0 ${
                          isExpense
                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            : isReceivable
                            ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                            : isRefund
                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                        }`}>
                          {isExpense ? '지출/정산' : isReceivable ? '미수금' : isRefund ? '환불' : '수임료'}
                        </span>
                        <input
                          type="text"
                          disabled={!canEditFee}
                          placeholder={
                            isExpense
                              ? "지출 항목명"
                              : isReceivable
                              ? "미수금 항목명"
                              : isRefund
                              ? "환불 항목명"
                              : "수임료 항목명"
                          }
                          className={`flex-1 min-w-0 text-xs font-bold px-2.5 py-2 bg-white dark:bg-neutral-800 border rounded-xl outline-none focus:ring-2 transition-all disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50 ${
                            isExpense
                              ? 'border-rose-200 dark:border-rose-900/60 focus:ring-rose-500 text-rose-700 dark:text-rose-300'
                              : isReceivable
                              ? 'border-red-200 dark:border-red-900/60 focus:ring-red-500 text-red-700 dark:text-red-300'
                              : isRefund
                              ? 'border-amber-200 dark:border-amber-900/60 focus:ring-amber-500 text-amber-700 dark:text-amber-300'
                              : 'border-neutral-200 dark:border-neutral-700 focus:ring-blue-500 text-neutral-800 dark:text-neutral-200'
                          }`}
                          value={item.label || ""}
                          onChange={(e) =>
                            updateItemizedFeeItem(item.id, {
                              label: e.target.value,
                            })
                          }
                        />
                      </div>

                      <div className="flex-1 max-w-md">
                        <div className="relative">
                          <input
                            type="text"
                            disabled={!canEditFee}
                            className={`w-full p-3 pr-8 bg-white dark:bg-neutral-800 border rounded-xl focus:ring-2 outline-none font-bold text-sm dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50 ${
                              isExpense
                                ? 'border-rose-300 dark:border-rose-900/60 focus:ring-rose-500 text-rose-600 dark:text-rose-400'
                                : isReceivable
                                ? 'border-red-200 dark:border-red-900/60 focus:ring-red-500 text-red-600 dark:text-red-400'
                                : isRefund
                                ? 'border-amber-300 dark:border-amber-900/60 focus:ring-amber-500 text-amber-600 dark:text-amber-400'
                                : 'border-neutral-200 dark:border-neutral-700 focus:ring-blue-500'
                            }`}
                            value={formatWithCommas(Math.abs(item.amount || 0))}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => {
                              const val = parseCommas(e.target.value);
                              if (isNaN(val)) return;
                              updateItemizedFeeItem(item.id, { amount: Math.abs(val) });
                            }}
                            placeholder="0"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 text-sm font-bold">
                            원
                          </span>
                        </div>
                        <p className={`text-[10px] font-bold mt-1 pl-1 ${
                          isExpense
                            ? 'text-rose-600 dark:text-rose-400'
                            : isReceivable
                            ? 'text-red-600 dark:text-red-400'
                            : isRefund
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}>
                          {isExpense ? '지출/정산액: ' : isRefund ? '환불액: ' : ''}{numberToKorean(Math.abs(item.amount || 0))}
                        </p>
                      </div>

                      {/* Divider */}
                      <div className="hidden sm:block h-8 w-px bg-neutral-200 dark:bg-neutral-700 mx-2 shrink-0" />

                      {/* Right slot */}
                      <div className="flex-1 max-w-xs flex items-center gap-2">
                        <div className="relative flex-1">
                          <DatePicker
                            selected={parseDate(item.date)}
                            onChange={(date: Date | null) => {
                              const dateStr = date ? format(date, "yyyy-MM-dd") : "";
                              updateItemizedFeeItem(item.id, {
                                date: dateStr,
                              });
                            }}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            disabled={!canEditFee}
                            className="w-full text-xs p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl outline-none dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                            placeholderText={isExpense ? "지출일자 선택" : isRefund ? "환불일자 선택" : isReceivable ? "납부일자 선택" : "입금일자 선택"}
                          />
                          {item.date && (
                            <CheckCircle2
                              size={14}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-green-500"
                            />
                          )}
                        </div>
                        {canEditFee && (
                          <button
                            type="button"
                            onClick={() => removeItemizedFee(item.id)}
                            className="text-neutral-400 hover:text-red-500 p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all shrink-0"
                            title="항목 삭제"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                    {isExpense && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2 pl-0 sm:pl-4">
                        <div>
                          <label className="block text-[11px] font-bold text-rose-600 dark:text-rose-400 mb-1">
                            비용 부담자 <span className="text-rose-500">*</span>
                          </label>
                          <ExpensePayerSelect
                            users={users}
                            compact
                            disabled={!canEditFee}
                            expensePayerType={item.expensePayerType}
                            expensePayerId={item.expensePayerId}
                            expensePayerName={item.expensePayerName}
                            onChange={(next) =>
                              updateItemizedFeeItem(item.id, {
                                expensePayerType: next.expensePayerType,
                                expensePayerId: next.expensePayerId,
                                expensePayerName: next.expensePayerName,
                              })
                            }
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                            계좌 / 카드정보 <span className="font-normal">(선택)</span>
                          </label>
                          <input
                            type="text"
                            disabled={!canEditFee}
                            value={item.bankAccount || ""}
                            onChange={(e) =>
                              updateItemizedFeeItem(item.id, { bankAccount: e.target.value })
                            }
                            placeholder="예: 신한은행, 법인카드"
                            className="w-full text-xs px-2.5 py-2 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl outline-none focus:ring-2 focus:ring-rose-500 dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="h-px bg-neutral-200/60 dark:bg-neutral-700/60" />

              {/* Row: 잔금 */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-2 last:pb-0">
                <div className="w-full sm:w-64 shrink-0 flex items-center gap-2">
                  <div className="h-2 w-2 rounded-full bg-blue-600 shrink-0" />
                  <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200">잔금</span>
                </div>

                <div className="flex-1 max-w-md">
                  <div className="relative">
                    <input
                      type="text"
                      disabled={!canEditFee}
                      className="w-full p-3 pr-8 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-sm dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                      value={formatWithCommas(formData.balance)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const val = parseCommas(e.target.value);
                        if (isNaN(val)) return;
                        setFormData({ ...formData, balance: val });
                      }}
                      placeholder="0"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 text-sm font-bold">
                      원
                    </span>
                  </div>
                  <p className="text-[10px] text-blue-600 dark:text-blue-400 font-bold mt-1 pl-1">
                    {numberToKorean(formData.balance || 0)}
                  </p>
                </div>

                {/* Divider */}
                <div className="hidden sm:block h-8 w-px bg-neutral-200 dark:bg-neutral-700 mx-2 shrink-0" />

                {/* Right slot - DatePicker */}
                <div className="flex-1 max-w-xs">
                  <div className="relative">
                    <DatePicker
                      selected={parseDate(formData.balanceDate)}
                      onChange={(date: Date | null) => {
                        const dateStr = date ? format(date, "yyyy-MM-dd") : "";
                        setFormData({
                          ...formData,
                          balanceDate: dateStr,
                          isBalancePaid: !!dateStr,
                        });
                      }}
                      dateFormat="yyyy-MM-dd"
                      locale="ko"
                      disabled={!canEditFee}
                      className="w-full text-xs p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl outline-none dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                      placeholderText="입금일자 선택"
                    />
                    {formData.balanceDate && (
                      <CheckCircle2
                        size={14}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-green-500"
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* 연동 지출 아코디언 */}
      <LinkedExpenseAccordion
        taskId={formData.taskId}
        jobSeekerId={formData.id}
        managementNo={formData.managementNo}
        customerId={formData.customerId}
        itemizedFees={formData.itemizedFees}
        totalFee={formData.totalFee}
        downPayment={formData.downPayment}
        downPaymentDate={formData.downPaymentDate}
        isDownPaymentPaid={formData.isDownPaymentPaid}
        balance={formData.balance}
        balanceDate={formData.balanceDate}
        isBalancePaid={formData.isBalancePaid}
      />

      {/* 구직회사 연동 아코디언 (등록회사 검색 및 연동) */}
      <LinkedJobCompanyAccordion
        formData={formData}
        setFormData={setFormData}
        isReadOnly={isReadOnly || isViewMode}
      />

      {/* 연락 관리 및 연락 요망 일정 (주요 일정 위) */}
      {!isEmbedded && (
        <div className="pt-2">
          <ContactScheduleSection
            lastContactAt={formData.lastContactAt}
            nextContactDate={formData.nextContactDate}
            isContactRequired={formData.isContactRequired}
            onLastContactChange={(val) => setFormData((prev: any) => ({ ...prev, lastContactAt: val }))}
            onNextContactDateChange={(val) => setFormData((prev: any) => ({ ...prev, nextContactDate: val }))}
            onContactRequiredChange={(val) => setFormData((prev: any) => ({ ...prev, isContactRequired: val }))}
            isReadOnly={isReadOnly || isViewMode}
          />
        </div>
      )}

      {/* 7. 주요 일정 */}
      {!isEmbedded && (
        <section className="seeker-schedule-section space-y-4 pt-4 border-t border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-700 pb-2">
            <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2">
              <Calendar className="text-blue-500" size={20} /> 주요 일정
            </h4>
            <button
              type="button"
              onClick={addSchedule}
              title="일정 추가"
              aria-label="일정 추가"
              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
            >
              <Plus size={14} />
            </button>
          </div>

          <div className="space-y-3">
            {formData.schedules?.map((schedule: TaskSchedule, index: number) => (
              <div
                key={`${schedule.id}-${index}`}
                className={cn(
                  "seeker-schedule-card bg-neutral-50 dark:bg-neutral-800/60 p-4 rounded-2xl border border-neutral-200 dark:border-neutral-700 space-y-3 transition-all shadow-xs",
                  schedule.completed && "opacity-60 grayscale-[0.5]",
                )}
              >
                <div className="flex items-center gap-3">
                  <select
                    disabled={schedule.completed}
                    className="schedule-type-select w-32 shrink-0 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-neutral-100 dark:disabled:bg-neutral-900 text-neutral-800 dark:text-white shadow-xs"
                    value={schedule.type || "meeting"}
                    onChange={(e) =>
                      updateSchedule(
                        schedule.id,
                        "type",
                        e.target.value as any,
                      )
                    }
                  >
                    {Object.entries(SCHEDULE_TYPES).map(([val, label], sIdx) => (
                      <option key={`sched-type-${val}-${sIdx}`} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    disabled={schedule.completed}
                    type="text"
                    placeholder="일정 제목"
                    className="schedule-label-input flex-1 min-w-0 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-neutral-100 dark:disabled:bg-neutral-900 text-neutral-800 dark:text-white shadow-xs"
                    value={schedule.label || ""}
                    onChange={(e) =>
                      updateSchedule(
                        schedule.id,
                        "label",
                        e.target.value,
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => removeSchedule(schedule.id)}
                    className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg cursor-pointer transition-colors shrink-0"
                    title="일정 삭제"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 flex-1">
                    <div className="flex items-center gap-2">
                      <DatePicker
                        selected={parseDate(schedule.date)}
                        onChange={(date: Date | null) =>
                          updateSchedule(
                            schedule.id,
                            "date",
                            date ? format(date, "yyyy-MM-dd") : "",
                          )
                        }
                        disabled={schedule.completed}
                        dateFormat="yyyy-MM-dd"
                        locale="ko"
                        className="schedule-date-input w-32 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-neutral-100 dark:disabled:bg-neutral-900 text-neutral-800 dark:text-white shadow-xs"
                      />
                      {!schedule.isAllDay && (
                        <DatePicker
                          selected={schedule.time ? parseDate(`2000-01-01T${schedule.time}`) : null}
                          onChange={(date: Date | null) =>
                            updateSchedule(
                              schedule.id,
                              "time",
                              date
                                ? date
                                    .toTimeString()
                                    .split(" ")[0]
                                    .substring(0, 5)
                                : "",
                            )
                          }
                          showTimeSelect
                          showTimeSelectOnly
                          timeIntervals={15}
                          timeCaption="시간"
                          dateFormat="HH:mm"
                          disabled={schedule.completed}
                          locale="ko"
                          className="schedule-time-input w-24 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-neutral-100 dark:disabled:bg-neutral-900 text-neutral-800 dark:text-white shadow-xs"
                        />
                      )}
                    </div>
                    <label
                      className={cn(
                        "flex items-center gap-2 text-xs font-medium cursor-pointer text-neutral-500 dark:text-neutral-400 select-none",
                        schedule.completed && "pointer-events-none",
                      )}
                    >
                      <input
                        disabled={schedule.completed}
                        type="checkbox"
                        checked={schedule.isAllDay}
                        onChange={(e) =>
                          updateSchedule(
                            schedule.id,
                            "isAllDay",
                            e.target.checked,
                          )
                        }
                        className="w-4 h-4 rounded border-neutral-300 text-blue-600 shrink-0"
                      />
                      종일
                    </label>
                  </div>
                </div>

                <textarea
                  disabled={schedule.completed}
                  placeholder="메모를 입력하세요..."
                  className={cn(
                    "schedule-memo-input w-full bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500 min-h-[60px] resize-none disabled:bg-neutral-100 dark:disabled:bg-neutral-900 text-neutral-800 dark:text-white shadow-xs",
                    schedule.completed &&
                      "line-through text-neutral-400 dark:text-neutral-600",
                  )}
                  value={schedule.memo || ""}
                  onChange={(e) =>
                    updateSchedule(
                      schedule.id,
                      "memo",
                      e.target.value,
                    )
                  }
                />
              </div>
            ))}
            {(!formData.schedules || formData.schedules.length === 0) && (
              <p className="text-center py-4 text-sm text-neutral-400 italic">
                추가된 일정이 없습니다.
              </p>
            )}
          </div>
        </section>
      )}

      {/* 연동 업무 변경 모달 */}
      {isTaskLinkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-2xl w-full max-h-[85vh] shadow-2xl border border-neutral-200 dark:border-neutral-700 flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-neutral-200 dark:border-neutral-700 flex items-center justify-between bg-neutral-50/50 dark:bg-neutral-800/50">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-100 dark:bg-blue-900/40 rounded-xl text-blue-600 dark:text-blue-400">
                  <Link size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                    구직 외국인 연동 업무 변경
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    이 구직 외국인 카드와 수임료 및 진행상황을 동기화할 출입국 업무 카드를 선택합니다.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTaskLinkModalOpen(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              {relinkSuccessMsg && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                  <span>{relinkSuccessMsg}</span>
                </div>
              )}

              {/* 현재 연동 상태 */}
              <div className="px-3.5 py-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 flex items-center justify-between gap-2.5 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                  <span className="text-[11px] font-semibold text-blue-800 dark:text-blue-300 shrink-0">
                    현재 연동:
                  </span>
                  {((formData as any).taskSerialNumber || (formData as any).taskId) ? (
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="font-mono font-bold text-blue-600 dark:text-blue-400 shrink-0">
                        [{(formData as any).taskSerialNumber || (formData as any).taskId}]
                      </span>
                      <span className="font-medium text-neutral-800 dark:text-neutral-200 truncate">
                        {(formData as any).taskContent || '(업무 내용)'}
                      </span>
                    </div>
                  ) : (
                    <span className="text-neutral-400 italic">현재 연동된 업무가 없습니다.</span>
                  )}
                </div>
                {formData.totalFee !== undefined && formData.totalFee > 0 && (
                  <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-300 shrink-0 bg-white/80 dark:bg-neutral-800/80 px-2 py-0.5 rounded-md border border-blue-100/80 dark:border-blue-900/40">
                    수임료 {Number(formData.totalFee).toLocaleString()}원
                  </span>
                )}
              </div>

              {/* 검색창 및 동기화 옵션 (컴팩트 인라인 배치) */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    value={taskLinkSearch}
                    onChange={(e) => setTaskLinkSearch(e.target.value)}
                    placeholder="업무 일련번호(예: 2609170031), 업무명, 고객명으로 검색..."
                    className="w-full pl-8.5 pr-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-500 text-neutral-800 dark:text-white"
                  />
                </div>

                {/* 컴팩트 체크박스 옵션 */}
                <label
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer select-none transition-all shrink-0",
                    syncFeeWithSelectedTask
                      ? "bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 shadow-2xs"
                      : "bg-neutral-50 dark:bg-neutral-800/70 border-neutral-200 dark:border-neutral-700 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-750"
                  )}
                  title="체크 시 연동할 업무의 총 수임료, 계약금, 잔금을 구직 외국인 카드에 즉시 동기화합니다"
                >
                  <input
                    type="checkbox"
                    checked={syncFeeWithSelectedTask}
                    onChange={(e) => setSyncFeeWithSelectedTask(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                  />
                  <span className="whitespace-nowrap">수임료 정보 동기화</span>
                </label>
              </div>

              {/* 업무 목록 */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-neutral-500 dark:text-neutral-400 flex items-center justify-between">
                  <span>
                    {taskLinkSearch.trim() ? '검색된 업무 목록' : '연동 가능한 업무 목록'}
                  </span>
                  <span className="text-[11px] font-normal text-neutral-400">
                    원하는 업무의 [이 업무로 연동] 버튼을 클릭하세요
                  </span>
                </div>

                <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                  {candidateTasks.length === 0 ? (
                    <div className="py-8 text-center text-xs text-neutral-400 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl">
                      연동 가능한 업무가 없습니다. 상단 검색창에 일련번호(예: 2609170031)를 직접 입력해보세요.
                    </div>
                  ) : (
                    candidateTasks.map((t: any) => {
                      const isCurrent =
                        ((formData as any).taskSerialNumber && t.serialNumber === (formData as any).taskSerialNumber) ||
                        ((formData as any).taskId && t.id === (formData as any).taskId);

                      const formattedDate = t.createdAt
                        ? (typeof t.createdAt === 'string'
                            ? t.createdAt.slice(0, 10)
                            : t.createdAt?.toDate ? format(t.createdAt.toDate(), 'yyyy-MM-dd') : '')
                        : '';

                      return (
                        <div
                          key={t.id}
                          className={cn(
                            "p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                            isCurrent
                              ? "bg-blue-50/40 dark:bg-blue-950/20 border-blue-300 dark:border-blue-800"
                              : "bg-white dark:bg-neutral-800/70 border-neutral-200 dark:border-neutral-700 hover:border-blue-300 dark:hover:border-blue-700"
                          )}
                        >
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md font-mono font-bold text-xs bg-neutral-100 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-600">
                                {t.serialNumber || '번호 없음'}
                              </span>
                              <span className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                                {getTaskContentLabel(t.taskContent, t.customTaskContent) || '(업무 내용 없음)'}
                              </span>
                              {isCurrent && (
                                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                  현재 연동 중
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-3 text-xs text-neutral-500 dark:text-neutral-400 flex-wrap">
                              <span>고객: <strong>{t.customerName || '-'}</strong></span>
                              {t.totalFee !== undefined && (
                                <span>총 수임료: <strong className="text-blue-600 dark:text-blue-400">{Number(t.totalFee).toLocaleString()}원</strong></span>
                              )}
                              {t.downPayment !== undefined && t.downPayment > 0 && (
                                <span className="text-[11px]">계약금: {Number(t.downPayment).toLocaleString()}원</span>
                              )}
                              {t.balance !== undefined && t.balance > 0 && (
                                <span className="text-[11px]">잔금: {Number(t.balance).toLocaleString()}원</span>
                              )}
                              {t.status && (
                                <span
                                  className={cn(
                                    "text-[11px] font-semibold px-1.5 py-0.5 rounded",
                                    getTaskStatusBadgeColor(t.status)
                                  )}
                                >
                                  {t.status}
                                </span>
                              )}
                              {formattedDate && (
                                <span className="text-[11px] text-neutral-400">등록일: {formattedDate}</span>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center">
                            {isCurrent ? (
                              <button
                                type="button"
                                disabled
                                className="text-xs font-semibold text-neutral-400 bg-neutral-100 dark:bg-neutral-800 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 cursor-not-allowed"
                              >
                                연동 중
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isRelinkingTask}
                                onClick={() => handleSelectTaskToLink(t)}
                                className="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 rounded-lg transition-all shadow-xs cursor-pointer flex items-center gap-1 disabled:opacity-50"
                              >
                                {isRelinkingTask ? (
                                  <Loader2 size={13} className="animate-spin" />
                                ) : (
                                  <CheckCircle2 size={13} />
                                )}
                                <span>이 업무로 연동</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3.5 sm:p-4 border-t border-neutral-200 dark:border-neutral-700 bg-neutral-50/50 dark:bg-neutral-800/50 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setIsTaskLinkModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition-all cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {isCustomerSignatureModalOpen && formData.customerId && (() => {
        const linkedCust = (customers || []).find((c: Customer) => c.id === formData.customerId) || (matchedCustomerInfo?.id === formData.customerId ? matchedCustomerInfo : null);
        const signatureTargetCust: Customer = linkedCust || {
          id: formData.customerId,
          name: formData.name || "고객",
          nameKor: formData.nameKor || "",
          contact: formData.contact || "",
          email: formData.email || "",
          birthDate: formData.birthDate || "",
          gender: formData.gender || "male",
          type: "foreigner",
          activeSignature: (formData as any).activeSignature || null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        return (
          <CustomerSignatureModal
            customer={signatureTargetCust}
            isOpen={isCustomerSignatureModalOpen}
            onClose={() => setIsCustomerSignatureModalOpen(false)}
            onSuccess={(newSig) => {
              setFormData((prev: any) => ({
                ...prev,
                activeSignature: newSig,
              }));
            }}
          />
        );
      })()}

      {!isEmbedded && (
        <PointsCalculatorModal
          isOpen={Boolean(standalonePointsModal)}
          onClose={() => setStandalonePointsModal(null)}
          calculator={standalonePointsModal?.match.calculator || null}
          initialSwitches={standalonePointsModal?.match.switchOn}
          initialSelections={standalonePointsModal?.autoResult.selections}
          autoInfo={standalonePointsModal?.autoResult}
          onReloadAuto={
            standalonePointsModal
              ? () => {
                  const collected = collectPointsAutoInputs(null, formData);
                  const autoRes = buildAutoSelections(
                    standalonePointsModal.match.calculator,
                    collected
                  );
                  return {
                    selections: autoRes.selections,
                    switches: standalonePointsModal.match.switchOn,
                    autoInfo: autoRes,
                  };
                }
              : undefined
          }
          profile={effectiveProfile}
        />
      )}

    </div>
  );
}
