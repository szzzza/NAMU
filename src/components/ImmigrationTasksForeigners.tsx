import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Users, Plus, Search, Loader2, X, MapPin, Briefcase, Phone, CheckCircle2, Calendar, User, Trash2, GraduationCap, Building2, Edit2, Pencil, UserPlus, Sparkles, FileText, Save, Maximize2, Minimize2, ExternalLink, Folder, Upload, Image, FileCheck, AlertCircle, Paperclip, Eye, BookOpen, Coins, Link, RefreshCw } from 'lucide-react';
import { cn, parseDate, formatDate, formatPhoneNumber, formatRegistrationNumber, getCustomerDisplayName, numberToKorean, removeUndefinedDeep } from '../lib/utils';
import { collection, addDoc, getDocs, getDoc, query, orderBy, serverTimestamp, where, doc, updateDoc, deleteDoc, runTransaction, onSnapshot } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import SearchableSelect from './SearchableSelect';
import { Customer, JobSearchInfo, TaskSchedule, UserProfile } from '../types';
import { RolePermissionsMap, can, getMenuScope } from '../utils/menuPermissionUtils';
import DatePicker, { registerLocale } from 'react-datepicker';
import DaumPostcodeEmbed from 'react-daum-postcode';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useData } from '../contexts/DataContext';
import { getTestAccountUids, canSeeTestRecord } from '../utils/testAccount';
import { ensureJobSeekerFolder, ensureCustomerFolder, uploadFileToDrive, trashDriveFile, checkDriveStatus, ensureTaskFolderInDrive, getDriveFileStreamUrl } from '../services/googleApiService';
import { openAuthenticatedDriveFile } from '../utils/apiAuthClient';
import {
  openCustomerDocumentPreview,
  toPreviewItemFromFile,
  type SortablePreviewItem,
} from '../utils/documentPreviewSort';
import { subscribeUnifiedFiles, getUnifiedFiles, getUploadFileScopeAndKey, addUnifiedFile, removeUnifiedFile, replaceUnifiedFile, reconcileDriveFolder } from '../services/unifiedFileService';
import { parseBilingualName, mapDormitory } from '../utils/checklistOcrMapper';
import { mergeCustomerPayload } from '../utils/customerMatcher';
import { lookupExistingCustomerInFirestore } from '../services/customerLookupService';
import { syncFromJobSeeker } from '../utils/entitySync';
import {
  type SharedPersonSyncMeta,
  extractSharedPersonSnapshot,
  getChangedSharedPersonKeys,
} from '../utils/sharedPersonFields';
import { prepareImageForOcr } from '../utils/ocrImageResizer';
import {
  saveOrUpdateJobSeeker,
  generateJobSeekerManagementNo,
  formatUploadFailureToast,
  type FailedUploadFile,
} from '../services/jobSeekerRegistrationService';
import UploadLockOverlay from './common/UploadLockOverlay';
import { 
  getJobSeekerTypes, 
  JobSeekerTypeItem, 
  getFullStatusConfig, 
  getMatchedTaskStatus, 
  normalizeTaskStatus,
  resolveDownPaymentStatusUpdate,
  evaluateDownPaymentClear,
  type FullStatusConfig,
} from '../services/jobSeekerStatusMappingService';
import { syncJobSeekerStatusToTasks, syncJobSeekerToTasks, isDirectSeekerTaskLink } from '../services/jobSeekerTaskSyncService';
import { canCurrentUserEditPaymentDates, isOwnTaskScope } from '../utils/scopedFirestoreQuery';
import { callEntitySyncApi } from '../services/entitySyncApiClient';
import { getJobSeekerTemplateConfig } from '../services/jobSeekerTemplateConfigService';
import { findTemplateDocument } from '../services/pdfTemplateMappingService';
import Toast from './Toast';
import ConfirmModal from './ConfirmModal';
import { normalizeVisaType } from '../utils/visaNormalizer';
import { getTaskContentLabel } from '../utils/taskContentUtils';

import JobSeekerPdfAutoFillModal from './JobSeekerPdfAutoFillModal';
import JobSeekerListCard, { getSeekerStatus, getSeekerStatusBadgeStyle } from './JobSeekerListCard';
import { useFullStatusConfig } from '../hooks/useFullStatusConfig';
import { getJobSeekerStatusBadgeColor } from '../utils/statusColors';

export { getSeekerStatus, getSeekerStatusBadgeStyle };
const ForeignJobSeekerFormFields = React.lazy(() => import('./ForeignJobSeekerFormFields'));
const WorkChecklistUploadOcrModal = React.lazy(() => 
  import('./document-ocr/WorkChecklistUploadOcrModal').then(m => ({ default: m.WorkChecklistUploadOcrModal }))
);
const DocumentViewerModal = React.lazy(() => import('./DocumentViewerModal'));
const PhotoPreviewModal = React.lazy(() => 
  import('./PhotoPreviewModal').then(m => ({ default: m.PhotoPreviewModal }))
);

registerLocale('ko', ko);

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

export interface TaskFileRecord {
  id?: string;
  customerId?: string;
  taskId?: string;
  managementNo?: string;
  jobSeekerId?: string;
  driveFileId: string;
  driveFolderId: string;
  webViewLink: string;
  data?: string;
  category: string;
  name: string;
  size: number;
  type: string;
  uploadedById?: string;
  uploadedByName?: string;
  uploadedAt: string;
}

interface JobSeeker {
  id: string;
  customerId?: string;
  status?: string;
  
  // 헤더 및 관리정보
  fillDate?: string;
  height?: string;
  weight?: string;
  managementNo?: string;
  checklistNo?: string;

  // 인적사항
  name: string;
  nameKor?: string;
  registrationNumber?: string;
  birthDate?: string;
  gender?: string;
  nationality: string;
  contact: string;
  maritalStatus?: string; // 'married' | 'single'
  residence?: string;
  detailedResidence?: string;
  
  // 체류자격 및 학력/자격
  visaType: string;
  desiredVisaType?: string;
  visaExpiryDate?: string;
  jobSeekExpiryDate?: string;
  residencePeriod?: string;
  educationLevel?: string; // 'high' | 'bachelor' | 'master' | 'doctor'
  schoolName?: string;
  hasDriverLicense?: string; // 'yes' | 'no'
  certifications?: string;
  
  // 한국어 능력
  topikLevel?: string;
  kiipLevel?: string;
  koreanEvaluation?: string; // 'high' | 'mid' | 'low'
  annualIncome?: string;
  annualIncomePrevYear2?: string;

  reasonForLeaving?: string;
  experience?: ExperienceEntry[];
  manualExperience?: ExperienceEntry[];
  
  // 직전 근무처 (1)
  currentWorkplace?: string;
  currentManager?: string;
  currentWorkplaceContact?: string;
  currentJobDescription?: string;
  currentSalary?: string;
  currentWorkplaceAddress?: string;
  currentWorkplaceDetailAddress?: string;
  fourMajorInsurances?: string;
  mealsProvided?: string;
  dormitoryProvided?: string;
  workDaysPerWeek?: string;
  workHoursPerWeek?: string;
  shiftWork?: string;
  daysOff?: string;
  workPeriod?: string;
  totalExperienceInSameIndustry?: string;

  // 이전 근무처 목록 (동적 배열)
  prevWorkplaces?: PrevWorkplaceItem[];

  // 이전 근무처 (하위호환 단일 필드)
  prevWorkplace2Company?: string;
  prevWorkplace2Ceo?: string;
  prevWorkplace2Job?: string;
  prevWorkplace2Contact?: string;
  prevWorkplace2Period?: string;
  prevWorkplace2Salary?: string;
  prevWorkplace2Address?: string;
  prevWorkplace2DetailAddress?: string;
  prevWorkplace2ReasonForLeaving?: string;

  // 근무처 희망조건
  desiredJob1?: string;
  desiredJob2?: string;
  desiredJob3?: string;
  desiredJobNotes?: string;
  desiredLocation?: string;
  desiredSalary?: string;
  desiredBonus?: string;
  availableStartDate?: string;
  desiredWorkDaysPerWeek?: string;
  desiredWorkHoursPerWeek?: string;
  dayNightShift?: string; // 'day' | 'night' | 'none'
  shiftWorkPossible?: string;
  holidays?: string;

  // 상담 및 기타
  consultationDate?: string;
  consultant?: string;
  notes?: string;

  // 연동 계정 정보
  accounts?: {
    id: string;
    title?: string;
    username?: string;
    password?: string;
  }[];
  consent?: boolean;

  // 연동 업무 정보
  taskId?: string;
  taskSerialNumber?: string;
  taskContent?: string;

  // 연동 구직회사 정보
  targetJobId?: string;
  targetJobCompany?: string;
  targetJobTitle?: string;
  targetJobVisa?: string;
  targetJobLocation?: string;
  targetJobSalary?: string;
  targetJobContact?: string;
  targetJobAddress?: string;
  targetJobStatus?: string;
  targetJobDriveFolderId?: string;
  targetJobDriveFolderWebViewLink?: string;

  // 구글 드라이브 폴더 정보
  driveFolderId?: string;
  driveFolderName?: string;
  driveFolderWebViewLink?: string;

  // 수임료 정보
  totalFee?: number;
  downPayment?: number;
  downPaymentDate?: string;
  isDownPaymentPaid?: boolean;
  balance?: number;
  balanceDate?: string;
  isBalancePaid?: boolean;
  itemizedFees?: { id: string; label: string; amount: number; isPaid?: boolean; date?: string; feeType?: 'INCOME' | 'RECEIVABLE' | 'EXPENSE' | 'REFUND' | string; paymentMethod?: string; memo?: string; bankAccount?: string; expensePayerType?: 'COMPANY' | 'EMPLOYEE' | 'EXCLUDED' | ''; expensePayerId?: string; expensePayerName?: string; }[];

  statusUpdatedAt?: any;
  statusDate?: string;
  updatedAt?: any;
  createdAt: any;

  // 연락 관리
  lastContactAt?: string;
  nextContactDate?: string;
  isContactRequired?: boolean;
  isContactCompleted?: boolean;
}

export const JOB_SEEKER_STATUS_OPTIONS = [
  '등록',
  '진행',
  '면접',
  '서류',
  '완료(자사)',
  '완료(타사)',
  '보류'
] as const;

export const STATUS_TABS = [
  '전체',
  '등록',
  '진행',
  '면접',
  '서류',
  '완료(자사)',
  '완료(타사)',
  '보류'
] as const;

/**
 * Format date value (ISO string, YYYY-MM-DD, Timestamp, YYMMDD) to "YY.MM.DD"
 */
