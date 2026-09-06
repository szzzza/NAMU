import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Users, Plus, Search, Loader2, X, MapPin, Briefcase, Phone, CheckCircle2, Calendar, User, Trash2, GraduationCap, Building2, ChevronDown, Edit2, Pencil, UserPlus, Sparkles, FileText, Save, Maximize2, Minimize2, ExternalLink, Folder, Upload, Image, FileCheck, AlertCircle, Paperclip, Eye, BookOpen, Coins, Link } from 'lucide-react';
import { cn, parseDate, formatDate, formatPhoneNumber, getCustomerDisplayName, numberToKorean } from '../lib/utils';
import { collection, addDoc, getDocs, getDoc, query, orderBy, serverTimestamp, where, doc, updateDoc, deleteDoc, runTransaction, onSnapshot } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import SearchableSelect from './SearchableSelect';
import { Customer, JobSearchInfo } from '../types';
import DatePicker, { registerLocale } from 'react-datepicker';
import DaumPostcodeEmbed from 'react-daum-postcode';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useData } from '../contexts/DataContext';
import { WorkChecklistUploadOcrModal } from './document-ocr/WorkChecklistUploadOcrModal';
import { ensureJobSeekerFolder, ensureCustomerFolder, uploadFileToDrive, trashDriveFile, checkDriveStatus, ensureTaskFolderInDrive } from '../services/googleApiService';
import { subscribeUnifiedFiles, getUnifiedFiles, getUploadFileScopeAndKey, addUnifiedFile, removeUnifiedFile, replaceUnifiedFile } from '../services/unifiedFileService';
import { parseBilingualName } from '../utils/checklistOcrMapper';
import { findExistingCustomer, mergeCustomerPayload } from '../utils/customerMatcher';
import { syncFromJobSeeker } from '../utils/entitySync';
import { prepareImageForOcr } from '../utils/ocrImageResizer';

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

  // 연동 업무 정보
  taskId?: string;
  taskSerialNumber?: string;
  taskContent?: string;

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
  itemizedFees?: { id: string; label: string; amount: number; isPaid?: boolean; date?: string; }[];

  createdAt: any;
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

export const getSeekerStatus = (s?: Partial<JobSeeker> | null): string => {
  if (!s) return '등록';
  const st = (s.status || '').trim();
  if (!st || st === '진행 중') return st === '진행 중' ? '진행' : '등록';
  return st;
};

export const getSeekerStatusBadgeStyle = (status: string) => {
  switch (status) {
    case '진행':
    case '진행 중':
      return 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800';
    case '면접':
      return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800';
    case '서류':
      return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800';
    case '완료(자사)':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
    case '완료(타사)':
      return 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800';
    case '보류':
      return 'bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700';
    case '등록':
    default:
      return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
  }
};

