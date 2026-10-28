import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Briefcase, 
  ExternalLink, 
  RefreshCw, 
  Loader2, 
  MapPin, 
  Banknote, 
  Clock, 
  Plus, 
  Search, 
  ChevronDown, 
  X, 
  Check, 
  Heart, 
  Download, 
  Building2, 
  Share2, 
  CheckCircle2,
  Trash2,
  Settings,
  Utensils,
  Home,
  Pencil,
  Edit2,
  Folder,
  Maximize2,
  Minimize2,
  Users,
  UserPlus,
  UserCheck,
  Phone,
  Upload,
  FileText,
  FileCheck,
  Paperclip,
  Eye,
  File,
  PlusCircle,
  Sparkles
} from 'lucide-react';
import DaumPostcodeEmbed from 'react-daum-postcode';
import * as XLSX from 'xlsx';
import { cn } from '../lib/utils';
import axios from 'axios';
import { collection, getDocs, doc, setDoc, deleteDoc, addDoc, query, orderBy, where, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { Work24Job, SNSPost } from '../types';
import { getInitialFallbackJobs, parseRawJobItem } from '../utils/jobDataHelper';
import { useData } from '../contexts/DataContext';
import { ensureCompanyFolder, uploadFileToDrive, trashDriveFile, getDriveFileStreamUrl } from '../services/googleApiService';
import DocumentViewerModal from './DocumentViewerModal';
import ForeignJobSeekerDetailModal from './ForeignJobSeekerDetailModal';
import { editingCompanySalary, registrationSalary, registrationTime } from '../utils/rakeImportedFields.mjs';

export interface UnifiedJobCard {
  id: string;
  type: 'direct' | 'sns' | 'work24';
  company: string;
  title: string;
  visa?: string;
  occupation?: string;
  location?: string;
  salary?: string;
  regDate?: string;
  closeDate?: string;
  wantedAuthNo?: string;
  url?: string;
  link?: string;
  source: string;
  rakeImported?: boolean;
  tags?: string[];
  content?: string;
  channel?: 'blog' | 'youtube' | 'instagram';
  author?: string;
  address?: string;
  detailAddress?: string;
  businessNumber?: string;
  jobDuty?: string;
  workStartTime?: string;
  workEndTime?: string;
  breakStartTime?: string;
  breakEndTime?: string;
  bonus?: string;
  meals?: string[];
  dormitory?: 'O' | 'X';
  dormitoryNote?: string;
  contacts?: { id: string; label: string; phone: string }[];
  contact?: string;
  status?: '등록' | '진행' | '보류' | '마감';
  statusUpdatedAt?: string;
  driveFolderId?: string;
  driveFolderName?: string;
  driveFolderWebViewLink?: string;
  domesticWorkerCount?: number | string;
  foreignWorkers?: { id: string; visa: string; count: number | string }[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CompanyFile {
  id: string;
  jobId: string;
  companyName: string;
  fileName: string;
  originalName: string;
  size: number;
  mimeType: string;
  driveFileId: string;
  driveFolderId?: string;
  driveFolderWebViewLink?: string;
  webViewLink?: string;
  createdAt: string;
  createdByName?: string;
}

const DEFAULT_JOB_CATEGORIES = [
  "전기·전자·정보통신",
  "화학·환경·섬유·의복·식품가공",
  "인쇄·목재·공예 및 제조 단순",
  "기계·금속·재료",
  "농림·어업",
  "건설·토목",
  "숙박·음식·서비스",
  "사무/총무",
  "물류·유통·운송",
  "기타"
];

const LOCATIONS = [
  "전체", "서울", "경기", "인천", "강원", "충남", "충북", "대전", 
  "경북", "경남", "대구", "부산", "울산", "전북", "전남", "광주", "제주"
];

const formatPhoneNumber = (val: string) => {
  const clean = val.replace(/[^0-9]/g, '');
  if (clean.length < 4) return clean;
  if (clean.startsWith('02')) {
    if (clean.length < 6) return `${clean.slice(0, 2)}-${clean.slice(2)}`;
    if (clean.length < 10) return `${clean.slice(0, 2)}-${clean.slice(2, 5)}-${clean.slice(5)}`;
    return `${clean.slice(0, 2)}-${clean.slice(2, 6)}-${clean.slice(6, 10)}`;
  }
  if (clean.length < 7) return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  if (clean.length < 11) return `${clean.slice(0, 3)}-${clean.slice(3, 6)}-${clean.slice(6)}`;
  return `${clean.slice(0, 3)}-${clean.slice(3, 7)}-${clean.slice(7, 11)}`;
};

const formatBusinessNumber = (val: string) => {
  const clean = val.replace(/[^0-9]/g, '').slice(0, 10);
  if (clean.length <= 3) return clean;
  if (clean.length <= 5) return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  return `${clean.slice(0, 3)}-${clean.slice(3, 5)}-${clean.slice(5, 10)}`;
};

const formatSalary = (val: string) => {
  const clean = val.replace(/[^0-9]/g, '');
  if (!clean) return '';
  return Number(clean).toLocaleString('ko-KR');
};

export const getDirectJobStatusBadgeStyle = (status: string) => {
  switch (status) {
    case '진행':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
    case '보류':
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
    case '마감':
      return 'bg-neutral-100 text-neutral-600 border-neutral-300 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700';
    case '등록':
    default:
      return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
  }
};

export const normalizeVisaKey = (str: string) => (str || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');

interface RowVisaSearchInputProps {
  value: string;
  onChange: (val: string) => void;
  registeredVisas: { code: string; name: string; description?: string }[];
  placeholder?: string;
}

const RowVisaSearchInput: React.FC<RowVisaSearchInputProps> = ({
  value,
  onChange,
  registeredVisas,
  placeholder = "비자 선택/검색 (예: E-7, F-2)"
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState(value || '');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(value || '');
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredVisas = useMemo(() => {
    const rawQ = query.trim().toLowerCase();
    const normQ = normalizeVisaKey(rawQ);
    if (!rawQ && !normQ) return registeredVisas;

    const filtered = registeredVisas.filter(v => {
      const normCode = normalizeVisaKey(v.code);
      const normName = normalizeVisaKey(v.name);
      const normDesc = normalizeVisaKey(v.description || '');
      return (
        normCode.includes(normQ) ||
        normName.includes(normQ) ||
        normDesc.includes(normQ) ||
        v.code.toLowerCase().includes(rawQ) ||
        (v.name && v.name.toLowerCase().includes(rawQ))
      );
    });

    return [...filtered].sort((a, b) => {
      const aNormCode = normalizeVisaKey(a.code);
      const bNormCode = normalizeVisaKey(b.code);
      const aNormName = normalizeVisaKey(a.name);
      const bNormName = normalizeVisaKey(b.name);

      const getScore = (normCode: string, normName: string) => {
        if (normCode === normQ) return 0;
        if (normCode.startsWith(normQ)) return 1;
        if (normCode.includes(normQ)) return 2;
        if (normName.startsWith(normQ)) return 3;
        if (normName.includes(normQ)) return 4;
        return 5;
      };

      const scoreA = getScore(aNormCode, aNormName);
      const scoreB = getScore(bNormCode, bNormName);
      if (scoreA !== scoreB) return scoreA - scoreB;
      return a.code.localeCompare(b.code);
    });
  }, [registeredVisas, query]);

  const handleSelect = (code: string) => {
    onChange(code);
    setQuery(code);
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredVisas.length > 0) {
        handleSelect(filteredVisas[0].code);
      } else if (query.trim()) {
        handleSelect(query.trim().toUpperCase());
      }
    }
  };

  // Find if matching registered visa exists
  const matchedRegistered = registeredVisas.find(v => normalizeVisaKey(v.code) === normalizeVisaKey(value));

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            onChange(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full px-2.5 py-1.5 pr-7 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs font-semibold text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
        />
        <button
          type="button"
          onClick={() => setIsOpen(prev => !prev)}
          className="absolute right-1.5 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
          title="비자 목록"
        >
          <ChevronDown size={14} />
        </button>
      </div>

      {/* Matching visa tag / description if selected */}
      {value && matchedRegistered && (
        <div className="flex items-center gap-1 mt-1">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-[10px] font-bold rounded border border-blue-200 dark:border-blue-800">
            <span>{matchedRegistered.code}</span>
            {matchedRegistered.name && (
              <span className="text-neutral-500 dark:text-neutral-400 font-normal">({matchedRegistered.name})</span>
            )}
            <button
              type="button"
              onClick={() => {
                onChange('');
                setQuery('');
              }}
              className="text-blue-500 hover:text-blue-800 p-0.2 rounded-full cursor-pointer ml-0.5"
              title="비자 선택 초기화"
            >
              <X size={10} />
            </button>
          </span>
        </div>
      )}

      {/* Dropdown */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.12 }}
            className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-xl z-50 overflow-hidden flex flex-col min-w-[200px]"
          >
            <div className="p-1.5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-[11px] font-bold text-neutral-500 bg-neutral-50/50 dark:bg-neutral-800/50">
              <span>선택 가능 비자 ({filteredVisas.length}개)</span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 text-[10px] cursor-pointer"
              >
                닫기
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto p-1 divide-y divide-neutral-100 dark:divide-neutral-800/40">
              {filteredVisas.length === 0 ? (
                <div className="py-3 text-center text-xs text-neutral-400">
                  {query ? (
                    <div>
                      <span>일치하는 비자가 없습니다.</span>
                      <button
                        type="button"
                        onClick={() => handleSelect(query.trim().toUpperCase())}
                        className="block mx-auto mt-1 text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer"
                      >
                        "{query.trim().toUpperCase()}" 직접 입력 사용
                      </button>
                    </div>
                  ) : '등록된 비자가 없습니다.'}
                </div>
              ) : (
                filteredVisas.map((v, idx) => {
                  const isTopMatch = idx === 0 && Boolean(query.trim());
                  const isSelected = normalizeVisaKey(v.code) === normalizeVisaKey(value);
                  return (
                    <button
                      key={v.code}
                      type="button"
                      onClick={() => handleSelect(v.code)}
                      className={cn(
                        "w-full px-2.5 py-1.5 text-left transition-colors flex items-center justify-between group cursor-pointer text-xs",
                        isSelected
                          ? "bg-blue-50 dark:bg-blue-900/40 font-bold text-blue-600 dark:text-blue-400"
                          : isTopMatch
                          ? "bg-neutral-100 dark:bg-neutral-800"
                          : "hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                      )}
                    >
                      <div className="truncate mr-1.5 flex items-center gap-1.5">
                        <span className="font-bold text-blue-600 dark:text-blue-400">
                          {v.code}
                        </span>
                        {v.name && (
                          <span className="text-[11px] text-neutral-600 dark:text-neutral-300 truncate">
                            {v.name}
                          </span>
                        )}
                      </div>
                      {isTopMatch && (
                        <span className="text-[9px] font-mono font-bold px-1 bg-blue-100 dark:bg-blue-800 text-blue-700 dark:text-blue-200 rounded shrink-0">
                          Enter ↵
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default function ImmigrationTasksJobs() {
  const [activeTab, setActiveTab] = useState<'all' | 'sites' | 'registered' | 'favorites'>('all');
  const [favorites, setFavorites] = useState<UnifiedJobCard[]>([]);
  
  // Data sources with instant fallback initialization
  const [directJobs, setDirectJobs] = useState<UnifiedJobCard[]>([]);
  const [snsJobs, setSnsJobs] = useState<UnifiedJobCard[]>([]);
  const [work24Jobs, setWork24Jobs] = useState<UnifiedJobCard[]>(() => {
    return getInitialFallbackJobs().map(item => ({
      ...item,
      type: 'work24' as const
    }));
  });
  
  // Work24 pagination & display count (20 items at a time)
  const [visibleWork24Count, setVisibleWork24Count] = useState<number>(20);
  const [hasMoreServerWork24, setHasMoreServerWork24] = useState<boolean>(true);
  const [isLoadingMoreWork24, setIsLoadingMoreWork24] = useState<boolean>(false);
  
  // Loading & sync status
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(() => new Date());

  // Dynamic job categories from Firestore
  const [jobCategoriesList, setJobCategoriesList] = useState<string[]>(DEFAULT_JOB_CATEGORIES);
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [editingCategoryIdx, setEditingCategoryIdx] = useState<number | null>(null);
  const [editingCategoryValue, setEditingCategoryValue] = useState('');

  // Address search modal
  const [showAddressModal, setShowAddressModal] = useState(false);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedJobCategories, setSelectedJobCategories] = useState<string[]>([]);
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<string>('전체');
  const [sortBy, setSortBy] = useState<'recent' | 'deadline' | 'company'>('recent');
  const [openDropdown, setOpenDropdown] = useState<'job' | 'location' | 'sort' | 'status' | null>(null);

  // Direct Registration & Edit Modal
  const { visaTypes, jobSeekers, subscribeJobSeekers } = useData();

  useEffect(() => {
    subscribeJobSeekers();
  }, [subscribeJobSeekers]);

  const [viewingForeignerSeeker, setViewingForeignerSeeker] = useState<any | null>(null);

  // Helper to get linked foreigners for a specific direct company / job
  const getLinkedSeekersForJob = useCallback((job: UnifiedJobCard) => {
    const fsId = job.id.replace('direct_', '');
    return (jobSeekers || []).filter((s: any) => {
      return (
        s.targetJobId === job.id ||
        s.targetJobId === fsId ||
        (s.targetJobCompany && s.targetJobCompany.trim().toLowerCase() === job.company.trim().toLowerCase())
      );
    });
  }, [jobSeekers]);

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [showVisaDropdown, setShowVisaDropdown] = useState(false);
  const [isSubmittingDirect, setIsSubmittingDirect] = useState(false);

  // Initial form values
  // Initial form values
  const initialJobForm = {
    company: '',
    title: '',
    visa: '',
    address: '',
    detailAddress: '',
    location: '',
    businessNumber: '',
    contacts: [] as { id: string; label: string; phone: string }[],
    occupation: '전기·전자·정보통신',
    jobDuty: '',
    workStartTime: '09:00',
    workEndTime: '18:00',
    breakStartTime: '12:00',
    breakEndTime: '13:00',
    salary: '',
    bonus: '',
    meals: ['점심'],
    dormitory: 'O' as 'O' | 'X',
    dormitoryNote: '',
    status: '등록' as '등록' | '진행' | '보류' | '마감',
    link: '',
    description: '',
    domesticWorkerCount: '',
    foreignWorkers: [] as { id: string; visa: string; count: string }[]
  };
  const [newJobForm, setNewJobForm] = useState(initialJobForm);
  const [contactLabelInput, setContactLabelInput] = useState('채용담당자');
  const [contactPhoneInput, setContactPhoneInput] = useState('');
  const [selectedJobDetail, setSelectedJobDetail] = useState<UnifiedJobCard | null>(null);
  const [isDetailMaximized, setIsDetailMaximized] = useState(false);
  const [isOpeningDriveFolder, setIsOpeningDriveFolder] = useState(false);

  // Company Files & Staging
  const [companyFiles, setCompanyFiles] = useState<CompanyFile[]>([]);
  const [isLoadingCompanyFiles, setIsLoadingCompanyFiles] = useState(false);
  const [stagingUploadFile, setStagingUploadFile] = useState<{
    file: File;
    fileNameWithoutExt: string;
    ext: string;
  } | null>(null);
  const [isUploadingCompanyFile, setIsUploadingCompanyFile] = useState(false);
  const [stagedNewCompanyFiles, setStagedNewCompanyFiles] = useState<{
    id: string;
    file: File;
    fileName: string;
    size: number;
    ext: string;
  }[]>([]);
  const [editingFileItem, setEditingFileItem] = useState<{ id: string; currentName: string; ext: string } | null>(null);
  const [isSavingFileName, setIsSavingFileName] = useState(false);
  const [viewingDocFiles, setViewingDocFiles] = useState<any[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Helper to fetch company files
  const fetchCompanyFilesForJob = useCallback(async (jobId: string, companyName?: string) => {
    if (!jobId && !companyName) {
      setCompanyFiles([]);
      return;
    }
    setIsLoadingCompanyFiles(true);
    try {
      const fsId = jobId.replace('direct_', '');
      const filesRef = collection(db, 'company_files');
      const q1 = query(filesRef, where('jobId', '==', fsId));
      const snap1 = await getDocs(q1);
      const list: CompanyFile[] = [];
      const seenIds = new Set<string>();

      snap1.forEach(docSnap => {
        seenIds.add(docSnap.id);
        list.push({ id: docSnap.id, ...docSnap.data() } as CompanyFile);
      });

      if (companyName && companyName.trim()) {
        const q2 = query(filesRef, where('companyName', '==', companyName.trim()));
        const snap2 = await getDocs(q2);
        snap2.forEach(docSnap => {
          if (!seenIds.has(docSnap.id)) {
            seenIds.add(docSnap.id);
            list.push({ id: docSnap.id, ...docSnap.data() } as CompanyFile);
          }
        });
      }

      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setCompanyFiles(list);
    } catch (err) {
      console.warn('Error fetching company files:', err);
    } finally {
      setIsLoadingCompanyFiles(false);
    }
  }, []);

  useEffect(() => {
    if (selectedJobDetail && selectedJobDetail.type === 'direct') {
      fetchCompanyFilesForJob(selectedJobDetail.id, selectedJobDetail.company);
    } else {
      setCompanyFiles([]);
    }
  }, [selectedJobDetail, fetchCompanyFilesForJob]);

  useEffect(() => {
    if (editingJobId) {
      fetchCompanyFilesForJob(editingJobId, newJobForm.company);
    }
  }, [editingJobId, newJobForm.company, fetchCompanyFilesForJob]);

  // Foreign Worker Rows
  const handleAddForeignWorkerRow = () => {
    const newRow = {
      id: Date.now().toString() + Math.random().toString().slice(2, 6),
      visa: '',
      count: ''
    };
    setNewJobForm(prev => ({
      ...prev,
      foreignWorkers: [...prev.foreignWorkers, newRow]
    }));
  };

  const handleUpdateForeignWorkerRow = (id: string, field: 'visa' | 'count', value: string) => {
    setNewJobForm(prev => ({
      ...prev,
      foreignWorkers: prev.foreignWorkers.map(row => row.id === id ? { ...row, [field]: value } : row)
    }));
  };

  const handleRemoveForeignWorkerRow = (id: string) => {
    setNewJobForm(prev => ({
      ...prev,
      foreignWorkers: prev.foreignWorkers.filter(row => row.id !== id)
    }));
  };

  // Company File Actions
  const handleSelectCompanyFileToStage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const originalName = file.name;
    const lastDot = originalName.lastIndexOf('.');
    const ext = lastDot !== -1 ? originalName.substring(lastDot) : '';
    const baseName = lastDot !== -1 ? originalName.substring(0, lastDot) : originalName;

    setStagingUploadFile({
      file,
      fileNameWithoutExt: baseName,
      ext
    });
    e.target.value = '';
  };

  const handleConfirmUploadStagedFile = async (targetJob?: UnifiedJobCard | null) => {
    if (!stagingUploadFile) return;
    const { file, fileNameWithoutExt, ext } = stagingUploadFile;
    const finalFileName = `${fileNameWithoutExt.trim()}${ext}`;

    const isNew = !editingJobId && !targetJob && !selectedJobDetail;

    if (isNew) {
      setStagedNewCompanyFiles(prev => [
        ...prev,
        {
          id: Date.now().toString(),
          file,
          fileName: finalFileName,
          size: file.size,
          ext
        }
      ]);
      setStagingUploadFile(null);
      return;
    }

    const activeJob = targetJob || selectedJobDetail || (editingJobId ? { id: editingJobId, company: newJobForm.company, businessNumber: newJobForm.businessNumber } : null);
    if (!activeJob) return;

    setIsUploadingCompanyFile(true);
    try {
      const fsId = (activeJob.id || '').replace('direct_', '');
      const compName = activeJob.company || newJobForm.company || '구인회사';

      const folderRes = await ensureCompanyFolder(fsId, compName, {
        businessNumber: activeJob.businessNumber || newJobForm.businessNumber
      });

      const folderId = folderRes.driveFolderId || folderRes.folderId;
      if (!folderId) {
        throw new Error('구글 드라이브 구인회사 폴더를 생성할 수 없습니다.');
      }

      const uploadRes = await uploadFileToDrive(file, folderId, finalFileName);
      const user = auth.currentUser;
      const fileDoc = {
        jobId: fsId,
        companyName: compName,
        fileName: finalFileName,
        originalName: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        driveFileId: uploadRes.id,
        driveFolderId: folderId,
        driveFolderWebViewLink: folderRes.driveFolderWebViewLink || `https://drive.google.com/drive/folders/${folderId}`,
        webViewLink: uploadRes.webViewLink || '',
        createdAt: new Date().toISOString(),
        createdById: user?.uid || '',
        createdByName: user?.displayName || '관리자'
      };

      const docRef = await addDoc(collection(db, 'company_files'), fileDoc);
      setCompanyFiles(prev => [{ id: docRef.id, ...fileDoc }, ...prev]);
      setStagingUploadFile(null);
      alert(`'${finalFileName}' 파일이 구글 드라이브 구인회사DB에 성공적으로 저장되었습니다.`);
    } catch (err: any) {
      console.error('Company file upload failed:', err);
      alert(err.message || '파일 업로드 중 오류가 발생했습니다.');
    } finally {
      setIsUploadingCompanyFile(false);
    }
  };

  const handleDeleteCompanyFile = async (fileId: string, driveFileId?: string) => {
    if (!window.confirm("이 첨부파일을 삭제하시겠습니까?")) return;
    try {
      await deleteDoc(doc(db, 'company_files', fileId));
      if (driveFileId) {
        await trashDriveFile(driveFileId).catch(() => {});
      }
      setCompanyFiles(prev => prev.filter(f => f.id !== fileId));
    } catch (err) {
      console.error('Delete company file error:', err);
      alert("파일 삭제 중 오류가 발생했습니다.");
    }
  };

  const handleStartRenameCompanyFile = (file: CompanyFile) => {
    const origName = file.fileName || file.originalName || '';
    const lastDot = origName.lastIndexOf('.');
    const ext = lastDot !== -1 ? origName.substring(lastDot) : '';
    const baseName = lastDot !== -1 ? origName.substring(0, lastDot) : origName;

    setEditingFileItem({
      id: file.id,
      currentName: baseName,
      ext
    });
  };

  const handleSaveRenamedCompanyFile = async () => {
    if (!editingFileItem || !editingFileItem.currentName.trim()) return;
    setIsSavingFileName(true);
    try {
      const finalName = `${editingFileItem.currentName.trim()}${editingFileItem.ext}`;
      await setDoc(doc(db, 'company_files', editingFileItem.id), {
        fileName: finalName,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      setCompanyFiles(prev => prev.map(f => f.id === editingFileItem.id ? { ...f, fileName: finalName } : f));
      setEditingFileItem(null);
      alert("파일명이 수정되었습니다.");
    } catch (err) {
      console.error('Rename company file error:', err);
      alert("파일명 수정 중 오류가 발생했습니다.");
    } finally {
      setIsSavingFileName(false);
    }
  };

  const handleDownloadCompanyFile = (file: CompanyFile) => {
    if (file.driveFileId) {
      const streamUrl = getDriveFileStreamUrl(file.driveFileId, true);
      const a = document.createElement('a');
      a.href = streamUrl;
      a.download = file.fileName || file.originalName || 'download';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else if (file.webViewLink) {
      window.open(file.webViewLink, '_blank');
    }
  };

  const handleOpenCompanyDriveFolder = async (job: UnifiedJobCard) => {
    try {
      setIsOpeningDriveFolder(true);
      if (job.driveFolderWebViewLink) {
        window.open(job.driveFolderWebViewLink, '_blank', 'noopener,noreferrer');
        return;
      }
      if (job.driveFolderId) {
        window.open(`https://drive.google.com/drive/folders/${job.driveFolderId}`, '_blank', 'noopener,noreferrer');
        return;
      }

      const fsId = job.id.replace('direct_', '');
      const res = await ensureCompanyFolder(fsId, job.company || '구인회사', {
        businessNumber: job.businessNumber
      });

      const folderId = res?.driveFolderId || res?.folderId;
      const webViewLink = res?.driveFolderWebViewLink || (folderId ? `https://drive.google.com/drive/folders/${folderId}` : null);

      if (folderId || webViewLink) {
        const linkToOpen = webViewLink || `https://drive.google.com/drive/folders/${folderId}`;
        if (job.type === 'direct') {
          await setDoc(doc(db, 'jobs', fsId), {
            driveFolderId: folderId || '',
            driveFolderWebViewLink: webViewLink || '',
            driveFolderName: res?.driveFolderName || job.company
          }, { merge: true });
          setSelectedJobDetail(prev => prev ? { ...prev, driveFolderId: folderId, driveFolderWebViewLink: webViewLink } : prev);
          setDirectJobs(prev => prev.map(j => j.id === job.id ? { ...j, driveFolderId: folderId, driveFolderWebViewLink: webViewLink } : j));
        }
        window.open(linkToOpen, '_blank', 'noopener,noreferrer');
      } else {
        alert("Google Drive 폴더를 열 수 없습니다.");
      }
    } catch (err) {
      console.error("Failed to open Google Drive folder:", err);
      window.open(`https://drive.google.com/drive/search?q=${encodeURIComponent(job.company)}`, '_blank', 'noopener,noreferrer');
    } finally {
      setIsOpeningDriveFolder(false);
    }
  };

  const handleStartEditDirectJob = (job: UnifiedJobCard) => {
    const formattedSalary = editingCompanySalary(job);

    setEditingJobId(job.id);
    setNewJobForm({
      company: job.company || '',
      title: job.title || '',
      visa: job.visa ? (job.visa.trim().endsWith(',') ? job.visa.trim() : `${job.visa.trim()}, `) : '',
      address: job.address || '',
      detailAddress: job.detailAddress || '',
      location: job.location || '',
      businessNumber: job.businessNumber || '',
      contacts: job.contacts && job.contacts.length > 0 ? job.contacts : (job.contact ? [{ id: '1', label: '채용담당자', phone: job.contact }] : []),
      occupation: job.occupation || '전기·전자·정보통신',
      jobDuty: job.jobDuty || '',
      workStartTime: registrationTime(job.workStartTime, '09:00', job.rakeImported),
      workEndTime: registrationTime(job.workEndTime, '18:00', job.rakeImported),
      breakStartTime: registrationTime(job.breakStartTime, '12:00', job.rakeImported),
      breakEndTime: registrationTime(job.breakEndTime, '13:00', job.rakeImported),
      salary: formattedSalary,
      bonus: job.bonus || '',
      meals: job.rakeImported ? (job.meals || []) : (job.meals && job.meals.length > 0 ? job.meals : ['점심']),
      dormitory: job.rakeImported ? ((job.dormitory as any) || '') : ((job.dormitory as any) || 'O'),
      dormitoryNote: job.dormitoryNote || '',
      status: (job.status as any) || '등록',
      link: job.link || job.url || '',
      description: job.content || '',
      domesticWorkerCount: job.domesticWorkerCount !== undefined ? String(job.domesticWorkerCount) : '',
      foreignWorkers: Array.isArray(job.foreignWorkers) ? job.foreignWorkers.map(fw => ({
        id: fw.id || Date.now().toString() + Math.random().toString().slice(2, 6),
        visa: fw.visa || '',
        count: fw.count !== undefined ? String(fw.count) : ''
      })) : []
    });
    setStagedNewCompanyFiles([]);
    setStagingUploadFile(null);
    setSelectedJobDetail(null);
    setIsDetailMaximized(false);
    setShowAddModal(true);
  };

  // Registered visas from immigration settings or fallback list
  const registeredVisas = useMemo(() => {
    if (visaTypes && visaTypes.length > 0) {
      return visaTypes.map(v => ({
        code: v.code,
        name: v.name || '',
        description: v.description || ''
      }));
    }
    return [
      { code: 'E-7-4R', name: '숙련기능인력(지역특화)', description: '지역특화 숙련기능인력' },
      { code: 'E-7-4', name: '숙련기능인력(일반)', description: '숙련기능인력 점수제' },
      { code: 'E-7-1', name: '전문인력', description: '전문인력 특정활동' },
      { code: 'E-9', name: '비전문취업', description: '제조/농축산/어업/건설' },
      { code: 'F-2-R', name: '지역특화거주', description: '인구감소지역 우수인재' },
      { code: 'F-2', name: '거주', description: '거주 비자' },
      { code: 'F-4', name: '재외동포', description: '재외동포 비자' },
      { code: 'F-5', name: '영주', description: '영주 자격' },
      { code: 'F-6', name: '결혼이민', description: '국민의 배우자' },
      { code: 'H-2', name: '방문취업', description: '외국국적동포' },
      { code: 'D-2', name: '유학', description: '시간제 취업 가능' },
      { code: 'D-10', name: '구직', description: '구직/인턴 비자' }
    ];
  }, [visaTypes]);

  // Normalize string for fuzzy matching (removes hyphens, spaces, dots, lowercase)
  const normalizeVisaKey = (str: string) => str.toLowerCase().replace(/[^a-z0-9가-힣]/g, '');

  // Already selected visas and current search term
  const { alreadySelectedVisaCodes, currentVisaQuery } = useMemo(() => {
    const raw = newJobForm.visa || '';
    const endsWithComma = raw.trim().endsWith(',');
    const parts = raw.split(',').map(p => p.trim());
    
    let selected: string[] = [];
    let query = '';
    
    if (endsWithComma) {
      selected = parts.filter(Boolean);
      query = '';
    } else {
      if (parts.length > 1) {
        selected = parts.slice(0, -1).filter(Boolean);
        query = parts[parts.length - 1].trim();
      } else if (parts.length === 1) {
        selected = [];
        query = parts[0].trim();
      }
    }
    
    return {
      alreadySelectedVisaCodes: selected.map(s => s.toLowerCase()),
      currentVisaQuery: query
    };
  }, [newJobForm.visa]);

  // Filtered visas: exclude already selected visas, and smartly match & rank by query (e.g., 'e74' matches 'E-7-4')
  const availableVisas = useMemo(() => {
    const rawQ = currentVisaQuery.trim().toLowerCase();
    const normQ = normalizeVisaKey(rawQ);

    const filtered = registeredVisas.filter(v => {
      // Exclude already selected
      const isAlreadySelected = alreadySelectedVisaCodes.some(
        selected => normalizeVisaKey(selected) === normalizeVisaKey(v.code)
      );
      if (isAlreadySelected) return false;

      // If user is not typing a query, show all unselected
      if (!rawQ && !normQ) return true;

      const normCode = normalizeVisaKey(v.code);
      const normName = normalizeVisaKey(v.name);
      const normDesc = normalizeVisaKey(v.description || '');

      return (
        normCode.includes(normQ) ||
        normName.includes(normQ) ||
        normDesc.includes(normQ) ||
        v.code.toLowerCase().includes(rawQ) ||
        v.name.toLowerCase().includes(rawQ)
      );
    });

    if (!normQ && !rawQ) return filtered;

    // Smart ranking:
    // Rank 0: Exact match on normalized code (e.g., query 'e74' matches 'E-7-4')
    // Rank 1: Starts with normalized code (e.g., query 'e74' matches 'E-7-4' or 'E-7-4R')
    // Rank 2: Contains normalized code
    // Rank 3: Starts with normalized name
    // Rank 4: Contains in name or description
    return [...filtered].sort((a, b) => {
      const aNormCode = normalizeVisaKey(a.code);
      const bNormCode = normalizeVisaKey(b.code);
      const aNormName = normalizeVisaKey(a.name);
      const bNormName = normalizeVisaKey(b.name);

      const getScore = (normCode: string, normName: string) => {
        if (normCode === normQ) return 0;
        if (normCode.startsWith(normQ)) return 1;
        if (normCode.includes(normQ)) return 2;
        if (normName.startsWith(normQ)) return 3;
        if (normName.includes(normQ)) return 4;
        return 5;
      };

      const scoreA = getScore(aNormCode, aNormName);
      const scoreB = getScore(bNormCode, bNormName);

      if (scoreA !== scoreB) return scoreA - scoreB;
      return a.code.localeCompare(b.code);
    });
  }, [registeredVisas, alreadySelectedVisaCodes, currentVisaQuery]);

  // Handler to select a visa from dropdown
  const handleSelectVisa = (visaCode: string) => {
    const raw = newJobForm.visa || '';
    const parts = raw.split(',').map(p => p.trim()).filter(Boolean);
    
    let newParts: string[] = [];
    if (raw.trim().endsWith(',')) {
      newParts = [...parts, visaCode];
    } else {
      if (parts.length > 0) {
        newParts = [...parts.slice(0, -1), visaCode];
      } else {
        newParts = [visaCode];
      }
    }
    
    // Format to standard registered codes and deduplicate
    const unique = newParts
      .map(token => {
        const matched = registeredVisas.find(v => normalizeVisaKey(v.code) === normalizeVisaKey(token));
        return matched ? matched.code : token;
      })
      .filter((v, i, arr) => arr.indexOf(v) === i);

    setNewJobForm(prev => ({
      ...prev,
      visa: unique.join(', ') + ', '
    }));
    setShowVisaDropdown(false);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.visa-dropdown-area')) {
        setShowVisaDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleUpdateDirectJobStatus = async (jobId: string, newStatus: '등록' | '진행' | '보류' | '마감', e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    try {
      const fsId = jobId.replace('direct_', '');
      const now = new Date().toISOString();
      await setDoc(doc(db, 'jobs', fsId), { 
        status: newStatus,
        statusUpdatedAt: now
      }, { merge: true });
      setSelectedJobDetail(prev => prev && prev.id === jobId ? { ...prev, status: newStatus, statusUpdatedAt: now } : prev);
      setDirectJobs(prev => prev.map(j => j.id === jobId ? { ...j, status: newStatus, statusUpdatedAt: now } : j));
    } catch (err) {
      console.error("Failed to update job status:", err);
      alert("상태 변경 중 오류가 발생했습니다.");
    }
  };

  const handleAddContact = () => {
    if (!contactPhoneInput.trim()) {
      alert("전화번호를 입력해주세요.");
      return;
    }
    const newContact = {
      id: Date.now().toString(),
      label: contactLabelInput.trim() || '연락처',
      phone: contactPhoneInput.trim()
    };
    setNewJobForm(prev => ({
      ...prev,
      contacts: [...prev.contacts, newContact]
    }));
    setContactPhoneInput('');
  };

  const handleRemoveContact = (id: string) => {
    setNewJobForm(prev => ({
      ...prev,
      contacts: prev.contacts.filter(c => c.id !== id)
    }));
  };

  const toggleMeal = (meal: string) => {
    setNewJobForm(prev => {
      const exists = prev.meals.includes(meal);
      const updated = exists ? prev.meals.filter(m => m !== meal) : [...prev.meals, meal];
      return { ...prev, meals: updated };
    });
  };

  const handleDeleteDirectJob = async (jobId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!window.confirm("정말 이 구인회사를 삭제하시겠습니까?")) return;
    try {
      const fsId = jobId.replace('direct_', '');
      await deleteDoc(doc(db, 'jobs', fsId));
      setSelectedJobDetail(null);
      await fetchDirectJobs();
      alert("구인회사가 삭제되었습니다.");
    } catch (err) {
      console.error("Error deleting job:", err);
      alert("삭제 중 오류가 발생했습니다.");
    }
  };

  // Excel download state
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  // IntersectionObserver sentinel ref
  const observerSentinelRef = useRef<HTMLDivElement | null>(null);

  // Load User Favorites
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        const favsRef = collection(db, 'users', user.uid, 'jobFavorites');
        try {
          const snapshot = await getDocs(favsRef);
          const favs: UnifiedJobCard[] = [];
          snapshot.forEach(docSnap => {
            favs.push(docSnap.data() as UnifiedJobCard);
          });
          setFavorites(favs);
        } catch (err) {
          console.error("Error fetching favorites:", err);
        }
      } else {
        setFavorites([]);
      }
    });

    return () => unsubscribe();
  }, []);

  // Toggle Favorite
  const toggleFavorite = async (job: UnifiedJobCard, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    const user = auth.currentUser;
    if (!user) {
      alert("로그인이 필요합니다.");
      return;
    }

    const isFav = favorites.some(f => f.id === job.id);
    const safeDocId = btoa(encodeURIComponent(job.id)).replace(/[/+=]/g, '_');
    const docRef = doc(db, 'users', user.uid, 'jobFavorites', safeDocId);

    try {
      if (isFav) {
        setFavorites(prev => prev.filter(f => f.id !== job.id));
        await deleteDoc(docRef);
      } else {
        setFavorites(prev => [...prev, job]);
        await setDoc(docRef, job);
      }
    } catch (err) {
      console.error("Error toggling favorite:", err);
      alert("찜 처리 중 오류가 발생했습니다.");
    }
  };

  // 1. Fetch Priority 1: Directly Registered Companies / Jobs (Firestore `jobs`)
  const fetchDirectJobs = useCallback(async () => {
    try {
      const q = query(collection(db, 'jobs'), orderBy('createdAt', 'desc'));
      const snapshot = await getDocs(q);
      const list: UnifiedJobCard[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        if (data.source !== 'work24') {
          list.push({
            id: `direct_${docSnap.id}`,
            type: 'direct',
            company: data.company || data.companyName || '직접등록 구인처',
            title: data.title || data.jobTitle || '채용공고',
            occupation: data.occupation || data.jobRole || '기타',
            location: data.location || data.address || '',
            address: data.address || '',
            detailAddress: data.detailAddress || '',
            businessNumber: data.businessNumber || '',
            jobDuty: data.jobDuty || '',
            workStartTime: data.workStartTime || '',
            workEndTime: data.workEndTime || '',
            breakStartTime: data.breakStartTime || '',
            breakEndTime: data.breakEndTime || '',
            salary: data.salary || '협의',
            visa: data.visa || '',
            bonus: data.bonus || '',
            meals: data.meals || [],
            dormitory: data.rakeSource ? (data.dormitory || undefined) : (data.dormitory || 'O'),
            dormitoryNote: data.dormitoryNote || '',
            contacts: data.contacts || (data.contact ? [{ id: '1', label: '연락처', phone: data.contact }] : []),
            contact: data.contact || '',
            regDate: data.createdAt ? data.createdAt.substring(0, 10) : '',
            closeDate: data.closeDate || '채용시까지',
            url: data.link || data.url || '',
            link: data.link || data.url || '',
            source: 'direct',
            rakeImported: !!data.rakeSource,
            tags: data.tags || ['직접등록', '구인회사'],
            content: data.description || data.content || '',
            status: (data.status as any) || '등록',
            statusUpdatedAt: data.statusUpdatedAt || data.updatedAt || data.createdAt || '',
            driveFolderId: data.driveFolderId || '',
            driveFolderName: data.driveFolderName || '',
            driveFolderWebViewLink: data.driveFolderWebViewLink || '',
            domesticWorkerCount: data.domesticWorkerCount !== undefined ? data.domesticWorkerCount : '',
            foreignWorkers: Array.isArray(data.foreignWorkers) ? data.foreignWorkers : [],
            createdAt: data.createdAt || '',
            updatedAt: data.updatedAt || ''
          });
        }
      });
      setDirectJobs(list);
    } catch (e) {
      console.warn("Could not fetch direct jobs from Firestore:", e);
    }
  }, []);

  // 2. Fetch Priority 2: SNS Directly Registered Posts (Firestore `sns_posts`)
  const fetchSnsPosts = useCallback(async () => {
    try {
      const q = query(collection(db, 'sns_posts'), orderBy('uploadDate', 'desc'));
      const snapshot = await getDocs(q);
      const list: UnifiedJobCard[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data() as SNSPost;
        list.push({
          id: `sns_${docSnap.id}`,
          type: 'sns',
          company: data.createdByName ? `${data.createdByName} (SNS)` : 'SNS 등록 공고',
          title: data.title || 'SNS 등록 채용 정보',
          occupation: 'SNS 홍보/채용',
          location: '온라인/전국',
          regDate: data.uploadDate ? data.uploadDate.substring(0, 10) : '',
          closeDate: '상시',
          url: '',
          link: '',
          source: 'sns',
          channel: data.channel,
          content: data.content || '',
          author: data.createdByName || '',
          tags: ['SNS직접등록', data.channel === 'blog' ? '블로그' : data.channel === 'youtube' ? '유튜브' : '인스타그램']
        });
      });
      setSnsJobs(list);
    } catch (e) {
      console.warn("Could not fetch SNS posts:", e);
    }
  }, []);

  // 3. Fetch Priority 3: Work24 Jobs (`/api/recruitment/work24` with Firestore fallback)
  const fetchWork24Jobs = useCallback(async (forceRefresh: boolean = false) => {
    let rawList: any[] | null = null;
    let apiError: any = null;

    // 1차: 서버 API 호출 시도
    try {
      let headers: Record<string, string> = {};
      if (forceRefresh) {
        const currentUser = auth.currentUser;
        if (currentUser) {
          const token = await currentUser.getIdToken(true);
          headers['Authorization'] = `Bearer ${token}`;
        }
      }

      const res = await axios.get('/api/recruitment/work24', {
        params: { force: forceRefresh ? 'true' : undefined, limit: 100 },
        headers,
        timeout: 6000
      });

      if (res.data && Array.isArray(res.data.jobs)) {
        rawList = res.data.jobs;
      }
    } catch (e: any) {
      apiError = e;
      console.warn("[Work24] Server API fetch failed (Vercel serverless or network), attempting Firestore direct query fallback...", e?.message);
    }

    // 2차: API 실패 시 Firestore 직접 조회 (work24_jobs 및 jobs site=='work24')
    if (rawList === null) {
      let firestoreError: any = null;
      let fsJobs: any[] = [];

      try {
        // (1) work24_jobs 컬렉션 조회
        const snap = await getDocs(collection(db, 'work24_jobs'));
        if (!snap.empty) {
          fsJobs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        }

        // (2) work24_jobs가 비어있다면 jobs 컬렉션의 site == 'work24' 쿼리
        if (fsJobs.length === 0) {
          try {
            const qSite = query(collection(db, 'jobs'), where('site', '==', 'work24'));
            const snapSite = await getDocs(qSite);
            if (!snapSite.empty) {
              fsJobs = snapSite.docs.map(d => ({ id: d.id, ...d.data() }));
            }
          } catch (siteErr) {
            console.warn("[Work24] jobs collection site==work24 query error:", siteErr);
          }
        }

        // 등록일 기준 정렬
        fsJobs.sort((a, b) => (b.regDate || b.createdAt || '').localeCompare(a.regDate || a.createdAt || ''));
        rawList = fsJobs;
      } catch (fsErr: any) {
        firestoreError = fsErr;
        console.error("[Work24] Firestore direct query failed:", fsErr);
      }

      // API와 Firestore 둘 다 에러 발생 시
      if (firestoreError && rawList === null) {
        throw new Error("고용24 채용정보를 불러오는 중 오류가 발생했습니다.");
      }
    }

    if (rawList !== null) {
      const seen = new Set<string>();
      const formatted: UnifiedJobCard[] = [];
      
      for (let i = 0; i < rawList.length; i++) {
        const item = rawList[i];
        const parsed = parseRawJobItem(item, i);
        const dedupeKey = `${parsed.company}_${parsed.title}`.toLowerCase().replace(/\s+/g, '');
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        formatted.push({
          ...parsed,
          type: 'work24'
        });
      }

      setWork24Jobs(formatted);
      setFetchedAt(new Date());
      setHasMoreServerWork24(false);
    }
  }, []);

  // Initial master fetch
  const loadAllData = useCallback(async (forceRefresh: boolean = false) => {
    setLoading(true);
    setError(null);
    try {
      await Promise.allSettled([
        fetchDirectJobs(),
        fetchSnsPosts(),
        fetchWork24Jobs(forceRefresh)
      ]);
      setVisibleWork24Count(20);
    } catch (err) {
      console.error("Error loading jobs data:", err);
      setError("채용정보를 불러오는 데 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }, [fetchDirectJobs, fetchSnsPosts, fetchWork24Jobs]);

  useEffect(() => {
    loadAllData(false);
  }, [loadAllData]);

  // Listen to custom job categories in Firestore
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'job_categories'), (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        if (Array.isArray(d?.categories) && d.categories.length > 0) {
          setJobCategoriesList(d.categories);
        }
      }
    }, (err) => {
      console.warn("Could not load job categories:", err);
    });
    return () => unsub();
  }, []);

  const saveCategoriesToDb = async (newList: string[]) => {
    try {
      setJobCategoriesList(newList);
      await setDoc(doc(db, 'settings', 'job_categories'), {
        categories: newList,
        updatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (err) {
      console.error("Failed to save categories:", err);
      alert("카테고리 저장 중 오류가 발생했습니다.");
    }
  };

  const handleAddCategory = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed) return;
    if (jobCategoriesList.includes(trimmed)) {
      alert("이미 존재하는 직종 카테고리입니다.");
      return;
    }
    const updated = [...jobCategoriesList, trimmed];
    saveCategoriesToDb(updated);
    setNewCategoryInput('');
  };

  const handleUpdateCategory = (idx: number) => {
    const trimmed = editingCategoryValue.trim();
    if (!trimmed) return;
    const updated = [...jobCategoriesList];
    updated[idx] = trimmed;
    saveCategoriesToDb(updated);
    setEditingCategoryIdx(null);
    setEditingCategoryValue('');
  };

  const handleDeleteCategory = (idx: number) => {
    if (jobCategoriesList.length <= 1) {
      alert("최소 1개 이상의 카테고리가 필요합니다.");
      return;
    }
    const catToDelete = jobCategoriesList[idx];
    if (window.confirm(`'${catToDelete}' 카테고리를 삭제하시겠습니까?`)) {
      const updated = jobCategoriesList.filter((_, i) => i !== idx);
      saveCategoriesToDb(updated);
    }
  };

  const handleResetCategories = () => {
    if (window.confirm("직종 카테고리를 기본값으로 초기화하시겠습니까?")) {
      saveCategoriesToDb(DEFAULT_JOB_CATEGORIES);
    }
  };

  // Address search completion
  const handleAddressComplete = (data: any) => {
    let fullAddress = data.address;
    let extraAddress = '';

    if (data.addressType === 'R') {
      if (data.bname !== '') extraAddress += data.bname;
      if (data.buildingName !== '') extraAddress += extraAddress !== '' ? `, ${data.buildingName}` : data.buildingName;
      fullAddress += extraAddress !== '' ? ` (${extraAddress})` : '';
    }

    const region = data.sido ? `${data.sido} ${data.sigungu || ''}`.trim() : '';

    setNewJobForm(prev => ({
      ...prev,
      address: fullAddress,
      location: region || prev.location
    }));
    setShowAddressModal(false);
  };

  const isEditingRakeJob = Boolean(editingJobId && directJobs.some(job => job.id === editingJobId && job.rakeImported));

  // Handle Create Direct Job
  const handleCreateDirectJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newJobForm.company.trim() || !newJobForm.title.trim()) {
      alert("회사명과 채용제목은 필수 항목입니다.");
      return;
    }

    setIsSubmittingDirect(true);
    try {
      const user = auth.currentUser;
      const contactsToSave = [...newJobForm.contacts];
      if (contactPhoneInput.trim()) {
        contactsToSave.push({
          id: Date.now().toString(),
          label: contactLabelInput.trim() || '연락처',
          phone: contactPhoneInput.trim()
        });
      }

      const primaryContact = contactsToSave
        .filter(c => c.phone.trim())
        .map(c => `${c.label.trim() ? c.label.trim() + ': ' : ''}${c.phone.trim()}`)
        .join(' / ');

      const cleanedVisa = (newJobForm.visa || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .map(token => {
          const matched = registeredVisas.find(v => normalizeVisaKey(v.code) === normalizeVisaKey(token));
          return matched ? matched.code : token;
        })
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .join(', ');

      const rawSalary = newJobForm.salary.trim();
      const formattedSalary = registrationSalary(rawSalary, isEditingRakeJob);

      const docData = {
        company: newJobForm.company.trim(),
        title: newJobForm.title.trim(),
        visa: cleanedVisa,
        address: newJobForm.address.trim(),
        detailAddress: newJobForm.detailAddress.trim(),
        location: (newJobForm.location.trim() || newJobForm.address.trim()).split(' ').slice(0, 2).join(' ') || newJobForm.location.trim() || newJobForm.address.trim(),
        businessNumber: newJobForm.businessNumber.trim(),
        contacts: contactsToSave,
        contact: primaryContact,
        occupation: newJobForm.occupation,
        jobDuty: newJobForm.jobDuty.trim(),
        workStartTime: newJobForm.workStartTime,
        workEndTime: newJobForm.workEndTime,
        breakStartTime: newJobForm.breakStartTime,
        breakEndTime: newJobForm.breakEndTime,
        workHours: newJobForm.workStartTime && newJobForm.workEndTime ? `${newJobForm.workStartTime} ~ ${newJobForm.workEndTime}` : '',
        breakHours: newJobForm.breakStartTime && newJobForm.breakEndTime ? `${newJobForm.breakStartTime} ~ ${newJobForm.breakEndTime}` : '',
        salary: formattedSalary,
        bonus: newJobForm.bonus.trim(),
        meals: newJobForm.meals,
        dormitory: newJobForm.dormitory,
        dormitoryNote: newJobForm.dormitoryNote.trim(),
        link: newJobForm.link.trim(),
        description: newJobForm.description.trim(),
        domesticWorkerCount: newJobForm.domesticWorkerCount ? Number(String(newJobForm.domesticWorkerCount).replace(/[^0-9]/g, '')) : 0,
        foreignWorkers: (newJobForm.foreignWorkers || []).map(fw => ({
          id: fw.id || Date.now().toString() + Math.random().toString().slice(2, 6),
          visa: (fw.visa || '').trim(),
          count: fw.count ? Number(String(fw.count).replace(/[^0-9]/g, '')) : 0
        })).filter(fw => fw.visa || fw.count > 0),
        source: 'direct',
        status: newJobForm.status || '등록',
        tags: ['직접등록', newJobForm.occupation || '구인회사'],
        createdAt: new Date().toISOString(),
        createdById: user?.uid || '',
        createdByName: user?.displayName || '관리자'
      };

      let savedFsId = '';
      if (editingJobId) {
        savedFsId = editingJobId.replace('direct_', '');
        await setDoc(doc(db, 'jobs', savedFsId), {
          ...docData,
          updatedAt: new Date().toISOString(),
          updatedById: user?.uid || '',
          updatedByName: user?.displayName || '관리자'
        }, { merge: true });
        alert("구인회사 정보가 성공적으로 수정되었습니다.");
      } else {
        const addedRef = await addDoc(collection(db, 'jobs'), docData);
        savedFsId = addedRef.id;
        alert("구인회사가 성공적으로 등록되었습니다.");
      }

      // Auto ensure Google Drive folder: NAMU_Uploads/구인회사DB/{companyName}
      if (savedFsId) {
        try {
          const compFolder = await ensureCompanyFolder(savedFsId, newJobForm.company.trim(), {
            businessNumber: newJobForm.businessNumber.trim()
          });

          if (compFolder?.driveFolderId) {
            await setDoc(doc(db, 'jobs', savedFsId), {
              driveFolderId: compFolder.driveFolderId,
              driveFolderWebViewLink: compFolder.driveFolderWebViewLink,
              driveFolderName: compFolder.driveFolderName
            }, { merge: true });

            // Upload any staged files for this company
            if (stagedNewCompanyFiles.length > 0) {
              for (const sf of stagedNewCompanyFiles) {
                try {
                  const up = await uploadFileToDrive(sf.file, compFolder.driveFolderId, sf.fileName);
                  await addDoc(collection(db, 'company_files'), {
                    jobId: savedFsId,
                    companyName: newJobForm.company.trim(),
                    fileName: sf.fileName,
                    originalName: sf.file.name,
                    size: sf.size,
                    mimeType: sf.file.type || 'application/octet-stream',
                    driveFileId: up.id,
                    driveFolderId: compFolder.driveFolderId,
                    driveFolderWebViewLink: compFolder.driveFolderWebViewLink,
                    webViewLink: up.webViewLink || '',
                    createdAt: new Date().toISOString(),
                    createdById: user?.uid || '',
                    createdByName: user?.displayName || '관리자'
                  });
                } catch (fileErr) {
                  console.warn('Failed uploading staged file:', sf.fileName, fileErr);
                }
              }
            }
          }
        } catch (driveErr) {
          console.warn('Auto ensure company drive folder error:', driveErr);
        }
      }

      setShowAddModal(false);
      setEditingJobId(null);
      setNewJobForm(initialJobForm);
      setStagedNewCompanyFiles([]);
      setStagingUploadFile(null);
      setContactPhoneInput('');
      setContactLabelInput('채용담당자');
      await fetchDirectJobs();
    } catch (err) {
      console.error("Error creating/editing direct job:", err);
      alert("구인회사 저장 중 오류가 발생했습니다.");
    } finally {
      setIsSubmittingDirect(false);
    }
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (openDropdown && !(e.target as Element).closest('.filter-dropdown-container')) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openDropdown]);

  // Filtering logic
  const filterItem = useCallback((item: UnifiedJobCard): boolean => {
    // 1. Search Query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const match = 
        (item.company && item.company.toLowerCase().includes(q)) ||
        (item.title && item.title.toLowerCase().includes(q)) ||
        (item.occupation && item.occupation.toLowerCase().includes(q)) ||
        (item.location && item.location.toLowerCase().includes(q)) ||
        (item.content && item.content.toLowerCase().includes(q)) ||
        (item.tags && item.tags.some(t => t.toLowerCase().includes(q)));
      
      if (!match) return false;
    }

    // 2. Job Category
    if (selectedJobCategories.length > 0) {
      const matchesCategory = selectedJobCategories.some(cat => {
        const keyword = cat.split('/')[0].split('·')[0];
        return (item.occupation && item.occupation.includes(keyword)) ||
               (item.title && item.title.includes(keyword)) ||
               (item.tags && item.tags.some(t => t.includes(keyword)));
      });
      if (!matchesCategory) return false;
    }

    // 3. Location
    if (selectedLocations.length > 0) {
      const matchesLoc = selectedLocations.some(loc => 
        (item.location && item.location.includes(loc)) ||
        (item.company && item.company.includes(loc)) ||
        (item.title && item.title.includes(loc))
      );
      if (!matchesLoc) return false;
    }

    // 4. Status Filter (for direct registered jobs)
    if (selectedStatus !== '전체') {
      if (item.type === 'direct') {
        const itemStatus = item.status || '등록';
        if (itemStatus !== selectedStatus) return false;
      }
    }

    return true;
  }, [searchQuery, selectedJobCategories, selectedLocations, selectedStatus]);

  // Sorting helper
  const sortList = useCallback((list: UnifiedJobCard[]) => {
    const copy = [...list];
    if (sortBy === 'company') {
      return copy.sort((a, b) => a.company.localeCompare(b.company, 'ko'));
    }
    if (sortBy === 'deadline') {
      return copy.sort((a, b) => {
        const dA = a.closeDate || '9999-99-99';
        const dB = b.closeDate || '9999-99-99';
        return dA.localeCompare(dB);
      });
    }
    // Default: recent (등록일순)
    return copy.sort((a, b) => {
      const rA = a.regDate || '';
      const rB = b.regDate || '';
      return rB.localeCompare(rA);
    });
  }, [sortBy]);

  // Filtered & Sorted sub-lists
  const filteredDirectJobs = useMemo(() => sortList(directJobs.filter(filterItem)), [directJobs, filterItem, sortList]);
  const filteredSnsJobs = useMemo(() => sortList(snsJobs.filter(filterItem)), [snsJobs, filterItem, sortList]);
  const filteredWork24Jobs = useMemo(() => sortList(work24Jobs.filter(filterItem)), [work24Jobs, filterItem, sortList]);

  // Sliced Work24 jobs according to visible count (20 at a time)
  const displayedWork24Jobs = useMemo(() => {
    return filteredWork24Jobs.slice(0, visibleWork24Count);
  }, [filteredWork24Jobs, visibleWork24Count]);

  // Combined All Jobs for "전체" tab in strict priority order:
  // 1. 직접 등록한 구인회사 -> 2. SNS 직접 등록 정보 -> 3. 고용24 채용정보
  const combinedAllJobs = useMemo(() => {
    // Strictly deduplicate by id
    const seenIds = new Set<string>();
    const result: UnifiedJobCard[] = [];

    // Priority 1: 직접 등록 구인회사
    for (const j of filteredDirectJobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }

    // Priority 2: SNS 직접 등록 정보
    for (const j of filteredSnsJobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }

    // Priority 3: 고용24 채용정보 (20 items sliced)
    for (const j of displayedWork24Jobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }

    return result;
  }, [filteredDirectJobs, filteredSnsJobs, displayedWork24Jobs]);

  // Filtered registered jobs (Direct + SNS jobs directly registered)
  const filteredRegisteredJobs = useMemo(() => {
    const seenIds = new Set<string>();
    const result: UnifiedJobCard[] = [];
    for (const j of filteredDirectJobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }
    for (const j of filteredSnsJobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }
    return result;
  }, [filteredDirectJobs, filteredSnsJobs]);

  // Filtered favorites list
  const filteredFavorites = useMemo(() => {
    return sortList(favorites.filter(filterItem));
  }, [favorites, filterItem, sortList]);

  // Active displayed jobs based on selected tab
  const currentDisplayedJobs = useMemo(() => {
    if (activeTab === 'favorites') return filteredFavorites;
    if (activeTab === 'registered') return filteredRegisteredJobs;
    if (activeTab === 'sites') return displayedWork24Jobs;
    return combinedAllJobs;
  }, [activeTab, filteredFavorites, filteredRegisteredJobs, displayedWork24Jobs, combinedAllJobs]);

  // Determine if there are more Work24 items to display or fetch
  const hasMoreToDisplay = visibleWork24Count < filteredWork24Jobs.length || hasMoreServerWork24;

  // IntersectionObserver callback for Infinite Scroll
  const handleObserver = useCallback((entries: IntersectionObserverEntry[]) => {
    const target = entries[0];
    if (target.isIntersecting && !isLoadingMoreWork24) {
      // If we have more items already loaded in client memory
      if (visibleWork24Count < filteredWork24Jobs.length) {
        setVisibleWork24Count(prev => Math.min(prev + 20, filteredWork24Jobs.length));
      } else if (hasMoreServerWork24) {
        // Only if all stored/cached jobs have been displayed, request server for next page
        setIsLoadingMoreWork24(true);
        fetchWork24Jobs(false).finally(() => {
          setIsLoadingMoreWork24(false);
        });
      }
    }
  }, [visibleWork24Count, filteredWork24Jobs.length, hasMoreServerWork24, isLoadingMoreWork24, fetchWork24Jobs]);

  useEffect(() => {
    const element = observerSentinelRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(handleObserver, {
      root: null,
      rootMargin: '120px',
      threshold: 0.1
    });

    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [handleObserver, activeTab]);

  // Excel Download
  const downloadExcel = async () => {
    if (downloadingExcel) return;
    setDownloadingExcel(true);
    setDownloadProgress(0);

    const listToDownload = activeTab === 'favorites' 
      ? filteredFavorites 
      : activeTab === 'registered' 
        ? filteredRegisteredJobs 
        : activeTab === 'sites'
          ? filteredWork24Jobs
          : combinedAllJobs;

    try {
      const data = listToDownload.map((job, idx) => {
        setDownloadProgress(Math.round(((idx + 1) / listToDownload.length) * 100));
        return {
          "우선순위/구분": job.type === 'direct' ? '1. 직접등록 구인회사' : job.type === 'sns' ? '2. SNS 직접등록 정보' : '3. 고용24 채용정보',
          "상태": job.status || "-",
          "업체명": job.company,
          "사업자등록번호": job.businessNumber || "-",
          "채용제목": job.title,
          "비자": job.visa || "-",
          "업종(직종)": job.occupation || "-",
          "직무": job.jobDuty || "-",
          "근무주소": (job.address ? `${job.address} ${job.detailAddress || ''}`.trim() : job.location) || "-",
          "연락처": job.contact || (job.contacts ? job.contacts.map(c => `${c.label}: ${c.phone}`).join(', ') : "-"),
          "근무시간": (job.workStartTime && job.workEndTime ? `${job.workStartTime} ~ ${job.workEndTime}` : "-"),
          "휴게시간": (job.breakStartTime && job.breakEndTime ? `${job.breakStartTime} ~ ${job.breakEndTime}` : "-"),
          "급여": job.salary || "-",
          "상여금": job.bonus || "-",
          "식사": (job.meals && job.meals.length > 0 ? job.meals.join(', ') : "-"),
          "기숙사": job.dormitory ? (job.dormitory === 'O' ? 'O (제공)' : `X (${job.dormitoryNote || '미제공'})`) : "-",
          "등록일": job.regDate || "-",
          "마감일": job.closeDate || "-",
          "채용링크": job.url || job.link || "-",
          "공고번호": job.wantedAuthNo || "-",
          "상세내용": job.content || "-"
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "채용정보_통합");
      const dateStr = new Date().toISOString().substring(0, 10).replace(/-/g, '');
      XLSX.writeFile(workbook, `채용정보_${activeTab}_${dateStr}.xlsx`);
    } catch (err) {
      console.error("Excel export error:", err);
      alert("엑셀 다운로드 중 오류가 발생했습니다.");
    } finally {
      setDownloadingExcel(false);
      setDownloadProgress(0);
    }
  };

  const formatDate = (date: Date) => {
    const yyyy = date.getFullYear();
    const MM = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const HH = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${yyyy}.${MM}.${dd} ${HH}:${mm}`;
  };

  const toggleCategory = (category: string) => {
    if (category === "전체") {
      setSelectedJobCategories([]);
      setOpenDropdown(null);
      return;
    }
    setSelectedJobCategories(prev => 
      prev.includes(category) ? prev.filter(c => c !== category) : [...prev, category]
    );
  };

  const toggleLocation = (loc: string) => {
    if (loc === "전체") {
      setSelectedLocations([]);
      setOpenDropdown(null);
      return;
    }
    setSelectedLocations(prev => 
      prev.includes(loc) ? prev.filter(l => l !== loc) : [...prev, loc]
    );
  };

  const getDropdownLabel = (items: string[]) => {
    if (items.length === 0) return "전체";
    if (items.length === 1) return items[0];
    return `${items[0]} 외 ${items.length - 1}`;
  };

  // Helper to render individual card based on type
  const renderJobCard = (job: UnifiedJobCard, idx: number) => {
    const isFav = favorites.some(f => f.id === job.id);
    const hasExternalLink = Boolean(job.url || job.link);

    return (
      <motion.div
        key={`${job.id}_${job.type}_${idx}`}
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: (idx % 12) * 0.03 }}
        className={cn(
          "group relative flex flex-col bg-white dark:bg-neutral-900 border rounded-2xl p-5 transition-all duration-300",
          "hover:-translate-y-1.5 hover:shadow-xl hover:shadow-blue-500/10 cursor-pointer",
          job.type === 'direct' 
            ? "border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-b from-emerald-50/20 to-transparent dark:from-emerald-950/10 hover:border-emerald-400" 
            : job.type === 'sns' 
              ? "border-purple-200 dark:border-purple-900/60 bg-gradient-to-b from-purple-50/20 to-transparent dark:from-purple-950/10 hover:border-purple-400" 
              : "border-neutral-200 dark:border-neutral-800 hover:border-blue-400"
        )}
        onClick={() => {
          if (job.type === 'direct') {
            setSelectedJobDetail(job);
          } else if (hasExternalLink) {
            window.open(job.url || job.link, '_blank', 'noopener,noreferrer');
          } else {
            setSelectedJobDetail(job);
          }
        }}
      >
        {/* Top Badges & Action Buttons */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {job.type === 'direct' && (() => {
              const linked = getLinkedSeekersForJob(job);
              return (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-xs font-bold rounded-lg border border-emerald-300 dark:border-emerald-700">
                  <CheckCircle2 size={12} className="text-emerald-600 dark:text-emerald-400" />
                  <span>등록회사</span>
                  {linked.length > 0 && (
                    <>
                      <span className="opacity-40 font-normal">|</span>
                      <span className="text-emerald-700 dark:text-emerald-300 font-bold">{linked.length}명</span>
                    </>
                  )}
                </span>
              );
            })()}
            {job.type === 'sns' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-100 dark:bg-purple-900/50 text-purple-800 dark:text-purple-300 text-xs font-bold rounded-lg border border-purple-300 dark:border-purple-700">
                <Share2 size={12} className="text-purple-600 dark:text-purple-400" />
                SNS 직접 등록
              </span>
            )}
            {job.type === 'work24' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-300 text-xs font-bold rounded-lg border border-blue-300 dark:border-blue-700">
                <Briefcase size={12} className="text-blue-600 dark:text-blue-400" />
                고용24
              </span>
            )}

            {job.channel && (
              <span className="text-[11px] px-2 py-0.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-md font-medium">
                {job.channel === 'blog' ? '네이버 블로그' : job.channel === 'youtube' ? '유튜브' : '인스타그램'}
              </span>
            )}

            {job.closeDate && job.type === 'work24' && (
              <span className={cn(
                "text-[11px] px-2 py-0.5 rounded-md font-semibold",
                job.closeDate.includes('채용시') || job.closeDate.includes('상시')
                  ? "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300"
                  : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
              )}>
                {job.closeDate}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
            {job.type === 'direct' && (
              <select
                value={job.status || '등록'}
                onChange={(e) => handleUpdateDirectJobStatus(job.id, e.target.value as any, e)}
                className={cn(
                  "text-xs font-bold px-2.5 py-1 rounded-lg border focus:outline-none cursor-pointer transition-all shadow-xs",
                  getDirectJobStatusBadgeStyle(job.status || '등록')
                )}
                title="구인회사 상태 변경"
              >
                {(['등록', '진행', '보류', '마감'] as const).map((st) => (
                  <option key={st} value={st} className="bg-white dark:bg-neutral-900 text-neutral-800 dark:text-white">
                    {st}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={(e) => toggleFavorite(job, e)}
              className="p-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-neutral-400 hover:text-pink-500"
              title="관심 채용정보 저장"
            >
              <Heart 
                size={18} 
                className={isFav ? "fill-pink-500 text-pink-500" : "text-neutral-400 hover:text-pink-500"} 
              />
            </button>
          </div>
        </div>

        {/* Company Name */}
        <div className="flex items-center gap-1.5 text-sm font-bold text-neutral-800 dark:text-neutral-200 mb-1.5">
          <Building2 size={15} className="text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="truncate">{job.company}</span>
          {job.businessNumber && (
            <span className="text-[11px] text-neutral-400 font-mono ml-auto shrink-0">
              {job.businessNumber}
            </span>
          )}
        </div>

        {/* Job Title */}
        <h3 className="text-base font-bold text-neutral-900 dark:text-white line-clamp-2 mb-2 leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
          {job.title}
        </h3>

        {/* Content Preview for SNS / Direct jobs */}
        {job.content && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2 mb-3 bg-neutral-50 dark:bg-neutral-800/40 p-2 rounded-lg">
            {job.content}
          </p>
        )}

        {/* Meta Info: Visa, Occupation, Location, Salary */}
        <div className="mt-auto pt-3 border-t border-neutral-100 dark:border-neutral-800 space-y-2 text-xs text-neutral-600 dark:text-neutral-400">
          {job.visa && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-bold px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-md border border-blue-200 dark:border-blue-800">
                비자: {job.visa}
              </span>
            </div>
          )}

          {job.occupation && (
            <div className="flex items-center gap-1.5 truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span>
              <span className="font-medium text-neutral-700 dark:text-neutral-300 truncate">직종:</span>
              <span className="truncate">{job.occupation}</span>
              {job.jobDuty && (
                <span className="text-neutral-400 text-[11px] truncate">({job.jobDuty})</span>
              )}
            </div>
          )}

          {(job.address || job.location) && (
            <div className="flex items-center gap-1.5 truncate">
              <MapPin size={13} className="text-neutral-400 shrink-0" />
              <span className="truncate">{job.address || job.location} {job.detailAddress || ''}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            {job.salary && (
              <div className="flex items-center gap-1.5 font-medium text-blue-700 dark:text-blue-300">
                <Banknote size={13} className="shrink-0" />
                <span className="truncate">{job.salary}</span>
              </div>
            )}
            {job.bonus && (
              <span className="text-[11px] px-2 py-0.5 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded font-semibold shrink-0">
                상여: {job.bonus}
              </span>
            )}
          </div>

          {(job.workStartTime || job.dormitory || (job.meals && job.meals.length > 0)) && (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5 text-[11px]">
              {job.workStartTime && job.workEndTime && (
                <span className="px-2 py-0.5 bg-neutral-100 dark:bg-neutral-800 rounded text-neutral-600 dark:text-neutral-300">
                  {job.workStartTime}~{job.workEndTime}
                </span>
              )}
              {job.dormitory && (
                <span className={cn(
                  "px-2 py-0.5 rounded font-bold",
                  job.dormitory === 'O' 
                    ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300" 
                    : "bg-neutral-100 dark:bg-neutral-800 text-neutral-500"
                )}>
                  기숙사 {job.dormitory}
                </span>
              )}
              {job.meals && job.meals.length > 0 && (
                <span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded">
                  식사 {job.meals.join(',')}
                </span>
              )}
            </div>
          )}

          {/* Dates & Link indicator */}
          <div className="flex items-center justify-between pt-1 text-[11px] text-neutral-400">
            <div className="flex items-center gap-1">
              <Clock size={11} />
              <span>등록: {job.regDate || '최근'}</span>
            </div>

            <span className="flex items-center gap-0.5 text-blue-600 dark:text-blue-400 font-semibold group-hover:underline">
              상세보기
              <ExternalLink size={11} />
            </span>
          </div>
        </div>
      </motion.div>
    );
  };

  return (
    <>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-2xl">
              <Briefcase size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold dark:text-white flex items-center gap-3">
                {activeTab === 'sites' 
                  ? '고용24 채용정보' 
                  : activeTab === 'registered'
                    ? '등록 구인회사'
                    : activeTab === 'favorites' 
                      ? '관심 채용정보' 
                      : '채용정보'}
                {fetchedAt && (
                  <span className="text-xs font-normal text-neutral-400 dark:text-neutral-500 mt-1">
                    {formatDate(fetchedAt)}
                  </span>
                )}
              </h2>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                {activeTab === 'sites' 
                  ? '고용24에서 수집된 채용공고를 확인하세요.' 
                  : activeTab === 'registered'
                    ? '직접 등록한 구인회사 및 SNS 등록 채용 정보를 한곳에서 관리합니다.'
                    : activeTab === 'favorites' 
                      ? '찜한 채용정보 목록입니다.' 
                      : '직접 등록 구인회사, SNS 등록 정보, 고용24 채용정보를 통합 제공합니다.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* 1. 새로고침 아이콘 */}
            <button
              onClick={() => loadAllData(true)}
              disabled={loading}
              title="새로고침"
              aria-label="새로고침"
              className="flex items-center justify-center p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition-colors disabled:opacity-50 cursor-pointer shadow-sm"
            >
              <RefreshCw size={18} className={loading ? "animate-spin text-blue-500" : ""} />
            </button>

            {/* 2. 구인회사 직접 등록 아이콘 */}
            {(activeTab === 'all' || activeTab === 'registered') && (
              <button
                onClick={() => setShowAddModal(true)}
                title="구인회사 직접 등록"
                aria-label="구인회사 직접 등록"
                className="flex items-center justify-center p-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-all shadow-sm shadow-blue-500/20 cursor-pointer"
              >
                <Plus size={18} />
              </button>
            )}

            {/* 3. 엑셀 내려받기 아이콘 */}
            <button
              onClick={downloadExcel}
              disabled={downloadingExcel}
              title="엑셀 다운로드"
              aria-label="엑셀 다운로드"
              className="relative flex items-center justify-center p-2.5 bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400 border border-green-200 dark:border-green-800 rounded-xl hover:bg-green-100 dark:hover:bg-green-900/50 transition-colors disabled:opacity-50 overflow-hidden cursor-pointer"
            >
              {downloadingExcel ? (
                <span className="text-xs font-bold w-5 text-center">{downloadProgress}%</span>
              ) : (
                <Download size={18} />
              )}
              {downloadingExcel && (
                <div 
                  className="absolute bottom-0 left-0 h-1 bg-green-500 transition-all duration-300"
                  style={{ width: `${downloadProgress}%` }}
                />
              )}
            </button>
          </div>
        </div>

        {/* Tab Selector */}
        <div className="flex items-center space-x-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl mb-4 max-w-max">
          <button
            onClick={() => setActiveTab('all')}
            className={cn(
              "px-6 py-2 text-sm font-bold rounded-lg transition-all cursor-pointer",
              activeTab === 'all' 
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
                : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
            )}
          >
            전체
          </button>
          <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
          <button
            onClick={() => setActiveTab('sites')}
            className={cn(
              "px-6 py-2 text-sm font-bold rounded-lg transition-all cursor-pointer",
              activeTab === 'sites' 
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
                : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
            )}
          >
            채용사이트
          </button>
          <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
          <button
            onClick={() => setActiveTab('registered')}
            className={cn(
              "px-6 py-2 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer",
              activeTab === 'registered' 
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
                : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
            )}
          >
            <span>등록회사</span>
            {directJobs.length + snsJobs.length > 0 && (
              <span className={cn(
                "text-xs px-1.5 py-0.2 rounded-full font-bold",
                activeTab === 'registered'
                  ? "bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-300"
                  : "bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400"
              )}>
                {directJobs.length + snsJobs.length}
              </span>
            )}
          </button>
          <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
          <button
            onClick={() => setActiveTab('favorites')}
            className={cn(
              "px-4 py-2 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer",
              activeTab === 'favorites' 
                ? "bg-white dark:bg-neutral-900 text-pink-500 shadow-sm" 
                : "text-neutral-500 hover:text-pink-500 dark:text-neutral-400 dark:hover:text-pink-400"
            )}
          >
            <Heart size={18} className={activeTab === 'favorites' ? "fill-pink-500" : ""} />
            {favorites.length > 0 && (
              <span className="text-xs bg-pink-100 dark:bg-pink-900/50 text-pink-600 dark:text-pink-300 px-1.5 py-0.2 rounded-full font-bold">
                {favorites.length}
              </span>
            )}
          </button>
        </div>

        {/* Filter & Search Controls */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 flex flex-col gap-3 relative z-20 filter-dropdown-container">
              <div className="flex flex-wrap items-center gap-2">
                {/* Sort Dropdown */}
                <div className="relative">
                  <button 
                    onClick={() => setOpenDropdown(openDropdown === 'sort' ? null : 'sort')}
                    className="flex items-center gap-2 px-4 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors text-sm min-w-[120px] justify-between"
                  >
                    <span className="text-neutral-500 dark:text-neutral-400">정렬</span>
                    <span className="font-bold text-neutral-900 dark:text-white">
                      {sortBy === 'recent' ? '등록일순' : sortBy === 'deadline' ? '마감일순' : '회사명순'}
                    </span>
                    <ChevronDown size={14} className="text-neutral-400" />
                  </button>
                  <AnimatePresence>
                    {openDropdown === 'sort' && (
                      <motion.div 
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 5 }}
                        transition={{ duration: 0.15 }}
                        className="absolute top-full left-0 mt-2 w-48 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                      >
                        <div className="w-full p-1">
                          <button
                            onClick={() => { setSortBy('recent'); setOpenDropdown(null); }}
                            className={cn(
                              "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                              sortBy === 'recent' ? "text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/20" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                            )}
                          >
                            등록일순
                            {sortBy === 'recent' && <Check size={16} />}
                          </button>
                          <button
                            onClick={() => { setSortBy('deadline'); setOpenDropdown(null); }}
                            className={cn(
                              "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                              sortBy === 'deadline' ? "text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/20" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                            )}
                          >
                            마감일순
                            {sortBy === 'deadline' && <Check size={16} />}
                          </button>
                          <button
                            onClick={() => { setSortBy('company'); setOpenDropdown(null); }}
                            className={cn(
                              "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                              sortBy === 'company' ? "text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/20" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                            )}
                          >
                            회사명순
                            {sortBy === 'company' && <Check size={16} />}
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Job Category Dropdown */}
                <div className="relative">
                  <button 
                    onClick={() => setOpenDropdown(openDropdown === 'job' ? null : 'job')}
                    className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[120px] justify-between"
                  >
                    <span className="text-neutral-500 dark:text-neutral-400">직종</span>
                    <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[100px]">
                      {getDropdownLabel(selectedJobCategories)}
                    </span>
                    <ChevronDown size={14} className="text-neutral-400" />
                  </button>
                  <AnimatePresence>
                    {openDropdown === 'job' && (
                      <motion.div 
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 5 }}
                        transition={{ duration: 0.15 }}
                        className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                      >
                        <div className="w-full max-h-64 overflow-y-auto p-1">
                          {["전체", ...jobCategoriesList].map(category => {
                            const isSelected = category === "전체" 
                              ? selectedJobCategories.length === 0 
                              : selectedJobCategories.includes(category);
                            
                            return (
                              <button
                                key={category}
                                onClick={() => toggleCategory(category)}
                                className={cn(
                                  "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors text-left",
                                  isSelected
                                    ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                                    : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                )}
                              >
                                <span className="truncate">{category}</span>
                                {isSelected && <Check size={16} className="shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Location Dropdown */}
                <div className="relative">
                  <button 
                    onClick={() => setOpenDropdown(openDropdown === 'location' ? null : 'location')}
                    className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[120px] justify-between"
                  >
                    <span className="text-neutral-500 dark:text-neutral-400">근무지</span>
                    <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[80px]">
                      {getDropdownLabel(selectedLocations)}
                    </span>
                    <ChevronDown size={14} className="text-neutral-400" />
                  </button>
                  <AnimatePresence>
                    {openDropdown === 'location' && (
                      <motion.div 
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 5 }}
                        transition={{ duration: 0.15 }}
                        className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                      >
                        <div className="w-full max-h-64 overflow-y-auto p-1">
                          {LOCATIONS.map(location => {
                            const isSelected = location === "전체" 
                              ? selectedLocations.length === 0 
                              : selectedLocations.includes(location);
                            
                            return (
                              <button
                                key={location}
                                onClick={() => toggleLocation(location)}
                                className={cn(
                                  "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors text-left",
                                  isSelected
                                    ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                                    : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                )}
                              >
                                {location}
                                {isSelected && <Check size={16} className="shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Status Dropdown (등록, 진행, 보류, 마감) */}
                <div className="relative">
                  <button 
                    onClick={() => setOpenDropdown(openDropdown === 'status' ? null : 'status')}
                    className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[110px] justify-between cursor-pointer"
                  >
                    <span className="text-neutral-500 dark:text-neutral-400">상태</span>
                    <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[80px]">
                      {selectedStatus}
                    </span>
                    <ChevronDown size={14} className="text-neutral-400" />
                  </button>
                  <AnimatePresence>
                    {openDropdown === 'status' && (
                      <motion.div 
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 5 }}
                        transition={{ duration: 0.15 }}
                        className="absolute top-full left-0 mt-2 w-44 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                      >
                        <div className="w-full p-1">
                          {['전체', '등록', '진행', '보류', '마감'].map(st => {
                            const isSelected = selectedStatus === st;
                            return (
                              <button
                                key={st}
                                onClick={() => {
                                  setSelectedStatus(st);
                                  setOpenDropdown(null);
                                }}
                                className={cn(
                                  "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors text-left cursor-pointer",
                                  isSelected
                                    ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                                    : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                )}
                              >
                                <span>{st}</span>
                                {isSelected && <Check size={16} className="shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* Badges row */}
              {(selectedJobCategories.length > 0 || selectedLocations.length > 0 || selectedStatus !== '전체') && (
                <div className="flex flex-wrap gap-2 pb-1">
                  {selectedJobCategories.map((cat, cIdx) => (
                    <span key={`cat-${cat}-${cIdx}`} className="inline-flex items-center gap-1 px-3 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-full text-xs font-medium">
                      {cat}
                      <button onClick={() => setSelectedJobCategories(prev => prev.filter(c => c !== cat))} className="hover:text-blue-900 dark:hover:text-blue-100 p-0.5 rounded-full hover:bg-blue-200 dark:hover:bg-blue-800 transition-colors"><X size={12} /></button>
                    </span>
                  ))}
                  {selectedLocations.map((loc, lIdx) => (
                    <span key={`loc-${loc}-${lIdx}`} className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-full text-xs font-medium">
                      {loc}
                      <button onClick={() => setSelectedLocations(prev => prev.filter(l => l !== loc))} className="hover:text-emerald-900 dark:hover:text-emerald-100 p-0.5 rounded-full hover:bg-emerald-200 dark:hover:bg-emerald-800 transition-colors"><X size={12} /></button>
                    </span>
                  ))}
                  {selectedStatus !== '전체' && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-full text-xs font-medium">
                      상태: {selectedStatus}
                      <button onClick={() => setSelectedStatus('전체')} className="hover:text-amber-900 dark:hover:text-amber-100 p-0.5 rounded-full hover:bg-amber-200 dark:hover:bg-amber-800 transition-colors"><X size={12} /></button>
                    </span>
                  )}
                  <button 
                    onClick={() => { setSelectedJobCategories([]); setSelectedLocations([]); setSelectedStatus('전체'); }}
                    className="text-xs text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300 px-2 underline underline-offset-2"
                  >
                    필터 초기화
                  </button>
                </div>
              )}

              {/* Search Bar */}
              <div className="relative w-full">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Search size={16} className="text-neutral-400" />
                </div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="회사명, 채용제목, 직종, 지역 검색"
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

            {/* Results Grid */}
            {loading && currentDisplayedJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-neutral-500">
                <Loader2 size={48} className="animate-spin mb-4 text-blue-500" />
                <p className="font-medium text-neutral-600 dark:text-neutral-300">채용정보를 불러오는 중입니다...</p>
              </div>
            ) : error && currentDisplayedJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800">
                <Briefcase size={48} className="mb-4 text-neutral-300" />
                <p className="text-lg font-medium text-red-500">{error}</p>
                <button onClick={() => loadAllData(true)} className="mt-4 px-4 py-2 bg-neutral-100 dark:bg-neutral-800 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm font-semibold cursor-pointer">
                  다시 시도
                </button>
              </div>
            ) : currentDisplayedJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-100 dark:border-neutral-800">
                <Search size={48} className="mb-4 text-neutral-300 dark:text-neutral-700" />
                <p className="text-lg font-medium dark:text-neutral-300">
                  {activeTab === 'favorites' 
                    ? '찜한 채용정보가 없습니다.' 
                    : activeTab === 'registered'
                      ? '등록된 구인회사가 없습니다.'
                      : activeTab === 'sites'
                        ? '조건에 맞는 고용24 채용정보가 없습니다.'
                        : '검색 조건에 맞는 채용정보가 없습니다.'}
                </p>
                <p className="text-sm text-neutral-400 mt-2">
                  {activeTab === 'registered'
                    ? '상단의 [구인회사 직접 등록] 버튼을 눌러 새 구인처를 등록해보세요.'
                    : '다른 검색어나 필터 조건으로 찾아보세요.'}
                </p>
                {activeTab === 'registered' && (
                  <button
                    onClick={() => setShowAddModal(true)}
                    className="mt-5 flex items-center gap-1.5 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold transition-all shadow-sm cursor-pointer"
                  >
                    <Plus size={16} />
                    구인회사 직접 등록
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Count summary */}
                <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400 px-1">
                  <span>
                    총 <strong className="text-neutral-900 dark:text-white font-bold">
                      {currentDisplayedJobs.length}
                    </strong>건 표시 중
                    {activeTab === 'all' && (
                      <span className="ml-2 text-neutral-400">
                        (직접등록 {filteredDirectJobs.length}건 · SNS {filteredSnsJobs.length}건 · 고용24 {displayedWork24Jobs.length}/{filteredWork24Jobs.length}건)
                      </span>
                    )}
                    {activeTab === 'registered' && (
                      <span className="ml-2 text-neutral-400">
                        (직접등록 {filteredDirectJobs.length}건 · SNS 등록 {filteredSnsJobs.length}건)
                      </span>
                    )}
                    {activeTab === 'sites' && (
                      <span className="ml-2 text-neutral-400">
                        (고용24 채용정보 {displayedWork24Jobs.length}/{filteredWork24Jobs.length}건)
                      </span>
                    )}
                  </span>
                  {activeTab === 'all' && (
                    <span className="text-neutral-400 text-[11px]">
                      우선순위: 직접 등록 구인회사 → SNS 직접 등록 정보 → 고용24 채용정보
                    </span>
                  )}
                </div>

                {/* Cards Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 relative z-10">
                  {currentDisplayedJobs.map((job, idx) => 
                    renderJobCard(job, idx)
                  )}
                </div>

                {/* Infinite Scroll Sentinel & End of list message */}
                {(activeTab === 'all' || activeTab === 'sites') && (
                  <div className="pt-8 pb-12 flex flex-col items-center justify-center">
                    {/* Observer target sentinel */}
                    <div ref={observerSentinelRef} className="h-6 w-full flex items-center justify-center">
                      {isLoadingMoreWork24 ? (
                        <div className="flex items-center gap-2 text-sm text-blue-600 dark:text-blue-400 font-medium">
                          <Loader2 size={20} className="animate-spin" />
                          <span>채용정보를 더 불러오는 중...</span>
                        </div>
                      ) : null}
                    </div>

                    {/* All Loaded Indicator */}
                    {!hasMoreToDisplay && (
                      <motion.div 
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex items-center gap-2 px-6 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-full text-sm font-medium border border-neutral-200 dark:border-neutral-700 shadow-sm"
                      >
                        <CheckCircle2 size={16} className="text-emerald-500" />
                        <span>모든 채용정보를 불러왔습니다.</span>
                      </motion.div>
                    )}
                  </div>
                )}
              </>
            )}
      </div>

      {/* Direct Company Registration Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-hidden">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col max-h-[92vh] overflow-x-hidden"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between p-5 border-b border-neutral-200 dark:border-neutral-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-xl">
                    <Building2 size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-lg text-neutral-900 dark:text-white">
                      {editingJobId ? '구인회사 정보 수정' : '구인회사 직접 등록'}
                    </h3>
                    <p className="text-xs text-neutral-400">
                      {editingJobId 
                        ? '등록된 구인회사의 상세 정보 및 채용 요건을 수정합니다.' 
                        : '외국인 인력 매칭 및 채용 관리를 위한 구인회사 상세정보를 등록합니다.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  {/* 오른쪽 위 상단 상태 드롭다운 (구직자 등록 스타일과 동일) */}
                  <select
                    value={newJobForm.status}
                    onChange={(e) => setNewJobForm({ ...newJobForm, status: e.target.value as any })}
                    className={cn(
                      "text-xs font-bold px-3 py-1.5 rounded-lg border focus:outline-none cursor-pointer transition-all shadow-xs",
                      getDirectJobStatusBadgeStyle(newJobForm.status)
                    )}
                    title="구인회사 등록 상태 선택"
                  >
                    {(['등록', '진행', '보류', '마감'] as const).map((st) => (
                      <option key={st} value={st} className="bg-white dark:bg-neutral-900 text-neutral-800 dark:text-white">
                        {st}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      setShowAddModal(false);
                      setEditingJobId(null);
                      setNewJobForm(initialJobForm);
                    }}
                    className="p-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-neutral-400"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Form Body: [구성] 순서 준수 */}
              <form onSubmit={handleCreateDirectJob} className="p-5 overflow-y-auto overflow-x-hidden space-y-4">
                {/* 1. 회사명 */}
                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    회사명 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newJobForm.company}
                    onChange={(e) => setNewJobForm({ ...newJobForm, company: e.target.value })}
                    placeholder="예: (주)한마음테크"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                  />
                </div>

                {/* 2. 채용제목 및 비자 (2단 배치) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      채용제목 <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={newJobForm.title}
                      onChange={(e) => setNewJobForm({ ...newJobForm, title: e.target.value })}
                      placeholder="예: 전자부품 조립 및 검사원 모집"
                      className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                    />
                  </div>

                  <div className="relative visa-dropdown-area">
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      비자 (출입국 업무설정 연동)
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={newJobForm.visa}
                        onChange={(e) => {
                          setNewJobForm({ ...newJobForm, visa: e.target.value });
                          setShowVisaDropdown(true);
                        }}
                        onFocus={() => setShowVisaDropdown(true)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (availableVisas.length > 0) {
                              handleSelectVisa(availableVisas[0].code);
                            }
                          }
                        }}
                        placeholder="예: e74r, F-2 (검색 후 Enter 또는 클릭)"
                        className="w-full px-3.5 py-2.5 pr-8 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm font-medium dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowVisaDropdown(prev => !prev)}
                        className="absolute right-2.5 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                        title="비자 목록"
                      >
                        <ChevronDown size={16} />
                      </button>
                    </div>

                    {/* Visa Selection Dropdown */}
                    <AnimatePresence>
                      {showVisaDropdown && (
                        <motion.div
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 4 }}
                          transition={{ duration: 0.15 }}
                          className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-xl z-50 overflow-hidden flex flex-col"
                        >
                          <div className="p-2 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs font-bold text-neutral-500 bg-neutral-50/50 dark:bg-neutral-800/50">
                            <span>
                              선택 가능 비자 ({availableVisas.length}개)
                              {currentVisaQuery.trim() && availableVisas.length > 0 && (
                                <span className="ml-1.5 text-[11px] font-normal text-blue-600 dark:text-blue-400">
                                  (Enter를 누르면 1순위 비자가 자동 추가됩니다)
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowVisaDropdown(false)}
                              className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                            >
                              닫기
                            </button>
                          </div>
                          <div className="max-h-48 overflow-y-auto p-1 divide-y divide-neutral-100 dark:divide-neutral-800/40">
                            {availableVisas.length === 0 ? (
                              <div className="py-4 text-center text-xs text-neutral-400">
                                {currentVisaQuery ? '검색된 비자가 없거나 이미 모두 선택되었습니다.' : '모든 비자가 이미 선택되었습니다.'}
                              </div>
                            ) : (
                              availableVisas.map((v, idx) => {
                                const isTopMatch = idx === 0 && Boolean(currentVisaQuery.trim());
                                return (
                                  <button
                                    key={v.code}
                                    type="button"
                                    onClick={() => handleSelectVisa(v.code)}
                                    className={cn(
                                      "w-full px-3 py-2 text-left transition-colors flex items-center justify-between group cursor-pointer",
                                      isTopMatch
                                        ? "bg-blue-50/90 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50"
                                        : "hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                                    )}
                                  >
                                    <div className="truncate mr-2 flex items-center gap-1.5">
                                      <span className="font-bold text-xs text-blue-600 dark:text-blue-400">
                                        {v.code}
                                      </span>
                                      <span className="text-xs text-neutral-700 dark:text-neutral-300">
                                        {v.name}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {isTopMatch && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 bg-blue-100 dark:bg-blue-800 text-blue-700 dark:text-blue-200 rounded font-mono">
                                          Enter ↵
                                        </span>
                                      )}
                                      <span className="text-[11px] text-neutral-400 group-hover:text-blue-500 font-medium">
                                        + 추가
                                      </span>
                                    </div>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Selected visa tags preview with remove button */}
                    {alreadySelectedVisaCodes.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {alreadySelectedVisaCodes.map((code) => {
                          const orig = registeredVisas.find(v => v.code.toLowerCase() === code)?.code || code.toUpperCase();
                          return (
                            <span
                              key={code}
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-xs font-bold rounded-lg border border-blue-200 dark:border-blue-800"
                            >
                              <span>{orig}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const parts = (newJobForm.visa || '').split(',').map(s => s.trim()).filter(Boolean);
                                  const filtered = parts.filter(p => normalizeVisaKey(p) !== normalizeVisaKey(code));
                                  setNewJobForm(prev => ({
                                    ...prev,
                                    visa: filtered.length > 0 ? filtered.join(', ') + ', ' : ''
                                  }));
                                }}
                                className="text-blue-500 hover:text-blue-800 dark:hover:text-blue-100 p-0.5 rounded-full cursor-pointer"
                                title="제거"
                              >
                                <X size={11} />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. 회사주소 (주소검색 + 상세주소) */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    회사주소 / 근무지역
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={newJobForm.address}
                      placeholder="우측 [주소 검색] 버튼을 눌러 기본주소를 입력하세요"
                      onClick={() => setShowAddressModal(true)}
                      className="flex-1 px-3.5 py-2.5 bg-neutral-100 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white cursor-pointer select-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAddressModal(true)}
                      className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 shrink-0 shadow-sm cursor-pointer"
                    >
                      <MapPin size={14} />
                      주소검색
                    </button>
                  </div>
                  <input
                    type="text"
                    value={newJobForm.detailAddress}
                    onChange={(e) => setNewJobForm({ ...newJobForm, detailAddress: e.target.value })}
                    placeholder="상세주소 입력 (동, 호수, 층수, 공장동 등)"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                  />
                </div>

                {/* 4. 연락처 | 사업자등록번호 */}
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* 연락처 입력란: 왼쪽 누구연락처, 오른쪽 자동하이픈 번호 + 추가버튼 */}
                    <div>
                      <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        연락처
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={contactLabelInput}
                          onChange={(e) => setContactLabelInput(e.target.value)}
                          placeholder="담당자 (예: 채용담당자)"
                          className="w-2/5 px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                        />
                        <input
                          type="tel"
                          value={contactPhoneInput}
                          onChange={(e) => setContactPhoneInput(formatPhoneNumber(e.target.value))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddContact();
                            }
                          }}
                          placeholder="010-0000-0000"
                          className="w-3/5 px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-mono dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleAddContact}
                          className="px-3 py-2 bg-neutral-800 hover:bg-neutral-900 dark:bg-neutral-700 dark:hover:bg-neutral-600 text-white rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer"
                        >
                          추가
                        </button>
                      </div>
                    </div>

                    {/* 사업자등록번호 */}
                    <div>
                      <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        사업자등록번호
                      </label>
                      <input
                        type="text"
                        value={newJobForm.businessNumber}
                        onChange={(e) => setNewJobForm({ ...newJobForm, businessNumber: formatBusinessNumber(e.target.value) })}
                        placeholder="000-00-00000"
                        maxLength={12}
                        className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm font-mono dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 연락처와 사업자등록번호란 하단: 연락처 항목 박스로 구성, 너비 전체 사용 */}
                  <div className="w-full p-3 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200 dark:border-neutral-700/80">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-400">
                        등록된 연락처 항목 ({newJobForm.contacts.length}건)
                      </span>
                      <span className="text-[11px] text-neutral-400">
                        여러 담당자 연락처를 등록할 수 있습니다
                      </span>
                    </div>
                    {newJobForm.contacts.length === 0 ? (
                      <p className="text-xs text-neutral-400 dark:text-neutral-500 py-1 text-center">
                        등록된 연락처가 없습니다. 위 연락처란에서 누구 연락처인지와 번호를 입력 후 [추가]를 눌러주세요.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {newJobForm.contacts.map((c) => (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs shadow-sm"
                          >
                            <span className="font-bold text-blue-600 dark:text-blue-400">{c.label}</span>
                            <span className="font-mono text-neutral-800 dark:text-neutral-200">{c.phone}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveContact(c.id)}
                              className="text-neutral-400 hover:text-red-500 p-0.5 rounded transition-colors"
                            >
                              <X size={13} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* 5. 근로자 현황 (내국인, 외국인 비자별) */}
                <div className="p-4 bg-gradient-to-br from-neutral-50/90 to-blue-50/40 dark:from-neutral-800/60 dark:to-blue-950/20 rounded-2xl border border-neutral-200 dark:border-neutral-700/80 space-y-3.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 rounded-lg">
                        <Users size={16} />
                      </div>
                      <div>
                        <h4 className="text-xs font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                          <span>근로자 현황</span>
                        </h4>
                        <p className="text-[11px] text-neutral-400">
                          내국인 및 비자별 외국인 근로자 인원을 관리합니다.
                        </p>
                      </div>
                    </div>

                    {/* 총 근로자 합계 요약 */}
                    {(() => {
                      const domestic = Number(String(newJobForm.domesticWorkerCount || 0).replace(/[^0-9]/g, '')) || 0;
                      const foreign = (newJobForm.foreignWorkers || []).reduce((acc, fw) => acc + (Number(String(fw.count || 0).replace(/[^0-9]/g, '')) || 0), 0);
                      const total = domestic + foreign;
                      return (
                        <div className="px-3 py-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-bold text-neutral-700 dark:text-neutral-300 shadow-2xs flex items-center gap-1.5">
                          <span className="text-neutral-400 font-normal">총 인원:</span>
                          <span className="text-blue-600 dark:text-blue-400 font-black">{total}명</span>
                          <span className="text-[10px] text-neutral-400 font-normal">
                            (내국인 {domestic} / 외국인 {foreign})
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* 내국인 근로자 (숫자만 입력 + "명" 고정) */}
                    <div>
                      <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        내국인 근로자
                      </label>
                      <div className="relative flex items-center">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={newJobForm.domesticWorkerCount}
                          onChange={(e) => setNewJobForm({ ...newJobForm, domesticWorkerCount: e.target.value.replace(/[^0-9]/g, '') })}
                          placeholder="0"
                          className="w-full px-3.5 py-2.5 pr-10 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm font-semibold dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                        />
                        <span className="absolute right-3.5 text-xs font-bold text-neutral-400 select-none pointer-events-none">
                          명
                        </span>
                      </div>
                    </div>

                    {/* 외국인 근로자 총합 표시 */}
                    <div>
                      <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        외국인 근로자 총계
                      </label>
                      <div className="h-[42px] px-3.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl flex items-center justify-between text-sm font-bold text-neutral-700 dark:text-neutral-300 shadow-2xs">
                        <span className="text-xs text-neutral-400 font-medium">비자별 합계</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                          {(newJobForm.foreignWorkers || []).reduce((acc, fw) => acc + (Number(String(fw.count || 0).replace(/[^0-9]/g, '')) || 0), 0)}명
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 외국인 근로자 비자별 항목들 */}
                  <div className="space-y-2 pt-2 border-t border-neutral-200/80 dark:border-neutral-700/80">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                        <span>외국인 근로자 (비자별)</span>
                        {newJobForm.foreignWorkers.length > 0 && (
                          <span className="text-[11px] text-neutral-400 font-normal">({newJobForm.foreignWorkers.length}개 비자)</span>
                        )}
                      </label>
                      <button
                        type="button"
                        onClick={handleAddForeignWorkerRow}
                        className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                      >
                        <Plus size={13} />
                        <span>외국인 비자 추가</span>
                      </button>
                    </div>

                    {newJobForm.foreignWorkers.length === 0 ? (
                      <div className="py-3 px-4 bg-white/70 dark:bg-neutral-900/70 border border-dashed border-neutral-200 dark:border-neutral-700 rounded-xl text-center text-xs text-neutral-400">
                        등록된 외국인 근로자 정보가 없습니다. <button type="button" onClick={handleAddForeignWorkerRow} className="text-blue-600 dark:text-blue-400 font-bold hover:underline ml-1 cursor-pointer">+ 외국인 비자 추가</button> 버튼을 눌러 추가하세요.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {newJobForm.foreignWorkers.map((fw) => (
                          <div key={fw.id} className="flex items-start gap-2 bg-white dark:bg-neutral-900 p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 shadow-2xs">
                            {/* Front: Short Visa Selection / Search linked to Admin Settings */}
                            <div className="w-1/2 sm:w-2/5 min-w-0">
                              <RowVisaSearchInput
                                value={fw.visa}
                                onChange={(val) => handleUpdateForeignWorkerRow(fw.id, 'visa', val)}
                                registeredVisas={registeredVisas}
                                placeholder="비자 검색/선택"
                              />
                            </div>

                            {/* Back: Worker count input (numeric only + fixed "명") */}
                            <div className="flex-1 relative flex items-center min-w-0 mt-0">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={fw.count}
                                onChange={(e) => handleUpdateForeignWorkerRow(fw.id, 'count', e.target.value.replace(/[^0-9]/g, ''))}
                                placeholder="인원수"
                                className="w-full h-[32px] px-2.5 pr-8 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs font-semibold text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                              />
                              <span className="absolute right-2.5 text-xs font-bold text-neutral-400 select-none pointer-events-none">
                                명
                              </span>
                            </div>

                            {/* Delete row button */}
                            <button
                              type="button"
                              onClick={() => handleRemoveForeignWorkerRow(fw.id)}
                              className="p-1.5 mt-0.5 text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer shrink-0"
                              title="항목 삭제"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* 5. 업종 | 직무 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* 업종 (직종) - admin 카테고리 수정 기능 포함 */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                        업종
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowCategoryManager(true)}
                        className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        title="직종 카테고리 추가/수정/삭제"
                      >
                        <Settings size={12} />
                        <span>카테고리 수정</span>
                      </button>
                    </div>
                    <select
                      value={newJobForm.occupation}
                      onChange={(e) => setNewJobForm({ ...newJobForm, occupation: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                    >
                      {jobCategoriesList.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>

                  {/* 직무 */}
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      직무
                    </label>
                    <input
                      type="text"
                      value={newJobForm.jobDuty}
                      onChange={(e) => setNewJobForm({ ...newJobForm, jobDuty: e.target.value })}
                      placeholder="예: 전자부품 조립, 금속 용접, 품질검사"
                      className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                    />
                  </div>
                </div>

                {/* 6. 근무시간 | 휴게시간 (타임피커로 구성) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      근무시간 (시작 ~ 종료)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={newJobForm.workStartTime}
                        onChange={(e) => setNewJobForm({ ...newJobForm, workStartTime: e.target.value })}
                        className="flex-1 px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-medium dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                      />
                      <span className="text-neutral-400 text-xs font-bold">~</span>
                      <input
                        type="time"
                        value={newJobForm.workEndTime}
                        onChange={(e) => setNewJobForm({ ...newJobForm, workEndTime: e.target.value })}
                        className="flex-1 px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-medium dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      휴게시간 (시작 ~ 종료)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={newJobForm.breakStartTime}
                        onChange={(e) => setNewJobForm({ ...newJobForm, breakStartTime: e.target.value })}
                        className="flex-1 px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-medium dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                      />
                      <span className="text-neutral-400 text-xs font-bold">~</span>
                      <input
                        type="time"
                        value={newJobForm.breakEndTime}
                        onChange={(e) => setNewJobForm({ ...newJobForm, breakEndTime: e.target.value })}
                        className="flex-1 px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-medium dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* 7. 급여 | 상여금 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      급여{isEditingRakeJob ? ' (원문)' : ''}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={newJobForm.salary}
                        onChange={(e) => setNewJobForm({ ...newJobForm, salary: isEditingRakeJob ? e.target.value : formatSalary(e.target.value) })}
                        placeholder={isEditingRakeJob ? "예: 시급 10,320원 이상" : "예: 280"}
                        className="w-full px-3.5 py-2.5 pr-14 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm font-medium dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                      />
                      {!isEditingRakeJob && <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none select-none">
                        <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">만원</span>
                      </div>}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      상여금
                    </label>
                    <input
                      type="text"
                      value={newJobForm.bonus}
                      onChange={(e) => setNewJobForm({ ...newJobForm, bonus: e.target.value })}
                      placeholder="예: 기본급 200%, 명절 상여, 연 300만원 등"
                      className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                    />
                  </div>
                </div>

                {/* 8. 식사 | 기숙사 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* 식사 (조식 | 점심 | 석식 다중 체크) */}
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1.5">
                      식사 (다중 선택 가능)
                    </label>
                    <div className="flex items-center gap-1.5">
                      {['조식', '점심', '석식'].map((meal) => {
                        const isChecked = newJobForm.meals.includes(meal);
                        return (
                          <button
                            key={meal}
                            type="button"
                            onClick={() => toggleMeal(meal)}
                            className={cn(
                              "flex-1 flex items-center justify-center gap-1.5 h-[42px] py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer",
                              isChecked
                                ? "bg-blue-50 dark:bg-blue-900/30 border-blue-400 dark:border-blue-700 text-blue-700 dark:text-blue-300 shadow-sm"
                                : "bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-700/50"
                            )}
                          >
                            <Utensils size={13} className={isChecked ? "text-blue-600 dark:text-blue-400" : "text-neutral-400"} />
                            <span>{meal}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 기숙사 (너비 꽉 채운 후 X 선택 시 왼쪽으로 밀리며 기타 입력란 표시) */}
                  <div className="overflow-hidden min-w-0">
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1.5">
                      기숙사 여부
                    </label>
                    <div className="flex items-center gap-2 w-full min-w-0 overflow-hidden">
                      <div className={cn(
                        "flex gap-1 p-1 bg-neutral-100 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 rounded-2xl h-[42px] select-none shrink-0 transition-[width] duration-200 ease-out",
                        newJobForm.dormitory === 'X' ? "w-32 sm:w-36" : "w-full"
                      )}>
                        <button
                          type="button"
                          onClick={() => setNewJobForm(prev => ({ ...prev, dormitory: 'O' }))}
                          className={cn(
                            "flex-1 text-sm rounded-xl transition-all flex items-center justify-center cursor-pointer",
                            newJobForm.dormitory === 'O'
                              ? "font-bold bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                              : "font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                          )}
                        >
                          O
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewJobForm(prev => ({ ...prev, dormitory: 'X' }))}
                          className={cn(
                            "flex-1 text-sm rounded-xl transition-all flex items-center justify-center cursor-pointer",
                            newJobForm.dormitory === 'X'
                              ? "font-bold bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                              : "font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                          )}
                        >
                          X
                        </button>
                      </div>

                      {/* X 선택 시 왼쪽으로 밀리며 나타나는 기타 입력란 (가로 스크롤바 및 화면 흔들림 완전 방지) */}
                      {newJobForm.dormitory === 'X' && (
                        <div className="flex-1 min-w-0 overflow-hidden animate-in fade-in duration-200">
                          <input
                            type="text"
                            ref={(el) => {
                              if (el && document.activeElement !== el) {
                                try {
                                  el.focus({ preventScroll: true });
                                } catch {
                                  // ignore
                                }
                              }
                            }}
                            value={newJobForm.dormitoryNote}
                            onChange={(e) => setNewJobForm({ ...newJobForm, dormitoryNote: e.target.value })}
                            placeholder="기타 사유 / 비고 입력 (예: 주거지원금 지원 등)"
                            className="w-full h-[42px] px-3.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 9. 채용링크 (그대로 유지) */}
                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    채용링크 (웹사이트 URL)
                  </label>
                  <input
                    type="url"
                    value={newJobForm.link}
                    onChange={(e) => setNewJobForm({ ...newJobForm, link: e.target.value })}
                    placeholder="예: https://example.com/jobs/123"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                  />
                </div>

                {/* 10. 상세내용 */}
                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    상세내용
                  </label>
                  <textarea
                    rows={3}
                    value={newJobForm.description}
                    onChange={(e) => setNewJobForm({ ...newJobForm, description: e.target.value })}
                    placeholder="담당업무, 우대사항, 비자발급 지원여부 등 상세 내용을 자유롭게 입력하세요"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none resize-none"
                  />
                </div>

                {/* 11. 회사 첨부파일 (서류 업로드 및 파일명 수정/저장) */}
                <div className="p-4 bg-neutral-50/80 dark:bg-neutral-800/50 rounded-2xl border border-neutral-200 dark:border-neutral-700/80 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-lg">
                        <Folder size={16} />
                      </div>
                      <div>
                        <h4 className="text-xs font-bold text-neutral-900 dark:text-white">
                          회사 첨부파일 (구인회사DB 드라이브 연동)
                        </h4>
                        <p className="text-[11px] text-neutral-400">
                          사업자등록증, 고용보험 가입자명부 등 서류를 첨부하고 저장 전 파일명을 지정할 수 있습니다.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload size={13} />
                      <span>파일 첨부</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      onChange={handleSelectCompanyFileToStage}
                    />
                  </div>

                  {/* Staging Area: 파일 선택 후 저장 전 파일명 수정 박스 */}
                  {stagingUploadFile && (
                    <div className="p-3 bg-blue-50/80 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-xl space-y-2 animate-in fade-in duration-150">
                      <div className="text-xs font-bold text-blue-700 dark:text-blue-300 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <Pencil size={12} />
                          <span>저장할 파일명 확인 및 수정</span>
                        </span>
                        <span className="text-[11px] text-neutral-500 dark:text-neutral-400 font-normal">
                          원문: {stagingUploadFile.file.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 flex items-center bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 rounded-lg px-2.5 py-1.5 shadow-2xs">
                          <input
                            type="text"
                            value={stagingUploadFile.fileNameWithoutExt}
                            onChange={(e) => setStagingUploadFile({ ...stagingUploadFile, fileNameWithoutExt: e.target.value })}
                            placeholder="파일명 입력"
                            className="flex-1 text-xs font-bold text-neutral-900 dark:text-white bg-transparent focus:outline-none"
                            autoFocus
                          />
                          <span className="text-xs font-mono font-bold text-neutral-400 select-none shrink-0 ml-1">
                            {stagingUploadFile.ext}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleConfirmUploadStagedFile()}
                          disabled={isUploadingCompanyFile || !stagingUploadFile.fileNameWithoutExt.trim()}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {isUploadingCompanyFile ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                          <span>{editingJobId ? '드라이브 저장' : '첨부 목록에 추가'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setStagingUploadFile(null)}
                          className="p-1.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 rounded-lg cursor-pointer"
                          title="취소"
                        >
                          <X size={15} />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 신규 등록 시 임시 첨부된 파일 목록 */}
                  {!editingJobId && stagedNewCompanyFiles.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-neutral-500">등록 대기 파일 ({stagedNewCompanyFiles.length}건 - 회사 등록 시 함께 업로드됩니다)</span>
                      <div className="space-y-1">
                        {stagedNewCompanyFiles.map(sf => (
                          <div key={sf.id} className="flex items-center justify-between p-2 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText size={15} className="text-blue-500 shrink-0" />
                              <span className="font-bold text-neutral-800 dark:text-neutral-200 truncate">{sf.fileName}</span>
                              <span className="text-[10px] text-neutral-400 font-mono">({(sf.size / 1024).toFixed(1)} KB)</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setStagedNewCompanyFiles(prev => prev.filter(f => f.id !== sf.id))}
                              className="p-1 text-neutral-400 hover:text-red-500 rounded cursor-pointer"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 기존 등록된 회사 파일 목록 (수정 모드일 때) */}
                  {editingJobId && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-neutral-500">저장된 첨부파일 ({companyFiles.length}건)</span>
                        {isLoadingCompanyFiles && <Loader2 size={12} className="animate-spin text-blue-500" />}
                      </div>

                      {companyFiles.length === 0 && !isLoadingCompanyFiles ? (
                        <div className="py-3 text-center text-xs text-neutral-400 border border-dashed border-neutral-200 dark:border-neutral-700 rounded-xl">
                          첨부된 서류가 없습니다. 위 [파일 첨부] 버튼을 눌러 서류를 등록하세요.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {companyFiles.map(file => (
                            <div key={file.id} className="flex items-center justify-between p-2.5 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs shadow-2xs">
                              <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
                                <FileText size={16} className="text-blue-500 shrink-0" />
                                <span
                                  onClick={() => setViewingDocFiles([file])}
                                  className="font-bold text-neutral-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 truncate cursor-pointer"
                                  title="미리보기"
                                >
                                  {file.fileName || file.originalName}
                                </span>
                                {file.size ? (
                                  <span className="text-[10px] text-neutral-400 font-mono shrink-0">
                                    ({(file.size / 1024).toFixed(1)} KB)
                                  </span>
                                ) : null}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleStartRenameCompanyFile(file)}
                                  className="p-1 text-neutral-400 hover:text-blue-600 rounded cursor-pointer"
                                  title="파일명 수정"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDownloadCompanyFile(file)}
                                  className="p-1 text-neutral-400 hover:text-green-600 rounded cursor-pointer"
                                  title="다운로드"
                                >
                                  <Download size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCompanyFile(file.id, file.driveFileId)}
                                  className="p-1 text-neutral-400 hover:text-red-500 rounded cursor-pointer"
                                  title="삭제"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer Buttons */}
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddModal(false);
                      setEditingJobId(null);
                      setNewJobForm(initialJobForm);
                    }}
                    className="px-4 py-2.5 text-sm font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingDirect}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center gap-1.5 shadow-sm shadow-blue-500/20 cursor-pointer"
                  >
                    {isSubmittingDirect && <Loader2 size={16} className="animate-spin" />}
                    {editingJobId ? '수정 완료' : '등록하기'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 직종 카테고리 관리 Modal (Admin 수정 기능) */}
      <AnimatePresence>
        {showCategoryManager && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col max-h-[85vh]"
            >
              <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg">
                    <Settings size={18} />
                  </div>
                  <h4 className="font-bold text-base text-neutral-900 dark:text-white">
                    직종 카테고리 관리
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCategoryManager(false)}
                  className="p-1 rounded-full text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-4 space-y-4 overflow-y-auto">
                {/* 새 카테고리 추가 */}
                <div>
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1">
                    새 직종 카테고리 추가
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newCategoryInput}
                      onChange={(e) => setNewCategoryInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCategory();
                        }
                      }}
                      placeholder="예: 조선·해양 플랜트"
                      className="flex-1 px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                    />
                    <button
                      type="button"
                      onClick={handleAddCategory}
                      className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      추가
                    </button>
                  </div>
                </div>

                {/* 카테고리 목록 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-neutral-600 dark:text-neutral-400">
                      등록된 직종 목록 ({jobCategoriesList.length}개)
                    </span>
                    <button
                      type="button"
                      onClick={handleResetCategories}
                      className="text-[11px] text-neutral-400 hover:text-red-500 underline cursor-pointer"
                    >
                      기본값 복원
                    </button>
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
                    {jobCategoriesList.map((cat, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2 bg-neutral-50 dark:bg-neutral-800/60 rounded-xl border border-neutral-100 dark:border-neutral-800"
                      >
                        {editingCategoryIdx === idx ? (
                          <div className="flex items-center gap-1.5 flex-1 mr-2">
                            <input
                              type="text"
                              value={editingCategoryValue}
                              onChange={(e) => setEditingCategoryValue(e.target.value)}
                              className="w-full px-2 py-1 bg-white dark:bg-neutral-900 border border-blue-400 rounded-lg text-xs dark:text-white focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleUpdateCategory(idx)}
                              className="p-1 text-emerald-600 hover:bg-emerald-50 rounded"
                            >
                              <Check size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCategoryIdx(null)}
                              className="p-1 text-neutral-400 hover:bg-neutral-200 rounded"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate">
                            {cat}
                          </span>
                        )}

                        {editingCategoryIdx !== idx && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCategoryIdx(idx);
                                setEditingCategoryValue(cat);
                              }}
                              className="px-2 py-0.5 text-neutral-500 hover:text-blue-600 rounded text-[11px] font-medium"
                              title="수정"
                            >
                              수정
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCategory(idx)}
                              className="p-1 text-neutral-400 hover:text-red-600 rounded"
                              title="삭제"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowCategoryManager(false)}
                  className="px-4 py-2 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Daum Postcode 주소 검색 Modal */}
      <AnimatePresence>
        {showAddressModal && (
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
                  onClick={() => setShowAddressModal(false)}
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
      </AnimatePresence>

      {/* Job Detail View Modal (구인회사 상세 정보) */}
      <AnimatePresence>
        {selectedJobDetail && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-hidden">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className={cn(
                "bg-white dark:bg-neutral-900 w-full rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col transition-all duration-200",
                isDetailMaximized 
                  ? "max-w-[96vw] h-[95vh]" 
                  : "max-w-xl max-h-[90vh]"
              )}
            >
              <div className="flex items-center justify-between p-5 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-xl shrink-0">
                    <Building2 size={20} />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold px-2 py-0.5 bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 rounded">
                        {selectedJobDetail.type === 'direct' ? '등록회사' : selectedJobDetail.type === 'sns' ? 'SNS 채용' : '고용24'}
                      </span>
                    </div>
                    <h3 className="font-bold text-lg text-neutral-900 dark:text-white mt-0.5">
                      {selectedJobDetail.company}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* 1. 상태변경일 */}
                  {(() => {
                    const dateStr = selectedJobDetail.statusUpdatedAt || selectedJobDetail.updatedAt || selectedJobDetail.regDate || selectedJobDetail.createdAt;
                    if (!dateStr) return null;
                    const clean = dateStr.substring(0, 10).replace(/-/g, '.');
                    const formatted = clean.startsWith('20') ? clean.substring(2) : clean;
                    return (
                      <span className="text-[11px] font-mono text-neutral-400 dark:text-neutral-500 font-medium pb-0.5 select-none mr-0.5">
                        {formatted}
                      </span>
                    );
                  })()}

                  {/* 2. 상태 드롭다운 */}
                  {selectedJobDetail.type === 'direct' && (
                    <select
                      value={selectedJobDetail.status || '등록'}
                      onChange={(e) => handleUpdateDirectJobStatus(selectedJobDetail.id, e.target.value as any, e)}
                      className={cn(
                        "text-xs font-bold px-3 py-1.5 rounded-lg border focus:outline-none cursor-pointer transition-all shadow-xs",
                        getDirectJobStatusBadgeStyle(selectedJobDetail.status || '등록')
                      )}
                      title="구인회사 상태 변경"
                    >
                      {(['등록', '진행', '보류', '마감'] as const).map((st) => (
                        <option key={st} value={st} className="bg-white dark:bg-neutral-900 text-neutral-800 dark:text-white">
                          {st}
                        </option>
                      ))}
                    </select>
                  )}

                  {/* 3. 수정 버튼 */}
                  {selectedJobDetail.type === 'direct' && (
                    <button
                      type="button"
                      onClick={() => handleStartEditDirectJob(selectedJobDetail)}
                      className="p-2 text-blue-600 bg-blue-50 dark:bg-blue-900/20 dark:text-blue-400 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors shadow-xs cursor-pointer"
                      title="구인회사 정보 수정"
                    >
                      <Edit2 size={18} />
                    </button>
                  )}

                  {/* 4. 해당 회사 자료 구글 드라이브 폴더 버튼 */}
                  <button
                    type="button"
                    onClick={() => handleOpenCompanyDriveFolder(selectedJobDetail)}
                    disabled={isOpeningDriveFolder}
                    className="p-2 text-amber-600 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-400 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800/60 rounded-lg transition-colors flex items-center justify-center cursor-pointer shadow-xs disabled:opacity-50"
                    title="해당 회사 Google Drive 전용 폴더 열기"
                  >
                    {isOpeningDriveFolder ? <Loader2 size={18} className="animate-spin text-amber-600" /> : <Folder size={18} />}
                  </button>

                  {/* 5. 확대/축소 버튼 */}
                  <button
                    type="button"
                    onClick={() => setIsDetailMaximized(!isDetailMaximized)}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500 cursor-pointer"
                    title={isDetailMaximized ? "창 크기 복원" : "전체화면 최대화"}
                  >
                    {isDetailMaximized ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
                  </button>

                  {/* 6. 닫기 버튼 */}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedJobDetail(null);
                      setIsDetailMaximized(false);
                    }}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500 cursor-pointer"
                    title="닫기"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="p-5 overflow-y-auto overflow-x-hidden space-y-4 text-sm">
                <div>
                  <h4 className="font-bold text-base text-neutral-900 dark:text-white mb-1">
                    {selectedJobDetail.title}
                  </h4>
                  {selectedJobDetail.regDate && (
                    <span className="text-xs text-neutral-400">등록일: {selectedJobDetail.regDate}</span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 p-3.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-xl border border-neutral-100 dark:border-neutral-800 text-xs">
                  {selectedJobDetail.visa && (
                    <div className="col-span-2 p-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg border border-blue-200/70 dark:border-blue-800/50">
                      <span className="text-blue-600 dark:text-blue-400 block mb-0.5 font-bold">비자 요건 / 해당 비자</span>
                      <span className="font-bold text-neutral-900 dark:text-white text-xs">{selectedJobDetail.visa}</span>
                    </div>
                  )}
                  {selectedJobDetail.businessNumber && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">사업자등록번호</span>
                      <span className="font-bold font-mono text-neutral-800 dark:text-neutral-200">{selectedJobDetail.businessNumber}</span>
                    </div>
                  )}
                  {selectedJobDetail.occupation && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">업종 (직종)</span>
                      <span className="font-bold text-neutral-800 dark:text-neutral-200">{selectedJobDetail.occupation}</span>
                    </div>
                  )}
                  {selectedJobDetail.jobDuty && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">직무</span>
                      <span className="font-bold text-neutral-800 dark:text-neutral-200">{selectedJobDetail.jobDuty}</span>
                    </div>
                  )}
                  {selectedJobDetail.salary && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">급여</span>
                      <span className="font-bold text-blue-600 dark:text-blue-400">{selectedJobDetail.salary}</span>
                    </div>
                  )}
                  {selectedJobDetail.bonus && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">상여금</span>
                      <span className="font-bold text-neutral-800 dark:text-neutral-200">{selectedJobDetail.bonus}</span>
                    </div>
                  )}
                  {(selectedJobDetail.workStartTime || selectedJobDetail.workEndTime) && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">근무시간</span>
                      <span className="font-bold text-neutral-800 dark:text-neutral-200">
                        {selectedJobDetail.workStartTime} ~ {selectedJobDetail.workEndTime}
                      </span>
                    </div>
                  )}
                  {(selectedJobDetail.breakStartTime || selectedJobDetail.breakEndTime) && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">휴게시간</span>
                      <span className="font-bold text-neutral-800 dark:text-neutral-200">
                        {selectedJobDetail.breakStartTime} ~ {selectedJobDetail.breakEndTime}
                      </span>
                    </div>
                  )}
                  {selectedJobDetail.meals && selectedJobDetail.meals.length > 0 && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">식사 제공</span>
                      <span className="font-bold text-neutral-800 dark:text-neutral-200">{selectedJobDetail.meals.join(', ')}</span>
                    </div>
                  )}
                  {selectedJobDetail.dormitory && (
                    <div>
                      <span className="text-neutral-400 block mb-0.5">기숙사</span>
                      <span className="font-bold text-neutral-800 dark:text-neutral-200">
                        {selectedJobDetail.dormitory === 'O' ? 'O (제공)' : `X (${selectedJobDetail.dormitoryNote || '미제공'})`}
                      </span>
                    </div>
                  )}
                </div>

                {(selectedJobDetail.address || selectedJobDetail.location) && (
                  <div>
                    <span className="text-xs font-bold text-neutral-400 block mb-1">회사 주소 / 근무지역</span>
                    <div className="p-3 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl text-xs font-medium text-neutral-800 dark:text-neutral-200 flex items-start gap-2">
                      <MapPin size={15} className="text-blue-500 shrink-0 mt-0.5" />
                      <span>{selectedJobDetail.address} {selectedJobDetail.detailAddress || ''}</span>
                    </div>
                  </div>
                )}

                {/* Contacts list */}
                {((selectedJobDetail.contacts && selectedJobDetail.contacts.length > 0) || selectedJobDetail.contact) && (
                  <div>
                    <span className="text-xs font-bold text-neutral-400 block mb-1">연락처</span>
                    <div className="space-y-1.5">
                      {selectedJobDetail.contacts && selectedJobDetail.contacts.length > 0 ? (
                        selectedJobDetail.contacts.map((c) => (
                          <div key={c.id} className="flex items-center justify-between p-2.5 bg-neutral-50 dark:bg-neutral-800/50 rounded-xl text-xs">
                            <span className="font-bold text-blue-600 dark:text-blue-400">{c.label}</span>
                            <a href={/@/.test(c.phone || '') ? `mailto:${c.phone}` : `tel:${c.phone}`} className="font-mono font-bold text-neutral-900 dark:text-white hover:underline">{c.phone}</a>
                          </div>
                        ))
                      ) : (
                        <div className="p-2.5 bg-neutral-50 dark:bg-neutral-800/50 rounded-xl text-xs">
                          <span className="font-mono text-neutral-800 dark:text-neutral-200">{selectedJobDetail.contact}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {selectedJobDetail.content && (
                  <div>
                    <span className="text-xs font-bold text-neutral-400 block mb-1">상세내용</span>
                    <div className="p-3 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl text-xs leading-relaxed text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap">
                      {selectedJobDetail.content}
                    </div>
                  </div>
                )}

                {(selectedJobDetail.url || selectedJobDetail.link) && (
                  <div>
                    <a
                      href={selectedJobDetail.url || selectedJobDetail.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-xl text-xs font-bold hover:bg-blue-100 transition-colors"
                    >
                      <ExternalLink size={13} />
                      채용 링크 바로가기
                    </a>
                  </div>
                )}

                {/* Direct Job: Worker Status Box (근로자 현황) */}
                {selectedJobDetail.type === 'direct' && (selectedJobDetail.domesticWorkerCount !== undefined || (selectedJobDetail.foreignWorkers && selectedJobDetail.foreignWorkers.length > 0)) && (() => {
                  const domestic = Number(String(selectedJobDetail.domesticWorkerCount || 0).replace(/[^0-9]/g, '')) || 0;
                  const foreignList = selectedJobDetail.foreignWorkers || [];
                  const foreignTotal = foreignList.reduce((acc, fw) => acc + (Number(String(fw.count || 0).replace(/[^0-9]/g, '')) || 0), 0);
                  const total = domestic + foreignTotal;

                  return (
                    <div className="p-4 bg-gradient-to-br from-neutral-50/90 to-blue-50/40 dark:from-neutral-800/60 dark:to-blue-950/20 rounded-2xl border border-neutral-200 dark:border-neutral-700/80 space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 rounded-lg">
                            <Users size={16} />
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-neutral-900 dark:text-white">근로자 현황</h4>
                            <p className="text-[11px] text-neutral-400">내국인 및 비자별 외국인 근로자 현황입니다.</p>
                          </div>
                        </div>

                        <div className="px-3 py-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-bold text-neutral-700 dark:text-neutral-300 shadow-2xs flex items-center gap-1.5">
                          <span className="text-neutral-400 font-normal">총 인원:</span>
                          <span className="text-blue-600 dark:text-blue-400 font-black">{total}명</span>
                          <span className="text-[10px] text-neutral-400 font-normal">
                            (내국인 {domestic} / 외국인 {foreignTotal})
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-700 flex items-center justify-between">
                          <span className="text-neutral-500 font-medium">내국인 근로자</span>
                          <span className="font-bold text-neutral-900 dark:text-white">{domestic}명</span>
                        </div>
                        <div className="p-2.5 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-700 flex items-center justify-between">
                          <span className="text-neutral-500 font-medium">외국인 근로자 합계</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">{foreignTotal}명</span>
                        </div>
                      </div>

                      {foreignList.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <span className="text-[11px] font-bold text-neutral-500 block">비자별 외국인 인원</span>
                          <div className="flex flex-wrap gap-2">
                            {foreignList.map((fw, idx) => (
                              <div key={fw.id || idx} className="px-2.5 py-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs flex items-center gap-1.5 shadow-2xs">
                                <span className="font-bold text-blue-600 dark:text-blue-400">{fw.visa || '기타'}</span>
                                <span className="text-neutral-300 dark:text-neutral-700">|</span>
                                <span className="font-semibold text-neutral-800 dark:text-neutral-200">{fw.count}명</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Direct Job: Company Files (회사 첨부파일) */}
                {selectedJobDetail.type === 'direct' && (
                  <div className="p-4 bg-neutral-50/80 dark:bg-neutral-800/50 rounded-2xl border border-neutral-200 dark:border-neutral-700/80 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-lg">
                          <Folder size={16} />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-neutral-900 dark:text-white">
                            회사 첨부파일 ({companyFiles.length}건)
                          </h4>
                          <p className="text-[11px] text-neutral-400">
                            구인회사DB 폴더에 저장된 서류 목록입니다.
                          </p>
                        </div>
                      </div>

                      {selectedJobDetail.driveFolderWebViewLink && (
                        <a
                          href={selectedJobDetail.driveFolderWebViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                        >
                          <Folder size={12} className="text-amber-500" />
                          <span>드라이브 열기</span>
                          <ExternalLink size={10} />
                        </a>
                      )}
                    </div>

                    {isLoadingCompanyFiles ? (
                      <div className="py-4 flex items-center justify-center gap-2 text-xs text-neutral-400">
                        <Loader2 size={14} className="animate-spin text-blue-500" />
                        <span>파일 목록 불러오는 중...</span>
                      </div>
                    ) : companyFiles.length === 0 ? (
                      <div className="py-3 px-4 bg-white/70 dark:bg-neutral-900/70 border border-dashed border-neutral-200 dark:border-neutral-700 rounded-xl text-center text-xs text-neutral-400">
                        첨부된 회사 파일이 없습니다. [수정] 모달에서 파일을 첨부할 수 있습니다.
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {companyFiles.map(file => (
                          <div key={file.id} className="flex items-center justify-between p-2.5 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs shadow-2xs">
                            <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
                              <FileText size={16} className="text-blue-500 shrink-0" />
                              <span
                                onClick={() => setViewingDocFiles([file])}
                                className="font-semibold text-neutral-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 truncate cursor-pointer"
                                title="미리보기"
                              >
                                {file.fileName || file.originalName}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleDownloadCompanyFile(file)}
                                className="p-1.5 text-neutral-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors cursor-pointer"
                                title="다운로드"
                              >
                                <Download size={13} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Linked Foreign Job Seekers Section */}
                {selectedJobDetail.type === 'direct' && (() => {
                  const linked = getLinkedSeekersForJob(selectedJobDetail);
                  return (
                    <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                          <Users size={15} className="text-emerald-500" />
                          연동된 구직 외국인 ({linked.length}명)
                        </span>
                      </div>

                      {linked.length === 0 ? (
                        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-700 text-center text-xs text-neutral-400">
                          연동된 구직 외국인이 없습니다. [구직자 관리]의 [구직회사] 메뉴에서 이 회사를 연동할 수 있습니다.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {linked.map((seeker: any) => {
                            const nameDisp = seeker.nameKor ? `${seeker.name} (${seeker.nameKor})` : (seeker.name || seeker.customerName || '이름 없음');
                            return (
                              <div
                                key={seeker.id}
                                onClick={() => setViewingForeignerSeeker(seeker)}
                                className="p-3 bg-white dark:bg-neutral-800/80 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 border border-neutral-200 dark:border-neutral-700 hover:border-blue-300 dark:hover:border-blue-700 rounded-xl transition-all flex items-center justify-between gap-3 cursor-pointer group shadow-2xs"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 flex items-center justify-center font-bold text-xs shrink-0">
                                    {seeker.name?.charAt(0) || '외'}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-xs text-neutral-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                                        {nameDisp}
                                      </span>
                                      {seeker.status && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                          {seeker.status}
                                        </span>
                                      )}
                                      {seeker.visaType && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                          {seeker.visaType}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-2 truncate pt-0.5">
                                      {seeker.nationality && <span>국적: {seeker.nationality}</span>}
                                      {seeker.gender && <span>{seeker.gender === 'male' ? '남성' : seeker.gender === 'female' ? '여성' : seeker.gender}</span>}
                                      {seeker.contact && <span className="font-mono">{seeker.contact}</span>}
                                    </div>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setViewingForeignerSeeker(seeker);
                                  }}
                                  className="px-2.5 py-1 text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 rounded-lg transition-colors shrink-0 flex items-center gap-1 cursor-pointer"
                                >
                                  상세보기
                                  <ExternalLink size={12} />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                {selectedJobDetail.type === 'direct' ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteDirectJob(selectedJobDetail.id)}
                    className="flex items-center gap-1 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors cursor-pointer"
                  >
                    <Trash2 size={14} />
                    삭제하기
                  </button>
                ) : <div />}
                <button
                  type="button"
                  onClick={() => setSelectedJobDetail(null)}
                  className="px-4 py-2 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Foreign Job Seeker Detail Modal (구직 외국인 상세정보 모달 - 2번째 사진과 100% 동일한 통합 서식 & 단일 소스 동기화) */}
      <ForeignJobSeekerDetailModal
        isOpen={Boolean(viewingForeignerSeeker)}
        onClose={() => setViewingForeignerSeeker(null)}
        seekerId={viewingForeignerSeeker?.id}
        initialSeeker={viewingForeignerSeeker}
        initialViewMode={true}
      />
    </>
  );
}