export const formatToYYMMDD = (val: any): string => {
  if (!val) return '';
  try {
    let d: Date | null = null;
    if (val instanceof Date) {
      d = val;
    } else if (typeof val === 'object' && typeof val.seconds === 'number') {
      d = new Date(val.seconds * 1000);
    } else if (typeof val === 'object' && typeof val.toDate === 'function') {
      d = val.toDate();
    } else if (typeof val === 'string') {
      const s = val.trim();
      // YYYY-MM-DD or YYYY.MM.DD or YYYY/MM/DD
      const matchFull = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
      if (matchFull) {
        const yy = matchFull[1].slice(2);
        const mm = matchFull[2].padStart(2, '0');
        const dd = matchFull[3].padStart(2, '0');
        return `${yy}.${mm}.${dd}`;
      }
      // YY-MM-DD or YY.MM.DD or YYMMDD
      const matchShort = s.match(/^(\d{2})[-./]?(\d{2})[-./]?(\d{2})/);
      if (matchShort && s.length <= 10 && !s.includes('T')) {
        return `${matchShort[1]}.${matchShort[2]}.${matchShort[3]}`;
      }
      const parsed = new Date(s);
      if (!isNaN(parsed.getTime())) {
        d = parsed;
      }
    } else if (typeof val === 'number') {
      d = new Date(val);
    }

    if (d && !isNaN(d.getTime())) {
      const yy = String(d.getFullYear()).slice(2);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yy}.${mm}.${dd}`;
    }
  } catch (e) {
    console.error('Failed to parse date to YY.MM.DD:', e);
  }
  return '';
};

/**
 * Extract the last status change date for a job seeker in "YY.MM.DD" format.
 */
export const getSeekerStatusDate = (seeker: Partial<JobSeeker> | any): string => {
  if (!seeker) return '';

  // 1. Explicit status update timestamp
  if (seeker.statusUpdatedAt) {
    const formatted = formatToYYMMDD(seeker.statusUpdatedAt);
    if (formatted) return formatted;
  }
  if (seeker.statusDate) {
    const formatted = formatToYYMMDD(seeker.statusDate);
    if (formatted) return formatted;
  }

  const st = getSeekerStatus(seeker);

  // 2. If status is '등록' (or default initial state), check registrationDate / fillDate / createdAt
  if (st === '등록') {
    if (seeker.registrationDate) {
      const formatted = formatToYYMMDD(seeker.registrationDate);
      if (formatted) return formatted;
    }
    if (seeker.fillDate) {
      const formatted = formatToYYMMDD(seeker.fillDate);
      if (formatted) return formatted;
    }
    if (seeker.createdAt) {
      const formatted = formatToYYMMDD(seeker.createdAt);
      if (formatted) return formatted;
    }
  } else {
    // Other statuses: if statusUpdatedAt was not tracked, fallback to updatedAt then registrationDate
    if (seeker.updatedAt) {
      const formatted = formatToYYMMDD(seeker.updatedAt);
      if (formatted) return formatted;
    }
    if (seeker.registrationDate) {
      const formatted = formatToYYMMDD(seeker.registrationDate);
      if (formatted) return formatted;
    }
    if (seeker.createdAt) {
      const formatted = formatToYYMMDD(seeker.createdAt);
      if (formatted) return formatted;
    }
  }

  // 3. Fallback: extract date from managementNo (e.g., "260806-101" -> "26.08.06")
  if (typeof seeker.managementNo === 'string') {
    const matchMgmt = seeker.managementNo.trim().match(/^(\d{2})(\d{2})(\d{2})/);
    if (matchMgmt) {
      return `${matchMgmt[1]}.${matchMgmt[2]}.${matchMgmt[3]}`;
    }
  }

  return '';
};

interface ImmigrationTasksForeignersProps {
  profile?: UserProfile;
  rolePermissionsMap?: RolePermissionsMap;
  embedded?: boolean;
  onRegisterJobSeeker?: () => boolean | void;
  onEditLinkedTask?: (
    taskId: string,
    options?: { initialTab?: 'task' | 'jobSeeker'; readOnly?: boolean }
  ) => boolean | void;
}

export default function ImmigrationTasksForeigners({
  profile,
  rolePermissionsMap,
  embedded = false,
  onRegisterJobSeeker,
  onEditLinkedTask,
}: ImmigrationTasksForeignersProps = {}) {
  const { 
    nationalities, 
    visaTypes, 
    users, 
    allUsers,
    customers: allContextCustomers, 
    tasks: allContextTasks,
    subscribeJobSeekers,
    jobSeekers: contextJobSeekers,
    templates
  } = useData();

  const canCreateSeeker = can(profile, 'immigration-tasks', 'create', { rolePermissionsMap });
  const canEditSeeker = can(profile, 'immigration-tasks', 'edit', { rolePermissionsMap });
  const canDeleteSeeker = can(profile, 'immigration-tasks', 'delete', { rolePermissionsMap });
  const canExportSeeker = can(profile, 'immigration-tasks', 'export', { rolePermissionsMap });
  const immigrationScope = getMenuScope(profile, 'immigration-tasks', { rolePermissionsMap });

  const testAccountUids = React.useMemo(() => getTestAccountUids(allUsers), [allUsers]);

  const findLinkedTaskForSeeker = (seeker: Partial<JobSeeker> | null | undefined) => {
    if (!seeker) return null;
    const activeTasks = (allContextTasks || []).filter((t) => !t.isDeleted);
    if (seeker.taskId) {
      const byId = activeTasks.find((t) => t.id === seeker.taskId);
      if (byId) return byId;
    }
    if (seeker.id) {
      const bySeekerId = activeTasks.find(
        (t) => t.foreignJobSeekerId === seeker.id || t.jobSeekerId === seeker.id
      );
      if (bySeekerId) return bySeekerId;
    }
    if (seeker.taskSerialNumber) {
      const bySerial = activeTasks.find((t) => t.serialNumber === seeker.taskSerialNumber);
      if (bySerial) return bySerial;
    }
    if (seeker.managementNo) {
      const byMgmt = activeTasks.find((t) => t.managementNo === seeker.managementNo);
      if (byMgmt) return byMgmt;
    }
    return null;
  };
  const [seekers, setSeekers] = useState<JobSeeker[]>(() => (contextJobSeekers || []) as JobSeeker[]);
  const [customers, setCustomers] = useState<Customer[]>(() => allContextCustomers || []);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeStatusTab, setActiveStatusTab] = useState<string>("전체");
  const [seekerTypeItems, setSeekerTypeItems] = useState<JobSeekerTypeItem[]>([]);

  // Context 캐시 변경 시 동기화
  useEffect(() => {
    if (Array.isArray(contextJobSeekers)) {
      setSeekers(contextJobSeekers as JobSeeker[]);
      setLoading(false);
    }
  }, [contextJobSeekers]);

  useEffect(() => {
    if (allContextCustomers && allContextCustomers.length > 0) {
      setCustomers(allContextCustomers);
    }
  }, [allContextCustomers]);

  const currentStatusOptions = React.useMemo(() => {
    const rawList = seekerTypeItems.length > 0
      ? seekerTypeItems.map(t => t.name)
      : (JOB_SEEKER_STATUS_OPTIONS as readonly string[]);
    const filtered = rawList.filter(name => name && name.trim() && name.trim() !== '전체');
    return Array.from(new Set(filtered.map(name => name.trim())));
  }, [seekerTypeItems]);

  const currentStatusTabs = React.useMemo(() => {
    return ['전체', ...currentStatusOptions];
  }, [currentStatusOptions]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPdfAutoFillModalOpen, setIsPdfAutoFillModalOpen] = useState(false);
  const [selectedPdfSeeker, setSelectedPdfSeeker] = useState<any>(null);
  const [selectedPdfTemplateKey, setSelectedPdfTemplateKey] = useState<string | undefined>(undefined);
  const [selectedPdfTemplateDoc, setSelectedPdfTemplateDoc] = useState<any>(null);
  const [pdfAutoFillMode, setPdfAutoFillMode] = useState<'auto' | 'manual'>('manual');
  const [toast, setToast] = useState<{ message: string; type?: 'success' | 'error' | 'info' } | null>(null);

  // 기존 등록된 구직자 데이터 중 체류자격 미표준화(예: E9 -> E-9, E74R -> E-7-4R) 문서 자동 보정 및 Firestore 저장
  const normalizedSeekerIdsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!seekers || seekers.length === 0 || !visaTypes || visaTypes.length === 0) return;

    seekers.forEach(async (seeker) => {
      if (!seeker.id || normalizedSeekerIdsRef.current.has(seeker.id)) return;

      const normVisa = normalizeVisaType(seeker.visaType, visaTypes);
      const normDesired = normalizeVisaType(seeker.desiredVisaType, visaTypes);
      const needsVisaUpdate = !!(seeker.visaType && normVisa && normVisa !== seeker.visaType);
      const needsDesiredUpdate = !!(seeker.desiredVisaType && normDesired && normDesired !== seeker.desiredVisaType);

      if (needsVisaUpdate || needsDesiredUpdate) {
        normalizedSeekerIdsRef.current.add(seeker.id);
        try {
          const updatePayload: Record<string, any> = {};
          if (needsVisaUpdate) updatePayload.visaType = normVisa;
          if (needsDesiredUpdate) updatePayload.desiredVisaType = normDesired;
          await updateDoc(doc(db, 'foreign_job_seekers', seeker.id), updatePayload);
          console.log(`[Auto-Normalize] 구직자 체류자격 표준화 자동 저장 (${seeker.name || seeker.id}):`, updatePayload);
        } catch (err) {
          console.warn('[Auto-Normalize] Seeker visa update error:', err);
        }
      }
    });
  }, [seekers, visaTypes]);

  const generateSerialNumber = async (type: string = "출입국(VISA)") => {
    const typeChar = "0"; // 출입국(VISA)
    const now = new Date();
    const year = now.getFullYear();
    const yy = String(year).slice(2);
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const dateStr = `${yy}${mm}${dd}`;

    const counterRef = doc(db, "counters", `tasks_${year}_${typeChar}`);
    let sequence = 1;

    try {
      await runTransaction(db, async (transaction) => {
        const counterDoc = await transaction.get(counterRef);
        if (counterDoc.exists()) {
          sequence = counterDoc.data().count + 1;
          transaction.update(counterRef, { count: sequence });
        } else {
          transaction.set(counterRef, { count: 1 });
        }
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `counters/tasks_${year}_${typeChar}`);
      try {
        const snap = await getDoc(counterRef);
        if (snap.exists()) {
          sequence = snap.data().count + 1;
        }
      } catch (innerErr) {
        sequence = Math.floor(Math.random() * 800) + 100;
      }
    }

    const seqStr = String(sequence).padStart(3, "0");
    return `${dateStr}${typeChar}${seqStr}`;
  };
  
  const initialFormState = {
    customerId: '',
    status: '등록',
    statusUpdatedAt: '',
    fillDate: '',
    height: '',
    weight: '',
    managementNo: '',
    checklistNo: '',

    name: '',
    nameKor: '',
    registrationNumber: '',
    birthDate: '',
    gender: 'male',
    nationality: '',
    contact: '',
    maritalStatus: '',
    residence: '',
    detailedResidence: '',

    visaType: '',
    desiredVisaType: '',
    visaExpiryDate: '',
    jobSeekExpiryDate: '',
    residencePeriod: '',
    educationLevel: '',
    schoolName: '',
    hasDriverLicense: '',
    certifications: '',

    topikLevel: '',
    kiipLevel: '',
    koreanEvaluation: '',
    annualIncome: '',
    annualIncomePrevYear2: '',
    reasonForLeaving: '',
    experience: [] as ExperienceEntry[],
    manualExperience: [] as ExperienceEntry[],
    
    currentWorkplace: '',
    currentManager: '',
    currentWorkplaceContact: '',
    currentJobDescription: '',
    currentSalary: '',
    currentWorkplaceAddress: '',
    currentWorkplaceDetailAddress: '',
    fourMajorInsurances: 'N',
    mealsProvided: '',
    dormitoryProvided: '',
    workDaysPerWeek: '',
    workHoursPerWeek: '',
    shiftWork: '',
    daysOff: '',
    workPeriod: '',
    totalExperienceInSameIndustry: '',

    prevWorkplaces: [
      {
        id: 'prev-1',
        companyName: '',
        ceo: '',
        job: '',
        contact: '',
        period: '',
        salary: '',
        address: '',
        detailAddress: '',
        reasonForLeaving: ''
      }
    ] as PrevWorkplaceItem[],

    prevWorkplace2Company: '',
    prevWorkplace2Ceo: '',
    prevWorkplace2Job: '',
    prevWorkplace2Contact: '',
    prevWorkplace2Period: '',
    prevWorkplace2Salary: '',
    prevWorkplace2Address: '',
    prevWorkplace2DetailAddress: '',
    prevWorkplace2ReasonForLeaving: '',
  
    desiredJob1: '',
    desiredJob2: '',
    desiredJob3: '',
    desiredJobNotes: '',
    desiredLocation: '',
    desiredSalary: '',
    desiredBonus: '',
    availableStartDate: '',
    desiredWorkDaysPerWeek: '',
    desiredWorkHoursPerWeek: '',
    dayNightShift: '',
    shiftWorkPossible: 'Y',
    holidays: '',
  
    consultationDate: '',
    consultant: '',
    notes: '',

    // 계정 정보
    accounts: [
      {
        id: 'acc-1',
        title: '',
        username: '',
        password: '',
      }
    ] as { id: string; title?: string; username?: string; password?: string }[],
    consent: false,

    driveFolderId: '',
    driveFolderName: '',
    driveFolderWebViewLink: '',

    // 수임료 정보
    totalFee: 0,
    downPayment: 0,
    downPaymentDate: '',
    isDownPaymentPaid: false,
    balance: 0,
    balanceDate: '',
    isBalancePaid: false,
    itemizedFees: [] as { id: string; label: string; amount: number; isPaid?: boolean; date?: string; feeType?: 'INCOME' | 'RECEIVABLE' | 'EXPENSE' | 'REFUND' | string; paymentMethod?: string; memo?: string; bankAccount?: string; expensePayerType?: 'COMPANY' | 'EMPLOYEE' | 'EXCLUDED' | ''; expensePayerId?: string; expensePayerName?: string; }[],

    // 주요 일정
    schedules: [] as TaskSchedule[],

    // 연락 관리
    lastContactAt: '',
    nextContactDate: '',
    isContactRequired: false,
    isContactCompleted: false,
  };

  type PostcodeTarget =
    | { type: 'residence' }
    | { type: 'currentWorkplace' }
    | { type: 'prevWorkplace'; index: number };

  const [formData, setFormData] = useState(initialFormState);
  const [initialSnapshot, setInitialSnapshot] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [saveUploadProgress, setSaveUploadProgress] = useState(0);
  const [saveHasFiles, setSaveHasFiles] = useState(false);
  const [failedUploadDetails, setFailedUploadDetails] = useState<FailedUploadFile[]>([]);
  const [isUnsavedCloseConfirmOpen, setIsUnsavedCloseConfirmOpen] = useState(false);
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const [postcodeTarget, setPostcodeTarget] = useState<PostcodeTarget | null>(null);

  const [isFeeEditing, setIsFeeEditing] = useState(false);

  const formatWithCommas = (num: number | undefined | null) => {
    if (num === undefined || num === null) return "";
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  };

  const parseCommas = (str: string) => {
    return Number(str.replace(/,/g, ""));
  };

  const addItemizedFee = () => {
    setFormData((prev) => {
      const newItem = {
        id: `fee-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        label: "",
        amount: 0,
        date: "",
        feeType: "INCOME" as const,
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
    updates: Partial<{ label: string; amount: number; isPaid?: boolean; date?: string; feeType?: string; memo?: string }>
  ) => {
    setFormData((prev) => {
      const updatedList = (prev.itemizedFees || []).map((item) =>
        item.id === id ? { ...item, ...updates } : item
      );
      const totalItemized = updatedList.filter((item: any) => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce(
        (sum, item) => sum + (item.amount || 0),
        0
      );
      const total = prev.totalFee || 0;
      const down = prev.downPayment || 0;
      return {
        ...prev,
        itemizedFees: updatedList,
        balance: Math.max(0, total - down - totalItemized),
      };
    });
  };

  const removeItemizedFee = (id: string) => {
    setFormData((prev) => {
      const updatedList = (prev.itemizedFees || []).filter((item) => item.id !== id);
      const totalItemized = updatedList.filter((item: any) => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce(
        (sum, item) => sum + (item.amount || 0),
        0
      );
      const total = prev.totalFee || 0;
      const down = prev.downPayment || 0;
      return {
        ...prev,
        itemizedFees: updatedList,
        balance: Math.max(0, total - down - totalItemized),
      };
    });
  };

  const liveStatusConfig = useFullStatusConfig();
  const statusConfigRef = React.useRef<FullStatusConfig | null>(liveStatusConfig);
  const downPaymentDateChangedRef = React.useRef<boolean>(false);
  const savedDownPaymentDateRef = React.useRef<string>('');
  const [pendingDepositRevertConfirm, setPendingDepositRevertConfirm] = useState<{
    source: 'submit' | 'fee';
  } | null>(null);

  useEffect(() => {
    downPaymentDateChangedRef.current = false;
    if (!isModalOpen) {
      setPendingDepositRevertConfirm(null);
    }
  }, [isModalOpen]);

  useEffect(() => {
    statusConfigRef.current = liveStatusConfig;
    if (liveStatusConfig.seekerTypes.length > 0) {
      setSeekerTypeItems(liveStatusConfig.seekerTypes);
    }
  }, [liveStatusConfig]);

  const handleDownPaymentDateChange = (dateStr: string) => {
    const prevDate = (formData.downPaymentDate || '').trim();
    const nextDate = (dateStr || '').trim();
    const isActualChange = nextDate !== prevDate;
    if (isActualChange) {
      downPaymentDateChangedRef.current = true;
    }

    const linkedTask = (allContextTasks || []).find((t) => isDirectSeekerTaskLink(formData as any, t));
    const resolved = isActualChange
      ? resolveDownPaymentStatusUpdate({
          newDownPaymentDate: nextDate,
          currentTaskStatus: linkedTask?.status,
          currentContractDate: linkedTask?.contractDate,
          currentSeekerStatus: formData.status,
          isLinkedSeeker: true,
          mappings: statusConfigRef.current?.mappings,
        })
      : null;

    setFormData((prev) => ({
      ...prev,
      downPaymentDate: nextDate,
      isDownPaymentPaid: !!nextDate,
      ...(resolved && resolved.seekerStatusChanged && resolved.nextSeekerStatus
        ? { status: resolved.nextSeekerStatus, statusUpdatedAt: new Date().toISOString() }
        : {}),
    }));
  };

  const handleSaveFee = async (depositClearDecision?: 'revert' | 'keep') => {
    if (!canEditSeeker) {
      setToast({ message: '구직자 정보를 수정할 권한이 없습니다.', type: 'error' });
      return;
    }
    const seekerId = (formData as any).id;
    if (!seekerId) return;
    const missingExpensePayer = (formData.itemizedFees || []).find(
      (item: any) =>
        item.feeType === 'EXPENSE' &&
        item._isNewExpense &&
        (!item.expensePayerType || (item.expensePayerType === 'EMPLOYEE' && !item.expensePayerId))
    );
    if (missingExpensePayer) {
      setToast({ message: '신규 지출/정산 항목의 비용 부담자를 선택해주세요.', type: 'error' });
      return;
    }

    const matchedTask = (allContextTasks || []).find(t =>
      isDirectSeekerTaskLink({ ...(formData as any), id: seekerId }, t)
    );
    const clearEval = evaluateDownPaymentClear({
      savedDownPaymentDate: savedDownPaymentDateRef.current,
      nextDownPaymentDate: formData.downPaymentDate,
      currentTaskStatus: matchedTask?.status,
      currentContractDate: matchedTask?.contractDate,
      currentSeekerStatus: formData.status,
      isLinkedSeeker: true,
      mappings: statusConfigRef.current?.mappings,
    });

    if (clearEval.needsConfirm && !depositClearDecision) {
      setPendingDepositRevertConfirm({ source: 'fee' });
      return;
    }

    const clearAction: 'revert' | 'keep' | undefined = clearEval.isClearedFromSaved
      ? (depositClearDecision || (clearEval.shouldAutoRevert ? 'revert' : 'keep'))
      : undefined;

    try {
      const cleanedItemizedFees = (formData.itemizedFees || []).map((item: any) => {
        const { _isNewExpense, ...rest } = item;
        return rest;
      });
      const existingSeeker = seekers.find((s) => s.id === seekerId);
      const effectiveSeekerStatus = clearAction === 'revert' ? '등록' : formData.status;
      const statusChanged =
        clearAction === 'revert'
          ? effectiveSeekerStatus !== existingSeeker?.status
          : clearAction === 'keep'
            ? false
            : downPaymentDateChangedRef.current &&
              Boolean(effectiveSeekerStatus) &&
              effectiveSeekerStatus !== existingSeeker?.status;

      const feeUpdates: Record<string, any> = {
        totalFee: formData.totalFee || 0,
        downPayment: formData.downPayment || 0,
        downPaymentDate: clearAction ? '' : (formData.downPaymentDate || ''),
        isDownPaymentPaid: clearAction ? false : !!formData.downPaymentDate,
        balance: formData.balance || 0,
        balanceDate: formData.balanceDate || '',
        isBalancePaid: !!formData.balanceDate,
        itemizedFees: cleanedItemizedFees,
        ...(statusChanged
          ? { status: effectiveSeekerStatus, statusUpdatedAt: new Date().toISOString() }
          : {}),
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'foreign_job_seekers', seekerId), feeUpdates);
      setSeekers(prev => prev.map(s => s.id === seekerId ? { ...s, ...feeUpdates } : s));
      if (clearAction === 'revert' && formData.status !== '등록') {
        setFormData((prev) => ({
          ...prev,
          status: '등록',
          downPaymentDate: '',
          isDownPaymentPaid: false,
        }));
      }

      const currentTaskId = (formData as any).taskId || matchedTask?.id;

      // Sync fee to linked task & customer
      await syncFromJobSeeker({
        ...formData,
        ...feeUpdates,
        downPaymentDateChanged: downPaymentDateChangedRef.current,
        ...(clearAction
          ? {
              downPaymentClearAction: clearAction,
              clearedDownPaymentDate: clearEval.clearedDate,
            }
          : {}),
        id: seekerId,
        customerId: formData.customerId,
        managementNo: formData.managementNo,
        taskId: currentTaskId,
        name: formData.name,
        sharedPersonSyncMeta: {
          mode: 'existing-source' as const,
          changedKeys: [],
          allowClearing: false,
          skipNameOverwrite: true,
        },
      });

      if (!clearAction && statusChanged && effectiveSeekerStatus) {
        try {
          await syncJobSeekerStatusToTasks(
            { ...formData, id: seekerId, taskId: currentTaskId, status: effectiveSeekerStatus },
            effectiveSeekerStatus
          );
        } catch (stErr) {
          console.warn('Failed to sync seeker status on fee save:', stErr);
        }
      }

      savedDownPaymentDateRef.current = clearAction ? '' : (formData.downPaymentDate || '').trim();
      downPaymentDateChangedRef.current = false;
      setIsFeeEditing(false);
      setToast({ message: '수임료 정보가 연동된 업무카드와 함께 성공적으로 저장되었습니다.', type: 'success' });
    } catch (err) {
      console.error('Failed to save fee:', err);
      setToast({ message: '수임료 정보 저장에 실패했습니다.', type: 'error' });
    }
  };

  const handleOpenPostcode = (target: PostcodeTarget) => {
    setPostcodeTarget(target);
    setIsPostcodeOpen(true);
  };
  const [isViewMode, setIsViewMode] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  
  // 새로 선택된 파일 states
  const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
  const [passportFile, setPassportFile] = useState<File | null>(null);
  const [arcFrontFile, setArcFrontFile] = useState<File | null>(null);
  const [arcBackFile, setArcBackFile] = useState<File | null>(null);
  const [arcFile, setArcFile] = useState<File | null>(null);
  const [checklistFile, setChecklistFile] = useState<File | null>(null);
  const [commonFiles, setCommonFiles] = useState<File[]>([]);
  const [additionalFiles, setAdditionalFiles] = useState<{ file: File; name: string }[]>([]);

  // 서버/DB에서 조회된 기존 task_files 목록
  const [existingFiles, setExistingFiles] = useState<TaskFileRecord[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [uploadStatusMsg, setUploadStatusMsg] = useState<string>('');
  const [isDeletingSeeker, setIsDeletingSeeker] = useState(false);

  // 서류/첨부파일 추가 여부 감지
  const hasFilesChanged = !!(
    profilePhotoFile ||
    passportFile ||
    arcFile ||
    arcFrontFile ||
    arcBackFile ||
    checklistFile ||
    (additionalFiles && additionalFiles.length > 0) ||
    (commonFiles && commonFiles.length > 0)
  );

  // 폼 필드(수임료, 일정, 인적사항 등) 수정 여부 감지
  const isFormDirty = React.useMemo(() => {
    if (!isModalOpen) return false;
    if (!(formData as any).id) return true; // 신규 등록 모드는 항상 등록 가능
    if (!initialSnapshot) return false;
    try {
      return JSON.stringify(formData) !== initialSnapshot;
    } catch {
      return false;
    }
  }, [formData, initialSnapshot, isModalOpen]);

  // 수정사항이 있을 때만 true
  const hasChanges = isFormDirty || hasFilesChanged;

  const [isChecklistOcrModalOpen, setIsChecklistOcrModalOpen] = useState(false);
  const [isDriveConnected, setIsDriveConnected] = useState<boolean>(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);

  // 프로필 사진 라이트박스 모달 및 파일 매핑
  const [previewPhotoData, setPreviewPhotoData] = useState<{ url: string; title?: string; subtitle?: string } | null>(null);

  // 첨부파일 문서 미리보기 모달 State
  const [previewViewerFiles, setPreviewViewerFiles] = useState<any[] | null>(null);

  const handleOpenSeekerDocumentsPreview = async (
    seeker: any,
    photoData?: { url: string; title?: string; subtitle?: string }
  ) => {
    let linkedFiles: any[] = [];
    try {
      linkedFiles = await getUnifiedFiles({
        jobSeekerId: seeker?.id,
        customerId: seeker?.customerId,
        managementNo: seeker?.managementNo,
      });
    } catch (err) {
      console.warn('Failed to fetch seeker documents for preview:', err);
    }

    const items: SortablePreviewItem[] = linkedFiles
      .filter(
        (f) =>
          f &&
          f.status !== 'archived' &&
          f.isArchived !== true &&
          (f.driveFileId || f.webViewLink || f.url || f.data)
      )
      .map((f) => toPreviewItemFromFile(f));

    if (photoData?.url) {
      const hasPhotoItem = items.some((it) => {
        const label = `${it.category || ''} ${it.name || ''}`.toLowerCase();
        return (
          label.includes('프로필') ||
          label.includes('증명사진') ||
          label.includes('표준규격사진') ||
          label.includes('여권사진') ||
          label.includes('여권 사진') ||
          (it.url && it.url === photoData.url) ||
          (it.driveFileId && photoData.url.includes(it.driveFileId))
        );
      });
      if (!hasPhotoItem) {
        items.unshift(
          toPreviewItemFromFile({
            key: `profile-photo:${seeker?.id || seeker?.customerId || 'seeker'}`,
            name: photoData.title || `${seeker?.nameKor || seeker?.name || '구직자'} 프로필 사진`,
            subtitle: photoData.subtitle,
            url: photoData.url,
            category: '프로필사진',
            mimeType: 'image/jpeg',
          })
        );
      }
    }

    if (items.length > 0) {
      openCustomerDocumentPreview(items, 0);
    } else if (photoData?.url) {
      setPreviewPhotoData(photoData);
    }
  };

  const handleOpenFilePreview = (fileItem: any) => {
    if (!fileItem) return;
    const items = existingFiles.map((f) => toPreviewItemFromFile(f));
    const target = toPreviewItemFromFile(fileItem);
    const exists = items.some(
      (it) =>
        (target.key && it.key === target.key) ||
        (target.driveFileId && it.driveFileId === target.driveFileId) ||
        (target.url && it.url === target.url)
    );
    openCustomerDocumentPreview(exists ? items : [target, ...items], target);
  };

  const handleDriveSync = async () => {
    if (isSyncingDrive) return;
    setIsSyncingDrive(true);
    let successCount = 0;
    let addedFiles: string[] = [];
    let deletedFiles: string[] = [];
    let renamedFiles: string[] = [];
    let errorMsgs: string[] = [];

    try {
      const jobSeekerId = (formData as any).id || (formData as any).foreignJobSeekerId || '';
      const customerId = formData.customerId || '';
      const managementNo = formData.managementNo || '';
      const taskId = (formData as any).taskId || '';

      const context = {
        customerId,
        jobSeekerId,
        taskId,
        managementNo
      };

      // 0. Ensure & Update Job Seeker Folder Name
      if (customerId || managementNo) {
        try {
          const jsRes = await ensureJobSeekerFolder(customerId, managementNo, {
            name: formData.name,
            nameKor: formData.nameKor,
            contact: formData.contact,
          });
          if (jsRes?.driveFolderId) {
            formData.driveFolderId = jsRes.driveFolderId;
          }
        } catch (e) {
          console.warn('ensureJobSeekerFolder sync failed:', e);
        }
      }

      // 1. Sync Job Seeker Folder
      if (formData.driveFolderId) {
        try {
          const res = await reconcileDriveFolder(
            formData.driveFolderId,
            'JOB_SEEKER',
            context
          );
          addedFiles.push(...res.added);
          deletedFiles.push(...res.deleted);
          renamedFiles.push(...res.renamed);
          errorMsgs.push(...res.errors);
          successCount++;
        } catch (err: any) {
          console.error('Job seeker drive sync error:', err);
          errorMsgs.push(`구직자 폴더 동기화 실패: ${err.message}`);
        }
      }

      // 2. Sync Customer Common Folders (if customerId is present)
      if (customerId) {
        try {
          const custFolders = await ensureCustomerFolder(customerId, {
            name: formData.name,
            nameKor: formData.nameKor,
            contact: formData.contact,
          });
          if (custFolders?.subfolders) {
            const syncedFolderIds = new Set<string>();
            const subfolderEntries: Array<{ id: string; category: string }> = [
              { id: custFolders.subfolders.common, category: '공통서류' },
              { id: custFolders.subfolders.passport, category: '여권' },
              { id: custFolders.subfolders.alien_registration_card, category: '외국인등록증' },
              { id: custFolders.subfolders.etc, category: '기타' },
            ];

            for (const item of subfolderEntries) {
              if (item.id && !syncedFolderIds.has(item.id)) {
                syncedFolderIds.add(item.id);
                const res = await reconcileDriveFolder(
                  item.id,
                  'CUSTOMER',
                  context,
                  item.category
                );
                addedFiles.push(...res.added);
                deletedFiles.push(...res.deleted);
                renamedFiles.push(...res.renamed);
                errorMsgs.push(...res.errors);
              }
            }
            successCount++;
          }
        } catch (err: any) {
          console.error('Customer folder drive sync error:', err);
          errorMsgs.push(`고객 공통폴더 동기화 실패: ${err.message}`);
        }
      }

      let summaryText = '구글 드라이브 동기화가 완료되었습니다.\n';
      if (addedFiles.length > 0) {
        summaryText += `\n📥 새로 감지되어 추가된 파일 (${addedFiles.length}개):\n- ${addedFiles.join('\n- ')}`;
      }
      if (deletedFiles.length > 0) {
        summaryText += `\n\n⚠️ 드라이브에서 직접 삭제/이동된 파일 (${deletedFiles.length}개)을 감지하고 상태를 '삭제됨'으로 조정했습니다:\n- ${deletedFiles.join('\n- ')}`;
      }
      if (renamedFiles.length > 0) {
        summaryText += `\n\n✏️ 이름이 변경된 파일 (${renamedFiles.length}개)의 파일명을 최신으로 갱신했습니다:\n- ${renamedFiles.join('\n- ')}`;
      }
      if (addedFiles.length === 0 && deletedFiles.length === 0 && renamedFiles.length === 0) {
        summaryText += '\n변경사항이 없습니다. 모든 파일이 구글 드라이브와 완벽하게 일치합니다.';
      }
      if (errorMsgs.length > 0) {
        summaryText += `\n\n⚠️ 일부 경고/오류가 있습니다:\n- ${errorMsgs.join('\n- ')}`;
      }

      alert(summaryText);
    } catch (e: any) {
      console.error('Drive Sync Handler Error:', e);
      alert(`동기화 중 오류가 발생했습니다: ${e.message}`);
    } finally {
      setIsSyncingDrive(false);
    }
  };

  useEffect(() => {
    checkDriveStatus().then(connected => {
      setIsDriveConnected(connected);
    });
  }, [isModalOpen]);

  const loadExistingFiles = async (managementNo?: string, customerId?: string, jobSeekerId?: string, taskId?: string) => {
    if (!managementNo && !customerId && !jobSeekerId && !taskId) {
      setExistingFiles([]);
      return;
    }
    setLoadingFiles(true);
    try {
      const files = await getUnifiedFiles({ managementNo, customerId, jobSeekerId, taskId });
      const activeFiles = (files || []).filter(
        (f: any) => f?.status !== 'archived' && f?.isArchived !== true
      );
      setExistingFiles(activeFiles as any);
    } catch (err) {
      console.error('Failed to load existing files:', err);
      setExistingFiles([]);
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    if (!isModalOpen) {
      setExistingFiles([]);
      return;
    }

    const jobSeekerId = (formData as any).id || (formData as any).foreignJobSeekerId || '';
    const managementNo = formData.managementNo || '';
    const customerId = formData.customerId || '';
    const taskId = (formData as any).taskId || '';

    if (!jobSeekerId && !managementNo && !customerId && !taskId) {
      setExistingFiles([]);
      return;
    }

    setLoadingFiles(true);
    const unsubscribe = subscribeUnifiedFiles(
      {
        jobSeekerId,
        managementNo,
        customerId,
        taskId
      },
      (files) => {
        const activeFiles = (files || []).filter(
          (f: any) => f?.status !== 'archived' && f?.isArchived !== true
        );
        setExistingFiles(activeFiles as any);
        setLoadingFiles(false);
      },
      (err) => {
        console.error('Error subscribing to unified files:', err);
        setLoadingFiles(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [
    isModalOpen,
    (formData as any).id,
    (formData as any).foreignJobSeekerId,
    formData.managementNo,
    formData.customerId,
    (formData as any).taskId
  ]);

  const handleDeleteSingleFile = async (fileRecord: TaskFileRecord) => {
    if (!canDeleteSeeker) {
      setToast({ message: '첨부파일을 삭제할 권한이 없습니다.', type: 'error' });
      return;
    }
    const targetId = fileRecord.id || fileRecord.driveFileId;
    if (!targetId) return;

    setDeletingFileId(targetId);
    try {
      // Optimistic UI update so it immediately disappears from UI
      setExistingFiles(prev => prev.filter(f => {
        if (fileRecord.id && f.id === fileRecord.id) return false;
        if (fileRecord.driveFileId && f.driveFileId === fileRecord.driveFileId) return false;
        return true;
      }));

      await removeUnifiedFile(targetId);
    } catch (err) {
      console.error('Failed to delete/trash file:', err);
    } finally {
      setDeletingFileId(null);
    }
  };

  const handleDeleteJobSeeker = async (seeker: JobSeeker) => {
    if (!canDeleteSeeker) {
      alert('구직자 정보를 삭제할 권한이 없습니다.');
      return;
    }
    if (!window.confirm(`[${seeker.name}] 구직자 정보를 삭제하시겠습니까?\n\n※ 구직자 관리번호 전용 드라이브 폴더(${seeker.managementNo || ''})만 휴지통으로 이동되며, 고객 공통서류 및 고객카드는 안전하게 보존됩니다.`)) {
      return;
    }
    setIsDeletingSeeker(true);
    try {
      // 1. 관리번호 드라이브 폴더 휴지통 이동 (고객 상위 폴더 및 공통서류는 유지)
      if (seeker.driveFolderId) {
        try {
          await trashDriveFile(seeker.driveFolderId);
        } catch (driveErr) {
          console.warn('Failed to trash job seeker drive folder:', driveErr);
        }
      }

      // 2. foreign_job_seekers 문서 삭제
      if (seeker.id) {
        await deleteDoc(doc(db, 'foreign_job_seekers', seeker.id));
      }

      // 3. 연관 task_files 삭제 (관리번호 기준)
      if (seeker.managementNo) {
        try {
          const q = query(collection(db, 'task_files'), where('managementNo', '==', seeker.managementNo));
          const snap = await getDocs(q);
          for (const d of snap.docs) {
            await removeUnifiedFile(d.id);
          }
        } catch (tfErr) {
          console.warn('Failed to cleanup task_files for job seeker:', tfErr);
        }
      }

      alert(`[${seeker.name}] 구직자 정보가 삭제되었습니다.`);
      setIsModalOpen(false);
      fetchSeekers();
    } catch (err) {
      console.error('Failed to delete job seeker:', err);
      alert('구직자 삭제 중 오류가 발생했습니다.');
    } finally {
      setIsDeletingSeeker(false);
    }
  };

  const handleChecklistOcrApply = (data: {
    customerUpdates: Partial<Customer>;
    jobSearchInfoUpdates: Partial<JobSearchInfo>;
    rawOcrData: Record<string, string>;
    file?: File | null;
  }) => {
    const { customerUpdates, jobSearchInfoUpdates, rawOcrData, file } = data;
    if (file) {
      setChecklistFile(file);
    }

    // 외국인등록번호 추출
    const regNum = customerUpdates.registrationNumber || rawOcrData.registrationNumber || '';

    // 외국인등록번호로부터 생년월일 추출 (예: 880701-5200047 -> 1988-07-01)
    let extractedBirthDate = '';
    if (regNum) {
      const regClean = regNum.replace(/[^0-9]/g, '');
      if (regClean.length >= 6) {
        const yy = parseInt(regClean.substring(0, 2), 10);
        const mm = regClean.substring(2, 4);
        const dd = regClean.substring(4, 6);
        const currentYear = new Date().getFullYear();
        const currentYY = currentYear % 100;
        const fullYear = (yy >= 0 && yy <= currentYY) ? 2000 + yy : 1900 + yy;
        extractedBirthDate = `${fullYear}-${mm}-${dd}`;
      }
    }

    // 체류만료일 및 체류기간 추출 (예: 2022.08.25 ~ 2027.06.25 -> 2027-06-25)
    let extractedVisaExpiryDate = '';
    const stayPeriodSource = jobSearchInfoUpdates.residencePeriod || rawOcrData.stayPeriod;
    if (stayPeriodSource) {
      const parts = stayPeriodSource.split(/~|-|to/i);
      if (parts.length > 1) {
        const m = parts[1].match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
        if (m) {
          extractedVisaExpiryDate = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        }
      }
    }

    // 경력사항 구성
    const experiences: ExperienceEntry[] = [];
    if (jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name) {
      experiences.push({
        startDate: jobSearchInfoUpdates.prevWorkplace1?.startDate || '',
        endDate: jobSearchInfoUpdates.prevWorkplace1?.endDate || '',
        jobTitle: jobSearchInfoUpdates.prevWorkplace1?.jobRole || rawOcrData.prevCompany1_job || '',
        companyName: jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name || '',
      });
    }
    if (jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name) {
      experiences.push({
        startDate: jobSearchInfoUpdates.prevWorkplace2?.startDate || '',
        endDate: jobSearchInfoUpdates.prevWorkplace2?.endDate || '',
        jobTitle: jobSearchInfoUpdates.prevWorkplace2?.jobRole || rawOcrData.prevCompany2_job || '',
        companyName: jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name || '',
      });
    }

    // 식사제공 문자열
    let mealsStr = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.mealsProvided) {
      const m = jobSearchInfoUpdates.desiredJobConditions.mealsProvided;
      const items = [];
      if (m.breakfast) items.push('조식');
      if (m.lunch) items.push('중식');
      if (m.dinner) items.push('석식');
      mealsStr = items.join('/');
    } else if (rawOcrData.mealsProvided) {
      mealsStr = rawOcrData.mealsProvided;
    }

    // 기숙사 문자열
    let dormStr = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.dormitoryStatus) {
      dormStr = jobSearchInfoUpdates.desiredJobConditions.dormitoryStatus === 'yes' ? 'O' : (jobSearchInfoUpdates.desiredJobConditions.dormitoryStatus === 'no' ? 'X' : '관계없음');
    } else if (rawOcrData.dormitory) {
      const d = mapDormitory(rawOcrData.dormitory);
      dormStr = d === 'yes' ? 'O' : (d === 'no' ? 'X' : (d === 'none' ? '관계없음' : rawOcrData.dormitory));
    }

    // 휴무 문자열
    let daysOffStr = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.holidays) {
      const h = jobSearchInfoUpdates.desiredJobConditions.holidays;
      const items = [];
      if (h.sunday) items.push('일요일');
      if (h.weeklySaturday) items.push('매주 토요일');
      if (h.biweeklySaturday) items.push('격주 토요일');
      if (h.holiday) items.push('공휴일');
      if (h.other) items.push(h.other);
      daysOffStr = items.join(', ');
    } else if (rawOcrData.holidayPreference) {
      daysOffStr = rawOcrData.holidayPreference;
    }

    // TOPIK / KIIP 등급 정규화
    let topik = '';
    if (jobSearchInfoUpdates.koreanLevel?.topik) {
      const d = jobSearchInfoUpdates.koreanLevel.topik.replace(/[^1-6]/g, '');
      if (d) topik = d.charAt(0);
    } else if (rawOcrData.koreanTopik) {
      const d = rawOcrData.koreanTopik.replace(/[^1-6]/g, '');
      if (d) topik = d.charAt(0);
    }

    let kiip = '';
    if (jobSearchInfoUpdates.koreanLevel?.kiip) {
      const d = jobSearchInfoUpdates.koreanLevel.kiip.replace(/[^1-5]/g, '');
      if (d) kiip = d.charAt(0);
    } else if (rawOcrData.koreanKiip) {
      const d = rawOcrData.koreanKiip.replace(/[^1-5]/g, '');
      if (d) kiip = d.charAt(0);
    }

    // 학력 정규화
    let eduLevel = jobSearchInfoUpdates.educationLevel || '';
    if (!eduLevel && rawOcrData.educationLevel) {
      if (rawOcrData.educationLevel.includes('박사')) eduLevel = 'doctor';
      else if (rawOcrData.educationLevel.includes('석사')) eduLevel = 'master';
      else if (rawOcrData.educationLevel.includes('전문학사') || rawOcrData.educationLevel.includes('전문대')) eduLevel = 'associate';
      else if (rawOcrData.educationLevel.includes('학사') || rawOcrData.educationLevel.includes('대학')) eduLevel = 'bachelor';
      else if (rawOcrData.educationLevel.includes('고졸') || rawOcrData.educationLevel.includes('고등')) eduLevel = 'high';
    }

    // 운전면허
    let driverLic = jobSearchInfoUpdates.hasDriverLicense || '';
    if (!driverLic && rawOcrData.driverLicense) {
      driverLic = (rawOcrData.driverLicense.includes('유') || rawOcrData.driverLicense.includes('O')) ? 'yes' : 'no';
    }

    // 결혼여부
    let mStatus = jobSearchInfoUpdates.maritalStatus || '';
    if (!mStatus && rawOcrData.maritalStatus) {
      mStatus = (rawOcrData.maritalStatus.includes('결혼') || rawOcrData.maritalStatus.includes('기혼')) ? 'married' : 'single';
    }

    // 한국어 종합평가
    let kEval = jobSearchInfoUpdates.koreanLevel?.general || '';
    if (!kEval && rawOcrData.koreanGeneral) {
      if (rawOcrData.koreanGeneral.includes('상')) kEval = 'high';
      else if (rawOcrData.koreanGeneral.includes('중')) kEval = 'mid';
      else if (rawOcrData.koreanGeneral.includes('하')) kEval = 'low';
    }

    // 주야구분
    let dNight = jobSearchInfoUpdates.desiredJobConditions?.dayNightShift || '';
    if (!dNight && rawOcrData.workShift) {
      if (rawOcrData.workShift.includes('야')) dNight = 'night';
      else if (rawOcrData.workShift.includes('주')) dNight = 'day';
      else dNight = 'none';
    }

    // 교대근무 가능여부
    let shiftPossible = 'Y';
    if (jobSearchInfoUpdates.desiredJobConditions?.rotationShift === 'impossible' || rawOcrData.shiftRotation?.includes('X') || rawOcrData.shiftRotation?.includes('불가')) {
      shiftPossible = 'N';
    }

    // 상담일자 / 작성일자
    let consultDate = '';
    if (rawOcrData.fillDate) {
      const m = rawOcrData.fillDate.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
      if (m) {
        consultDate = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      } else {
        consultDate = rawOcrData.fillDate;
      }
    }

    setFormData(prev => {
      // 성명(영문) 및 성명(한글) 분리 처리
      const rawName = customerUpdates.name || (customerUpdates as any).customerName || rawOcrData.customerName || prev.name;
      const parsedName = parseBilingualName(rawName);
      const finalEngName = customerUpdates.name || parsedName.nameEng || rawName;
      const finalKorName = customerUpdates.nameKor || (customerUpdates as any).customerNameKor || parsedName.nameKor || (prev as any).nameKor || '';

      return {
        ...prev,
        fillDate: consultDate || rawOcrData.fillDate || prev.fillDate,
        managementNo: rawOcrData.managementNo || prev.managementNo,
        checklistNo: rawOcrData.checklistNo || prev.checklistNo,
        height: jobSearchInfoUpdates.height || rawOcrData.height || prev.height,
        weight: jobSearchInfoUpdates.weight || rawOcrData.weight || prev.weight,

        name: finalEngName,
        nameKor: finalKorName,
        registrationNumber: regNum ? formatRegistrationNumber(regNum) : prev.registrationNumber,
      gender: (customerUpdates.gender || ((customerUpdates as any).customerGender === 'female' ? 'female' : 'male')) || prev.gender,
      birthDate: extractedBirthDate || prev.birthDate,
      contact: formatPhoneNumber(customerUpdates.contact || (customerUpdates as any).customerContact || rawOcrData.customerContact || prev.contact),
      nationality: customerUpdates.nationality || rawOcrData.nationality || prev.nationality,
      maritalStatus: mStatus || prev.maritalStatus,
      residence: customerUpdates.address || (customerUpdates as any).customerAddress || rawOcrData.customerAddress || prev.residence,

      visaType: normalizeVisaType(customerUpdates.visaType || rawOcrData.currentVisa || prev.visaType, visaTypes),
      desiredVisaType: normalizeVisaType(jobSearchInfoUpdates.desiredVisaType || rawOcrData.desiredVisa || (rawOcrData as any).targetVisa || prev.desiredVisaType, visaTypes),
      visaExpiryDate: extractedVisaExpiryDate || prev.visaExpiryDate,
      residencePeriod: jobSearchInfoUpdates.residencePeriod || rawOcrData.stayPeriod || prev.residencePeriod,
      jobSeekExpiryDate: (jobSearchInfoUpdates as any).jobSeekExpiryDate || rawOcrData.jobSeekingPeriod || rawOcrData.jobSeekExpiryDate || prev.jobSeekExpiryDate,
      educationLevel: eduLevel || prev.educationLevel,
      schoolName: jobSearchInfoUpdates.finalSchoolName || rawOcrData.finalSchoolName || prev.schoolName,
      hasDriverLicense: driverLic || prev.hasDriverLicense,
      certifications: jobSearchInfoUpdates.certifications || rawOcrData.certifications || prev.certifications,

      topikLevel: topik || prev.topikLevel,
      kiipLevel: kiip || prev.kiipLevel,
      koreanEvaluation: kEval || prev.koreanEvaluation,
      reasonForLeaving: prev.reasonForLeaving,
      experience: experiences.length > 0 ? experiences : prev.experience,

      // 직전 근무처 (1)
      currentWorkplace: jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name || prev.currentWorkplace,
      currentManager: jobSearchInfoUpdates.prevWorkplace1?.representative || rawOcrData.prevCompany1_ceo || prev.currentManager,
      currentWorkplaceContact: formatPhoneNumber(jobSearchInfoUpdates.prevWorkplace1?.contact || rawOcrData.prevCompany1_phone || prev.currentWorkplaceContact),
      currentJobDescription: jobSearchInfoUpdates.prevWorkplace1?.jobRole || rawOcrData.prevCompany1_job || prev.currentJobDescription,
      currentSalary: jobSearchInfoUpdates.prevWorkplace1?.salary || rawOcrData.prevCompany1_wage || prev.currentSalary,
      currentWorkplaceAddress: jobSearchInfoUpdates.prevWorkplace1?.location || rawOcrData.prevCompany1_location || prev.currentWorkplaceAddress,
      mealsProvided: mealsStr || prev.mealsProvided,
      dormitoryProvided: dormStr || prev.dormitoryProvided,
      daysOff: daysOffStr || prev.daysOff,
      workDaysPerWeek: rawOcrData.workDays || prev.workDaysPerWeek,
      shiftWork: rawOcrData.workShift || prev.shiftWork,
      workPeriod: jobSearchInfoUpdates.prevWorkplace1?.period || rawOcrData.prevCompany1_period || prev.workPeriod,

      // 이전 근무처 동적 목록
      prevWorkplaces: (() => {
        const p2Company = jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name;
        const p2Job = jobSearchInfoUpdates.prevWorkplace2?.jobRole || rawOcrData.prevCompany2_job;
        const p2Period = jobSearchInfoUpdates.prevWorkplace2?.period || rawOcrData.prevCompany2_period;
        if (p2Company || p2Job || p2Period) {
          const firstItem: PrevWorkplaceItem = {
            id: prev.prevWorkplaces?.[0]?.id || 'prev-1',
            companyName: p2Company || prev.prevWorkplaces?.[0]?.companyName || '',
            ceo: jobSearchInfoUpdates.prevWorkplace2?.representative || rawOcrData.prevCompany2_ceo || prev.prevWorkplaces?.[0]?.ceo || '',
            job: p2Job || prev.prevWorkplaces?.[0]?.job || '',
            contact: formatPhoneNumber(jobSearchInfoUpdates.prevWorkplace2?.contact || rawOcrData.prevCompany2_phone || prev.prevWorkplaces?.[0]?.contact || ''),
            period: p2Period || prev.prevWorkplaces?.[0]?.period || '',
            salary: jobSearchInfoUpdates.prevWorkplace2?.salary || rawOcrData.prevCompany2_wage || prev.prevWorkplaces?.[0]?.salary || '',
            address: jobSearchInfoUpdates.prevWorkplace2?.location || rawOcrData.prevCompany2_location || prev.prevWorkplaces?.[0]?.address || ''
          };
          const rest = (prev.prevWorkplaces || []).slice(1);
          return [firstItem, ...rest];
        }
        return prev.prevWorkplaces && prev.prevWorkplaces.length > 0 ? prev.prevWorkplaces : initialFormState.prevWorkplaces;
      })(),

      // 이전 근무처 (2) 하위호환 필드
      prevWorkplace2Company: jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name || prev.prevWorkplace2Company,
      prevWorkplace2Ceo: jobSearchInfoUpdates.prevWorkplace2?.representative || rawOcrData.prevCompany2_ceo || prev.prevWorkplace2Ceo,
      prevWorkplace2Job: jobSearchInfoUpdates.prevWorkplace2?.jobRole || rawOcrData.prevCompany2_job || prev.prevWorkplace2Job,
      prevWorkplace2Contact: formatPhoneNumber(jobSearchInfoUpdates.prevWorkplace2?.contact || rawOcrData.prevCompany2_phone || prev.prevWorkplace2Contact),
      prevWorkplace2Period: jobSearchInfoUpdates.prevWorkplace2?.period || rawOcrData.prevCompany2_period || prev.prevWorkplace2Period,
      prevWorkplace2Salary: jobSearchInfoUpdates.prevWorkplace2?.salary || rawOcrData.prevCompany2_wage || prev.prevWorkplace2Salary,
      prevWorkplace2Address: jobSearchInfoUpdates.prevWorkplace2?.location || rawOcrData.prevCompany2_location || prev.prevWorkplace2Address,

      // 희망 근무조건
      desiredJob1: jobSearchInfoUpdates.desiredJobConditions?.desiredJobType || rawOcrData.desiredJob || prev.desiredJob1,
      desiredJobNotes: rawOcrData.desiredJob || prev.desiredJobNotes,
      desiredLocation: jobSearchInfoUpdates.desiredJobConditions?.desiredWorkArea || rawOcrData.desiredLocation || prev.desiredLocation,
      desiredSalary: jobSearchInfoUpdates.desiredJobConditions?.desiredSalary || rawOcrData.desiredSalary || prev.desiredSalary,
      desiredBonus: jobSearchInfoUpdates.desiredJobConditions?.desiredBonus || rawOcrData.desiredBonus || prev.desiredBonus,
      desiredWorkDaysPerWeek: jobSearchInfoUpdates.desiredJobConditions?.workDaysPerWeek || rawOcrData.workDays || prev.desiredWorkDaysPerWeek,
      dayNightShift: dNight || prev.dayNightShift,
      shiftWorkPossible: shiftPossible,
      holidays: daysOffStr || prev.holidays,

      // 상담일자 & 비고
      consultationDate: consultDate || prev.consultationDate,
      notes: rawOcrData.specialNotes || prev.notes,
    };
  });
  };

  const handlePostcodeComplete = (data: any) => {
    let fullAddress = data.address;
    let extraAddress = '';

    if (data.addressType === 'R') {
      if (data.bname !== '') {
        extraAddress += data.bname;
      }
      if (data.buildingName !== '') {
        extraAddress += (extraAddress !== '' ? `, ${data.buildingName}` : data.buildingName);
      }
      fullAddress += (extraAddress !== '' ? ` (${extraAddress})` : '');
    }

    if (!postcodeTarget || postcodeTarget.type === 'residence') {
      setFormData(prev => ({
        ...prev,
        residence: fullAddress,
        postalCode: data.zonecode || (prev as any).postalCode || '',
      }));
    } else if (postcodeTarget.type === 'currentWorkplace') {
      setFormData(prev => ({ ...prev, currentWorkplaceAddress: fullAddress }));
    } else if (postcodeTarget.type === 'prevWorkplace') {
      const targetIdx = postcodeTarget.index;
      setFormData(prev => {
        const updated = [...(prev.prevWorkplaces || [])];
        if (updated[targetIdx]) {
          updated[targetIdx] = { ...updated[targetIdx], address: fullAddress };
        }
        return {
          ...prev,
          prevWorkplaces: updated,
          ...(targetIdx === 0 ? { prevWorkplace2Address: fullAddress } : {})
        };
      });
    }

    setIsPostcodeOpen(false);
    setPostcodeTarget(null);
  };

  useEffect(() => {
    // 구직자관리 진입 -> foreign_job_seekers 세션 Lazy Persistent 구독 (customers/tasks 전체 구독 제거)
    const unsubSeekers = subscribeJobSeekers();

    getJobSeekerTypes().then(types => setSeekerTypeItems(types));

    return () => {
      unsubSeekers();
    };
  }, [subscribeJobSeekers]);

  const fetchSeekers = async () => {
    // onSnapshot listener가 contextJobSeekers를 실시간으로 자동 갱신하므로 불필요한 전체 getDocs 재조회 생략
    if (contextJobSeekers && contextJobSeekers.length > 0) {
      setSeekers(contextJobSeekers as JobSeeker[]);
    }
  };

  const fetchCustomers = () => {
    if (allContextCustomers && allContextCustomers.length > 0) {
      setCustomers(allContextCustomers);
    }
  };

  // 구직자 상태 변경 및 연계 업무(Task) 상태 자동 동기화 핸들러
  const handleSeekerStatusChange = async (seeker: any, newStatus: string) => {
    if (!canEditSeeker) {
      setToast({ message: '구직자 상태를 변경할 권한이 없습니다.', type: 'error' });
      return;
    }
    if (!seeker || !newStatus) return;
    const seekerId = seeker.id || (formData as any).id;
    if (!seekerId) return;

    const nowIso = new Date().toISOString();

    // 1. 낙관적 UI 업데이트
    setSeekers(prev => prev.map(s => s.id === seekerId ? { ...s, status: newStatus, statusUpdatedAt: nowIso } : s));
    if ((formData as any).id === seekerId) {
      setFormData(prev => ({ ...prev, status: newStatus, statusUpdatedAt: nowIso }));
    }

    try {
      // 2. foreign_job_seekers 상태 업데이트
      await updateDoc(doc(db, 'foreign_job_seekers', seekerId), {
        status: newStatus,
        statusUpdatedAt: nowIso,
        updatedAt: new Date().toISOString()
      });

      // 3. 설정된 매핑 규칙에 따라 연계 업무(tasks) 상태 자동 업데이트
      const seekerPayload = {
        ...seeker,
        id: seekerId,
        status: newStatus,
      };
      const syncRes = await syncJobSeekerStatusToTasks(seekerPayload, newStatus);

      if (syncRes.updatedCount > 0 && syncRes.targetTaskLabel) {
        setToast({
          message: `구직자 상태가 '${newStatus}'(으)로 변경되었습니다. (연계 업무: '${syncRes.targetTaskLabel}' 상태로 자동 변경됨)`,
          type: 'success'
        });
      } else {
        setToast({
          message: `구직자 상태가 '${newStatus}'(으)로 변경되었습니다.`,
          type: 'success'
        });
      }
    } catch (err) {
      console.error('Failed to change seeker status and sync tasks:', err);
      setToast({
        message: '구직자 상태 변경 및 연계 업무 동기화 중 오류가 발생했습니다.',
        type: 'error'
      });
    }
  };

  // 화면을 열 때 자동으로 기존 업무 상태를 덮어쓰지 않음
  // (기존 데이터 일괄 정리는 관리자 설정 > 상태 매칭 설정의 [기존 데이터 일괄 동기화] 버튼에서만 실행)

  const visaOptions = React.useMemo(() => {
    return (visaTypes || []).map(v => ({
      value: v.code,
      label: v.name ? (v.name.includes(v.code) ? v.name : `${v.code} (${v.name})`) : v.code,
      description: v.description
    }));
  }, [visaTypes]);

  const parseConsultationDateFromMgmtNo = (mgmtNo?: string): string | null => {
    if (!mgmtNo) return null;
    const match = mgmtNo.trim().match(/^(\d{2})(\d{2})(\d{2})/);
    if (match) {
      const yy = match[1];
      const mm = match[2];
      const dd = match[3];
      const m = parseInt(mm, 10);
      const d = parseInt(dd, 10);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `20${yy}.${mm}.${dd}`;
      }
    }
    return null;
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    const formattedValue = (name === 'contact' || name === 'currentWorkplaceContact' || name.toLowerCase().includes('contact'))
      ? formatPhoneNumber(value)
      : value;
    setFormData(prev => {
      const next = { ...prev, [name]: formattedValue };
      if (name === 'managementNo') {
        const autoDate = parseConsultationDateFromMgmtNo(formattedValue);
        if (autoDate) {
          next.consultationDate = autoDate;
        }
      }
      return next;
    });
  };

  // 이전 근무처 동적 추가 (+ 아이콘)
  const handleAddPrevWorkplace = () => {
    setFormData(prev => {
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

  // 이전 근무처 삭제
  const handleRemovePrevWorkplace = (index: number) => {
    setFormData(prev => {
      const updated = (prev.prevWorkplaces || []).filter((_, i) => i !== index);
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

  // 이전 근무처 필드 변경 (연락처 하이픈 포함)
  const handlePrevWorkplaceChange = (index: number, field: keyof PrevWorkplaceItem, value: string) => {
    const formattedValue = field === 'contact' ? formatPhoneNumber(value) : value;
    setFormData(prev => {
      const updated = [...(prev.prevWorkplaces || [])];
      if (updated[index]) {
        updated[index] = { ...updated[index], [field]: formattedValue };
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

  // 직전 근무처, 이전 근무처 1 2 3 ... 순으로 경력사항에 자동으로 추가
  const getAutoCareers = () => {
    const list: Array<{
      id: string;
      source: 'current' | 'prev' | 'manual';
      badge: string;
      period: string;
      companyName: string;
      jobTitle: string;
      isAuto: boolean;
      manualIndex?: number;
    }> = [];

    // 1. 직전 근무처
    if (formData.currentWorkplace?.trim() || formData.currentJobDescription?.trim() || formData.workPeriod?.trim()) {
      list.push({
        id: 'career-current',
        source: 'current',
        badge: '직전 근무처',
        period: formData.workPeriod?.trim() || '',
        companyName: formData.currentWorkplace?.trim() || '',
        jobTitle: formData.currentJobDescription?.trim() || '',
        isAuto: true
      });
    }

    // 2. 이전 근무처 1, 2, 3...
    (formData.prevWorkplaces || []).forEach((pw, idx) => {
      if (pw.companyName?.trim() || pw.job?.trim() || pw.period?.trim()) {
        list.push({
          id: pw.id || `career-prev-${idx}`,
          source: 'prev',
          badge: `이전 근무처 ${idx + 1}`,
          period: pw.period?.trim() || '',
          companyName: pw.companyName?.trim() || '',
          jobTitle: pw.job?.trim() || '',
          isAuto: true
        });
      }
    });

    // 3. 기타 추가 경력사항
    (formData.manualExperience || []).forEach((exp, idx) => {
      const p = exp.period || (exp.startDate && exp.endDate ? `${exp.startDate} ~ ${exp.endDate}` : (exp.startDate || exp.endDate || ''));
      list.push({
        id: exp.id || `career-manual-${idx}`,
        source: 'manual',
        badge: '기타 추가 경력',
        period: p,
        companyName: exp.companyName || '',
        jobTitle: exp.jobTitle || '',
        isAuto: false,
        manualIndex: idx
      });
    });

    return list;
  };

  // 기타 수동 경력 추가/삭제/변경
  const handleAddManualExperience = () => {
    setFormData(prev => ({
      ...prev,
      manualExperience: [
        ...(prev.manualExperience || []),
        { id: `manual-${Date.now()}`, period: '', jobTitle: '', companyName: '', startDate: '', endDate: '' }
      ]
    }));
  };

  const handleRemoveManualExperience = (idx: number) => {
    setFormData(prev => ({
      ...prev,
      manualExperience: (prev.manualExperience || []).filter((_, i) => i !== idx)
    }));
  };

  const handleManualExperienceChange = (idx: number, field: 'period' | 'companyName' | 'jobTitle', value: string) => {
    setFormData(prev => {
      const updated = [...(prev.manualExperience || [])];
      if (updated[idx]) {
        updated[idx] = { ...updated[idx], [field]: value };
      }
      return { ...prev, manualExperience: updated };
    });
  };

  const handleCustomerSelect = (customerId: string) => {
    const customer = customers.find(c => c.id === customerId);
    if (customer) {
      setFormData((prev: any) => ({
        ...prev,
        customerId: customer.id,
        name: customer.name || prev.name || '',
        nameKor: customer.nameKor || prev.nameKor || '',
        nationality: customer.nationality || prev.nationality || '',
        visaType: customer.visaType || prev.visaType || '',
        registrationNumber: customer.registrationNumber ? formatRegistrationNumber(customer.registrationNumber) : (prev.registrationNumber || ''),
        contact: customer.contact ? formatPhoneNumber(customer.contact) : (prev.contact || ''),
        birthDate: customer.birthDate || prev.birthDate || '',
        gender: customer.gender === 'female' ? 'female' : (customer.gender === 'male' ? 'male' : (prev.gender || 'male')),
        residence: customer.address || prev.residence || '',
        detailedResidence: customer.detailedAddress || prev.detailedResidence || '',
        postalCode: customer.zipCode || prev.postalCode || '',
        passportNumber: customer.passportNumber || prev.passportNumber || '',
        passportIssueDate: customer.passportIssueDate || prev.passportIssueDate || '',
        passportExpiryDate: customer.passportExpiryDate || prev.passportExpiryDate || '',
        visaExpiryDate: customer.visaExpiryDate || prev.visaExpiryDate || '',
        stayStartDate: customer.stayStartDate || prev.stayStartDate || '',
        currentWorkplace: customer.workplace || prev.currentWorkplace || '',
        bankName: customer.bankName || prev.bankName || '',
        accountNumber: customer.accountNumber || prev.accountNumber || '',
        email: customer.email || prev.email || '',
        schoolName: customer.schoolName || prev.schoolName || '',
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        customerId: ''
      }));
    }
  };

  const handleSubmit = async (
    e?: React.FormEvent,
    depositClearDecision?: 'revert' | 'keep'
  ) => {
    if (e) e.preventDefault();
    const hasExistingId = !!(formData as any).id;
    if (hasExistingId ? !canEditSeeker : !canCreateSeeker) {
      setToast({
        message: hasExistingId ? '구직자 정보를 수정할 권한이 없습니다.' : '구직자를 등록할 권한이 없습니다.',
        type: 'error',
      });
      return;
    }
    const missingExpensePayer = (formData.itemizedFees || []).find(
      (item: any) =>
        item.feeType === 'EXPENSE' &&
        item._isNewExpense &&
        (!item.expensePayerType || (item.expensePayerType === 'EMPLOYEE' && !item.expensePayerId))
    );
    if (missingExpensePayer) {
      setToast({ message: '신규 지출/정산 항목의 비용 부담자를 선택해주세요.', type: 'error' });
      return;
    }

    const isEdit = !!(formData as any).id;
    const directLinkedTask = isEdit
      ? (allContextTasks || []).find((t) => isDirectSeekerTaskLink(formData as any, t))
      : undefined;

    const clearEval = isEdit
      ? evaluateDownPaymentClear({
          savedDownPaymentDate: savedDownPaymentDateRef.current,
          nextDownPaymentDate: formData.downPaymentDate,
          currentTaskStatus: directLinkedTask?.status,
          currentContractDate: directLinkedTask?.contractDate,
          currentSeekerStatus: formData.status,
          isLinkedSeeker: true,
          mappings: statusConfigRef.current?.mappings,
        })
      : {
          isClearedFromSaved: false,
          needsConfirm: false,
          shouldAutoRevert: false,
          shouldClearContractDate: false,
          clearedDate: '',
        };

    if (clearEval.needsConfirm && !depositClearDecision) {
      setPendingDepositRevertConfirm({ source: 'submit' });
      return;
    }

    const clearAction: 'revert' | 'keep' | undefined = clearEval.isClearedFromSaved
      ? (depositClearDecision || (clearEval.shouldAutoRevert ? 'revert' : 'keep'))
      : undefined;

    if (submittingRef.current || submitting) return;
    submittingRef.current = true;
    const hasAnyUploadFiles = Boolean(
      profilePhotoFile ||
        passportFile ||
        arcFrontFile ||
        arcBackFile ||
        arcFile ||
        checklistFile ||
        commonFiles.length > 0 ||
        additionalFiles.length > 0
    );
    setSaveHasFiles(hasAnyUploadFiles);
    setSaveUploadProgress(0);
    setFailedUploadDetails([]);
    setSubmitting(true);
    setUploadStatusMsg('구직자 정보 저장 중');
    try {
      const currentUser = auth.currentUser;
      const userProfile = (users || []).find(u => u.uid === currentUser?.uid);
      const uploaderUid = currentUser?.uid || '';
      const uploaderName = userProfile?.displayName || currentUser?.displayName || '담당자';

      // 1. Compile careers
      const combinedCareers = getAutoCareers().map(c => ({
        id: c.id,
        sourceType: c.source,
        sourceLabel: c.badge,
        period: c.period,
        companyName: c.companyName,
        jobTitle: c.jobTitle,
        startDate: '',
        endDate: ''
      }));

      const cleanedItemizedFees = (formData.itemizedFees || []).map((item: any) => {
        const { _isNewExpense, ...rest } = item;
        return rest;
      });

      const fullFormData = {
        ...formData,
        ...(clearAction === 'revert'
          ? {
              status: '등록',
              statusUpdatedAt: new Date().toISOString(),
              downPaymentDate: '',
              isDownPaymentPaid: false,
              downPaymentClearAction: 'revert' as const,
              clearedDownPaymentDate: clearEval.clearedDate,
            }
          : clearAction === 'keep'
            ? {
                downPaymentDate: '',
                isDownPaymentPaid: false,
                downPaymentClearAction: 'keep' as const,
                clearedDownPaymentDate: clearEval.clearedDate,
              }
            : {}),
        itemizedFees: cleanedItemizedFees,
        experience: combinedCareers,
        downPaymentDateChanged: downPaymentDateChangedRef.current,
      };

      const filesPayload = {
        profilePhotoFile,
        passportFile,
        arcFrontFile,
        arcBackFile,
        arcFile,
        checklistFile,
        commonFiles,
        additionalFiles
      };

      const existingSavedSeeker = isEdit
        ? seekers.find((s) => s.id === (formData as any).id)
        : undefined;

      const baselineSeekerForShared = (() => {
        if (isEdit) {
          if (initialSnapshot) {
            try {
              return JSON.parse(initialSnapshot);
            } catch {
              return existingSavedSeeker || {};
            }
          }
          return existingSavedSeeker || {};
        }
        return { gender: 'male' };
      })();

      const changedSharedKeys = getChangedSharedPersonKeys(
        'seeker',
        extractSharedPersonSnapshot('seeker', baselineSeekerForShared),
        fullFormData,
      );

      const seekerSharedSyncMeta: SharedPersonSyncMeta = isEdit
        ? {
            mode: 'existing-source',
            changedKeys: changedSharedKeys,
            allowClearing: true,
          }
        : {
            mode: 'new-source-existing-customer',
            changedKeys: changedSharedKeys,
            allowClearing: false,
          };

      const result = await saveOrUpdateJobSeeker(
        fullFormData,
        filesPayload,
        existingFiles,
        uploaderUid,
        uploaderName,
        (allContextCustomers && allContextCustomers.length > 0) ? allContextCustomers : customers,
        uploaderUid, // default staffId
        uploaderName, // default staffName
        (progressMessage: string) => {
          setUploadStatusMsg(progressMessage);
        },
        {
          previousManagementNo: existingSavedSeeker?.managementNo,
          onByteProgress: (pct) => setSaveUploadProgress(pct),
          sharedPersonSyncMeta: seekerSharedSyncMeta,
        }
      );

      const failedFiles = result.failedFiles || [];

      if (failedFiles.length > 0) {
        // Bind saved seeker & linked task IDs so retrying Save becomes an UPDATE (never duplicate seeker/task)
        const boundFormData = {
          ...formData,
          ...(clearAction === 'revert'
            ? { status: '등록', downPaymentDate: '', isDownPaymentPaid: false }
            : clearAction === 'keep'
              ? { downPaymentDate: '', isDownPaymentPaid: false }
              : {}),
          id: result.savedSeekerId || (formData as any).id,
          customerId: result.customerId || formData.customerId || '',
          managementNo: result.managementNo || formData.managementNo || '',
          taskId: result.mainTaskId || (formData as any).taskId || '',
          taskSerialNumber: result.mainTaskSerial || (formData as any).taskSerialNumber || '',
          taskContent: result.mainTaskContent || (formData as any).taskContent || '',
          ...(result.driveFolderInfo?.driveFolderId
            ? {
                driveFolderId: result.driveFolderInfo.driveFolderId,
                driveFolderName: result.driveFolderInfo.driveFolderName || '',
                driveFolderWebViewLink: result.driveFolderInfo.driveFolderWebViewLink || '',
              }
            : {}),
        };
        savedDownPaymentDateRef.current = (boundFormData.downPaymentDate || '').trim();
        setFormData(boundFormData as any);
        setInitialSnapshot(JSON.stringify(boundFormData));

        // Clear only succeeded file selections; keep failed files selected for one-click retry
        const failedSlots = new Set(failedFiles.map((f) => f.slot).filter(Boolean));
        const failedCommonIndices = new Set(
          failedFiles
            .filter((f) => f.slot === 'commonFile' && typeof f.itemIndex === 'number')
            .map((f) => f.itemIndex as number)
        );
        const failedAdditionalIndices = new Set(
          failedFiles
            .filter((f) => f.slot === 'additionalFile' && typeof f.itemIndex === 'number')
            .map((f) => f.itemIndex as number)
        );

        if (!failedSlots.has('profilePhotoFile')) setProfilePhotoFile(null);
        if (!failedSlots.has('passportFile')) setPassportFile(null);
        if (!failedSlots.has('arcFile')) setArcFile(null);
        if (!failedSlots.has('arcFrontFile')) setArcFrontFile(null);
        if (!failedSlots.has('arcBackFile')) setArcBackFile(null);
        if (!failedSlots.has('checklistFile')) setChecklistFile(null);
        setCommonFiles((prev) => prev.filter((_, idx) => failedCommonIndices.has(idx)));
        setAdditionalFiles((prev) => prev.filter((_, idx) => failedAdditionalIndices.has(idx)));
        setFailedUploadDetails(failedFiles);

        setUploadStatusMsg('');
        loadExistingFiles(
          boundFormData.managementNo,
          boundFormData.customerId,
          boundFormData.id,
          boundFormData.taskId
        );
        fetchSeekers();
        fetchCustomers();

        setToast({
          message: formatUploadFailureToast(failedFiles),
          type: "error"
        });
        return;
      }

      savedDownPaymentDateRef.current = '';
      downPaymentDateChangedRef.current = false;
      setFailedUploadDetails([]);
      setIsModalOpen(false);
      setFormData(initialFormState);
      setProfilePhotoFile(null);
      setPassportFile(null);
      setArcFile(null);
      setArcFrontFile(null);
      setArcBackFile(null);
      setChecklistFile(null);
      setCommonFiles([]);
      setAdditionalFiles([]);
      setExistingFiles([]);
      setUploadStatusMsg('');
      fetchSeekers();
      fetchCustomers();

      setToast({
        message: isEdit ? "구직자 정보가 수정되었습니다." : "새로운 구직자 등록이 완료되었습니다.",
        type: "success"
      });
    } catch (error: any) {
      console.error('Error adding/saving job seeker:', error);
      const isQuota = error?.message?.includes('Quota limit exceeded') || error?.message?.includes('Quota exceeded');
      const errMsg = isQuota
        ? 'Firestore 일일 무료 읽기 할당량(Free daily read units)이 초과되었습니다. 할당량은 매일 자정(태평양시 기준)에 초기화되거나 Firebase Console에서 업그레이드가 가능합니다.'
        : (error?.message || '알 수 없는 오류가 발생했습니다.');
      setToast({
        message: `저장 중 오류가 발생했습니다: ${errMsg}`,
        type: "error"
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setSaveUploadProgress(0);
      setSaveHasFiles(false);
      setUploadStatusMsg('');
    }
  };

  const old_handleSubmit_ignored = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const combinedCareers = getAutoCareers().map(c => ({
        id: c.id,
        sourceType: c.source,
        sourceLabel: c.badge,
        period: c.period,
        companyName: c.companyName,
        jobTitle: c.jobTitle,
        startDate: '',
        endDate: ''
      }));

      const firstPrev = formData.prevWorkplaces?.[0] || {
        companyName: '',
        ceo: '',
        job: '',
        contact: '',
        period: '',
        salary: '',
        address: '',
        detailAddress: ''
      };

      const seekerId = (formData as any).id;

      // 1. 고객카드(customers) 연동 또는 신규 생성 (중복 방지 강화)
      let finalCustomerId = formData.customerId;

      const customerCandidate = {
        customerId: finalCustomerId,
        name: formData.name,
        nameKor: formData.nameKor,
        registrationNumber: formData.registrationNumber,
        passportNumber: (formData as any).passportNumber,
        birthDate: formData.birthDate,
        contact: formData.contact,
        email: (formData as any).email,
      };

      // Direct Firestore duplicate check (fail-closed: throws on error to stop save and prevent duplicates)
      const matchedCustomer = await lookupExistingCustomerInFirestore(customerCandidate);

      if (matchedCustomer) {
        finalCustomerId = matchedCustomer.id;
      }

      let existingCustomerData: any = matchedCustomer || null;
      if (finalCustomerId && !existingCustomerData) {
        try {
          const custDoc = await getDoc(doc(db, 'customers', finalCustomerId));
          if (custDoc.exists()) {
            existingCustomerData = { id: custDoc.id, ...custDoc.data() };
          }
        } catch (e) {
          console.error("Failed to get customer doc:", e);
        }
      }

      // 프로필 사진 파일이 새로 업로드된 경우 미리보기/기본 photoUrl(Base64) 생성
      let initialPhotoUrl = (formData as any).photoUrl || '';
      if (profilePhotoFile) {
        try {
          const compressed = await prepareImageForOcr(profilePhotoFile, 400, 0.82);
          if (compressed?.base64) {
            initialPhotoUrl = compressed.base64;
          }
        } catch (err) {
          console.warn('Failed to generate base64 for profile photo:', err);
        }
      }
      (formData as any).photoUrl = initialPhotoUrl;

      // 체류자격 및 희망 체류자격 표준화 (설정값 기준, 예: E9 -> E-9, E74R -> E-7-4R)
      if (formData.visaType) {
        formData.visaType = normalizeVisaType(formData.visaType, visaTypes);
      }
      if (formData.desiredVisaType) {
        formData.desiredVisaType = normalizeVisaType(formData.desiredVisaType, visaTypes);
      }

      const rawName = (formData.name || '').trim();
      const rawNameKor = (formData.nameKor || '').trim();
      const validName = rawName || rawNameKor;

      const customerPayload = mergeCustomerPayload(existingCustomerData, {
        name: validName || rawName,
        nameKor: rawNameKor,
        type: 'foreigner' as const,
        registrationNumber: formData.registrationNumber || '',
        visaType: formData.visaType || '',
        visaExpiryDate: formData.visaExpiryDate || '',
        jobSeekExpiryDate: formData.jobSeekExpiryDate || '',
        contact: formData.contact || '',
        birthDate: formData.birthDate || '',
        gender: formData.gender === 'female' ? ('female' as const) : ('male' as const),
        address: formData.residence || '',
        detailedAddress: formData.detailedResidence || '',
        nationality: formData.nationality || '',
        job: formData.desiredJob1 || '',
        workplace: formData.currentWorkplace || '',
        isJobSeeker: true,
        photoUrl: initialPhotoUrl || existingCustomerData?.photoUrl || '',
      });

      if (finalCustomerId) {
        // 기존 고객카드 업데이트 (중복 생성 없이 정보 보강)
        const customerRef = doc(db, 'customers', finalCustomerId);
        await updateDoc(customerRef, customerPayload);
      } else if (validName) {
        // 신규 고객카드 생성 (성명이 존재하고 중복이 없을 때만)
        const newCustRef = await addDoc(collection(db, 'customers'), {
          ...customerPayload,
          createdAt: new Date().toISOString()
        });
        finalCustomerId = newCustRef.id;
      } else {
        console.warn('[ImmigrationTasksForeigners] 구직자 성명이 비어 있어 customers 신규 생성을 차단했습니다.');
      }

      // 2. 구직자 관리번호 발급 (신규 등록 시 Firestore Transaction 원자적 증가)
      let finalManagementNo = (formData.managementNo || '').trim();
      const now = new Date();
      const year = now.getFullYear();
      const yy = String(year).slice(2);
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const dd = String(now.getDate()).padStart(2, "0");
      const todayPrefixHyphen = `${yy}${mm}${dd}-1`;
      const todayPrefixUnderscore = `${yy}${mm}${dd}_1`;

      if (!seekerId) {
        if (!finalManagementNo || finalManagementNo.startsWith(todayPrefixHyphen) || finalManagementNo.startsWith(todayPrefixUnderscore)) {
          finalManagementNo = await generateJobSeekerManagementNo(false);
        }
      }

      // 3. 신규 구직 외국인 등록 시 체류자격 조건에 따른 신규 업무(tasks) 자동 등록
      let createdTaskId = '';
      let createdTaskSerial = '';
      let autoTaskContent = '';

      if (!seekerId) {
        const hasCurrentVisa = !!formData.visaType?.trim();
        const hasDesiredVisa = !!formData.desiredVisaType?.trim();

        if (hasCurrentVisa && hasDesiredVisa) {
          autoTaskContent = '체류자격 변경허가';
        } else if (hasCurrentVisa) {
          autoTaskContent = '근무처 변경추가';
        }

        if (autoTaskContent) {
          createdTaskSerial = await generateSerialNumber("출입국(VISA)");

          const currentUser = auth.currentUser;
          const userProfile = (users || []).find(u => u.uid === currentUser?.uid);
          const staffId = currentUser?.uid || '';
          const staffName = userProfile?.displayName || currentUser?.displayName || '담당자';
          const todayStr = format(new Date(), 'yyyy-MM-dd');

          const descLines = [
            `[구직 외국인 등록 연동 업무]`,
            `- 업무구분: ${autoTaskContent}`,
            `- 성명: ${formData.name}`,
            `- 현재 체류자격: ${formData.visaType || '미입력'}`,
            hasDesiredVisa ? `- 희망 체류자격: ${formData.desiredVisaType}` : '',
            autoTaskContent ? `- 주업무: ${autoTaskContent}` : '',
            staffName ? `- 담당 직원: ${staffName}` : '',
            formData.desiredJob1 ? `- 희망직종 1지망: ${formData.desiredJob1}` : '',
            formData.desiredJob2 ? `- 희망직종 2지망: ${formData.desiredJob2}` : '',
            formData.desiredLocation ? `- 희망지역: ${formData.desiredLocation}` : '',
            formData.currentWorkplace ? `- 직전 근무처: ${formData.currentWorkplace}` : '',
            formData.notes ? `- 특이사항(비고): ${formData.notes}` : ''
          ].filter(Boolean).join('\n');

          const statusConfig = await getFullStatusConfig();
          const initialTaskStatus = getMatchedTaskStatus(formData.status, statusConfig.mappings, statusConfig.taskStatuses) || 'consultation';

          const newTaskData = {
            serialNumber: createdTaskSerial,
            customerId: finalCustomerId,
            customerName: formData.name.trim(),
            customerNameKor: (formData.nameKor || '').trim(),
            customerContact: formData.contact || '',
            customerBirthDate: formData.birthDate || '',
            customerGender: formData.gender === 'female' ? ('female' as const) : ('male' as const),
            customerAddress: formData.residence || '',
            customerAddressDetail: formData.detailedResidence || '',
            customerType: 'foreigner' as const,
            registrationNumber: formData.registrationNumber || '',
            visaType: formData.visaType || '',
            targetVisaType: formData.desiredVisaType || '',
            nationality: formData.nationality || '',
            job: formData.desiredJob1 || '',
            workplace: formData.currentWorkplace || '',
            ...(formData.annualIncome ? { annualIncome: String(formData.annualIncome).trim() } : {}),
            ...(formData.annualIncomePrevYear2
              ? { annualIncomePrevYear2: String(formData.annualIncomePrevYear2).trim() }
              : {}),
            customerPhotoUrl: initialPhotoUrl || existingCustomerData?.photoUrl || '',
            photoUrl: initialPhotoUrl || existingCustomerData?.photoUrl || '',
            isJobSeeker: true,

            type: '출입국(VISA)' as const,
            taskContent: autoTaskContent,
            status: initialTaskStatus as any,
            contractDate: formData.consultationDate || todayStr,
            receptionDate: formData.consultationDate || todayStr,
            totalFee: formData.totalFee || 0,
            downPayment: formData.downPayment || 0,
            downPaymentDate: formData.downPaymentDate || '',
            isDownPaymentPaid: !!formData.downPaymentDate,
            itemizedFees: formData.itemizedFees || [],
            balance: formData.balance || 0,
            balanceDate: formData.balanceDate || '',
            isBalancePaid: !!formData.balanceDate,
            assignedStaffId: staffId,
            assignedStaffName: staffName,
            schedules: [],
            description: descLines,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            isDeleted: false
          };

          const taskRef = await addDoc(collection(db, 'tasks'), removeUndefinedDeep(newTaskData));
          createdTaskId = taskRef.id;

          // Create the task-specific subfolder in Google Drive
          try {
            const taskFolderRes = await ensureTaskFolderInDrive({
              customerId: finalCustomerId,
              taskId: createdTaskId,
              serialNumber: createdTaskSerial,
              taskContent: autoTaskContent,
              customerName: formData.name,
            });
            await updateDoc(doc(db, 'tasks', createdTaskId), {
              driveFolderId: taskFolderRes.driveFolderId,
              driveFolderWebViewLink: taskFolderRes.driveFolderWebViewLink,
              driveFolderName: taskFolderRes.driveFolderName,
            });
          } catch (taskFolderErr) {
            console.error('Failed to create automatic task-specific folder:', taskFolderErr);
          }

          // 알림 생성
          if (staffId) {
            try {
              await addDoc(collection(db, 'notifications'), {
                userId: staffId,
                taskId: createdTaskId,
                title: '신규 업무 자동 등록 (구직 외국인 연동)',
                message: `[${formData.name}] 외국인 구직 등록에 따라 '${autoTaskContent}' 신규 업무가 생성되었습니다.`,
                type: 'success',
                isRead: false,
                createdAt: new Date().toISOString(),
              });
            } catch (notifErr) {
              console.error('Notification creation error:', notifErr);
            }
          }
        }
      }

      // 3.5 구직자 전용 Google Drive 폴더 생성 (서버 POST /api/ensure-jobseeker-folder 호출)
      // 폴더 구조: NAMU_Uploads/고객문서/{고객이름}_{customerId 앞 6자리}/{관리번호}_{고객이름}
      let driveFolderInfo: {
        driveFolderId?: string;
        driveFolderName?: string;
        driveFolderWebViewLink?: string;
      } = {
        driveFolderId: formData.driveFolderId || '',
        driveFolderName: formData.driveFolderName || '',
        driveFolderWebViewLink: formData.driveFolderWebViewLink || '',
      };

      if (finalCustomerId && finalManagementNo) {
        try {
          const folderRes = await ensureJobSeekerFolder(
            finalCustomerId,
            finalManagementNo,
            {
              name: formData.name,
              nameKor: formData.nameKor,
              contact: formData.contact,
            }
          );
          if (folderRes && folderRes.driveFolderId) {
            driveFolderInfo = {
              driveFolderId: folderRes.driveFolderId,
              driveFolderName: folderRes.driveFolderName,
              driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
            };
          }
        } catch (driveErr) {
          console.error('Google Drive jobseeker folder creation failed:', driveErr);
        }
      }

      // 4. 구직 외국인 데이터 저장 (foreign_job_seekers)
      const originalSeeker = seekers.find(s => s.id === seekerId);
      const isStatusChanged = !originalSeeker || originalSeeker.status !== formData.status;
      const finalStatusUpdatedAt = isStatusChanged
        ? new Date().toISOString()
        : (formData.statusUpdatedAt || originalSeeker?.statusUpdatedAt || new Date().toISOString());

      // Resolve linked task across available identifiers
      const matchedLinkedTask = (allContextTasks || []).find(t => 
        (createdTaskId && t.id === createdTaskId) ||
        ((formData as any).taskId && t.id === (formData as any).taskId) ||
        ((formData as any).taskSerialNumber && t.serialNumber === (formData as any).taskSerialNumber)
      ) || (allContextTasks || []).find(t =>
        (finalManagementNo && t.managementNo === finalManagementNo) ||
        (seekerId && (t.foreignJobSeekerId === seekerId || t.jobSeekerId === seekerId)) ||
        (finalCustomerId && t.customerId === finalCustomerId) ||
        (formData.name && t.customerName && t.customerName.trim() === formData.name.trim())
      );
      const currentTaskId = createdTaskId || (formData as any).taskId || matchedLinkedTask?.id || '';
      const currentTaskSerial = createdTaskSerial || (formData as any).taskSerialNumber || matchedLinkedTask?.serialNumber || '';
      const currentTaskContent = (createdTaskId ? autoTaskContent : '') || (formData as any).taskContent || (matchedLinkedTask ? getTaskContentLabel(matchedLinkedTask.taskContent, matchedLinkedTask.customTaskContent) : '') || '';

      const dataToSave = {
        ...formData,
        statusUpdatedAt: finalStatusUpdatedAt,
        photoUrl: initialPhotoUrl || (formData as any).photoUrl || '',
        managementNo: finalManagementNo,
        customerId: finalCustomerId,
        driveFolderId: driveFolderInfo.driveFolderId || '',
        driveFolderName: driveFolderInfo.driveFolderName || '',
        driveFolderWebViewLink: driveFolderInfo.driveFolderWebViewLink || '',
        experience: combinedCareers,
        prevWorkplaces: formData.prevWorkplaces || [],
        manualExperience: formData.manualExperience || [],
        prevWorkplace2Company: firstPrev.companyName || '',
        prevWorkplace2Ceo: firstPrev.ceo || '',
        prevWorkplace2Job: firstPrev.job || '',
        prevWorkplace2Contact: firstPrev.contact || '',
        prevWorkplace2Period: firstPrev.period || '',
        prevWorkplace2Salary: firstPrev.salary || '',
        prevWorkplace2Address: firstPrev.address || '',
        prevWorkplace2DetailAddress: firstPrev.detailAddress || '',
        schedules: formData.schedules || [],
        totalFee: formData.totalFee || 0,
        downPayment: formData.downPayment || 0,
        downPaymentDate: formData.downPaymentDate || '',
        isDownPaymentPaid: !!formData.downPaymentDate,
        balance: formData.balance || 0,
        balanceDate: formData.balanceDate || '',
        isBalancePaid: !!formData.balanceDate,
        itemizedFees: formData.itemizedFees || [],
        ...(currentTaskId ? {
          taskId: currentTaskId,
          taskSerialNumber: currentTaskSerial,
          taskContent: currentTaskContent
        } : {})
      };
      delete (dataToSave as any).id;
      
      let savedSeekerId = seekerId || '';
      if (seekerId) {
        const docRef = doc(db, 'foreign_job_seekers', seekerId);
        await updateDoc(docRef, removeUndefinedDeep({
          ...dataToSave,
          updatedAt: serverTimestamp()
        }));
      } else {
        const newSeekerRef = await addDoc(collection(db, 'foreign_job_seekers'), removeUndefinedDeep({
          ...dataToSave,
          createdAt: serverTimestamp()
        }));
        savedSeekerId = newSeekerRef.id;
      }

      // 4.5 연동 업무 및 고객 카드와 정보 양방향 동기화
      const syncPayload = {
        ...dataToSave,
        id: savedSeekerId,
        customerId: finalCustomerId,
        managementNo: finalManagementNo,
        taskId: currentTaskId,
        taskSerialNumber: currentTaskSerial,
        totalFee: formData.totalFee || 0,
        downPayment: formData.downPayment || 0,
        downPaymentDate: formData.downPaymentDate || '',
        isDownPaymentPaid: !!formData.downPaymentDate,
        balance: formData.balance || 0,
        balanceDate: formData.balanceDate || '',
        isBalancePaid: !!formData.balanceDate,
        itemizedFees: formData.itemizedFees || [],
      };

      try {
        await syncFromJobSeeker(syncPayload);
      } catch (syncErr) {
        console.error('Cross-entity synchronization failed:', syncErr);
      }

      try {
        await syncJobSeekerToTasks(savedSeekerId, syncPayload);
      } catch (syncTaskErr) {
        console.warn('syncJobSeekerToTasks failed:', syncTaskErr);
      }

      // 연동 업무 카드가 확인된 경우, 해당 업무 카드의 수임료 정보를 직접 업데이트하여 즉각 연동 보장
      // 단, 본인 범위(own) 사용자는 위 syncFromJobSeeker/syncJobSeekerToTasks가 서버 API로 이미 동기화하므로 클라이언트 직접 쓰기를 생략
      if (currentTaskId && !isOwnTaskScope()) {
        try {
          const allowPaymentDates = canCurrentUserEditPaymentDates();
          const directTaskPayload: Record<string, any> = {
            totalFee: formData.totalFee || 0,
            downPayment: formData.downPayment || 0,
            balance: formData.balance || 0,
            itemizedFees: formData.itemizedFees || [],
            jobSeekerId: savedSeekerId,
            foreignJobSeekerId: savedSeekerId,
            managementNo: finalManagementNo,
            customerId: finalCustomerId,
            ...(allowPaymentDates ? {
              downPaymentDate: formData.downPaymentDate || '',
              isDownPaymentPaid: !!formData.downPaymentDate,
              balanceDate: formData.balanceDate || '',
              isBalancePaid: !!formData.balanceDate,
            } : {}),
            ...(downPaymentDateChangedRef.current && formData.downPaymentDate ? {
              ...(!matchedLinkedTask?.contractDate ? { contractDate: formData.downPaymentDate } : {}),
              ...(normalizeTaskStatus(matchedLinkedTask?.status, 'consultation') === 'consultation'
                ? { status: 'contract' }
                : {})
            } : {}),
            updatedAt: new Date().toISOString(),
          };
          await updateDoc(doc(db, 'tasks', currentTaskId), removeUndefinedDeep(directTaskPayload));
        } catch (directTaskErr) {
          console.warn('Direct task fee update failed:', directTaskErr);
        }
      }

      // 4.6 구직자 상태 변경 사항을 연계 업무 상태에 동기화
      try {
        await syncJobSeekerStatusToTasks({
          ...dataToSave,
          id: savedSeekerId,
          customerId: finalCustomerId,
          managementNo: finalManagementNo,
          taskId: currentTaskId,
          status: formData.status,
        }, formData.status);
      } catch (statusSyncErr) {
        console.error('Job seeker status synchronization failed:', statusSyncErr);
      }

      // 5. 첨부파일 업로드 및 교체 처리
      // 규칙 1: 공통서류 -> 고객 폴더의 '공통서류' 하위 폴더에 저장
      // 규칙 2: 공통서류 이외의 모든 파일 -> 구직자 관리번호 폴더에 저장
      // 규칙 3: 기본 파일(프로필사진, 외국인등록증 앞/뒤, 체크리스트) 교체 시 기존 Drive 파일은 휴지통으로 이동
      // 규칙 4: task_files 컬렉션에 customerId, taskId, managementNo, driveFileId, driveFolderId, webViewLink, category 등 저장
      const currentUser = auth.currentUser;
      const userProfile = (users || []).find(u => u.uid === currentUser?.uid);
      const uploaderUid = currentUser?.uid || '';
      const uploaderName = userProfile?.displayName || currentUser?.displayName || '담당자';
      const nowIso = new Date().toISOString();

      // 고객 공통서류 폴더 ID 미리 구하기
      let commonFolderId = '';
      if (finalCustomerId) {
        try {
          const custFolderRes = await ensureCustomerFolder(finalCustomerId, {
            name: formData.name,
            nameKor: formData.nameKor,
            contact: formData.contact,
          });
          commonFolderId = custFolderRes?.subfolders?.common || custFolderRes?.folderId || '';
        } catch (commonErr) {
          console.error('Failed to resolve common folder ID:', commonErr);
        }
      }

      const uploadOrReplaceStandardFile = async (
        file: File,
        category: '프로필사진' | '여권' | '외국인등록증_앞면' | '외국인등록증_뒷면' | '외국인등록증' | '체크리스트',
        targetFolderId: string,
        nameSuffix: string
      ) => {
        if (!targetFolderId) return null;

        // 1) 기존 동일 카테고리 파일 찾기 -> 휴지통 이동 및 DB 정리
        const oldFiles = existingFiles.filter(f => {
          if (category === '외국인등록증') {
            return f.category === '외국인등록증' || f.category === '외국인등록증_앞면' || f.category === '외국인등록증_뒷면';
          }
          return f.category === category;
        });

        for (const oldFile of oldFiles) {
          if (oldFile && oldFile.id) {
            try {
              await removeUnifiedFile(oldFile.id);
            } catch (trashErr) {
              console.warn(`Failed to trash previous ${category} file:`, trashErr);
            }
          }
        }

        // 2) 파일명 구성: 영문(한글)_문서종류.확장자 고정 명명 규칙 적용
        const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
        const getPersonNameWithKor = (name?: string, nameKor?: string) => {
          const eng = (name || '').trim();
          const kor = (nameKor || '').trim();
          if (eng && kor) return `${eng}(${kor})`;
          if (eng) return eng;
          if (kor) return kor;
          return '외국인';
        };

        let docLabel = nameSuffix;
        if (nameSuffix === '프로필사진' || nameSuffix === '프로필 사진') docLabel = '프로필 사진';
        else if (nameSuffix === '구직자_체크리스트' || nameSuffix === '체크리스트') docLabel = '체크리스트';
        else if (nameSuffix === '외국인등록증') docLabel = '외국인등록증';
        else if (nameSuffix === '여권') docLabel = '여권';
        else if (nameSuffix === '외국인등록증_앞면') docLabel = '외국인등록증_앞면';
        else if (nameSuffix === '외국인등록증_뒷면') docLabel = '외국인등록증_뒷면';

        const personName = getPersonNameWithKor(formData.name, (formData as any).nameKor);
        const customFileName = ext ? `${personName}_${docLabel}.${ext}` : `${personName}_${docLabel}`;
        const renamedFile = new File([file], customFileName, { type: file.type });

        // 3) 기존 Resumable Upload 호출
        const driveResult = await uploadFileToDrive(
          renamedFile,
          category === '외국인등록증' || category === '프로필사진' || category === '여권' ? '공통서류' : category,
          formData.name.trim(),
          undefined,
          undefined,
          undefined,
          targetFolderId
        );

        const { fileScope, scopeKey } = getUploadFileScopeAndKey(
          category,
          renamedFile.name,
          { customerId: finalCustomerId, jobSeekerId: savedSeekerId, taskId: currentTaskId }
        );

        // 4) task_files 메타데이터 저장
        await addUnifiedFile({
          customerId: finalCustomerId,
          taskId: currentTaskId,
          managementNo: finalManagementNo,
          jobSeekerId: savedSeekerId,
          driveFileId: driveResult.id,
          driveFolderId: targetFolderId,
          webViewLink: driveResult.webViewLink || '',
          data: driveResult.webViewLink || '',
          category,
          name: renamedFile.name,
          size: renamedFile.size,
          type: renamedFile.type,
          uploadedById: uploaderUid,
          uploadedByName: uploaderName,
          uploadedAt: nowIso,
          fileScope,
          scopeKey
        }, {
          uid: uploaderUid,
          displayName: uploaderName
        });

        return driveResult;
      };

      if (driveFolderInfo.driveFolderId) {
        // 5-1. 프로필 사진 업로드 (공통서류 폴더에 저장)
        if (profilePhotoFile) {
          setUploadStatusMsg('프로필 사진 업로드 중...');
          const uploadFolderId = commonFolderId || driveFolderInfo.driveFolderId;
          const result = await uploadOrReplaceStandardFile(profilePhotoFile, '프로필사진', uploadFolderId, '프로필사진');
          const finalUploadedPhotoUrl = result?.webViewLink || initialPhotoUrl;
          if (finalUploadedPhotoUrl) {
            (formData as any).photoUrl = finalUploadedPhotoUrl;
            const photoPayload = {
              profilePhotoUrl: finalUploadedPhotoUrl,
              photoUrl: finalUploadedPhotoUrl,
              profilePhotoFileId: result?.id || null,
              profilePhotoUpdatedAt: Date.now(),
            };
            if (finalCustomerId) {
              try {
                await updateDoc(doc(db, 'customers', finalCustomerId), photoPayload);
              } catch (custPhotoErr) {
                console.error('Failed to update customer photoUrl:', custPhotoErr);
              }
            }
            if (savedSeekerId) {
              try {
                await updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), photoPayload);
              } catch (seekerPhotoErr) {
                console.error('Failed to update seeker photoUrl:', seekerPhotoErr);
              }
            }
            if (currentTaskId) {
              try {
                if (isOwnTaskScope()) {
                  await callEntitySyncApi('SYNC_JOB_SEEKER_TO_TASKS', {
                    mode: 'photoOnly',
                    seekerId: savedSeekerId,
                    photoUrl: finalUploadedPhotoUrl,
                    seekerData: {
                      id: savedSeekerId,
                      taskId: currentTaskId,
                      customerId: finalCustomerId,
                      managementNo: finalManagementNo,
                      photoUrl: finalUploadedPhotoUrl,
                    },
                  });
                } else {
                  await updateDoc(doc(db, 'tasks', currentTaskId), {
                    customerPhotoUrl: finalUploadedPhotoUrl,
                    photoUrl: finalUploadedPhotoUrl
                  });
                }
              } catch (taskPhotoErr) {
                console.error('Failed to update task photoUrl:', taskPhotoErr);
              }
            }
          }
        }

        // 5-2. 여권 업로드 (공통서류 폴더에 저장)
        if (passportFile) {
          setUploadStatusMsg('여권 업로드 중...');
          const uploadFolderId = commonFolderId || driveFolderInfo.driveFolderId;
          await uploadOrReplaceStandardFile(passportFile, '여권', uploadFolderId, '여권');
        }

        // 5-3. 외국인등록증 업로드 (공통서류 폴더에 저장)
        if (arcFile) {
          setUploadStatusMsg('외국인등록증 업로드 중...');
          const uploadFolderId = commonFolderId || driveFolderInfo.driveFolderId;
          await uploadOrReplaceStandardFile(arcFile, '외국인등록증', uploadFolderId, '외국인등록증');
        }

        if (arcFrontFile) {
          setUploadStatusMsg('외국인등록증 앞면 업로드 중...');
          await uploadOrReplaceStandardFile(arcFrontFile, '외국인등록증_앞면', driveFolderInfo.driveFolderId, '외국인등록증_앞면');
        }

        if (arcBackFile) {
          setUploadStatusMsg('외국인등록증 뒷면 업로드 중...');
          await uploadOrReplaceStandardFile(arcBackFile, '외국인등록증_뒷면', driveFolderInfo.driveFolderId, '외국인등록증_뒷면');
        }

        // 5-4. 체크리스트 업로드
        if (checklistFile) {
          setUploadStatusMsg('체크리스트 서류 업로드 중...');
          await uploadOrReplaceStandardFile(checklistFile, '체크리스트', driveFolderInfo.driveFolderId, '체크리스트');
        }

        // 5-5. 추가 첨부파일 업로드 (구직자 관리번호 폴더에 저장, 기존 목록 뒤에 추가)
        if (additionalFiles.length > 0) {
          setUploadStatusMsg('추가 첨부파일 동시 업로드 중...');
          await Promise.all(
            additionalFiles.map(async (af) => {
              const finalFileName = af.name || af.file.name;
              const renamedFile = new File([af.file], finalFileName, { type: af.file.type });

              const driveResult = await uploadFileToDrive(
                renamedFile,
                '기타',
                formData.name.trim(),
                undefined,
                undefined,
                undefined,
                driveFolderInfo.driveFolderId
              );

              const { fileScope, scopeKey } = getUploadFileScopeAndKey(
                '기타',
                renamedFile.name,
                { customerId: finalCustomerId, jobSeekerId: savedSeekerId, taskId: currentTaskId }
              );

              await addUnifiedFile({
                customerId: finalCustomerId,
                taskId: currentTaskId,
                managementNo: finalManagementNo,
                jobSeekerId: savedSeekerId,
                driveFileId: driveResult.id,
                driveFolderId: driveFolderInfo.driveFolderId,
                webViewLink: driveResult.webViewLink || '',
                data: driveResult.webViewLink || '',
                category: '기타',
                name: renamedFile.name,
                size: renamedFile.size,
                type: renamedFile.type,
                uploadedById: uploaderUid,
                uploadedByName: uploaderName,
                uploadedAt: nowIso,
                fileScope,
                scopeKey
              }, {
                uid: uploaderUid,
                displayName: uploaderName
              });
            })
          );
        }
      }

      // 5-6. 공통서류 업로드 (고객 폴더의 '공통서류' 하위 폴더에 저장)
      if (commonFiles.length > 0 && finalCustomerId) {
        setUploadStatusMsg('고객 공통서류 동시 업로드 중...');
        try {
          const custFolderRes = await ensureCustomerFolder(finalCustomerId, {
            name: formData.name,
            nameKor: formData.nameKor,
            contact: formData.contact,
          });
          const commonFolderId = custFolderRes?.subfolders?.common || custFolderRes?.folderId;

          await Promise.all(
            commonFiles.map(async (cFile) => {
              const driveResult = await uploadFileToDrive(
                cFile,
                '공통서류',
                formData.name.trim(),
                undefined,
                undefined,
                undefined,
                commonFolderId
              );

              const { fileScope, scopeKey } = getUploadFileScopeAndKey(
                '공통서류',
                cFile.name,
                { customerId: finalCustomerId, jobSeekerId: savedSeekerId, taskId: currentTaskId }
              );

              await addUnifiedFile({
                customerId: finalCustomerId,
                taskId: currentTaskId,
                managementNo: finalManagementNo,
                jobSeekerId: savedSeekerId,
                driveFileId: driveResult.id,
                driveFolderId: commonFolderId,
                webViewLink: driveResult.webViewLink || '',
                data: driveResult.webViewLink || '',
                category: '공통서류',
                name: cFile.name,
                size: cFile.size,
                type: cFile.type,
                uploadedById: uploaderUid,
                uploadedByName: uploaderName,
                uploadedAt: nowIso,
                fileScope,
                scopeKey
              }, {
                uid: uploaderUid,
                displayName: uploaderName
              });
            })
          );
        } catch (cErr) {
          console.error('Failed to upload common documents:', cErr);
        }
      }

      setIsModalOpen(false);
      setFormData(initialFormState);
      setProfilePhotoFile(null);
      setPassportFile(null);
      setArcFile(null);
      setArcFrontFile(null);
      setArcBackFile(null);
      setChecklistFile(null);
      setCommonFiles([]);
      setAdditionalFiles([]);
      setExistingFiles([]);
      setUploadStatusMsg('');
      fetchSeekers();
      fetchCustomers();

      setToast({
        message: "새로운 구직자 등록이 완료되었습니다.",
        type: "success"
      });
    } catch (error: any) {
      console.error('Error adding/saving job seeker:', error);
      const isQuota = error?.message?.includes('Quota limit exceeded') || error?.message?.includes('Quota exceeded');
      const errMsg = isQuota
        ? 'Firestore 일일 무료 읽기 할당량(Free daily read units)이 초과되었습니다. 할당량은 매일 자정(태평양시 기준)에 초기화되거나 Firebase Console에서 업그레이드가 가능합니다.'
        : (error?.message || '알 수 없는 오류가 발생했습니다.');
      setToast({
        message: `저장 중 오류가 발생했습니다: ${errMsg}`,
        type: "error"
      });
    } finally {
      setSubmitting(false);
      setUploadStatusMsg('');
    }
  };

  const handleOpenRegistrationModal = async () => {
    if (!canCreateSeeker) {
      setToast({ message: '구직자를 등록할 권한이 없습니다.', type: 'error' });
      return;
    }
    savedDownPaymentDateRef.current = '';
    setFormData(initialFormState);
    setInitialSnapshot('');
    setIsFeeEditing(false);
    setProfilePhotoFile(null);
    setPassportFile(null);
    setArcFile(null);
    setArcFrontFile(null);
    setArcBackFile(null);
    setChecklistFile(null);
    setCommonFiles([]);
    setAdditionalFiles([]);
    setExistingFiles([]);
    setUploadStatusMsg('');
    setIsViewMode(false);
    setIsModalOpen(true);
    try {
      const peekNo = await generateJobSeekerManagementNo(true);
      const autoDate = parseConsultationDateFromMgmtNo(peekNo);
      setFormData(prev => ({
        ...prev,
        managementNo: prev.managementNo || peekNo,
        consultationDate: prev.consultationDate || autoDate || ''
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'counters/job_seekers');
    }
  };

  const visibleSeekers = React.useMemo(
    () =>
      seekers.filter((s) => {
        if (!canSeeTestRecord(s as any, testAccountUids, profile)) return false;
        if (immigrationScope === 'own') {
          if (!profile?.uid) return false;
          const ownField =
            (s as any).assignedStaffId === profile.uid ||
            (s as any).createdById === profile.uid;
          if (ownField) return true;
          const linked = findLinkedTaskForSeeker(s);
          return Boolean(linked && linked.assignedStaffId === profile.uid);
        }
        return true;
      }),
    [seekers, testAccountUids, profile, immigrationScope, allContextTasks]
  );

  const statusCounts = React.useMemo(() => {
    const counts: Record<string, number> = {
      "전체": visibleSeekers.length,
    };
    currentStatusOptions.forEach((opt) => {
      counts[opt] = 0;
    });
    visibleSeekers.forEach((s) => {
      const st = getSeekerStatus(s);
      if (counts[st] !== undefined) {
        counts[st] += 1;
      } else {
        counts[st] = (counts[st] || 0) + 1;
      }
    });
    return counts;
  }, [visibleSeekers, currentStatusOptions]);

  const filteredSeekers = visibleSeekers.filter(s => {
    const st = getSeekerStatus(s);
    if (activeStatusTab !== "전체" && st !== activeStatusTab) {
      return false;
    }
    if (!searchQuery) return true;
    const queryTrimmed = searchQuery.trim();
    const queryLower = queryTrimmed.toLowerCase();
    const queryDigits = queryTrimmed.replace(/[^0-9]/g, "");

    // 1. 구직자 개인 연락처
    const contact = s.contact || "";
    const contactDigits = contact.replace(/[^0-9]/g, "");

    // 2. 직전 근무처 연락처
    const currentWorkplaceContact = s.currentWorkplaceContact || "";
    const currentWorkplaceContactDigits = currentWorkplaceContact.replace(/[^0-9]/g, "");

    // 3. 이전 근무처 연락처 (하위호환 단일 필드)
    const prevWorkplace2Contact = s.prevWorkplace2Contact || "";
    const prevWorkplace2ContactDigits = prevWorkplace2Contact.replace(/[^0-9]/g, "");

    // 4. 연동된 고객 연락처
    const matchedCustomer = s.customerId ? (customers || []).find(c => c.id === s.customerId) : null;
    const customerContact = matchedCustomer?.contact || "";
    const customerContactDigits = customerContact.replace(/[^0-9]/g, "");

    // 연락처 매칭 (문자열 부분 일치 또는 숫자만 추출 비교)
    const matchesContact =
      (contact && contact.toLowerCase().includes(queryLower)) ||
      (queryDigits.length > 0 && contactDigits.length > 0 && contactDigits.includes(queryDigits)) ||
      (currentWorkplaceContact && currentWorkplaceContact.toLowerCase().includes(queryLower)) ||
      (queryDigits.length > 0 && currentWorkplaceContactDigits.length > 0 && currentWorkplaceContactDigits.includes(queryDigits)) ||
      (prevWorkplace2Contact && prevWorkplace2Contact.toLowerCase().includes(queryLower)) ||
      (queryDigits.length > 0 && prevWorkplace2ContactDigits.length > 0 && prevWorkplace2ContactDigits.includes(queryDigits)) ||
      (customerContact && customerContact.toLowerCase().includes(queryLower)) ||
      (queryDigits.length > 0 && customerContactDigits.length > 0 && customerContactDigits.includes(queryDigits));

    if (matchesContact) return true;

    // 5. 이전 근무처 동적 목록 연락처 매칭
    if (s.prevWorkplaces && Array.isArray(s.prevWorkplaces)) {
      const prevArrayMatch = s.prevWorkplaces.some(pw => {
        const pwContact = pw.contact || "";
        const pwDigits = pwContact.replace(/[^0-9]/g, "");
        return (
          (pwContact && pwContact.toLowerCase().includes(queryLower)) ||
          (queryDigits.length > 0 && pwDigits.length > 0 && pwDigits.includes(queryDigits))
        );
      });
      if (prevArrayMatch) return true;
    }

    // 6. 기본 인적사항, 관리번호, 희망직무, 근무지, 국적, 체류자격 등
    return (
      s.name?.toLowerCase().includes(queryLower) ||
      s.nameKor?.toLowerCase().includes(queryLower) ||
      s.managementNo?.toLowerCase().includes(queryLower) ||
      s.registrationNumber?.toLowerCase().includes(queryLower) ||
      s.desiredJobNotes?.toLowerCase().includes(queryLower) ||
      s.desiredJob1?.toLowerCase().includes(queryLower) ||
      s.desiredJob2?.toLowerCase().includes(queryLower) ||
      s.desiredJob3?.toLowerCase().includes(queryLower) ||
      s.desiredLocation?.toLowerCase().includes(queryLower) ||
      s.nationality?.toLowerCase().includes(queryLower) ||
      s.visaType?.toLowerCase().includes(queryLower) ||
      s.desiredVisaType?.toLowerCase().includes(queryLower) ||
      matchedCustomer?.name?.toLowerCase().includes(queryLower) ||
      matchedCustomer?.nameKor?.toLowerCase().includes(queryLower)
    );
  });

  return (
    <div className={cn("space-y-4", !embedded && "max-w-6xl mx-auto")}>
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-1">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-2xl">
              <Users size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold dark:text-white flex items-center gap-2">
                구직 외국인
              </h2>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">외국인 인재풀을 관리하고 채용을 연결하세요.</p>
            </div>
          </div>
          {canCreateSeeker && (
            <button
              type="button"
              onClick={() => {
                if (onRegisterJobSeeker && onRegisterJobSeeker() !== false) {
                  return;
                }
                handleOpenRegistrationModal();
              }}
              className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm"
              title="구직 외국인 신규 등록"
            >
              <Plus size={20} />
            </button>
          )}
        </div>
      )}

      {/* 1. 검색창 */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-2 flex relative z-20">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search size={16} className="text-neutral-400" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="이름, 연락처, 직무, 근무지, 국적/비자로 검색"
            className="w-full pl-9 pr-10 py-2.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/50 dark:text-white transition-all text-sm"
          />
          {searchQuery && (
            <button 
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute inset-y-0 right-0 pr-3 flex items-center"
            >
              <div className="bg-neutral-200 dark:bg-neutral-700 rounded-full p-0.5 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors">
                <X size={12} className="text-neutral-500 dark:text-neutral-300" />
              </div>
            </button>
          )}
        </div>
      </div>

      {/* 2. 탭별 (구직자 목록 탭) */}
      <div className="flex items-center gap-1.5 overflow-x-auto p-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-xs no-scrollbar">
        {currentStatusTabs.map((tab, tabIdx) => {
          const isActive = activeStatusTab === tab;
          const count = statusCounts[tab] || 0;
          return (
            <button
              key={`tab-${tab}-${tabIdx}`}
              type="button"
              onClick={() => setActiveStatusTab(tab)}
              className={cn(
                "flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold transition-all whitespace-nowrap shrink-0",
                isActive
                  ? "bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 font-bold"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800"
              )}
            >
              <span>{tab}</span>
              <span
                className={cn(
                  "px-2 py-0.5 text-xs rounded-full font-bold transition-all",
                  isActive
                    ? "bg-blue-600 text-white dark:bg-blue-500"
                    : "bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400"
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-neutral-500">
          <Loader2 size={48} className="animate-spin mb-4 text-blue-500" />
          <p>인재풀을 불러오는 중입니다...</p>
        </div>
      ) : filteredSeekers.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-100 dark:border-neutral-800">
          <Users size={48} className="mb-4 text-neutral-300 dark:text-neutral-700" />
          <p className="text-lg font-medium dark:text-neutral-300">
            {searchQuery ? '검색 결과가 없습니다.' : `${activeStatusTab !== '전체' ? `[${activeStatusTab}] 상태의 ` : ''}구직자가 없습니다.`}
          </p>
          {!searchQuery && (
            <p className="text-sm text-neutral-400 mt-2">상단의 등록 버튼을 눌러 인재풀에 추가해보세요.</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 relative z-10">
          {filteredSeekers.map((seeker, idx) => (
            <JobSeekerListCard
              key={seeker.id ? `${seeker.id}-${idx}` : `seeker-${idx}`}
              seeker={seeker}
              customers={customers}
              tasks={allContextTasks}
              visaTypes={visaTypes}
              seekerTypeItems={liveStatusConfig.seekerTypes}
              statusMappings={liveStatusConfig.mappings}
              index={idx}
              onPhotoPreview={(data) => {
                handleOpenSeekerDocumentsPreview(seeker, data);
              }}
              onClick={() => {
                const loadedPrevWorkplaces: PrevWorkplaceItem[] = (seeker.prevWorkplaces && seeker.prevWorkplaces.length > 0)
                  ? seeker.prevWorkplaces.map((pw: any, i) => ({
                      id: pw.id || `prev-${i + 1}`,
                      companyName: pw.companyName || '',
                      ceo: pw.ceo || pw.representative || '',
                      job: pw.job || pw.jobRole || '',
                      contact: formatPhoneNumber(pw.contact || pw.phone || ''),
                      period: pw.period || (pw.startDate && pw.endDate ? `${pw.startDate} ~ ${pw.endDate}` : '') || '',
                      salary: pw.salary || '',
                      address: pw.address || pw.location || '',
                      detailAddress: pw.detailAddress || pw.detailedAddress || '',
                      reasonForLeaving: pw.reasonForLeaving || ''
                    }))
                  : [{
                      id: 'prev-1',
                      companyName: seeker.prevWorkplace2Company || '',
                      ceo: seeker.prevWorkplace2Ceo || '',
                      job: seeker.prevWorkplace2Job || '',
                      contact: formatPhoneNumber(seeker.prevWorkplace2Contact || ''),
                      period: seeker.prevWorkplace2Period || '',
                      salary: seeker.prevWorkplace2Salary || '',
                      address: seeker.prevWorkplace2Address || '',
                      detailAddress: (seeker as any).prevWorkplace2DetailAddress || '',
                      reasonForLeaving: (seeker as any).prevWorkplace2ReasonForLeaving || ''
                    }];

                const manualExps = (seeker.manualExperience && seeker.manualExperience.length > 0)
                  ? seeker.manualExperience
                  : (seeker.experience || []).filter(e => e.sourceType === 'manual');

                // Check for linked task to synchronize fee and task info
                const linkedTask = (allContextTasks || []).find(t => 
                  (seeker.taskId && t.id === seeker.taskId) ||
                  (seeker.taskSerialNumber && t.serialNumber === seeker.taskSerialNumber)
                ) || (allContextTasks || []).find(t =>
                  (seeker.managementNo && t.managementNo === seeker.managementNo) ||
                  (seeker.id && (t.foreignJobSeekerId === seeker.id || t.jobSeekerId === seeker.id)) ||
                  (seeker.customerId && t.customerId === seeker.customerId) ||
                  (seeker.name && t.customerName && t.customerName.trim() === seeker.name.trim())
                );

                // Safe fee resolution: Prefer positive non-zero fee from either source so values are never reset to 0
                const resolveFeeNumber = (val1?: number | null, val2?: number | null) => {
                  if (val1 !== undefined && val1 !== null && val1 > 0) return val1;
                  if (val2 !== undefined && val2 !== null && val2 > 0) return val2;
                  if (val1 !== undefined && val1 !== null) return val1;
                  if (val2 !== undefined && val2 !== null) return val2;
                  return 0;
                };
                const resolveFeeString = (s1?: string, s2?: string) => (s1 && s1.trim()) ? s1 : (s2 || '');
                const resolveFeeArray = (a1?: any[], a2?: any[]) => (a1 && a1.length > 0) ? a1 : (a2 && a2.length > 0) ? a2 : [];

                const finalTotalFee = resolveFeeNumber(seeker.totalFee, linkedTask?.totalFee);
                const finalDownPayment = resolveFeeNumber(seeker.downPayment, linkedTask?.downPayment);
                const finalDownPaymentDate = resolveFeeString(seeker.downPaymentDate, linkedTask?.downPaymentDate);
                const finalBalance = resolveFeeNumber(seeker.balance, linkedTask?.balance);
                const finalBalanceDate = resolveFeeString(seeker.balanceDate, linkedTask?.balanceDate);
                const finalItemizedFees = resolveFeeArray(seeker.itemizedFees, linkedTask?.itemizedFees);
                const finalSchedules = (linkedTask?.schedules !== undefined && linkedTask.schedules.length > 0)
                  ? linkedTask.schedules
                  : ((seeker as any).schedules || []);

                const loadedAccounts = ((seeker as any).accounts && (seeker as any).accounts.length > 0)
                  ? (seeker as any).accounts
                  : ((seeker as any).jobSearchInfo?.accounts && (seeker as any).jobSearchInfo.accounts.length > 0)
                    ? (seeker as any).jobSearchInfo.accounts
                    : (linkedTask?.jobSearchInfo?.accounts && linkedTask.jobSearchInfo.accounts.length > 0)
                      ? linkedTask.jobSearchInfo.accounts
                      : [{ id: 'acc-1', title: '', username: '', password: '' }];

                const seekerPayload = {
                  ...initialFormState,
                  ...seeker,
                  taskId: linkedTask?.id || seeker.taskId || '',
                  taskSerialNumber: linkedTask?.serialNumber || seeker.taskSerialNumber || '',
                  totalFee: finalTotalFee,
                  downPayment: finalDownPayment,
                  downPaymentDate: finalDownPaymentDate,
                  isDownPaymentPaid: !!finalDownPaymentDate,
                  balance: finalBalance,
                  balanceDate: finalBalanceDate,
                  isBalancePaid: !!finalBalanceDate,
                  itemizedFees: finalItemizedFees,
                  schedules: finalSchedules,
                  contact: formatPhoneNumber(seeker.contact || ''),
                  currentWorkplaceContact: formatPhoneNumber(seeker.currentWorkplaceContact || ''),
                  prevWorkplaces: loadedPrevWorkplaces,
                  manualExperience: manualExps,
                  accounts: loadedAccounts,
                  annualIncome: seeker.annualIncome || linkedTask?.annualIncome || '',
                  annualIncomePrevYear2: seeker.annualIncomePrevYear2 || linkedTask?.annualIncomePrevYear2 || '',
                  consent: seeker.consent ?? (seeker as any).jobSearchInfo?.consent ?? linkedTask?.jobSearchInfo?.consent ?? false,
                };
                savedDownPaymentDateRef.current = finalDownPaymentDate.trim();
                setFormData(seekerPayload as any);
                setInitialSnapshot(JSON.stringify(seekerPayload));
                setIsFeeEditing(false);
                setProfilePhotoFile(null);
                setPassportFile(null);
                setArcFile(null);
                setArcFrontFile(null);
                setArcBackFile(null);
                setChecklistFile(null);
                setCommonFiles([]);
                setAdditionalFiles([]);
                setUploadStatusMsg('');
                loadExistingFiles(seeker.managementNo, seeker.customerId, seeker.id, seeker.taskId);
                setIsViewMode(true);
                setIsModalOpen(true);
              }}
              rightActions={
                <>
                  {canExportSeeker && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPdfSeeker(seeker);
                        setSelectedPdfTemplateKey(undefined);
                        setPdfAutoFillMode('manual');
                        setIsPdfAutoFillModalOpen(true);
                      }}
                      className="p-2 text-neutral-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                      title="PDF 서식 자동작성 (활성 버전 매핑)"
                    >
                      <FileText size={16} />
                    </button>
                  )}
                  {canDeleteSeeker && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteJobSeeker(seeker);
                      }}
                      className="p-2 text-neutral-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                      title="구직자 삭제 (전용 폴더 휴지통 이동)"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </>
              }
            />
          ))}
        </div>
      )}

      {/* Registration Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div 
            role="dialog"
            aria-modal="true"
            className={cn(
              "fixed inset-0 z-50 flex items-center justify-center transition-all duration-200",
              isMaximized ? "p-0" : "px-4 py-8"
            )}
          >
            {/* Backdrop: 외부 클릭 시 모달이 닫히지 않도록 onClick 제거 (우측 상단 X 버튼으로만 닫힘) */}
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className={cn(
                "relative w-full bg-white dark:bg-neutral-900 shadow-xl flex flex-col overflow-hidden transition-all duration-200",
                isMaximized
                  ? "w-full h-full max-w-none max-h-none rounded-none"
                  : "max-w-4xl max-h-[90vh] rounded-2xl"
              )}
            >
              {/* 등록 및 수정 저장 진행 시 전체 모달(헤더, 본문 스크롤 영역, 푸터)을 일괄 차단 및 커버하는 풀사이즈 오버레이 */}
              <UploadLockOverlay
                open={submitting}
                hasFiles={saveHasFiles}
                progress={saveUploadProgress}
              />
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <h3 className="text-xl font-bold dark:text-white flex items-center gap-2">
                  <UserPlus className="text-blue-500" size={24} />
                  {isViewMode ? '구직 외국인 상세정보' : ((formData as any).id ? '구직 외국인 정보 수정' : '신규 구직 외국인 등록')}
                </h3>
                <div className="flex items-center gap-2">
                  {/* 마지막 상태 변경 일자 및 상태 드롭다운 (하단 정렬) */}
                  <div className="flex items-end gap-1.5">
                    {(() => {
                      const statusDate = getSeekerStatusDate(formData as any);
                      if (!statusDate) return null;
                      return (
                        <span className="text-[11px] font-mono text-neutral-400 dark:text-neutral-500 font-medium pb-1 select-none">
                          {statusDate}
                        </span>
                      );
                    })()}
                    <select
                      value={getSeekerStatus(formData as any)}
                      disabled={!canEditSeeker}
                      onChange={(e) => {
                        const newStatus = e.target.value;
                        handleSeekerStatusChange(formData as any, newStatus);
                      }}
                      className={cn(
                        "text-xs font-bold px-3 py-2 rounded-lg border focus:outline-none transition-all shadow-xs",
                        canEditSeeker ? "cursor-pointer" : "cursor-default opacity-80",
                        getJobSeekerStatusBadgeColor(
                          getSeekerStatus(formData as any),
                          liveStatusConfig.mappings,
                          liveStatusConfig.seekerTypes,
                          { withBorder: true }
                        )
                      )}
                      title={canEditSeeker ? "구직자 상태 변경 (연계 업무 상태 자동 동기화)" : "상태"}
                    >
                      {currentStatusOptions.map((opt, optIdx) => (
                        <option key={`status-opt-${opt}-${optIdx}`} value={opt} className="bg-white dark:bg-neutral-900 text-neutral-800 dark:text-white">
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* PDF 자동작성 버튼 */}
                  {canExportSeeker && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPdfSeeker(formData);
                        setSelectedPdfTemplateKey(undefined);
                        setPdfAutoFillMode('manual');
                        setIsPdfAutoFillModalOpen(true);
                      }}
                      className="px-2.5 py-1.5 text-xs font-bold text-blue-600 bg-blue-50 dark:bg-blue-900/20 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 border border-blue-200 dark:border-blue-800/60 rounded-lg transition-colors flex items-center gap-1.5 shadow-xs"
                      title="선택한 서식의 활성 버전으로 구직자 정보 PDF 자동작성"
                    >
                      <FileText size={15} />
                      <span className="hidden sm:inline">PDF 자동작성</span>
                    </button>
                  )}

                  {/* 수정하기 버튼 */}
                  {isViewMode && canEditSeeker && (
                    <button
                      type="button"
                      onClick={() => {
                        const linkedTask = findLinkedTaskForSeeker(formData as any);
                        if (
                          linkedTask &&
                          onEditLinkedTask &&
                          onEditLinkedTask(linkedTask.id, {
                            initialTab: 'jobSeeker',
                            readOnly: false,
                          }) !== false
                        ) {
                          setIsModalOpen(false);
                          return;
                        }
                        setIsViewMode(false);
                      }}
                      className="p-2 text-blue-600 bg-blue-50 dark:bg-blue-900/20 dark:text-blue-400 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors"
                      title="수정하기"
                    >
                      <Edit2 size={18} />
                    </button>
                  )}

                  {/* 드라이브 전용 폴더 아이콘 버튼 (수정 아이콘 오른쪽) */}
                  {(formData.driveFolderWebViewLink || formData.driveFolderId) && (
                    <a
                      href={formData.driveFolderWebViewLink || `https://drive.google.com/drive/folders/${formData.driveFolderId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 text-amber-600 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-400 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800/60 rounded-lg transition-colors flex items-center justify-center"
                      title="Google Drive 전용 폴더 열기"
                    >
                      <Folder size={18} />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsMaximized(!isMaximized)}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500"
                    title={isMaximized ? "창 크기 복원" : "전체화면 최대화"}
                  >
                    {isMaximized ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
                  </button>
                  <button 
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      if (submittingRef.current || submitting) return;
                      const hasPending = Boolean(
                        profilePhotoFile ||
                          passportFile ||
                          arcFile ||
                          arcFrontFile ||
                          arcBackFile ||
                          checklistFile ||
                          commonFiles.length > 0 ||
                          additionalFiles.length > 0
                      );
                      if (hasPending && !isViewMode) {
                        setIsUnsavedCloseConfirmOpen(true);
                        return;
                      }
                      setFailedUploadDetails([]);
                      setIsModalOpen(false);
                    }}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6 relative">
                <form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">
                  <React.Suspense fallback={
                    <div className="flex flex-col items-center justify-center py-24 text-neutral-500">
                      <Loader2 size={36} className="animate-spin mb-3 text-blue-500" />
                      <p className="text-sm font-medium">입력 서식을 불러오는 중입니다...</p>
                    </div>
                  }>
                    <ForeignJobSeekerFormFields
                      profile={profile}
                      rolePermissionsMap={rolePermissionsMap}
                      formData={formData}
                      setFormData={setFormData}
                      isViewMode={isViewMode || submitting}
                      isReadOnly={isViewMode || submitting}
                      isEmbedded={false}
                      onDownPaymentDateChange={handleDownPaymentDateChange}
                      customers={customers}
                      onCustomerSelect={handleCustomerSelect}
                      profilePhotoFile={profilePhotoFile}
                      setProfilePhotoFile={setProfilePhotoFile}
                      passportFile={passportFile}
                      setPassportFile={setPassportFile}
                      arcFile={arcFile}
                      setArcFile={setArcFile}
                      checklistFile={checklistFile}
                      setChecklistFile={setChecklistFile}
                      additionalFiles={additionalFiles}
                      setAdditionalFiles={setAdditionalFiles}
                      existingFiles={existingFiles}
                      handleDeleteSingleFile={handleDeleteSingleFile}
                      deletingFileId={deletingFileId}
                      isDriveConnected={isDriveConnected}
                      isSyncingDrive={isSyncingDrive}
                      handleDriveSync={handleDriveSync}
                      uploadStatusMsg={uploadStatusMsg}
                      onOpenPostcode={handleOpenPostcode}
                      onOpenChecklistOcr={() => setIsChecklistOcrModalOpen(true)}
                      onOpenFilePreview={handleOpenFilePreview}
                      onOpenPdfAutoFill={canExportSeeker ? () => {
                        setSelectedPdfSeeker(formData);
                        setSelectedPdfTemplateKey(undefined);
                        setPdfAutoFillMode('manual');
                        setIsPdfAutoFillModalOpen(true);
                      } : undefined}
                    />
                  </React.Suspense>
                </form>
              </div>

              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex flex-col gap-3 shrink-0 bg-neutral-50 dark:bg-neutral-900">
                {failedUploadDetails.length > 0 && !isViewMode && (
                  <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-bold text-red-700 dark:text-red-300">
                        정보는 저장되었지만 아래 파일 {failedUploadDetails.length}건 업로드에 실패했습니다.
                      </p>
                      <div className="space-y-0.5 max-h-24 overflow-y-auto">
                        {failedUploadDetails.map((f, i) => (
                          <p key={`seeker-fail-${i}`} className="text-xs text-red-600 dark:text-red-400 truncate">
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
                  {(formData as any).id && !isViewMode && canDeleteSeeker && (
                    <button
                      type="button"
                      onClick={() => handleDeleteJobSeeker(formData as any)}
                      disabled={isDeletingSeeker || submitting}
                      className="px-3.5 py-2.5 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl transition-colors font-medium flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 size={14} />
                      <span>{isDeletingSeeker ? '삭제 중...' : '구직자 삭제'}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      if (submittingRef.current || submitting) return;
                      const hasPending = Boolean(
                        profilePhotoFile ||
                          passportFile ||
                          arcFile ||
                          arcFrontFile ||
                          arcBackFile ||
                          checklistFile ||
                          commonFiles.length > 0 ||
                          additionalFiles.length > 0
                      );
                      if (hasPending && !isViewMode) {
                        setIsUnsavedCloseConfirmOpen(true);
                        return;
                      }
                      setFailedUploadDetails([]);
                      setIsModalOpen(false);
                    }}
                    className="px-5 py-2.5 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl hover:bg-white dark:hover:bg-neutral-800 transition-colors font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isViewMode ? '닫기' : '취소'}
                  </button>

                  {(hasChanges || submitting) && ((formData as any).id ? canEditSeeker : canCreateSeeker) && (
                    <button
                      form="foreign-job-seeker-form"
                      type="submit"
                      disabled={submitting}
                      className="px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium text-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm animate-in fade-in zoom-in-95 duration-150"
                    >
                      {submitting && <Loader2 size={16} className="animate-spin" />}
                      <span>
                        {submitting
                          ? (uploadStatusMsg || ((formData as any).id ? '저장 중...' : '등록 중...'))
                          : ((formData as any).id ? '저장' : '등록')}
                      </span>
                    </button>
                  )}
                </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isPostcodeOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 rounded-xl shadow-xl w-full max-w-md overflow-hidden relative"
            >
              <div className="flex justify-between items-center p-4 border-b border-neutral-100 dark:border-neutral-800">
                <h3 className="font-bold">
                  {postcodeTarget?.type === 'residence' && '거주지 주소 검색'}
                  {postcodeTarget?.type === 'currentWorkplace' && '직전 근무처 주소 검색'}
                  {postcodeTarget?.type === 'prevWorkplace' && `이전 근무처 ${(postcodeTarget.index || 0) + 1} 주소 검색`}
                  {!postcodeTarget && '주소 검색'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsPostcodeOpen(false);
                    setPostcodeTarget(null);
                  }}
                  className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="h-[400px]">
                <DaumPostcodeEmbed onComplete={handlePostcodeComplete} />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <React.Suspense fallback={null}>
        {isChecklistOcrModalOpen && (
          <WorkChecklistUploadOcrModal
            isOpen={isChecklistOcrModalOpen}
            onClose={() => setIsChecklistOcrModalOpen(false)}
            initialFile={checklistFile}
            customerData={{
              name: formData.name,
              contact: formData.contact,
              nationality: formData.nationality,
              visaType: formData.visaType,
              address: formData.residence,
              birthDate: formData.birthDate,
              gender: formData.gender,
            }}
            jobSearchInfo={{
              desiredJobConditions: {
                desiredJobType: formData.desiredJobNotes || formData.desiredJob1,
                desiredWorkArea: formData.desiredLocation,
                desiredSalary: formData.desiredSalary,
              }
            } as any}
            onApply={handleChecklistOcrApply}
          />
        )}

        {previewPhotoData && (
          <PhotoPreviewModal
            isOpen={!!previewPhotoData}
            onClose={() => setPreviewPhotoData(null)}
            photoUrl={previewPhotoData?.url || ''}
            title={previewPhotoData?.title}
            subtitle={previewPhotoData?.subtitle}
          />
        )}

        {previewViewerFiles && previewViewerFiles.length > 0 && (
          <DocumentViewerModal
            onClose={() => setPreviewViewerFiles(null)}
            files={previewViewerFiles}
          />
        )}

        {/* 구직자 PDF 자동작성 모달 */}
        {isPdfAutoFillModalOpen && (
          <JobSeekerPdfAutoFillModal
            isOpen={isPdfAutoFillModalOpen}
            mode={pdfAutoFillMode}
            hideTemplateSelector={pdfAutoFillMode === "auto"}
            onClose={() => {
              setIsPdfAutoFillModalOpen(false);
              setSelectedPdfSeeker(null);
              setSelectedPdfTemplateKey(undefined);
              setSelectedPdfTemplateDoc(null);
              setPdfAutoFillMode("manual");
            }}
            jobSeeker={selectedPdfSeeker || formData}
            initialTemplateKey={selectedPdfTemplateKey}
            initialTemplateDoc={selectedPdfTemplateDoc}
            onJobSeekerUpdate={(updatedSeeker) => {
              if (formData && (formData as any).id === updatedSeeker.id) {
                setFormData((prev: any) => ({ ...prev, ...updatedSeeker }));
              }
            }}
          />
        )}
      </React.Suspense>

      <ConfirmModal
        isOpen={Boolean(pendingDepositRevertConfirm)}
        title="계약금 입금일 삭제"
        message="업무를 상담, 구직자를 등록으로 되돌릴까요?"
        confirmText="예"
        cancelText="아니오"
        type="warning"
        onConfirm={() => {
          const pending = pendingDepositRevertConfirm;
          setPendingDepositRevertConfirm(null);
          if (!pending) return;
          if (pending.source === 'fee') {
            handleSaveFee('revert');
          } else {
            handleSubmit(undefined, 'revert');
          }
        }}
        onCancel={() => {
          const pending = pendingDepositRevertConfirm;
          setPendingDepositRevertConfirm(null);
          if (!pending) return;
          if (pending.source === 'fee') {
            handleSaveFee('keep');
          } else {
            handleSubmit(undefined, 'keep');
          }
        }}
      />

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
          setArcFrontFile(null);
          setArcBackFile(null);
          setChecklistFile(null);
          setCommonFiles([]);
          setAdditionalFiles([]);
          setIsModalOpen(false);
        }}
        onCancel={() => setIsUnsavedCloseConfirmOpen(false)}
      />

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

    </div>
  );
}