export default function ImmigrationTasksForeigners() {
  const { nationalities, visaTypes, users, customers: allContextCustomers, tasks: allContextTasks } = useData();
  const [seekers, setSeekers] = useState<JobSeeker[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeStatusTab, setActiveStatusTab] = useState<string>("전체");
  const [isModalOpen, setIsModalOpen] = useState(false);

  const generateJobSeekerManagementNo = async (peek: boolean = false): Promise<string> => {
    const now = new Date();
    const year = now.getFullYear();
    const yy = String(year).slice(2);
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const dateStr = `${yy}${mm}${dd}`;

    const counterRef = doc(db, "counters", `job_seekers_${dateStr}`);
    let sequence = 1;

    try {
      if (peek) {
        const snap = await getDoc(counterRef);
        if (snap.exists()) {
          sequence = (snap.data().count || 0) + 1;
        }
      } else {
        await runTransaction(db, async (transaction) => {
          const counterDoc = await transaction.get(counterRef);
          if (counterDoc.exists()) {
            sequence = (counterDoc.data().count || 0) + 1;
            transaction.update(counterRef, { count: sequence });
          } else {
            transaction.set(counterRef, { count: 1 });
          }
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `counters/job_seekers_${dateStr}`);
      try {
        const snap = await getDoc(counterRef);
        if (snap.exists()) {
          sequence = (snap.data().count || 0) + 1;
        }
      } catch (innerErr) {
        // Fallback to local time-based sequence if Firestore is inaccessible/exhausted
        sequence = (now.getHours() * 60 + now.getMinutes()) % 90 + 10;
      }
    }

    const seqStr = String(sequence).padStart(2, "0");
    return `${dateStr}_1${seqStr}`;
  };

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
        detailAddress: ''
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
    itemizedFees: [] as { id: string; label: string; amount: number; isPaid?: boolean; date?: string; }[],
  };

  type PostcodeTarget =
    | { type: 'residence' }
    | { type: 'currentWorkplace' }
    | { type: 'prevWorkplace'; index: number };

  const [formData, setFormData] = useState(initialFormState);
  const [submitting, setSubmitting] = useState(false);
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
    setFormData((prev) => ({
      ...prev,
      itemizedFees: [
        ...(prev.itemizedFees || []),
        {
          id: `fee-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          label: "",
          amount: 0,
          date: "",
        },
      ],
    }));
  };

  const updateItemizedFeeItem = (
    id: string,
    updates: Partial<{ label: string; amount: number; isPaid?: boolean; date?: string }>
  ) => {
    setFormData((prev) => {
      const updatedList = (prev.itemizedFees || []).map((item) =>
        item.id === id ? { ...item, ...updates } : item
      );
      const totalItemized = updatedList.reduce(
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
      const totalItemized = updatedList.reduce(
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

  const handleSaveFee = async () => {
    const seekerId = (formData as any).id;
    if (!seekerId) return;
    try {
      const feeUpdates = {
        totalFee: formData.totalFee || 0,
        downPayment: formData.downPayment || 0,
        downPaymentDate: formData.downPaymentDate || '',
        isDownPaymentPaid: !!formData.downPaymentDate,
        balance: formData.balance || 0,
        balanceDate: formData.balanceDate || '',
        isBalancePaid: !!formData.balanceDate,
        itemizedFees: formData.itemizedFees || [],
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'foreign_job_seekers', seekerId), feeUpdates);
      setSeekers(prev => prev.map(s => s.id === seekerId ? { ...s, ...feeUpdates } : s));

      const matchedTask = (allContextTasks || []).find(t => 
        ((formData as any).taskId && t.id === (formData as any).taskId) ||
        (formData.managementNo && t.managementNo === formData.managementNo) ||
        (seekerId && (t.foreignJobSeekerId === seekerId || t.jobSeekerId === seekerId)) ||
        (formData.customerId && t.customerId === formData.customerId) ||
        (formData.name && t.customerName && t.customerName.trim() === formData.name.trim())
      );
      const currentTaskId = (formData as any).taskId || matchedTask?.id;

      // Sync fee to linked task & customer
      await syncFromJobSeeker({
        id: seekerId,
        customerId: formData.customerId,
        managementNo: formData.managementNo,
        taskId: currentTaskId,
        name: formData.name,
        ...formData,
        ...feeUpdates,
      });

      setIsFeeEditing(false);
      alert('수임료 정보가 연동된 업무카드와 함께 성공적으로 저장되었습니다.');
    } catch (err) {
      console.error('Failed to save fee:', err);
      alert('수임료 정보 저장에 실패했습니다.');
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

  const [isChecklistOcrModalOpen, setIsChecklistOcrModalOpen] = useState(false);
  const [isDriveConnected, setIsDriveConnected] = useState<boolean>(false);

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
      setExistingFiles(files as any);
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
        setExistingFiles(files as any);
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
    if (!window.confirm(`'${fileRecord.name}' 파일을 삭제(휴지통으로 이동)하시겠습니까?`)) {
      return;
    }
    setDeletingFileId(fileRecord.id || fileRecord.driveFileId);
    try {
      if (fileRecord.id) {
        await removeUnifiedFile(fileRecord.id);
      }
      setExistingFiles(prev => prev.filter(f => f.id !== fileRecord.id && f.driveFileId !== fileRecord.driveFileId));
      alert('파일이 휴지통으로 이동되었습니다.');
    } catch (err) {
      console.error('Failed to delete/trash file:', err);
      alert('파일 삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingFileId(null);
    }
  };

  const handleDeleteJobSeeker = async (seeker: JobSeeker) => {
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
        const seventh = regClean.length >= 7 ? regClean.charAt(6) : '';
        let fullYear = 1900 + yy;
        if (['3', '4', '7', '8'].includes(seventh)) {
          fullYear = 2000 + yy;
        } else if (['1', '2', '5', '6'].includes(seventh)) {
          fullYear = 1900 + yy;
        } else {
          fullYear = yy <= 40 ? 2000 + yy : 1900 + yy;
        }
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
      dormStr = jobSearchInfoUpdates.desiredJobConditions.dormitoryStatus === 'yes' ? 'O (희망)' : (jobSearchInfoUpdates.desiredJobConditions.dormitoryStatus === 'no' ? 'X (불필요)' : '무관');
    } else if (rawOcrData.dormitory) {
      dormStr = rawOcrData.dormitory;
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
        registrationNumber: regNum || prev.registrationNumber,
      gender: (customerUpdates.gender || ((customerUpdates as any).customerGender === 'female' ? 'female' : 'male')) || prev.gender,
      birthDate: extractedBirthDate || prev.birthDate,
      contact: formatPhoneNumber(customerUpdates.contact || (customerUpdates as any).customerContact || rawOcrData.customerContact || prev.contact),
      nationality: customerUpdates.nationality || rawOcrData.nationality || prev.nationality,
      maritalStatus: mStatus || prev.maritalStatus,
      residence: customerUpdates.address || (customerUpdates as any).customerAddress || rawOcrData.customerAddress || prev.residence,

      visaType: customerUpdates.visaType || rawOcrData.currentVisa || prev.visaType,
      desiredVisaType: jobSearchInfoUpdates.desiredVisaType || rawOcrData.desiredVisa || prev.desiredVisaType,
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
      reasonForLeaving: rawOcrData.specialNotes || prev.reasonForLeaving,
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
      setFormData(prev => ({ ...prev, residence: fullAddress }));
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
    setLoading(true);
    const q = query(collection(db, 'foreign_job_seekers'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
      })) as JobSeeker[];
      setSeekers(data);
      setLoading(false);
    }, (error) => {
      console.error('Error listening to foreign_job_seekers:', error);
      handleFirestoreError(error, OperationType.LIST, 'foreign_job_seekers');
      setLoading(false);
    });

    fetchCustomers();

    return () => unsubscribe();
  }, []);

  const fetchSeekers = async () => {
    setLoading(true);
    try {
      const q = query(collection(db, 'foreign_job_seekers'), orderBy('createdAt', 'desc'));
      const snapshot = await getDocs(q);
      const data = snapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
      })) as JobSeeker[];
      setSeekers(data);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'foreign_job_seekers');
    } finally {
      setLoading(false);
    }
  };

  const fetchCustomers = async () => {
    try {
      const snapshot = await getDocs(collection(db, 'customers'));
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() })) as Customer[];
      setCustomers(data);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'customers');
    }
  };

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
        detailAddress: ''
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
        detailAddress: ''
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
      setFormData(prev => ({
        ...prev,
        customerId: customer.id,
        name: customer.name || '',
        nationality: customer.nationality || '',
        visaType: customer.visaType || '',
        contact: formatPhoneNumber(customer.contact || ''),
        birthDate: customer.birthDate || '',
        gender: customer.gender === 'female' ? 'female' : 'male',
        residence: customer.address || '',
        visaExpiryDate: customer.visaExpiryDate || '',
        currentWorkplace: customer.workplace || ''
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        ...initialFormState,
        customerId: ''
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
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

      const searchPool = (allContextCustomers && allContextCustomers.length > 0) ? allContextCustomers : customers;
      const matchedCustomer = findExistingCustomer(customerCandidate, searchPool);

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

      const customerPayload = mergeCustomerPayload(existingCustomerData, {
        name: formData.name.trim(),
        nameKor: (formData.nameKor || '').trim(),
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
      } else {
        // 신규 고객카드 생성 (중복이 없을 때만)
        const newCustRef = await addDoc(collection(db, 'customers'), {
          ...customerPayload,
          createdAt: new Date().toISOString()
        });
        finalCustomerId = newCustRef.id;
      }

      // 2. 구직자 관리번호 발급 (신규 등록 시 Firestore Transaction 원자적 증가)
      let finalManagementNo = (formData.managementNo || '').trim();
      const now = new Date();
      const year = now.getFullYear();
      const yy = String(year).slice(2);
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const dd = String(now.getDate()).padStart(2, "0");
      const todayPrefix = `${yy}${mm}${dd}_1`;

      if (!seekerId) {
        if (!finalManagementNo || finalManagementNo.startsWith(todayPrefix)) {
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
            formData.desiredJob1 ? `- 희망직무: ${formData.desiredJob1}` : '',
            formData.desiredLocation ? `- 희망지역: ${formData.desiredLocation}` : '',
            formData.currentWorkplace ? `- 직전 근무처: ${formData.currentWorkplace}` : '',
            formData.notes ? `- 특이사항(비고): ${formData.notes}` : ''
          ].filter(Boolean).join('\n');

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
            customerPhotoUrl: initialPhotoUrl || existingCustomerData?.photoUrl || '',
            photoUrl: initialPhotoUrl || existingCustomerData?.photoUrl || '',
            isJobSeeker: true,

            type: '출입국(VISA)' as const,
            taskContent: autoTaskContent,
            status: '접수' as const,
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

          const taskRef = await addDoc(collection(db, 'tasks'), newTaskData);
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
            formData.name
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
      const dataToSave = {
        ...formData,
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
        ...(createdTaskId ? {
          taskId: createdTaskId,
          taskSerialNumber: createdTaskSerial,
          taskContent: autoTaskContent
        } : {})
      };
      delete (dataToSave as any).id;
      
      let savedSeekerId = seekerId || '';
      if (seekerId) {
        const docRef = doc(db, 'foreign_job_seekers', seekerId);
        await updateDoc(docRef, {
          ...dataToSave,
          updatedAt: serverTimestamp()
        });
      } else {
        const newSeekerRef = await addDoc(collection(db, 'foreign_job_seekers'), {
          ...dataToSave,
          createdAt: serverTimestamp()
        });
        savedSeekerId = newSeekerRef.id;
      }

      // 4.5 연동 업무 및 고객 카드와 정보 양방향 동기화
      const currentTaskId = createdTaskId || (formData as any).taskId || '';
      try {
        await syncFromJobSeeker({
          id: savedSeekerId,
          customerId: finalCustomerId,
          managementNo: finalManagementNo,
          taskId: currentTaskId,
          ...dataToSave,
        });
      } catch (syncErr) {
        console.error('Cross-entity synchronization failed:', syncErr);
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
          const custFolderRes = await ensureCustomerFolder(finalCustomerId, formData.name.trim());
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

        // 2) 파일명 구성: {고객이름}_{구분}.확장자
        const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
        const customFileName = ext ? `${formData.name.trim()}_${nameSuffix}.${ext}` : `${formData.name.trim()}_${nameSuffix}`;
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
            if (finalCustomerId) {
              try {
                await updateDoc(doc(db, 'customers', finalCustomerId), { photoUrl: finalUploadedPhotoUrl });
              } catch (custPhotoErr) {
                console.error('Failed to update customer photoUrl:', custPhotoErr);
              }
            }
            if (savedSeekerId) {
              try {
                await updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), { photoUrl: finalUploadedPhotoUrl });
              } catch (seekerPhotoErr) {
                console.error('Failed to update seeker photoUrl:', seekerPhotoErr);
              }
            }
            if (currentTaskId) {
              try {
                await updateDoc(doc(db, 'tasks', currentTaskId), {
                  customerPhotoUrl: finalUploadedPhotoUrl,
                  photoUrl: finalUploadedPhotoUrl
                });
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
          setUploadStatusMsg('추가 첨부파일 업로드 중...');
          for (const af of additionalFiles) {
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
          }
        }
      }

      // 5-6. 공통서류 업로드 (고객 폴더의 '공통서류' 하위 폴더에 저장)
      if (commonFiles.length > 0 && finalCustomerId) {
        setUploadStatusMsg('고객 공통서류 업로드 중...');
        try {
          const custFolderRes = await ensureCustomerFolder(finalCustomerId, formData.name.trim());
          const commonFolderId = custFolderRes?.subfolders?.common || custFolderRes?.folderId;

          for (const cFile of commonFiles) {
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
          }
        } catch (cErr) {
          console.error('Failed to upload common documents:', cErr);
        }
      }

      if (seekerId) {
        alert('구직 외국인 정보 및 파일이 성공적으로 저장/업데이트되었습니다.');
      } else {
        if (autoTaskContent) {
          alert(`구직 외국인이 등록되었습니다.\n고객카드, 전용 Drive 폴더, 첨부파일 및 '${autoTaskContent}' 업무가 자동 연동되었습니다.`);
        } else {
          alert('구직 외국인 정보와 첨부파일이 등록되었습니다.');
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
    } catch (error: any) {
      console.error('Error adding/saving job seeker:', error);
      const errMsg = error?.message || '알 수 없는 오류가 발생했습니다.';
      alert(`저장 중 오류가 발생했습니다.\n\n원인: ${errMsg}`);
    } finally {
      setSubmitting(false);
      setUploadStatusMsg('');
    }
  };

  const handleOpenRegistrationModal = async () => {
    setFormData(initialFormState);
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

  const statusCounts = React.useMemo(() => {
    const counts: Record<string, number> = {
      "전체": seekers.length,
      "등록": 0,
      "진행": 0,
      "면접": 0,
      "서류": 0,
      "완료(자사)": 0,
      "완료(타사)": 0,
      "보류": 0
    };
    seekers.forEach(s => {
      const st = getSeekerStatus(s);
      if (counts[st] !== undefined) {
        counts[st] += 1;
      } else {
        counts["등록"] += 1;
      }
    });
    return counts;
  }, [seekers]);

  const filteredSeekers = seekers.filter(s => {
    const st = getSeekerStatus(s);
    if (activeStatusTab !== "전체" && st !== activeStatusTab) {
      return false;
    }
    if (!searchQuery) return true;
    const queryLower = searchQuery.toLowerCase();
    return (
      s.name?.toLowerCase().includes(queryLower) ||
      s.nameKor?.toLowerCase().includes(queryLower) ||
      s.managementNo?.toLowerCase().includes(queryLower) ||
      s.desiredJob1?.toLowerCase().includes(queryLower) ||
      s.desiredLocation?.toLowerCase().includes(queryLower) ||
      s.nationality?.toLowerCase().includes(queryLower) ||
      s.visaType?.toLowerCase().includes(queryLower) ||
      s.desiredVisaType?.toLowerCase().includes(queryLower)
    );
  });

  return (
    <div className="max-w-6xl mx-auto space-y-4">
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
        <button
          type="button"
          onClick={handleOpenRegistrationModal}
          className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm"
          title="구직 외국인 신규 등록"
        >
          <Plus size={20} />
        </button>
      </div>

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
            placeholder="이름, 직무, 근무지로 검색"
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
        {STATUS_TABS.map((tab) => {
          const isActive = activeStatusTab === tab;
          const count = statusCounts[tab] || 0;
          return (
            <button
              key={tab}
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
            <motion.div
              key={seeker.id ? `${seeker.id}-${idx}` : `seeker-${idx}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: (idx % 15) * 0.05 }}
              onClick={() => {
                const loadedPrevWorkplaces: PrevWorkplaceItem[] = (seeker.prevWorkplaces && seeker.prevWorkplaces.length > 0)
                  ? seeker.prevWorkplaces.map((pw, i) => ({
                      id: pw.id || `prev-${i + 1}`,
                      companyName: pw.companyName || '',
                      ceo: pw.ceo || '',
                      job: pw.job || '',
                      contact: formatPhoneNumber(pw.contact || ''),
                      period: pw.period || '',
                      salary: pw.salary || '',
                      address: pw.address || '',
                      detailAddress: pw.detailAddress || ''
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
                      detailAddress: (seeker as any).prevWorkplace2DetailAddress || ''
                    }];

                const manualExps = (seeker.manualExperience && seeker.manualExperience.length > 0)
                  ? seeker.manualExperience
                  : (seeker.experience || []).filter(e => e.sourceType === 'manual');

                // Check for linked task to synchronize fee and task info
                const linkedTask = (allContextTasks || []).find(t => 
                  (seeker.taskId && t.id === seeker.taskId) ||
                  (seeker.managementNo && t.managementNo === seeker.managementNo) ||
                  (seeker.id && (t.foreignJobSeekerId === seeker.id || t.jobSeekerId === seeker.id)) ||
                  (seeker.customerId && t.customerId === seeker.customerId) ||
                  (seeker.name && t.customerName && t.customerName.trim() === seeker.name.trim())
                );

                const finalTotalFee = (linkedTask?.totalFee !== undefined && linkedTask.totalFee !== null) ? linkedTask.totalFee : (seeker.totalFee ?? 0);
                const finalDownPayment = (linkedTask?.downPayment !== undefined && linkedTask.downPayment !== null) ? linkedTask.downPayment : (seeker.downPayment ?? 0);
                const finalDownPaymentDate = (linkedTask?.downPaymentDate !== undefined) ? linkedTask.downPaymentDate : (seeker.downPaymentDate || '');
                const finalBalance = (linkedTask?.balance !== undefined && linkedTask.balance !== null) ? linkedTask.balance : (seeker.balance ?? 0);
                const finalBalanceDate = (linkedTask?.balanceDate !== undefined) ? linkedTask.balanceDate : (seeker.balanceDate || '');
                const finalItemizedFees = (linkedTask?.itemizedFees && linkedTask.itemizedFees.length > 0) ? linkedTask.itemizedFees : (seeker.itemizedFees || []);

                setFormData({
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
                  contact: formatPhoneNumber(seeker.contact || ''),
                  currentWorkplaceContact: formatPhoneNumber(seeker.currentWorkplaceContact || ''),
                  prevWorkplaces: loadedPrevWorkplaces,
                  manualExperience: manualExps
                } as any);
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
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 md:p-5 hover:shadow-md transition-all grid grid-cols-1 md:grid-cols-12 items-center gap-4 cursor-pointer"
            >
              {/* 1. 좌측: 아이콘 + 인적사항/기본정보 (3컬럼) */}
              <div className="md:col-span-3 flex items-start gap-3 min-w-0">
                <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-lg hidden sm:block shrink-0 mt-0.5">
                  <Users size={20} />
                </div>
                <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                  {/* 1. 관리번호 + 상태 뱃지 */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-neutral-400 dark:text-neutral-500">
                      {seeker.managementNo || '관리번호 미발급'}
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-bold px-2 py-0.5 rounded-md border",
                        getSeekerStatusBadgeStyle(getSeekerStatus(seeker))
                      )}
                    >
                      {getSeekerStatus(seeker)}
                    </span>
                  </div>

                  {/* 2. 이름: 프램(KHATRI PREM BAHADUR) */}
                  <h3 className="text-base md:text-lg font-bold text-neutral-900 dark:text-white leading-snug truncate flex items-baseline flex-wrap">
                    {seeker.nameKor ? (
                      <>
                        <span>{seeker.nameKor.trim()}</span>
                        {seeker.name && seeker.name.trim() !== seeker.nameKor.trim() && (
                          <span className="text-xs md:text-sm font-normal text-neutral-400 dark:text-neutral-500 ml-1">
                            ({seeker.name.trim()})
                          </span>
                        )}
                      </>
                    ) : (
                      <span>{seeker.name || '성명 미입력'}</span>
                    )}
                  </h3>

                  {/* 3. 체류자격 변경허가 */}
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {seeker.taskContent || (seeker.desiredVisaType ? '체류자격 변경허가' : '체류자격 변경허가')}
                  </p>

                  {/* 4. 국적 | 현재 체류자격 ➡️ 희망 체류자격 */}
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {seeker.nationality || '미지정'} | {seeker.visaType || '미지정'}
                    {seeker.desiredVisaType ? ` ➡️ ${seeker.desiredVisaType}` : ''}
                  </p>
                </div>
              </div>

              {/* 2. 구직만료일 (면접 탭 아래 부근 위치, 2컬럼, 왼쪽 정렬 텍스트만) */}
              <div className="md:col-span-2 flex items-center justify-start">
                {seeker.jobSeekExpiryDate ? (
                  <div className="flex flex-col items-start leading-tight">
                    <span className="text-xs text-neutral-400 dark:text-neutral-500">구직만료</span>
                    <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200 mt-0.5">
                      {formatDate(seeker.jobSeekExpiryDate)}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-neutral-300 dark:text-neutral-700">-</span>
                )}
              </div>

              {/* 3. 희망직무 (넉넉하게 분리된 영역, 4컬럼) */}
              <div className="md:col-span-4 flex items-center justify-start min-w-0">
                <div className="flex items-center gap-2 min-w-0 max-w-full text-sm">
                  <Briefcase size={16} className="text-neutral-400 shrink-0" />
                  <strong className="text-neutral-900 dark:text-neutral-200 truncate">
                    {seeker.desiredJob1 || '미지정'}
                  </strong>
                </div>
              </div>

              {/* 4. 전화번호 (2컬럼) */}
              <div className="md:col-span-2 flex items-center justify-start text-sm text-neutral-600 dark:text-neutral-300">
                <div className="flex items-center gap-2 shrink-0">
                  <Phone size={15} className="text-neutral-400 shrink-0" />
                  <span>{seeker.contact || '미입력'}</span>
                </div>
              </div>

              {/* 5. 제일 오른쪽 삭제 아이콘 (1컬럼) */}
              <div className="md:col-span-1 flex items-center justify-end">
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
              </div>
            </motion.div>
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
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
              onClick={() => setIsModalOpen(false)}
            />
            
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className={cn(
                "relative w-full bg-white dark:bg-neutral-900 shadow-xl flex flex-col overflow-hidden transition-all duration-200",
                isMaximized
                  ? "w-full h-full max-w-none max-h-none rounded-none"
                  : "max-w-4xl max-h-[90vh] rounded-2xl"
              )}
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <h3 className="text-xl font-bold dark:text-white flex items-center gap-2">
                  <UserPlus className="text-blue-500" size={24} />
                  {isViewMode ? '구직 외국인 상세정보' : ((formData as any).id ? '구직 외국인 정보 수정' : '신규 구직 외국인 등록')}
                </h3>
                <div className="flex items-center gap-2">
                  {/* 상태 드롭다운 */}
                  <select
                    value={getSeekerStatus(formData as any)}
                    onChange={async (e) => {
                      const newStatus = e.target.value;
                      setFormData(prev => ({ ...prev, status: newStatus }));
                      if ((formData as any).id) {
                        try {
                          await updateDoc(doc(db, 'foreign_job_seekers', (formData as any).id), {
                            status: newStatus,
                            updatedAt: new Date().toISOString()
                          });
                          setSeekers(prev => prev.map(s => s.id === (formData as any).id ? { ...s, status: newStatus } : s));
                        } catch (err) {
                          console.error('Failed to update status in modal:', err);
                        }
                      }
                    }}
                    className={cn(
                      "text-xs font-bold px-3 py-2 rounded-lg border focus:outline-none cursor-pointer transition-all shadow-xs",
                      getSeekerStatusBadgeStyle(getSeekerStatus(formData as any))
                    )}
                  >
                    {JOB_SEEKER_STATUS_OPTIONS.map(opt => (
                      <option key={opt} value={opt} className="bg-white dark:bg-neutral-900 text-neutral-800 dark:text-white">
                        {opt}
                      </option>
                    ))}
                  </select>

                  {/* 수정하기 버튼 */}
                  {isViewMode && (
                    <button
                      type="button"
                      onClick={() => setIsViewMode(false)}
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
                    onClick={() => setIsModalOpen(false)}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6">
                <form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">
                  <fieldset disabled={isViewMode} className={cn("space-y-8", isViewMode && "[&_input]:bg-neutral-100 dark:[&_input]:bg-neutral-800/50 [&_select]:bg-neutral-100 dark:[&_select]:bg-neutral-800/50 [&_textarea]:bg-neutral-100 dark:[&_textarea]:bg-neutral-800/50 [&_input]:opacity-70 [&_select]:opacity-70 [&_textarea]:opacity-70 [&_button]:opacity-70 [&_button]:pointer-events-none [&_input]:text-neutral-500 dark:[&_input]:text-neutral-400 [&_select]:text-neutral-500 dark:[&_select]:text-neutral-400 [&_textarea]:text-neutral-500 dark:[&_textarea]:text-neutral-400 [&_*]:cursor-default")}>
                  <div className="mb-6 bg-blue-50/50 dark:bg-blue-900/10 p-4 rounded-xl border border-blue-100 dark:border-blue-800/30">
                    <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">고객 불러오기 (선택)</label>
                    <SearchableSelect disabled={isViewMode}
                      options={[{value: '', label: '직접 입력하기'}, ...customers.map(c => ({
                        value: c.id,
                        label: c.name,
                        description: c.contact
                      }))]}
                      value={formData.customerId}
                      onChange={handleCustomerSelect}
                      placeholder="고객 검색..."
                      inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
                    />
                  </div>

                  {/* 상단 관리 및 신체조건 */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-purple-50/50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-800/30 rounded-xl">
                    <div>
                      <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">작성일자</label>
                      <input type="text" name="fillDate" placeholder="2026.09.04" value={formData.fillDate} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">관리번호</label>
                      <input type="text" name="managementNo" placeholder="예: 260904_101" value={formData.managementNo} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm font-mono font-medium" />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">신장 (cm)</label>
                      <input type="text" name="height" placeholder="예: 165" value={formData.height} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">체중 (kg)</label>
                      <input type="text" name="weight" placeholder="예: 55" value={formData.weight} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
                    </div>
                  </div>

                  {/* 인적사항 */}
                  <section className="space-y-4">
                    <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2">
                        <User className="text-blue-500" size={20} /> 인적사항
                      </h4>
                      {!isViewMode && (
                        <button
                          type="button"
                          id="btn-checklist-ocr-trigger"
                          onClick={() => setIsChecklistOcrModalOpen(true)}
                          className={cn(
                            "flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer",
                            checklistFile
                              ? "text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                              : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                          )}
                          title={checklistFile ? "체크리스트 연결됨" : "체크리스트 업로드 및 AI OCR 자동 판독"}
                        >
                          <Plus size={13} /> {checklistFile ? "체크리스트 연결됨" : "체크리스트"}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-x-5 gap-y-4">
                      {/* 1행: 성명(영문), 성명(한글), 성별, 생년월일 */}
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">성명(영문)</label>
                        <input 
                          type="text" 
                          name="name" 
                          required 
                          placeholder="예: KHATRI PREM BAHADUR"
                          value={formData.name} 
                          onChange={handleInputChange} 
                          className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" 
                        />
                      </div>

                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">성명(한글)</label>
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
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">성별</label>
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
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">생년월일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker disabled={isViewMode}
                            selected={parseDate(formData.birthDate)}
                            onChange={(date) => setFormData({ ...formData, birthDate: date ? format(date, 'yyyy-MM-dd') : '' })}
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
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">외국인등록번호</label>
                        <input type="text" name="registrationNumber" placeholder="000000-0000000" value={formData.registrationNumber} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">연락처(휴대폰)</label>
                        <input type="text" name="contact" value={formData.contact} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">국적</label>
                        <div className={cn("grid gap-2", (!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') ? "grid-cols-2" : "grid-cols-1")}>
                          <SearchableSelect disabled={isViewMode}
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
                              onClick={() => setIsChecklistOcrModalOpen(true)}
                              className="px-2 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200 dark:border-amber-800/40 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Sparkles size={11} /> AI OCR 판독창 열기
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
                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">결혼여부</label>
                        <select name="maritalStatus" value={formData.maritalStatus} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
                          <option value="">선택</option>
                          <option value="single">미혼</option>
                          <option value="married">결혼 (부인/자녀 등)</option>
                        </select>
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">현재 체류자격</label>
                        <SearchableSelect
                          disabled={isViewMode}
                          options={[
                            ...visaTypes.map(v => ({
                              value: v.code,
                              label: v.name.includes(v.code) ? v.name : `${v.code} (${v.name})`,
                              description: v.description
                            }))
                          ]}
                          value={formData.visaType || ''}
                          onChange={(val) => setFormData(prev => ({ ...prev, visaType: val }))}
                          placeholder="체류자격 검색 또는 선택"
                          inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
                        />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 체류자격</label>
                        <SearchableSelect
                          disabled={isViewMode}
                          options={[
                            ...visaTypes.map(v => ({
                              value: v.code,
                              label: v.name.includes(v.code) ? v.name : `${v.code} (${v.name})`,
                              description: v.description
                            }))
                          ]}
                          value={formData.desiredVisaType || ''}
                          onChange={(val) => setFormData(prev => ({ ...prev, desiredVisaType: val }))}
                          placeholder="체류자격 검색 또는 선택"
                          inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
                        />
                      </div>

                      {/* 4행: 최종학력, 최종학교명 */}
                      <div className="md:col-span-6">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">최종학력</label>
                        <select name="educationLevel" value={formData.educationLevel} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
                          <option value="">선택</option>
                          <option value="high">고졸</option>
                          <option value="bachelor">학사</option>
                          <option value="master">석사</option>
                          <option value="doctor">박사</option>
                        </select>
                      </div>

                      <div className="md:col-span-6">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">최종학교명</label>
                        <input type="text" name="schoolName" placeholder="예: ISLAMIA GOVERNMENT COLLEGE" value={formData.schoolName} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      {/* 5행: 국내 체류기간, 체류기간 만료일, 구직기간 만료일 */}
                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">국내 체류기간</label>
                        <input type="text" name="residencePeriod" placeholder="예: 2023.02.13 ~ 2027.09.23" value={formData.residencePeriod} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">체류기간 만료일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker disabled={isViewMode}
                            selected={parseDate(formData.visaExpiryDate)}
                            onChange={(date) => setFormData({ ...formData, visaExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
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

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">구직기간 만료일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker disabled={isViewMode}
                            selected={parseDate(formData.jobSeekExpiryDate)}
                            onChange={(date) => setFormData({ ...formData, jobSeekExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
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
                        <select name="hasDriverLicense" value={formData.hasDriverLicense} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
                          <option value="">선택</option>
                          <option value="yes">유 (있음)</option>
                          <option value="no">무 (없음)</option>
                        </select>
                      </div>

                      <div className="md:col-span-8">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">자격증</label>
                        <input type="text" name="certifications" placeholder="예: 지게차, 호이스트 등" value={formData.certifications} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      {/* 7행: 한국어능력 (TOPIK, KIIP, 종합평가) */}
                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">TOPIK</label>
                        <div className="relative">
                          <select 
                            name="topikLevel" 
                            value={formData.topikLevel} 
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
                            value={formData.kiipLevel} 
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
                        <select name="koreanEvaluation" value={formData.koreanEvaluation} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
                          <option value="">선택</option>
                          <option value="high">상 (능숙)</option>
                          <option value="mid">중 (보통)</option>
                          <option value="low">하 (기초)</option>
                        </select>
                      </div>

                      {/* 8행: 거주지 주소 */}
                      <div className="md:col-span-12 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-4 bg-neutral-50/50 dark:bg-neutral-800/30">
                        <div>
                          <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">거주지 주소</label>
                          <div className="flex gap-2">
                            <input type="text" name="residence" value={formData.residence} onChange={handleInputChange} className="flex-1 px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                            <button
                              type="button"
                              onClick={() => handleOpenPostcode({ type: 'residence' })}
                              className="shrink-0 px-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors font-medium text-sm whitespace-nowrap h-[42px]"
                            >
                              주소 검색
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상세주소</label>
                          <input type="text" name="detailedResidence" value={formData.detailedResidence} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                        </div>
                      </div>
                      
                      {/* 9행: 이직사유 */}
                      <div className="md:col-span-12">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">이직사유</label>
                        <input type="text" name="reasonForLeaving" value={formData.reasonForLeaving} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>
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
                        <input type="text" disabled={isViewMode} name="currentWorkplace" value={formData.currentWorkplace} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">대표자</label>
                        <input type="text" disabled={isViewMode} name="currentManager" value={formData.currentManager} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">직무 (담당업무)</label>
                        <input type="text" disabled={isViewMode} name="currentJobDescription" value={formData.currentJobDescription} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">연락처</label>
                        <input
                          type="text"
                          disabled={isViewMode}
                          name="currentWorkplaceContact"
                          value={formData.currentWorkplaceContact}
                          onChange={(e) => setFormData(prev => ({ ...prev, currentWorkplaceContact: formatPhoneNumber(e.target.value) }))}
                          className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">재직기간</label>
                        <input type="text" disabled={isViewMode} name="workPeriod" value={formData.workPeriod} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">급여 (만원)</label>
                        <input type="text" disabled={isViewMode} name="currentSalary" value={formData.currentSalary} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">소재지 (주소)</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            disabled={isViewMode}
                            name="currentWorkplaceAddress"
                            value={formData.currentWorkplaceAddress}
                            onChange={handleInputChange}
                            className="flex-1 px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                          />
                          {!isViewMode && (
                            <button
                              type="button"
                              onClick={() => handleOpenPostcode({ type: 'currentWorkplace' })}
                              className="shrink-0 px-3.5 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors font-medium text-xs whitespace-nowrap"
                            >
                              주소 검색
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
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400 hover:bg-teal-100 dark:hover:bg-teal-900/50 rounded-lg text-xs font-semibold border border-teal-200 dark:border-teal-800 transition-colors cursor-pointer"
                          title="이전 근무처 추가"
                        >
                          <Plus size={15} />
                          <span>이전 근무처 추가</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-4">
                      {(formData.prevWorkplaces || []).map((pw, idx) => (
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
                                value={pw.ceo || ''}
                                onChange={(e) => handlePrevWorkplaceChange(idx, 'ceo', e.target.value)}
                                className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">직무 (담당업무)</label>
                              <input
                                type="text"
                                disabled={isViewMode}
                                value={pw.job || ''}
                                onChange={(e) => handlePrevWorkplaceChange(idx, 'job', e.target.value)}
                                className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">연락처</label>
                              <input
                                type="text"
                                disabled={isViewMode}
                                value={pw.contact || ''}
                                onChange={(e) => handlePrevWorkplaceChange(idx, 'contact', e.target.value)}
                                className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">재직기간</label>
                              <input
                                type="text"
                                disabled={isViewMode}
                                value={pw.period || ''}
                                onChange={(e) => handlePrevWorkplaceChange(idx, 'period', e.target.value)}
                                className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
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
                            <div className="md:col-span-2">
                              <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">소재지 (주소)</label>
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  disabled={isViewMode}
                                  value={pw.address || ''}
                                  onChange={(e) => handlePrevWorkplaceChange(idx, 'address', e.target.value)}
                                  className="flex-1 px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
                                />
                                {!isViewMode && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPostcode({ type: 'prevWorkplace', index: idx })}
                                    className="shrink-0 px-3.5 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors font-medium text-xs whitespace-nowrap"
                                  >
                                    주소 검색
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="md:col-span-1">
                              <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">상세주소</label>
                              <input
                                type="text"
                                disabled={isViewMode}
                                value={pw.detailAddress || ''}
                                onChange={(e) => handlePrevWorkplaceChange(idx, 'detailAddress', e.target.value)}
                                className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white"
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
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 직무/조건 특이사항</label>
                        <input type="text" name="desiredJobNotes" placeholder="예: 화학, 용접, 무거운일 X, 깨끗한 회사 등" value={formData.desiredJobNotes} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 근무지역</label>
                        <input type="text" name="desiredLocation" placeholder="예: 서울 / 경기 / 충남..." value={formData.desiredLocation} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">근무시작 가능일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker disabled={isViewMode}
                            selected={parseDate(formData.availableStartDate)}
                            onChange={(date) => setFormData({ ...formData, availableStartDate: date ? format(date, 'yyyy-MM-dd') : '' })}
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

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 급여 (단위: 만원)</label>
                        <input type="text" name="desiredSalary" placeholder="예: 300" value={formData.desiredSalary} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상여금</label>
                        <input type="text" name="desiredBonus" placeholder="예: 200%" value={formData.desiredBonus} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">근무일수 (주)</label>
                        <input type="text" name="desiredWorkDaysPerWeek" placeholder="예: 주 5~6일" value={formData.desiredWorkDaysPerWeek} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">주/야 구분</label>
                        <select name="dayNightShift" value={formData.dayNightShift} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white">
                          <option value="">선택</option>
                          <option value="day">주간</option>
                          <option value="night">야간</option>
                          <option value="none">관계없음</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">교대근무 가능여부</label>
                        <select name="shiftWorkPossible" value={formData.shiftWorkPossible} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white">
                          <option value="Y">가능 (Y)</option>
                          <option value="N">불가 (N)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">식사 제공 희망</label>
                        <input type="text" name="mealsProvided" placeholder="예: 조식/중식/석식" value={formData.mealsProvided} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">기숙사 희망</label>
                        <input type="text" name="dormitoryProvided" placeholder="예: O (희망) / X (불필요)" value={formData.dormitoryProvided} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">휴일 희망</label>
                        <input type="text" name="holidays" placeholder="예: 일요일, 공휴일(유급), 격주 토요일" value={formData.holidays} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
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
                            className="flex items-center gap-1 text-xs bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 px-3 py-1.5 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors font-medium border border-blue-200 dark:border-blue-800/50 cursor-pointer"
                          >
                            <Plus size={14} /> 추가 경력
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
                            <input
                              type="text"
                              disabled={isViewMode}
                              placeholder="재직기간 (예: 2023.06.12 ~ )"
                              value={formData.workPeriod || ''}
                              onChange={(e) => setFormData(prev => ({ ...prev, workPeriod: e.target.value }))}
                              className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-emerald-500 dark:text-white"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <input
                              type="text"
                              disabled={isViewMode}
                              placeholder="회사명"
                              value={formData.currentWorkplace || ''}
                              onChange={(e) => setFormData(prev => ({ ...prev, currentWorkplace: e.target.value }))}
                              className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-emerald-500 dark:text-white"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <input
                              type="text"
                              disabled={isViewMode}
                              placeholder="직무"
                              value={formData.currentJobDescription || ''}
                              onChange={(e) => setFormData(prev => ({ ...prev, currentJobDescription: e.target.value }))}
                              className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-emerald-500 dark:text-white"
                            />
                          </div>
                        </div>

                        {/* 2. 이전 근무처 1, 2, 3... (자동 추가) */}
                        {formData.prevWorkplaces.map((pw, idx) => (
                          <div key={pw.id ? `${pw.id}-${idx}` : `pw-row-${idx}`} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center p-3 bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200/70 dark:border-teal-800/40 rounded-xl">
                            <div className="sm:col-span-2 flex items-center gap-1.5">
                              <span className="inline-flex items-center text-[11px] font-bold text-teal-700 dark:text-teal-300 bg-teal-100 dark:bg-teal-900/60 px-2.5 py-1 rounded-md">
                                이전 근무처 {idx + 1}
                              </span>
                            </div>
                            <div className="sm:col-span-4">
                              <input
                                type="text"
                                disabled={isViewMode}
                                placeholder="재직기간 (예: 2022.01.10 ~ 2023.05.30)"
                                value={pw.period || ''}
                                onChange={(e) => handlePrevWorkplaceChange(idx, 'period', e.target.value)}
                                className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-teal-500 dark:text-white"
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
                        {(formData.manualExperience || []).map((exp, idx) => (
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
                              <input
                                type="text"
                                disabled={isViewMode}
                                placeholder="재직기간 (예: 2020.03 ~ 2021.12)"
                                value={exp.period || (exp.startDate ? `${exp.startDate} ~ ${exp.endDate || ''}` : '')}
                                onChange={(e) => handleManualExperienceChange(idx, 'period', e.target.value)}
                                className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white"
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
                            onChange={(date) => setFormData({ ...formData, consultationDate: date ? format(date, 'yyyy.MM.dd') : '' })}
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
                        <input type="text" name="consultant" value={formData.consultant} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">특이사항 (비고)</label>
                        <textarea name="notes" rows={4} value={formData.notes} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                    </div>
                  </section>

                  {/* 서류 및 첨부파일 (Google Drive 자동 연동) */}
                  <section className="space-y-4 pt-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2">
                          <Folder className={isDriveConnected ? "text-emerald-500" : "text-red-500"} size={20} /> 서류 및 첨부파일
                        </h4>
                      </div>
                      {formData.driveFolderWebViewLink && (
                        <a
                          href={formData.driveFolderWebViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 hover:underline font-medium"
                        >
                          <Folder size={14} className={isDriveConnected ? "text-emerald-500" : "text-red-500"} />
                          <span>구직자 드라이브 전용 폴더 열기</span>
                          <ExternalLink size={12} />
                        </a>
                      )}
                    </div>

                    <div className="p-3 bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/40 rounded-xl text-xs text-blue-800 dark:text-blue-300 flex items-start gap-2">
                      <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
                      <div>
                        <div>
                          <span className="font-bold">저장 규칙 안내:</span> 프로필 사진, 여권 및 외국인등록증은 고객의 <strong>공통서류</strong> 폴더에 안전하게 공유 저장되며, 그 외 모든 파일(체크리스트, 추가 첨부파일)은 구직자 전용 폴더 <strong>{formData.managementNo ? `${formData.managementNo}_${formData.name || '고객'}` : '{관리번호}_{고객이름}'}</strong>에 자동 저장됩니다. (파일 교체 시 기존 Drive 파일은 안전하게 휴지통으로 이동)
                        </div>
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
                              <div className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 border border-neutral-200 dark:border-neutral-700">
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate">{existing.name}</p>
                                  <p className="text-[10px] text-neutral-400">{(existing.size / 1024).toFixed(1)} KB • 드라이브 저장됨</p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {existing.webViewLink && (
                                    <a
                                      href={existing.webViewLink}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded"
                                      title="보기"
                                    >
                                      <Eye size={14} />
                                    </a>
                                  )}
                                  {!isViewMode && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSingleFile(existing)}
                                      className="p-1 text-neutral-400 hover:text-red-500 rounded"
                                      title="삭제(휴지통)"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {profilePhotoFile && (
                              <div className="p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 border border-blue-200 dark:border-blue-800">
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-blue-800 dark:text-blue-300 truncate">신규: {profilePhotoFile.name}</p>
                                  <p className="text-[10px] text-blue-500">{(profilePhotoFile.size / 1024).toFixed(1)} KB (저장 시 교체 업로드)</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setProfilePhotoFile(null)}
                                  className="p-1 text-blue-400 hover:text-red-500"
                                  title="취소"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            )}

                            {!isViewMode && (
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
                              <div className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 border border-neutral-200 dark:border-neutral-700">
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate">{existing.name}</p>
                                  <p className="text-[10px] text-neutral-400">{(existing.size / 1024).toFixed(1)} KB • 드라이브 저장됨</p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {existing.webViewLink && (
                                    <a
                                      href={existing.webViewLink}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded"
                                      title="보기"
                                    >
                                      <Eye size={14} />
                                    </a>
                                  )}
                                  {!isViewMode && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSingleFile(existing)}
                                      className="p-1 text-neutral-400 hover:text-red-500 rounded"
                                      title="삭제(휴지통)"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {checklistFile && (
                              <div className="p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 border border-blue-200 dark:border-blue-800">
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-blue-800 dark:text-blue-300 truncate">신규: {checklistFile.name}</p>
                                  <p className="text-[10px] text-blue-500">{(checklistFile.size / 1024).toFixed(1)} KB (저장 시 업로드)</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setChecklistFile(null)}
                                  className="p-1 text-blue-400 hover:text-red-500"
                                  title="취소"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            )}

                            {!isViewMode && (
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
                      {(() => {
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
                              <div className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 border border-neutral-200 dark:border-neutral-700">
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate">{existing.name}</p>
                                  <p className="text-[10px] text-neutral-400">{(existing.size / 1024).toFixed(1)} KB • 드라이브 저장됨</p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {existing.webViewLink && (
                                    <a
                                      href={existing.webViewLink}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded"
                                      title="보기"
                                    >
                                      <Eye size={14} />
                                    </a>
                                  )}
                                  {!isViewMode && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSingleFile(existing)}
                                      className="p-1 text-neutral-400 hover:text-red-500 rounded"
                                      title="삭제(휴지통)"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {arcFile && (
                              <div className="p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 border border-blue-200 dark:border-blue-800">
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-blue-800 dark:text-blue-300 truncate">신규: {arcFile.name}</p>
                                  <p className="text-[10px] text-blue-500">{(arcFile.size / 1024).toFixed(1)} KB (저장 시 교체 업로드)</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setArcFile(null)}
                                  className="p-1 text-blue-400 hover:text-red-500"
                                  title="취소"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            )}

                            {!isViewMode && (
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
                      {(() => {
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
                              <div className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 border border-neutral-200 dark:border-neutral-700">
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate">{existing.name}</p>
                                  <p className="text-[10px] text-neutral-400">{(existing.size / 1024).toFixed(1)} KB • 드라이브 저장됨</p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {existing.webViewLink && (
                                    <a
                                      href={existing.webViewLink}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded"
                                      title="보기"
                                    >
                                      <Eye size={14} />
                                    </a>
                                  )}
                                  {!isViewMode && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSingleFile(existing)}
                                      className="p-1 text-neutral-400 hover:text-red-500 rounded"
                                      title="삭제(휴지통)"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {passportFile && (
                              <div className="p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 border border-blue-200 dark:border-blue-800">
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-blue-800 dark:text-blue-300 truncate">신규: {passportFile.name}</p>
                                  <p className="text-[10px] text-blue-500">{(passportFile.size / 1024).toFixed(1)} KB (저장 시 교체 업로드)</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setPassportFile(null)}
                                  className="p-1 text-blue-400 hover:text-red-500"
                                  title="취소"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            )}

                            {!isViewMode && (
                              <label className="flex items-center justify-center gap-1.5 w-full py-2 px-3 border border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg text-xs text-neutral-600 dark:text-neutral-300 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition-colors">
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
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        );
                      })()}

                      {/* [3행] 추가 첨부파일 (한 줄 너비 모두 사용: col-span-1 md:col-span-2) */}
                      <div className="col-span-1 md:col-span-2 p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                            <Paperclip size={14} className="text-blue-500" /> 추가 첨부파일
                            <span className="text-[11px] font-normal text-neutral-500 dark:text-neutral-400">
                              (자격증, 경력증명서 등)
                            </span>
                          </span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-medium">
                            관리번호
                          </span>
                        </div>

                        {/* 기존 추가 첨부파일 목록 */}
                        {existingFiles.filter(f => !['프로필사진', '외국인등록증', '외국인등록증_앞면', '외국인등록증_뒷면', '여권', '체크리스트', '공통서류'].includes(f.category)).length > 0 && (
                          <div className="space-y-1.5">
                            {existingFiles.filter(f => !['프로필사진', '외국인등록증', '외국인등록증_앞면', '외국인등록증_뒷면', '여권', '체크리스트', '공통서류'].includes(f.category)).map((fileItem, fIdx) => (
                              <div key={`${fileItem.id || fileItem.driveFileId || 'file'}-${fIdx}`} className="p-2 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg flex items-center justify-between gap-2 text-xs border border-neutral-200 dark:border-neutral-700">
                                <span className="truncate font-medium text-neutral-700 dark:text-neutral-300">{fileItem.name}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {fileItem.webViewLink && (
                                    <a
                                      href={fileItem.webViewLink}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded"
                                      title="보기"
                                    >
                                      <Eye size={13} />
                                    </a>
                                  )}
                                  {!isViewMode && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSingleFile(fileItem)}
                                      className="p-1 text-neutral-400 hover:text-red-500 rounded"
                                      title="삭제(휴지통)"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* 신규 선택된 추가 첨부파일 목록 (기존 목록 뒤에 추가, 파일명 변경 가능) */}
                        {additionalFiles.length > 0 && (
                          <div className="space-y-2">
                            {additionalFiles.map((af, idx) => (
                              <div key={idx} className="p-2 bg-blue-50/60 dark:bg-blue-900/20 rounded-lg flex items-center justify-between gap-2 text-xs border border-blue-200 dark:border-blue-800">
                                <div className="flex-1 min-w-0 flex items-center gap-2">
                                  <span className="shrink-0 text-blue-700 dark:text-blue-300 font-semibold">파일명:</span>
                                  <input
                                    type="text"
                                    value={af.name}
                                    onChange={(e) => {
                                      const newName = e.target.value;
                                      setAdditionalFiles(prev => prev.map((item, i) => i === idx ? { ...item, name: newName } : item));
                                    }}
                                    className="w-full px-2 py-1 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 rounded text-xs text-neutral-800 dark:text-neutral-100 outline-none focus:ring-1 focus:ring-blue-500"
                                    placeholder="저장할 파일명 입력"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setAdditionalFiles(prev => prev.filter((_, i) => i !== idx))}
                                  className="p-1 text-blue-500 hover:text-red-500 shrink-0"
                                  title="삭제"
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {!isViewMode && (
                          <label className="flex items-center justify-center gap-1.5 w-full py-2 px-3 border border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg text-xs text-neutral-600 dark:text-neutral-300 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition-colors">
                            <Plus size={13} />
                            <span>파일 선택</span>
                            <input
                              type="file"
                              multiple
                              className="hidden"
                              onChange={(e) => {
                                if (e.target.files) {
                                  const newFiles = Array.from(e.target.files).map(f => ({ file: f, name: f.name }));
                                  setAdditionalFiles(prev => [...prev, ...newFiles]);
                                }
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  </section>
                </fieldset>

                {/* 6. 수임료 정보 (Fee Management) */}
                {(() => {
                  const canEditFee = !isViewMode || isFeeEditing;
                  const linkedTask = (allContextTasks || []).find(t => 
                    ((formData as any).taskId && t.id === (formData as any).taskId) ||
                    (formData.managementNo && t.managementNo === formData.managementNo) ||
                    ((formData as any).id && (t.foreignJobSeekerId === (formData as any).id || t.jobSeekerId === (formData as any).id)) ||
                    (formData.customerId && t.customerId === formData.customerId) ||
                    (formData.name && t.customerName && t.customerName.trim() === formData.name.trim())
                  );
                  const serial = linkedTask?.serialNumber || (formData as any).taskSerialNumber;

                  return (
                    <section className="space-y-4 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                        <div className="flex items-center gap-3">
                          <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2">
                            <Coins className="text-blue-500" size={20} /> 수임료 정보
                          </h4>
                          {serial && (
                            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 flex items-center gap-1.5">
                              <Link size={13} /> 연동 업무: {serial} {linkedTask?.taskContent ? `(${linkedTask.taskContent})` : ''}
                            </span>
                          )}
                        </div>
                        {(formData as any).id ? (
                          <div className="flex items-center gap-2">
                            {isViewMode ? (
                              !isFeeEditing ? (
                                <button
                                  type="button"
                                  onClick={() => setIsFeeEditing(true)}
                                  className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-blue-200 dark:border-neutral-700 transition-all shadow-xs cursor-pointer"
                                >
                                  <Pencil size={14} /> 수임료 수정
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={addItemizedFee}
                                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-blue-200 dark:border-neutral-700 transition-all shadow-xs cursor-pointer"
                                  >
                                    <Plus size={14} /> 항목 추가
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleSaveFee}
                                    className="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                                  >
                                    수임료 저장
                                  </button>
                                </>
                              )
                            ) : (
                              <button
                                type="button"
                                onClick={addItemizedFee}
                                className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-blue-200 dark:border-neutral-700 transition-all shadow-xs cursor-pointer"
                              >
                                <Plus size={14} /> 항목 추가
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={addItemizedFee}
                            className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-blue-200 dark:border-neutral-700 transition-all shadow-xs cursor-pointer"
                          >
                            <Plus size={14} /> 항목 추가
                          </button>
                        )}
                      </div>

                      <div className="space-y-4 p-5 rounded-2xl bg-neutral-50/50 dark:bg-neutral-800/50 border border-neutral-100 dark:border-neutral-700/50">
                        {/* Row: 총 수임료 */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-2 first:pt-0">
                          <div className="w-full sm:w-44 shrink-0 flex items-center gap-2">
                            <div className="h-2 w-2 rounded-full bg-blue-500" />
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
                                  const sumItemized = currentItemized.reduce((acc, item) => acc + (item.amount || 0), 0);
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

                          {/* Right slot - Information text */}
                          <div className="flex-1 max-w-xs text-xs text-neutral-400 dark:text-neutral-500 pl-1 self-center">
                            전체 계약 보수 총액
                          </div>
                        </div>

                        <div className="h-px bg-neutral-200/60 dark:bg-neutral-700/60" />

                        {/* Row: 계약금 */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-2">
                          <div className="w-full sm:w-44 shrink-0 flex items-center gap-2">
                            <div className="h-2 w-2 rounded-full bg-emerald-500" />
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
                                  const cappedVal = Math.min(val, formData.totalFee || 0);
                                  const currentItemized = formData.itemizedFees || [];
                                  const sumItemized = currentItemized.reduce((acc, item) => acc + (item.amount || 0), 0);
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
                                onChange={(date) => {
                                  const dateStr = date ? format(date, "yyyy-MM-dd") : "";
                                  setFormData({
                                    ...formData,
                                    downPaymentDate: dateStr,
                                    isDownPaymentPaid: !!dateStr,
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
                        {formData.itemizedFees?.map((item, feeIdx) => (
                          <div key={item.id ? `${item.id}-${feeIdx}` : `fee-${feeIdx}`} className="space-y-4">
                            <div className="h-px bg-neutral-200/60 dark:bg-neutral-700/60" />
                            <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-2 relative group">
                              <div className="w-full sm:w-44 shrink-0 flex items-center gap-2">
                                <div className="h-2 w-2 rounded-full bg-amber-500" />
                                <div className="flex-1 flex items-center gap-1.5 min-w-0">
                                  <input
                                    type="text"
                                    disabled={!canEditFee}
                                    placeholder="항목명 (예: 중도금, 인지대)"
                                    className="text-sm font-bold text-amber-700 dark:text-amber-400 bg-transparent border-b border-neutral-200 dark:border-neutral-700 focus:border-blue-500 outline-none pb-0.5 w-full placeholder:text-neutral-400 dark:placeholder:text-neutral-600 disabled:opacity-70"
                                    value={item.label || ""}
                                    onChange={(e) =>
                                      updateItemizedFeeItem(item.id, {
                                        label: e.target.value,
                                      })
                                    }
                                  />
                                </div>
                              </div>

                              <div className="flex-1 max-w-md">
                                <div className="relative">
                                  <input
                                    type="text"
                                    disabled={!canEditFee}
                                    className="w-full p-3 pr-8 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-sm dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                                    value={formatWithCommas(item.amount)}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => {
                                      const val = parseCommas(e.target.value);
                                      if (isNaN(val)) return;
                                      updateItemizedFeeItem(item.id, { amount: val });
                                    }}
                                    placeholder="0"
                                  />
                                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 text-sm font-bold">
                                    원
                                  </span>
                                </div>
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 font-bold mt-1 pl-1">
                                  {numberToKorean(item.amount || 0)}
                                </p>
                              </div>

                              {/* Divider */}
                              <div className="hidden sm:block h-8 w-px bg-neutral-200 dark:bg-neutral-700 mx-2 shrink-0" />

                              {/* Right slot - DatePicker & Delete button */}
                              <div className="flex-1 max-w-xs flex items-center gap-2">
                                <div className="relative flex-1">
                                  <DatePicker
                                    selected={parseDate(item.date)}
                                    onChange={(date) => {
                                      const dateStr = date ? format(date, "yyyy-MM-dd") : "";
                                      updateItemizedFeeItem(item.id, {
                                        date: dateStr,
                                      });
                                    }}
                                    dateFormat="yyyy-MM-dd"
                                    locale="ko"
                                    disabled={!canEditFee}
                                    className="w-full text-xs p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl outline-none dark:text-white disabled:opacity-70 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/50"
                                    placeholderText="입금일자 선택"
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
                          </div>
                        ))}

                        <div className="h-px bg-neutral-200/60 dark:bg-neutral-700/60" />

                        {/* Row: 잔금 */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-2 last:pb-0">
                          <div className="w-full sm:w-44 shrink-0 flex items-center gap-2">
                            <div className="h-2 w-2 rounded-full bg-blue-600" />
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
                                onChange={(date) => {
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
                </form>
              </div>

              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0 bg-neutral-50 dark:bg-neutral-900">
                <div className="flex items-center gap-2">
                  {(formData as any).id && !isViewMode && (
                    <button
                      type="button"
                      onClick={() => handleDeleteJobSeeker(formData as any)}
                      disabled={isDeletingSeeker}
                      className="px-3.5 py-2.5 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl transition-colors font-medium flex items-center gap-1.5"
                    >
                      <Trash2 size={14} />
                      <span>{isDeletingSeeker ? '삭제 중...' : '구직자 삭제'}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl hover:bg-white dark:hover:bg-neutral-800 transition-colors font-medium text-sm"
                  >
                    {isViewMode ? '닫기' : '취소'}
                  </button>

                  {!isViewMode && (
                    <button
                      form="foreign-job-seeker-form"
                      type="submit"
                      disabled={submitting}
                      className="px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium text-sm flex items-center gap-2 disabled:opacity-50 shadow-sm"
                    >
                      {submitting && <Loader2 size={16} className="animate-spin" />}
                      <span>{submitting ? (uploadStatusMsg || '저장 중...') : '저장'}</span>
                    </button>
                  )}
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
            desiredJobType: formData.desiredJob1,
            desiredWorkArea: formData.desiredLocation,
            desiredSalary: formData.desiredSalary,
          }
        } as any}
        onApply={handleChecklistOcrApply}
      />

    </div>
  );
}
