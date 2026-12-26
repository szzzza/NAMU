import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  collection, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  doc, 
  deleteDoc, 
  query, 
  orderBy, 
  where,
  getDocs,
  writeBatch
} from 'firebase/firestore';
import { 
  Plus, 
  Search, 
  MoreVertical, 
  Edit2, 
  Trash2, 
  UserPlus, 
  Globe, 
  User,
  ChevronRight,
  History,
  X,
  Save,
  Phone,
  Calendar,
  CreditCard,
  MapPin,
  Download,
  Mail,
  Baby,
  CheckCircle,
  AlertCircle,
  Camera,
  Info,
  Folder,
  FileText,
  Upload,
  Eye,
  RefreshCw,
  Paperclip,
  ArrowUpDown,
  ChevronDown,
  Check
} from 'lucide-react';
import DaumPostcodeEmbed from 'react-daum-postcode';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { PhotoPreviewModal } from './PhotoPreviewModal';
import * as XLSX from 'xlsx';
import DatePicker, { registerLocale } from 'react-datepicker';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { uploadFileToDrive, ensureCustomerFolder, getDriveFileStreamUrl } from '../services/googleApiService';
import { openAuthenticatedDriveFile, downloadAuthenticatedDriveFile } from '../utils/apiAuthClient';
import { AuthDriveImage } from './common/AuthDriveImage';
import UploadLockOverlay from './common/UploadLockOverlay';
import {
  openCustomerDocumentPreview,
  toPreviewItemFromFile,
  type SortablePreviewItem,
} from '../utils/documentPreviewSort';
import { getCommonDocDateLabel } from '../utils/commonDocLabel';
import { 
  subscribeUnifiedFiles, 
  getUnifiedFiles,
  addUnifiedFile, 
  removeUnifiedFile, 
  replaceUnifiedFile, 
  countOtherTasksUsingDocument,
  resolveCommonDocumentType,
  UnifiedFileRecord 
} from '../services/unifiedFileService';
import { useData } from '../contexts/DataContext';
import { firestoreReadManager } from '../services/firestoreReadManager';
import { Customer, UserProfile, Task, CustomerActiveSignature } from '../types';
import { STATUS_LABELS } from '../constants';
import { normalizeTaskStatus } from '../services/jobSeekerStatusMappingService';
import { mergeCustomerPayload } from '../utils/customerMatcher';
import { lookupExistingCustomerInFirestore, isMergedCustomer } from '../services/customerLookupService';
import { syncFromCustomer } from '../utils/entitySync';
import { formatDate, parseDate, formatCurrency, cn, formatPhoneNumber, formatRegistrationNumber, getSafeImageUrl, escapeMarkdownLists, formatVisaInfoModal, formatVisaCardContent, normalizeName, normalizeBirthDate, getCustomerDisplayName } from '../lib/utils';
import ResidenceProviderModal from './ResidenceProviderModal';
import IdentityGuarantorModal from './IdentityGuarantorModal';
import { JobSearchInfoSection } from './JobSearchInfoSection';
import { CustomerSignatureSection } from './CustomerSignatureSection';
import { prepareImageForOcr } from '../utils/ocrImageResizer';
import ConfirmModal from './ConfirmModal';
import Toast from './Toast';
import SearchableSelect from './SearchableSelect';
import { can, getMenuScope, isActionExplicitlyConfigured } from '../utils/menuPermissionUtils';

registerLocale('ko', ko);

interface CustomerCardAvatarProps {
  src?: string;
  alt: string;
  customerType?: string;
  isErrored: boolean;
  onImageError: () => void;
}

const CustomerCardAvatar: React.FC<CustomerCardAvatarProps> = ({
  src,
  alt,
  customerType,
  isErrored,
  onImageError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    setImgLoaded(false);
  }, [src]);

  useEffect(() => {
    if (!src || isErrored || isVisible) return;
    const node = containerRef.current;
    if (!node) return;

    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '0px', threshold: 0.01 }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [src, isErrored, isVisible]);

  const showPlaceholder = !src || isErrored || !imgLoaded;
  const shouldFetch = Boolean(src && !isErrored && isVisible);

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative w-16 h-16 rounded-xl flex items-center justify-center overflow-hidden shrink-0 shadow-sm",
        showPlaceholder
          ? customerType === "domestic"
            ? "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400"
            : "bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400"
          : ""
      )}
    >
      {showPlaceholder && <User size={24} />}
      {shouldFetch && (
        <AuthDriveImage
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          className={cn(
            "w-full h-full object-cover",
            !imgLoaded && "absolute inset-0 opacity-0"
          )}
          onLoad={() => setImgLoaded(true)}
          onError={(e) => {
            const target = e?.currentTarget as HTMLImageElement | undefined;
            if (target?.src && !target.src.startsWith("blob:")) {
              const fileIdMatch = target.src.match(/fileId=([^&]+)/) || target.src.match(/\/api\/drive-image\/([^?]+)/);
              if (fileIdMatch && fileIdMatch[1] && !target.dataset.triedFallback) {
                target.dataset.triedFallback = "true";
                target.src = `https://lh3.googleusercontent.com/d/${fileIdMatch[1]}`;
                return;
              }
            }
            onImageError();
          }}
        />
      )}
    </div>
  );
};

interface CustomerListProps {
  profile: UserProfile;
  onNavigateToTask?: (taskId: string) => void;
  initialSelectedCustomerId?: string;
  onCustomerOpened?: () => void;
}

type CustomerSortOption = 'newest' | 'oldest' | 'name' | 'visaExpiry';

const CUSTOMER_SORT_STORAGE_KEY = 'customer_list_sort_option';

const CUSTOMER_SORT_OPTIONS: { value: CustomerSortOption; label: string }[] = [
  { value: 'newest', label: '최신 등록순' },
  { value: 'oldest', label: '오래된 등록순' },
  { value: 'name', label: '가나다순' },
  { value: 'visaExpiry', label: '체류만료 임박순' },
];

const isValidCustomerSortOption = (val: unknown): val is CustomerSortOption =>
  val === 'newest' || val === 'oldest' || val === 'name' || val === 'visaExpiry';

const loadSavedCustomerSortOption = (): CustomerSortOption => {
  try {
    const saved = localStorage.getItem(CUSTOMER_SORT_STORAGE_KEY);
    if (isValidCustomerSortOption(saved)) return saved;
  } catch {
    // Ignore storage read errors
  }
  return 'newest';
};

const parseCustomerDateTimestamp = (val: unknown): number | null => {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'object') {
    const obj = val as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const t = obj.toDate().getTime();
      return Number.isFinite(t) ? t : null;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : typeof obj._seconds === 'number' ? obj._seconds : null;
    if (secs !== null && Number.isFinite(secs)) return secs * 1000;
  }
  const str = String(val).trim();
  if (!str) return null;
  const dateOnlyMatch = str.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (dateOnlyMatch) {
    const y = Number(dateOnlyMatch[1]);
    const m = Number(dateOnlyMatch[2]);
    const d = Number(dateOnlyMatch[3]);
    const t = Date.UTC(y, m - 1, d);
    return Number.isFinite(t) ? t : null;
  }
  const parsed = Date.parse(str);
  if (Number.isFinite(parsed)) return parsed;
  const fallback = parseDate(str);
  return fallback && Number.isFinite(fallback.getTime()) ? fallback.getTime() : null;
};

const getCardDisplayName = (c: Customer): string =>
  (getCustomerDisplayName(c) || c.name || '').trim();

const getNameSortBucket = (name: string): number => {
  if (!name) return 3;
  const firstChar = name[0];
  if (/[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/.test(firstChar)) return 0; // 한글 먼저
  const normalizedBase = firstChar.normalize('NFD');
  if (/^[A-Za-z\u0110\u0111]/.test(normalizedBase)) return 1; // 그다음 영문/라틴
  return 2; // 숫자·기호·기타
};

const compareCustomersByCardName = (a: Customer, b: Customer): number => {
  const nameA = getCardDisplayName(a);
  const nameB = getCardDisplayName(b);
  const bucketA = getNameSortBucket(nameA);
  const bucketB = getNameSortBucket(nameB);
  if (bucketA !== bucketB) return bucketA - bucketB;
  if (bucketA === 1) {
    const cmp = nameA.localeCompare(nameB, 'en', { sensitivity: 'base', numeric: true });
    if (cmp !== 0) return cmp;
  } else {
    const cmp = nameA.localeCompare(nameB, 'ko', { sensitivity: 'base', numeric: true });
    if (cmp !== 0) return cmp;
  }
  return (a.id || '').localeCompare(b.id || '');
};

const compareCustomersByCreatedAt = (a: Customer, b: Customer, order: 'desc' | 'asc'): number => {
  const timeA = parseCustomerDateTimestamp(a.createdAt);
  const timeB = parseCustomerDateTimestamp(b.createdAt);
  if (timeA === null && timeB === null) return compareCustomersByCardName(a, b);
  if (timeA === null) return 1;
  if (timeB === null) return -1;
  if (timeA !== timeB) return order === 'desc' ? timeB - timeA : timeA - timeB;
  return compareCustomersByCardName(a, b);
};

const compareCustomers = (a: Customer, b: Customer, sortOption: CustomerSortOption): number => {
  if (sortOption === 'newest') {
    return compareCustomersByCreatedAt(a, b, 'desc');
  }
  if (sortOption === 'oldest') {
    return compareCustomersByCreatedAt(a, b, 'asc');
  }
  if (sortOption === 'name') {
    const nameCmp = compareCustomersByCardName(a, b);
    if (nameCmp !== 0) return nameCmp;
    return compareCustomersByCreatedAt(a, b, 'desc');
  }
  // visaExpiry: 만료일이 빠른 순서(이미 지난 것 먼저), 만료일 없는 고객은 맨 뒤
  const expiryA = parseCustomerDateTimestamp(a.visaExpiryDate);
  const expiryB = parseCustomerDateTimestamp(b.visaExpiryDate);
  if (expiryA === null && expiryB === null) return compareCustomersByCreatedAt(a, b, 'desc');
  if (expiryA === null) return 1;
  if (expiryB === null) return -1;
  if (expiryA !== expiryB) return expiryA - expiryB;
  return compareCustomersByCardName(a, b);
};

export default function CustomerList({ profile, onNavigateToTask, initialSelectedCustomerId, onCustomerOpened }: CustomerListProps) {
  const { customers, visaTypes, tasks, loading, customersIsFull, jobSeekers, subscribeCustomers } = useData();
  const canCreateCustomer = can(profile, 'customer-list', 'create');
  const canEditCustomer = can(profile, 'customer-list', 'edit');
  const canDeleteCustomer = can(profile, 'customer-list', 'delete');
  const canExportCustomer = can(profile, 'customer-list', 'export');
  const customerScope = getMenuScope(profile, 'customer-list');
  const showCardEditButton = canEditCustomer && (['admin', 'manager'].includes(profile.role) || isActionExplicitlyConfigured(profile, 'customer-list', 'edit'));

  // 고객관리 진입 -> customers 구독 시작 및 화면 설정
  useEffect(() => {
    firestoreReadManager.setScreen('CustomerList');
    const unsub = subscribeCustomers();
    return () => {
      unsub();
    };
  }, [subscribeCustomers]);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState<CustomerSortOption>(() => loadSavedCustomerSortOption());
  const [isSortOpen, setIsSortOpen] = useState(false);
  const sortDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOMER_SORT_STORAGE_KEY, sortOption);
    } catch {
      // Ignore storage write errors
    }
  }, [sortOption]);

  useEffect(() => {
    if (!isSortOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(event.target as Node)) {
        setIsSortOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSortOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSortOpen]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isViewMode, setIsViewMode] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deletePreview, setDeletePreview] = useState<{
    activeTasks: number;
    completedTasks: number;
    archivedTasks: number;
    softDeletedTasks: number;
    documentsCount: number;
    taskFilesCount: number;
    customerName: string;
    driveFolderName: string | null;
  } | null>(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [typedConfirm, setTypedConfirm] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerHistory, setCustomerHistory] = useState<Task[]>([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historySortOrder, setHistorySortOrder] = useState<'desc' | 'asc'>('desc');
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const [isResidenceProviderOpen, setIsResidenceProviderOpen] = useState(false);
  const [isIdentityGuarantorOpen, setIsIdentityGuarantorOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [saveConfirm, setSaveConfirm] = useState(false);
  const [zoomedPhotoUrl, setZoomedPhotoUrl] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);
  const [customerUploadProgress, setCustomerUploadProgress] = useState(0);
  const [customerUploadHasFiles, setCustomerUploadHasFiles] = useState(false);
  const [isUnsavedPhotoCloseOpen, setIsUnsavedPhotoCloseOpen] = useState(false);
  const [imageErrorIds, setImageErrorIds] = useState<Set<string>>(new Set());
  const [selectedDescriptionModal, setSelectedDescriptionModal] = useState<{ title: string, content: string } | null>(null);

  const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' | 'info' } | null>(null);

  useEffect(() => {
    if (initialSelectedCustomerId && customers.length > 0) {
      const customer = customers.find(c => c.id === initialSelectedCustomerId);
      if (customer) {
        handleOpenModal(customer, true);
        if (onCustomerOpened) onCustomerOpened();
      }
    }
  }, [initialSelectedCustomerId, customers]);

  useEffect(() => {
    if (!deleteConfirmId) {
      setDeletePreview(null);
      setTypedConfirm("");
      return;
    }

    const loadDeletePreview = async () => {
      setDeletePreviewLoading(true);
      try {
        const customer = customers.find(c => c.id === deleteConfirmId);
        if (!customer) return;

        let active = 0;
        let completed = 0;
        let archived = 0;
        let softDeleted = 0;

        const isOwnTasks = getMenuScope(profile, "task-list") === "own";
        const tasksQuery = isOwnTasks
          ? query(collection(db, "tasks"), where("assignedStaffId", "==", profile.uid))
          : query(collection(db, "tasks"), where("customerId", "==", deleteConfirmId));
        const tasksSnap = await getDocs(tasksQuery);
        tasksSnap.docs.forEach(docSnap => {
          const t = docSnap.data();
          if (isOwnTasks && t.customerId !== deleteConfirmId) return;
          if (t.isDeleted) {
            softDeleted++;
          } else if (t.status === "completed") {
            completed++;
          } else if (t.status === "archived") {
            archived++;
          } else {
            active++;
          }
        });

        const docsQuery = query(
          collection(db, "customer_documents"),
          where("customerId", "==", deleteConfirmId)
        );
        const docsSnap = await getDocs(docsQuery);
        const documentsCount = docsSnap.docs.length;

        const filesQuery = query(
          collection(db, "task_files"),
          where("customerId", "==", deleteConfirmId)
        );
        const filesSnap = await getDocs(filesQuery);
        const taskFilesCount = filesSnap.docs.length;

        setDeletePreview({
          activeTasks: active,
          completedTasks: completed,
          archivedTasks: archived,
          softDeletedTasks: softDeleted,
          documentsCount,
          taskFilesCount,
          customerName: customer.name,
          driveFolderName: customer.name || null
        });
      } catch (err) {
        console.error("Error loading delete preview:", err);
        setToast({ message: "삭제 미리보기 정보를 불러오지 못했습니다.", type: "error" });
      } finally {
        setDeletePreviewLoading(false);
      }
    };

    loadDeletePreview();
  }, [deleteConfirmId, customers]);

  const seekerPhotos = useMemo(() => {
    const map: Record<string, string> = {};
    jobSeekers.forEach((d: any) => {
      if (d.photoUrl) {
        if (d.customerId) map[d.customerId] = d.photoUrl;
        if (d.name) map[d.name.trim()] = d.photoUrl;
        if (d.nameKor) map[d.nameKor.trim()] = d.photoUrl;
      }
    });
    return map;
  }, [jobSeekers]);

  // Unified CUSTOMER Files State & Subscription
  const [customerFiles, setCustomerFiles] = useState<UnifiedFileRecord[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [uploadingCategory, setUploadingCategory] = useState<string | null>(null);
  const [uploadDocModal, setUploadDocModal] = useState<{
    file: File;
    category: string;
    customName: string;
  } | null>(null);
  const [replacingFileId, setReplacingFileId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [docDeleteConfirm, setDocDeleteConfirm] = useState<{
    file: UnifiedFileRecord;
    message: string;
  } | null>(null);
  const [docHistoryModal, setDocHistoryModal] = useState<{
    isOpen: boolean;
    loading: boolean;
    docs: any[];
  } | null>(null);

  const openCustomerDocHistory = async () => {
    if (!selectedCustomer?.id) return;
    setDocHistoryModal({ isOpen: true, loading: true, docs: [] });
    try {
      const qDocs = query(
        collection(db, 'customer_documents'),
        where('customerId', '==', selectedCustomer.id)
      );
      const snap = await getDocs(qDocs);
      const docs = snap.docs
        .map((d) => ({ ...d.data(), id: d.id }))
        .filter((d: any) => d.status !== 'deleted')
        .sort((a: any, b: any) => {
          const tA = a.uploadedAt || '';
          const tB = b.uploadedAt || '';
          if (tB !== tA) return tB.localeCompare(tA);
          return (b.version || 0) - (a.version || 0);
        });
      setDocHistoryModal({ isOpen: true, loading: false, docs });
    } catch (err) {
      console.error('Failed to load customer doc history:', err);
      setToast({ message: '문서 이력을 불러오지 못했습니다.', type: 'error' });
      setDocHistoryModal(null);
    }
  };

  useEffect(() => {
    if (!isModalOpen || !selectedCustomer?.id) {
      setCustomerFiles([]);
      return;
    }
    setLoadingFiles(true);
    const unsub = subscribeUnifiedFiles(
      { customerId: selectedCustomer.id },
      (files) => {
        const activeFiles = files.filter((f) => f.status !== 'archived' && f.isArchived !== true);
        setCustomerFiles(activeFiles);
        setLoadingFiles(false);
      },
      (err) => {
        console.error('Customer files subscription error:', err);
        setLoadingFiles(false);
      }
    );
    return () => unsub();
  }, [isModalOpen, selectedCustomer?.id]);

  const buildCustomerModalPreviewItems = (): SortablePreviewItem[] => {
    const items: SortablePreviewItem[] = customerFiles
      .filter((f) => f && (f.driveFileId || f.webViewLink))
      .map((f) => toPreviewItemFromFile(f));

    if (formData.photoUrl) {
      const safePhoto = getSafeImageUrl(formData.photoUrl);
      const hasPhotoItem = items.some((it) => {
        const label = `${it.category || ''} ${it.name || ''}`.toLowerCase();
        return (
          label.includes('프로필') ||
          label.includes('증명사진') ||
          (it.url && it.url === safePhoto) ||
          (it.driveFileId && safePhoto.includes(it.driveFileId))
        );
      });
      if (!hasPhotoItem) {
        items.unshift(
          toPreviewItemFromFile({
            key: `profile-photo:${selectedCustomer?.id || 'modal'}`,
            name: `${formData.nameKor || formData.name || '고객'} 프로필 사진`,
            url: safePhoto,
            category: '프로필사진',
            mimeType: 'image/jpeg',
          })
        );
      }
    }
    return items;
  };

  const handleOpenCustomerCardDocumentsPreview = async (
    customer: Customer,
    displayPhoto?: string
  ) => {
    let linkedFiles: any[] = [];
    try {
      linkedFiles = await getUnifiedFiles({ customerId: customer.id });
    } catch (err) {
      console.warn('Failed to load customer files for preview:', err);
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

    if (displayPhoto) {
      const safePhoto = getSafeImageUrl(displayPhoto);
      const hasPhotoItem = items.some((it) => {
        const label = `${it.category || ''} ${it.name || ''}`.toLowerCase();
        return (
          label.includes('프로필') ||
          label.includes('증명사진') ||
          (it.url && it.url === safePhoto) ||
          (it.driveFileId && safePhoto.includes(it.driveFileId))
        );
      });
      if (!hasPhotoItem) {
        items.unshift(
          toPreviewItemFromFile({
            key: `profile-photo:${customer.id}`,
            name: `${customer.nameKor || customer.name || '고객'} 프로필 사진`,
            url: safePhoto,
            category: '프로필사진',
            mimeType: 'image/jpeg',
          })
        );
      }
    }

    if (items.length > 0) {
      openCustomerDocumentPreview(items, 0);
    } else if (displayPhoto) {
      setZoomedPhotoUrl(getSafeImageUrl(displayPhoto));
    }
  };

  const handleConfirmUploadDoc = async () => {
    if (!uploadDocModal) return;
    const { file, category, customName } = uploadDocModal;
    const finalName = customName.trim() || file.name;
    const renamedFile = new File([file], finalName, { type: file.type });
    setUploadDocModal(null);
    await handleUploadCustomerDoc(renamedFile, category);
  };

  const handleUploadCustomerDoc = async (file: File, category: string) => {
    if (!selectedCustomer?.id) return;
    setCustomerUploadHasFiles(true);
    setCustomerUploadProgress(0);
    setUploadingCategory(category);
    try {
      const customerId = selectedCustomer.id;
      const customerName = selectedCustomer.name || '고객';
      
      const folderResult = await ensureCustomerFolder(customerId, customerName);
      const targetFolderId = folderResult?.subfolders?.common || folderResult?.folderId;

      const driveFile = await uploadFileToDrive(
        file,
        '고객 공통서류',
        customerName,
        (pct) => setCustomerUploadProgress((prev) => Math.max(prev, Math.min(99, Math.round(pct * 0.99)))),
        undefined,
        undefined,
        targetFolderId
      );

      await addUnifiedFile({
        customerId,
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        data: driveFile.webViewLink || '',
        driveFileId: driveFile.id,
        driveFolderId: targetFolderId || driveFile.folderId || '',
        webViewLink: driveFile.webViewLink || '',
        category,
        fileScope: 'CUSTOMER',
        scopeKey: `CUSTOMER:${customerId}`,
      }, {
        uid: profile.uid,
        displayName: profile.displayName || '담당자'
      });

      if (driveFile?.id && resolveCommonDocumentType(category, file.name)?.documentType === 'profile_image') {
        const updatedPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${driveFile.id}`;
        setFormData((prev) => ({ ...prev, photoUrl: updatedPhotoUrl }));
      }

      setCustomerUploadProgress(100);
      setToast({ message: `${category} 파일이 등록되었습니다.`, type: 'success' });
    } catch (err: any) {
      console.error('Failed to upload customer document:', err);
      setToast({ message: err.message || '파일 업로드 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setUploadingCategory(null);
      setCustomerUploadHasFiles(false);
      setCustomerUploadProgress(0);
    }
  };

  const handleReplaceCustomerDoc = async (oldFile: UnifiedFileRecord, newFile: File) => {
    if (!selectedCustomer?.id) return;
    setCustomerUploadHasFiles(true);
    setCustomerUploadProgress(0);
    setReplacingFileId(oldFile.id);
    try {
      const customerId = selectedCustomer.id;
      const customerName = selectedCustomer.name || '고객';
      const category = oldFile.category || '공통서류';

      const folderResult = await ensureCustomerFolder(customerId, customerName);
      const targetFolderId = folderResult?.subfolders?.common || folderResult?.folderId;

      const driveFile = await uploadFileToDrive(
        newFile,
        '고객 공통서류',
        customerName,
        (pct) => setCustomerUploadProgress((prev) => Math.max(prev, Math.min(99, Math.round(pct * 0.99)))),
        undefined,
        undefined,
        targetFolderId
      );

      await replaceUnifiedFile(
        oldFile.id,
        {
          customerId,
          name: newFile.name,
          size: newFile.size,
          type: newFile.type || 'application/octet-stream',
          data: driveFile.webViewLink || '',
          driveFileId: driveFile.id,
          driveFolderId: targetFolderId || driveFile.folderId || '',
          webViewLink: driveFile.webViewLink || '',
          category,
          fileScope: 'CUSTOMER',
          scopeKey: `CUSTOMER:${customerId}`,
        },
        {
          uid: profile.uid,
          displayName: profile.displayName || '담당자'
        }
      );

      if (driveFile?.id && resolveCommonDocumentType(category, newFile.name)?.documentType === 'profile_image') {
        const updatedPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${driveFile.id}`;
        setFormData((prev) => ({ ...prev, photoUrl: updatedPhotoUrl }));
      }

      setCustomerUploadProgress(100);
      setToast({ message: '파일이 교체되었습니다 (이전 서류는 이력에 보관됨).', type: 'success' });
    } catch (err: any) {
      console.error('Failed to replace customer document:', err);
      setToast({ message: err.message || '파일 교체 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setReplacingFileId(null);
      setCustomerUploadHasFiles(false);
      setCustomerUploadProgress(0);
    }
  };

  const handleDeleteCustomerDoc = async (fileRecord: UnifiedFileRecord) => {
    if (!canDeleteCustomer) {
      setToast({ message: '서류 삭제 권한이 없습니다.', type: 'error' });
      return;
    }
    let message = `'${fileRecord.name}' 파일을 삭제(Google Drive 휴지통으로 이동)하시겠습니까?`;
    const customerId = selectedCustomer?.id || fileRecord.customerId;
    if (customerId) {
      const isCommon =
        fileRecord.fileScope === 'CUSTOMER' ||
        resolveCommonDocumentType(fileRecord.category, fileRecord.name) !== null;
      if (isCommon) {
        const usage = await countOtherTasksUsingDocument({
          customerId,
          driveFileId: fileRecord.driveFileId,
        });
        if (usage.count > 0) {
          const previewList = usage.taskTitles.slice(0, 3).join(', ');
          const suffix = usage.count > 3 ? ` 외 ${usage.count - 3}건` : '';
          message = `이 서류는 업무 ${usage.count}건(${previewList}${suffix})에서 사용 중입니다.\n삭제하면 해당 업무에서도 더 이상 열 수 없습니다. 정말 삭제하시겠습니까?`;
        }
      }
    }
    setDocDeleteConfirm({ file: fileRecord, message });
  };

  const executeDeleteCustomerDoc = async (fileRecord: UnifiedFileRecord) => {
    setDeletingFileId(fileRecord.id);
    try {
      await removeUnifiedFile(fileRecord.id);
      setToast({ message: '파일이 삭제되었습니다 (Google Drive 휴지통으로 이동됨).', type: 'success' });
    } catch (err: any) {
      console.error('Failed to delete customer document:', err);
      setToast({ message: err.message || '파일 삭제 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setDeletingFileId(null);
      setDocDeleteConfirm(null);
    }
  };

  // Form State
  const [formData, setFormData] = useState<Partial<Customer>>({
    name: '',
    type: 'domestic',
    registrationNumber: '',
    passportNumber: '',
    passportIssueDate: '',
    passportExpiryDate: '',
    contact: '',
    email: '',
    address: '',
    zipCode: '',
    detailedAddress: '',
    isJobSeeker: false,
    residenceProvider: undefined,
    identityGuarantor: undefined
  });

  const handleOpenModal = (customer?: Customer, viewMode: boolean = false) => {
    setPendingPhotoFile(null);
    if (customer) {
      if (customerScope === 'own') {
        const isOwn = (tasks || []).some(
          t => t.assignedStaffId === profile?.uid &&
               (t.customerId === customer.id || `${t.customerName || ''}_${t.customerContact || ''}` === `${customer.name || ''}_${customer.contact || ''}`)
        );
        if (!isOwn) {
          setToast({ message: '담당 고객만 열람할 수 있습니다.', type: 'error' });
          return;
        }
      }
      if (!viewMode && !canEditCustomer) {
        setToast({ message: '고객 수정 권한이 없습니다.', type: 'error' });
        viewMode = true;
      }
      setSelectedCustomer(customer);
      // Fallback: check linked tasks, foreign_job_seekers, or task_files
      const matchedTask = (tasks || []).find(
        (t) => (t.customerId === customer.id || t.customerName === customer.name) && ((t as any).customerPhotoUrl || (t as any).photoUrl)
      );
      const seekerPhoto = seekerPhotos[customer.id] || (customer.name ? seekerPhotos[customer.name.trim()] : '') || (customer.nameKor ? seekerPhotos[customer.nameKor.trim()] : '');
      const taskPhoto = matchedTask ? ((matchedTask as any).customerPhotoUrl || (matchedTask as any).photoUrl) : '';
      const fallbackPhoto = customer.photoUrl || seekerPhoto || taskPhoto || '';
      setFormData({
        ...customer,
        photoUrl: fallbackPhoto,
      });
      setIsViewMode(viewMode);
    } else {
      if (!canCreateCustomer) {
        setToast({ message: '고객 등록 권한이 없습니다.', type: 'error' });
        return;
      }
      setSelectedCustomer(null);
      setFormData({ name: '', nameKor: '', type: 'domestic', registrationNumber: '', visaType: '', visaExpiryDate: '', contact: '', email: '', address: '' });
      setIsViewMode(false);
    }
    setIsModalOpen(true);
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

    setFormData({ 
      ...formData, 
      address: fullAddress,
      zipCode: data.zonecode
    });
    setIsPostcodeOpen(false);
  };

  const openDriveWindow = (url: string): boolean => {
    try {
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (!win || win.closed || typeof win.closed === 'undefined') {
        setToast({ 
          message: '팝업이 차단되었습니다. 브라우저 설정에서 팝업 차단을 해제하거나 허용해주세요.', 
          type: 'error' 
        });
        return false;
      }
      return true;
    } catch (openErr) {
      console.warn('window.open blocked or failed:', openErr);
      setToast({ 
        message: '팝업이 차단되었습니다. 브라우저 설정에서 팝업 차단을 해제하거나 허용해주세요.', 
        type: 'error' 
      });
      return false;
    }
  };

  const handleOpenDriveFolder = async (customer: Customer, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    // 1. 이미 driveFolderId가 등록되어 있는 경우
    if (customer.driveFolderId) {
      openDriveWindow(`https://drive.google.com/drive/folders/${customer.driveFolderId}`);
      return;
    }

    // 2. driveFolderId가 없는 경우: ensureCustomerFolder로 생성/조회 후 반환된 ID로 열기
    let targetFolderId: string | null = null;
    try {
      setToast({ message: 'Google Drive 폴더를 확인하고 있습니다...', type: 'info' });
      const displayName = getCustomerDisplayName(customer) || customer.name;
      const res = await ensureCustomerFolder(customer.id, customer);
      const folderId = res?.folderId || (res as any)?.driveFolderId;
      if (folderId) {
        targetFolderId = folderId;
        await updateDoc(doc(db, 'customers', customer.id), {
          driveFolderId: folderId
        }).catch((dbErr) => {
          console.warn('Failed to update customer driveFolderId in Firestore:', dbErr);
        });
      } else {
        setToast({ message: 'Google Drive 폴더를 생성할 수 없습니다.', type: 'error' });
        return;
      }
    } catch (apiErr: any) {
      console.error('Failed to ensure drive folder via API:', apiErr);
      const errorMsg = apiErr?.message || 'Google Drive 연동 중 오류가 발생했습니다.';
      setToast({ message: errorMsg, type: 'error' });
      return;
    }

    // 3. 폴더 생성 성공 후 브라우저 팝업 열기 (API 오류와 팝업 차단 분리)
    if (targetFolderId) {
      openDriveWindow(`https://drive.google.com/drive/folders/${targetFolderId}`);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (selectedCustomer ? !canEditCustomer : !canCreateCustomer) {
      setToast({ message: selectedCustomer ? '고객 수정 권한이 없습니다.' : '고객 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    setSaveConfirm(true);
  };

  const executeSave = async () => {
    if (selectedCustomer ? !canEditCustomer : !canCreateCustomer) {
      setToast({ message: selectedCustomer ? '고객 수정 권한이 없습니다.' : '고객 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    if (isSaving) return;

    if (loading && !selectedCustomer) {
      setToast({
        message: "고객 정보를 로딩하는 중입니다. 완료 후 다시 시도해주세요.",
        type: "error",
      });
      return;
    }

    setCustomerUploadHasFiles(Boolean(!selectedCustomer && pendingPhotoFile));
    setCustomerUploadProgress(0);
    setIsSaving(true);
    try {
      // Sanitize data to remove undefined values before sending to Firestore
      const data = JSON.parse(JSON.stringify(formData));
      if (data.name) {
        data.normalizedName = normalizeName(data.name);
      }
      if (data.birthDate) {
        data.birthDate = normalizeBirthDate(data.birthDate) || data.birthDate;
      }

      // 신규 고객 등록 시 이름 또는 핵심 식별정보가 전혀 없으면 생성 차단
      const custName = (data.name || '').trim();
      const custNameKor = (data.nameKor || '').trim();
      if (!selectedCustomer && !custName && !custNameKor && !data.contact && !data.registrationNumber && !data.passportNumber) {
        setToast({ message: '고객명 또는 기본 식별 정보를 입력해주세요.', type: 'error' });
        setIsSaving(false);
        setSaveConfirm(false);
        return;
      }
      
      if (selectedCustomer) {
        await updateDoc(doc(db, 'customers', selectedCustomer.id), data);
        
        // Sync tasks and foreign job seekers with updated customer info
        try {
          await syncFromCustomer({
            id: selectedCustomer.id,
            ...data,
          });
        } catch (syncErr) {
          console.error('Failed to sync customer changes across collections:', syncErr);
        }

        try {
          const folderResult = await ensureCustomerFolder(selectedCustomer.id, data);
          if (folderResult && folderResult.folderId) {
            await updateDoc(doc(db, 'customers', selectedCustomer.id), {
              driveFolderId: folderResult.folderId
            });
          }
          setToast({ message: '고객 정보가 수정되었습니다.', type: 'success' });
        } catch (folderErr) {
          console.error('Failed to ensure customer folder structure on edit:', folderErr);
          setToast({ message: '고객정보는 저장되었지만 문서 폴더를 준비하지 못했습니다.', type: 'error' });
        }
      } else {
        // Check if matching customer already exists before creating new card
        const candidate = {
          name: data.name,
          nameKor: data.nameKor,
          registrationNumber: data.registrationNumber,
          passportNumber: data.passportNumber,
          birthDate: data.birthDate,
          contact: data.contact,
          email: data.email,
        };
        // Direct Firestore duplicate check (fail-closed: throws on error so save stops instead of creating duplicates)
        const existingMatched = await lookupExistingCustomerInFirestore(candidate);

        if (existingMatched) {
          // Update existing customer card instead of creating duplicate
          const mergedData = mergeCustomerPayload(existingMatched, data);
          await updateDoc(doc(db, 'customers', existingMatched.id), mergedData);
          try {
            await syncFromCustomer({
              id: existingMatched.id,
              ...mergedData,
            });
          } catch (syncErr) {
            console.error('Failed to sync existing customer changes across collections:', syncErr);
          }
          setToast({ message: '기존 등록된 고객 정보와 매칭되어 고객카드가 업데이트되었습니다.', type: 'success' });
        } else {
          const docRef = await addDoc(collection(db, 'customers'), {
            ...data,
            createdAt: new Date().toISOString()
          });

          try {
            await syncFromCustomer({
              id: docRef.id,
              ...data,
            });
          } catch (syncErr) {
            console.error('Failed to sync new customer across collections:', syncErr);
          }

          try {
            const folderResult = await ensureCustomerFolder(docRef.id, data);
            let finalFolderId = "";
            if (folderResult && folderResult.folderId) {
              finalFolderId = folderResult.folderId;
              await updateDoc(doc(db, 'customers', docRef.id), {
                driveFolderId: folderResult.folderId
              });
            }

            // 신규 고객 저장 완료 후 보류 중이던 사진 파일이 있다면 실제 customerId로 Drive 업로드
            if (pendingPhotoFile) {
              try {
                const targetFolderId = folderResult?.subfolders?.common || finalFolderId;
                const driveFile = await uploadFileToDrive(
                  pendingPhotoFile,
                  '고객 사진',
                  profile.displayName || '',
                  (pct) => setCustomerUploadProgress((prev) => Math.max(prev, Math.min(99, Math.round(pct * 0.99)))),
                  undefined,
                  undefined,
                  targetFolderId || undefined
                );
                if (driveFile?.id) {
                  const savedPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${driveFile.id}`;
                  await updateDoc(doc(db, 'customers', docRef.id), {
                    profilePhotoUrl: savedPhotoUrl,
                    photoUrl: savedPhotoUrl,
                    profilePhotoFileId: driveFile.id,
                    profilePhotoUpdatedAt: Date.now(),
                  });
                  await addUnifiedFile({
                    customerId: docRef.id,
                    name: pendingPhotoFile.name,
                    size: pendingPhotoFile.size,
                    type: pendingPhotoFile.type,
                    data: savedPhotoUrl,
                    driveFileId: driveFile.id,
                    driveFolderId: targetFolderId || driveFile.folderId || '',
                    webViewLink: driveFile.webViewLink || '',
                    category: '프로필사진',
                    fileScope: 'CUSTOMER' as const,
                    scopeKey: `CUSTOMER:${docRef.id}`,
                  }, { uid: profile.uid, displayName: profile.displayName || '담당자' });
                  setCustomerUploadProgress(100);
                }
              } catch (photoUploadErr) {
                console.warn('Failed to upload pending photo to Drive after customer creation:', photoUploadErr);
              }
            }

            setToast({ message: '신규 고객이 등록되었습니다.', type: 'success' });
          } catch (folderErr) {
            console.error('Failed to ensure customer folder structure on create:', folderErr);
            setToast({ message: '고객정보는 저장되었지만 문서 폴더를 준비하지 못했습니다.', type: 'error' });
          }
        }
      }
      setPendingPhotoFile(null);
      setIsModalOpen(false);
      setSaveConfirm(false);
    } catch (error: any) {
      console.error('Error saving customer:', error);
      setToast({ message: error?.message || '저장 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
      setCustomerUploadHasFiles(false);
      setCustomerUploadProgress(0);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canDeleteCustomer) {
      setToast({ message: '고객 삭제 권한이 없습니다.', type: 'error' });
      setDeleteConfirmId(null);
      return;
    }
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setToast({ message: "인증 토큰을 가져올 수 없습니다. 다시 로그인해 주세요.", type: "error" });
        setIsDeleting(false);
        return;
      }

      const res = await fetch("/api/customer-hard-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${idToken}`
        },
        body: JSON.stringify({
          customerId: id,
          idempotencyKey: `customer_hard_delete_${id}_${Date.now()}`
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "고객 정보 삭제에 실패했습니다.");
      }

      const result = await res.json();
      setDeleteConfirmId(null);
      setIsModalOpen(false);
      setToast({ message: result.message || "고객 정보가 완전히 영구 삭제되었습니다.", type: "success" });
    } catch (error: any) {
      console.error("Error deleting customer:", error);
      setToast({ message: error.message || "삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const parseHistoryTimestamp = (value: any, dateOnly = false): number | null => {
    if (!value) return null;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return null;
      if (!dateOnly) return value;
      const d = new Date(value);
      return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    }
    if (typeof value?.toDate === 'function') {
      const d = value.toDate();
      if (!(d instanceof Date) || isNaN(d.getTime())) return null;
      return dateOnly
        ? new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
        : d.getTime();
    }
    if (value instanceof Date) {
      if (isNaN(value.getTime())) return null;
      return dateOnly
        ? new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
        : value.getTime();
    }
    const raw = String(value).trim();
    if (!raw) return null;
    if (dateOnly) {
      const ymdMatch = raw.match(/^(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})/);
      if (ymdMatch) {
        return new Date(
          parseInt(ymdMatch[1], 10),
          parseInt(ymdMatch[2], 10) - 1,
          parseInt(ymdMatch[3], 10)
        ).getTime();
      }
      const parsed = parseDate(raw);
      if (!parsed) return null;
      return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
    }
    const direct = new Date(raw);
    if (!isNaN(direct.getTime())) return direct.getTime();
    const fallback = parseDate(raw);
    return fallback ? fallback.getTime() : null;
  };

  const getHistoryBaseDateValue = (task: Task): any => {
    if (task.contractDate && String(task.contractDate).trim()) return task.contractDate;
    if (task.receptionDate && String(task.receptionDate).trim()) return task.receptionDate;
    if (task.createdAt && String(task.createdAt).trim()) return task.createdAt;
    return null;
  };

  const sortedCustomerHistory = useMemo(() => {
    return [...customerHistory].sort((a, b) => {
      const aBase = parseHistoryTimestamp(getHistoryBaseDateValue(a), true);
      const bBase = parseHistoryTimestamp(getHistoryBaseDateValue(b), true);

      // Tasks with no date at all ALWAYS stay at the bottom regardless of sort direction
      const aHasDate = aBase !== null;
      const bHasDate = bBase !== null;
      if (aHasDate && !bHasDate) return -1;
      if (!aHasDate && bHasDate) return 1;

      if (aBase !== null && bBase !== null && aBase !== bBase) {
        return historySortOrder === 'desc' ? bBase - aBase : aBase - bBase;
      }

      // Tie-break by exact registration timestamp (createdAt)
      const aCreated = parseHistoryTimestamp(a.createdAt, false) ?? 0;
      const bCreated = parseHistoryTimestamp(b.createdAt, false) ?? 0;
      if (aCreated !== bCreated) {
        return historySortOrder === 'desc' ? bCreated - aCreated : aCreated - bCreated;
      }
      return 0;
    });
  }, [customerHistory, historySortOrder]);

  const fetchHistory = async (customer: Customer) => {
    setSelectedCustomer(customer);
    try {
      const taskMap = new Map<string, Task>();
      const tasksCol = collection(db, 'tasks');

      const addIfValid = (docSnap: { id: string; data: () => any }, requireEmptyCustomerId: boolean) => {
        if (taskMap.has(docSnap.id)) return;
        const data = docSnap.data() || {};
        if (data.isDeleted === true || data.deleted === true || data.status === 'deleted') {
          return;
        }
        if (requireEmptyCustomerId && String(data.customerId || '').trim()) {
          return;
        }
        taskMap.set(docSnap.id, { ...data, id: docSnap.id } as Task);
      };

      const isOwnTasks = getMenuScope(profile, 'task-list') === 'own';
      const custName = (customer.name || '').trim();
      const custContact = (customer.contact || '').trim();

      if (isOwnTasks) {
        if (profile?.uid) {
          const ownSnap = await getDocs(
            query(tasksCol, where('assignedStaffId', '==', profile.uid))
          );
          ownSnap.docs.forEach((d) => {
            const data = d.data() || {};
            if (customer.id && data.customerId === customer.id) {
              addIfValid(d, false);
            } else if (
              !String(data.customerId || '').trim() &&
              custName &&
              custContact &&
              String(data.customerName || '').trim() === custName &&
              String(data.customerContact || '').trim() === custContact
            ) {
              addIfValid(d, true);
            }
          });
        }
      } else {
        const queries: Promise<void>[] = [];

        // 1. Primary lookup by customerId (includes merged tasks moved to this customer)
        if (customer.id) {
          queries.push(
            getDocs(query(tasksCol, where('customerId', '==', customer.id))).then((snap) => {
              snap.docs.forEach((d) => addIfValid(d, false));
            })
          );
        }

        // 2. Fallback ONLY for legacy tasks whose customerId is empty: match by name + contact
        if (custName && custContact) {
          queries.push(
            getDocs(
              query(
                tasksCol,
                where('customerName', '==', custName),
                where('customerContact', '==', custContact)
              )
            ).then((snap) => {
              snap.docs.forEach((d) => addIfValid(d, true));
            })
          );
        }

        await Promise.all(queries);
      }
      setCustomerHistory(Array.from(taskMap.values()));
      setIsHistoryOpen(true);
    } catch (error: any) {
      console.error('Failed to fetch customer history:', error);
      setToast({
        message: `히스토리를 불러오지 못했습니다: ${error?.message || error}`,
        type: 'error',
      });
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isUploadingPhoto) return;
    const file = e.target.files?.[0];
    if (!file) return;

    // Check size (10MB max for photo)
    if (file.size > 10 * 1024 * 1024) {
      setToast({ message: '사진 크기가 너무 큽니다. (최대 10MB)', type: 'error' });
      return;
    }

    setCustomerUploadHasFiles(Boolean(selectedCustomer?.id));
    setCustomerUploadProgress(0);
    setIsUploadingPhoto(true);
    // Reset input value to allow uploading same file again
    e.target.value = '';

    try {
      // Find finalFileName 
      const custName = formData.name || '알수없음';
      
      const lastDotIndex = file.name.lastIndexOf('.');
      let ext = '';
      if (lastDotIndex !== -1 && lastDotIndex !== 0) {
        ext = file.name.substring(lastDotIndex);
      }
      
      const fileName = `${custName}_사진${ext}`;
      const uploadFileObj = new File([file], fileName, { type: file.type });

      let newPhotoUrl = "";

      // 1. 신규 고객 등록(selectedCustomer?.id가 없음)인 경우:
      // "temp" ID로 ensureCustomerFolder를 절대 호출하지 않음.
      // 압축 base64 썸네일로 즉시 미리보기 처리하고, 파일 객체는 pendingPhotoFile에 보관하여
      // 고객이 저장되어 실제 customerId가 생성된 후 Drive로 안전하게 업로드.
      let uploadedDriveFileId: string | null = null;

      if (!selectedCustomer?.id) {
        try {
          const compressed = await prepareImageForOcr(file, 400, 0.82);
          newPhotoUrl = compressed.base64;
          setPendingPhotoFile(uploadFileObj);
        } catch {
          // Ignore
        }
      } else {
        // 2. 이미 등록된 기존 고객인 경우에만 실제 customerId로 ensureCustomerFolder 및 Drive 업로드
        try {
          const folderResult = await ensureCustomerFolder(selectedCustomer.id, formData.name || profile.displayName || '고객');
          const targetFolderId = folderResult?.subfolders?.common || folderResult?.folderId;
          const driveFile = await uploadFileToDrive(
            uploadFileObj, 
            '고객 사진', 
            profile.displayName || '', 
            (pct) => setCustomerUploadProgress((prev) => Math.max(prev, Math.min(99, Math.round(pct * 0.99)))),
            undefined,
            undefined,
            targetFolderId || undefined
          );
          if (driveFile?.id) {
            uploadedDriveFileId = driveFile.id;
            newPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${driveFile.id}`;
          } else if (driveFile?.webViewLink) {
            newPhotoUrl = driveFile.webViewLink;
          }

          // Sync with unifiedFileService (task_files master)
          if (selectedCustomer?.id && driveFile?.id) {
            const existingPhoto = customerFiles.find(f => f.category === '프로필사진');
            const payload = {
              customerId: selectedCustomer.id,
              name: uploadFileObj.name,
              size: uploadFileObj.size,
              type: uploadFileObj.type,
              data: newPhotoUrl,
              driveFileId: driveFile.id,
              driveFolderId: targetFolderId || driveFile.folderId || '',
              webViewLink: driveFile.webViewLink || '',
              category: '프로필사진',
              fileScope: 'CUSTOMER' as const,
              scopeKey: `CUSTOMER:${selectedCustomer.id}`,
            };
            const updater = { uid: profile.uid, displayName: profile.displayName || '담당자' };

            if (existingPhoto?.id) {
              await replaceUnifiedFile(existingPhoto.id, payload, updater);
            } else {
              await addUnifiedFile(payload, updater);
            }
          }
        } catch (uploadError: any) {
          console.warn("Drive upload failed, generating optimized base64 thumbnail:", uploadError);
          try {
            const compressed = await prepareImageForOcr(file, 400, 0.82);
            newPhotoUrl = compressed.base64;
          } catch {
            // Ignore
          }
        }
      }

      if (!newPhotoUrl) {
        const compressed = await prepareImageForOcr(file, 400, 0.82);
        newPhotoUrl = compressed.base64;
      }
      
      if (newPhotoUrl) {
        setFormData(prev => ({ ...prev, photoUrl: newPhotoUrl }));
        setImageErrorIds(prev => {
          const next = new Set(prev);
          next.delete('form');
          if (selectedCustomer?.id) next.delete(selectedCustomer.id);
          return next;
        });
        if (selectedCustomer?.id) {
          const photoPayload = {
            profilePhotoUrl: newPhotoUrl,
            photoUrl: newPhotoUrl,
            profilePhotoFileId: uploadedDriveFileId,
            profilePhotoUpdatedAt: Date.now(),
          };
          await updateDoc(doc(db, 'customers', selectedCustomer.id), photoPayload);

          const linkedSeeker = jobSeekers.find(s => s.customerId === selectedCustomer.id || (selectedCustomer.name && s.name === selectedCustomer.name));
          if (linkedSeeker?.id) {
            await updateDoc(doc(db, 'foreign_job_seekers', linkedSeeker.id), photoPayload).catch(() => {});
          }

          setCustomerUploadProgress(100);
          setToast({ message: '사진이 성공적으로 업로드되었습니다.', type: 'success' });
        }
      }
    } catch (error: any) {
      setToast({ message: error.message || '사진 업로드 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsUploadingPhoto(false);
      setCustomerUploadHasFiles(false);
      setCustomerUploadProgress(0);
    }
  };

  const visibleCustomers = useMemo(() => {
    const viewMode = customerScope;
    let ownCustomerKeys: Set<string> | null = null;
    if (viewMode === 'own') {
      ownCustomerKeys = new Set(
        (tasks || [])
          .filter(t => t.assignedStaffId === profile?.uid)
          .map(t => `${t.customerName || ''}_${t.customerContact || ''}`)
      );
    }

    return customers.filter(c => {
      if (!c || isMergedCustomer(c)) return false;
      if (ownCustomerKeys && !ownCustomerKeys.has(`${c.name || ''}_${c.contact || ''}`)) {
        return false;
      }
      return true;
    });
  }, [customers, tasks, customerScope, profile?.uid]);

  const trimmedSearchTerm = (searchTerm || '').toLowerCase().trim();

  const filteredCustomers = useMemo(() => {
    const matched = !trimmedSearchTerm
      ? visibleCustomers
      : visibleCustomers.filter(c => {
          const name = (c.name || '').toLowerCase();
          const nameKor = (c.nameKor || '').toLowerCase();
          const contact = (c.contact || '');
          const regNo = (c.registrationNumber || '');

          return name.includes(trimmedSearchTerm) || 
            nameKor.includes(trimmedSearchTerm) ||
            contact.includes(trimmedSearchTerm) ||
            regNo.includes(trimmedSearchTerm);
        });

    return [...matched].sort((a, b) => compareCustomers(a, b, sortOption));
  }, [visibleCustomers, trimmedSearchTerm, sortOption]);

  const currentSortLabel =
    CUSTOMER_SORT_OPTIONS.find((opt) => opt.value === sortOption)?.label || '최신 등록순';

  const isCustomersLoading = loading || (!customersIsFull && customers.length === 0);

  const exportToExcel = () => {
    if (!canExportCustomer) {
      setToast({ message: '엑셀 내보내기 권한이 없습니다.', type: 'error' });
      return;
    }
    const dataToExport = filteredCustomers.map(c => ({
      '고객명': c.name || c.nameKor || '',
      '고객 유형': c.type === 'domestic' ? '내국인' : '외국인',
      '주민/외국인 등록번호': c.registrationNumber || '',
      '연락처': c.contact || '',
      '이메일': c.email || '',
      '주소': c.address || '',
      '체류자격': c.visaType || '',
      '체류만료일': c.visaExpiryDate || '',
      '등록일': c.createdAt ? formatDate(c.createdAt) : ''
    }));

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "고객목록");
    
    const today = new Date();
    const filename = `고객목록_${today.getFullYear()}년${today.getMonth() + 1}월.xlsx`;
    
    XLSX.writeFile(wb, filename);
  };

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="space-y-2 md:space-y-0">
        <div className="flex items-center justify-between gap-2 md:gap-4">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={18} />
              <input 
                type="text" 
                placeholder="이름, 고객 연락처로 검색..." 
                className="w-full pl-10 pr-4 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all shadow-sm dark:text-white"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            {!isCustomersLoading && (
              <span className="hidden md:inline text-xs font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap shrink-0">
                {trimmedSearchTerm
                  ? `검색 ${filteredCustomers.length.toLocaleString()}명 / 총 ${visibleCustomers.length.toLocaleString()}명`
                  : `총 ${visibleCustomers.length.toLocaleString()}명`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="relative" ref={sortDropdownRef}>
              <button
                type="button"
                onClick={() => setIsSortOpen((prev) => !prev)}
                title={`정렬: ${currentSortLabel}`}
                aria-label={`정렬: ${currentSortLabel}`}
                aria-haspopup="listbox"
                aria-expanded={isSortOpen}
                className={cn(
                  "flex items-center justify-center sm:justify-between gap-1.5 p-2.5 sm:px-3.5 sm:py-2 bg-white dark:bg-neutral-900 border rounded-xl transition-colors shadow-sm cursor-pointer text-sm whitespace-nowrap",
                  isSortOpen || sortOption !== 'newest'
                    ? "border-blue-300 dark:border-blue-700 text-blue-600 dark:text-blue-400 bg-blue-50/50 dark:bg-blue-900/20"
                    : "border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                )}
              >
                <ArrowUpDown size={20} className="shrink-0 sm:w-4 sm:h-4" />
                <span className="hidden sm:inline font-medium">{currentSortLabel}</span>
                <ChevronDown
                  size={14}
                  className={cn(
                    "hidden sm:inline shrink-0 text-neutral-400 transition-transform",
                    isSortOpen && "rotate-180"
                  )}
                />
              </button>
              <AnimatePresence>
                {isSortOpen && (
                  <motion.div
                    role="listbox"
                    aria-label="고객 정렬 기준"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 5 }}
                    transition={{ duration: 0.15 }}
                    className="absolute top-full right-0 mt-2 w-44 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden z-50"
                  >
                    <div className="p-1">
                      {CUSTOMER_SORT_OPTIONS.map((opt) => {
                        const isSelected = sortOption === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              setSortOption(opt.value);
                              setIsSortOpen(false);
                            }}
                            className={cn(
                              "w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer text-left",
                              isSelected
                                ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                                : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                            )}
                          >
                            <span>{opt.label}</span>
                            {isSelected && <Check size={15} className="shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            {canExportCustomer && (
              <button 
                type="button"
                onClick={exportToExcel}
                title="엑셀 다운로드"
                aria-label="엑셀 다운로드"
                className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer"
              >
                <Download size={20} />
              </button>
            )}
            {canCreateCustomer && (
              <button 
                type="button"
                onClick={() => handleOpenModal()}
                title="신규 고객 등록"
                aria-label="신규 고객 등록"
                className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
              >
                <Plus size={20} />
              </button>
            )}
          </div>
        </div>
        {!isCustomersLoading && (
          <div className="md:hidden text-xs font-medium text-neutral-500 dark:text-neutral-400 px-0.5">
            {trimmedSearchTerm
              ? `검색 ${filteredCustomers.length.toLocaleString()}명 / 총 ${visibleCustomers.length.toLocaleString()}명`
              : `총 ${visibleCustomers.length.toLocaleString()}명`}
          </div>
        )}
      </div>

      {/* Customer Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredCustomers.map((customer, cIdx) => {
          const matchedTaskWithPhoto = (tasks || []).find(
            (t: any) =>
              (t.customerId === customer.id || t.customerName === customer.name) &&
              (t.customerPhotoUrl || t.photoUrl)
          ) as any;
          const seekerPhoto = seekerPhotos[customer.id] || (customer.name ? seekerPhotos[customer.name.trim()] : '') || (customer.nameKor ? seekerPhotos[customer.nameKor.trim()] : '');
          const taskPhoto = matchedTaskWithPhoto?.customerPhotoUrl || matchedTaskWithPhoto?.photoUrl;
          const displayPhoto =
            customer.profilePhotoUrl ||
            customer.photoUrl ||
            (customer as any).profilePhotoFileId ||
            seekerPhoto ||
            taskPhoto;
          const safePhotoSrc = displayPhoto ? getSafeImageUrl(displayPhoto) : '';
          const photoErrorKey = safePhotoSrc ? `${customer.id}:${safePhotoSrc}` : customer.id;
          const isPhotoErrored = imageErrorIds.has(photoErrorKey) || imageErrorIds.has(customer.id);
          const hasValidPhoto = !!(safePhotoSrc && !isPhotoErrored);

          return (
          <motion.div 
            layout
            key={customer.id ? `${customer.id}-${cIdx}` : `customer-${cIdx}`}
            onClick={() => handleOpenModal(customer, true)}
            className="bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm hover:shadow-md transition-all group relative cursor-pointer flex flex-col h-full"
          >
            <div className="flex items-start justify-between mb-4">
              <CustomerCardAvatar
                src={safePhotoSrc || undefined}
                alt={customer.name}
                customerType={customer.type}
                isErrored={isPhotoErrored}
                onImageError={() => {
                  setImageErrorIds((prev) => new Set(prev).add(photoErrorKey));
                }}
              />
              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleOpenDriveFolder(customer, e);
                  }}
                  className="p-2 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg text-amber-600 dark:text-amber-400 transition-colors"
                  title="Google Drive 전용 폴더 열기"
                >
                  <Folder size={16} />
                </button>
                {showCardEditButton && (
                  <button onClick={(e) => { e.stopPropagation(); handleOpenModal(customer, false); }} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-500 dark:text-neutral-400"><Edit2 size={16} /></button>
                )}
                {canDeleteCustomer && (
                  <button onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(customer.id); }} className="p-2 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-lg text-red-500 dark:text-red-400"><Trash2 size={16} /></button>
                )}
              </div>
            </div>
            
            <div className="space-y-1 flex-1">
              <h3 className="text-lg font-bold flex items-center gap-2 dark:text-white flex-wrap">
                <span
                  role={hasValidPhoto ? "button" : undefined}
                  tabIndex={hasValidPhoto ? 0 : undefined}
                  onClick={
                    hasValidPhoto
                      ? (e) => {
                          e.stopPropagation();
                          handleOpenCustomerCardDocumentsPreview(customer, displayPhoto);
                        }
                      : undefined
                  }
                  onKeyDown={
                    hasValidPhoto
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            handleOpenCustomerCardDocumentsPreview(customer, displayPhoto);
                          }
                        }
                      : undefined
                  }
                  className={cn(
                    "inline-flex w-fit max-w-full",
                    hasValidPhoto && "cursor-pointer"
                  )}
                  title={hasValidPhoto ? "프로필 사진 미리보기" : undefined}
                >
                  {getCustomerDisplayName(customer) || customer.name || '성명 미입력'}
                </span>
                <span className={cn(
                  "text-[10px] px-2 py-0.5 rounded-full font-bold uppercase",
                  customer.type === 'domestic' ? "bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300" : "bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300"
                )}>
                  {customer.type === 'domestic' ? '내국인' : `외국인${customer.visaType ? ` (${customer.visaType})` : ''}`}
                </span>
              </h3>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 flex items-center gap-2"><Phone size={14} /> {customer.contact}</p>
              {customer.address && (
                <p className="text-xs text-neutral-400 dark:text-neutral-500 flex items-start gap-2 pt-1">
                  <MapPin size={14} className="mt-0.5 shrink-0" /> 
                  <span className="line-clamp-2">{customer.address}</span>
                </p>
              )}
              {customer.type === 'foreigner' && (
                <div className="space-y-1">
                  <p className="text-xs text-neutral-400 dark:text-neutral-500 font-medium">체류자격: {customer.visaType || '미지정'}</p>
                  {customer.visaExpiryDate && (
                    <p className={cn(
                      "text-[10px] font-bold",
                      new Date(customer.visaExpiryDate) < new Date(new Date().setMonth(new Date().getMonth() + 3)) 
                        ? "text-rose-600 dark:text-rose-400" 
                        : "text-neutral-400 dark:text-neutral-500"
                    )}>
                      만료일: {formatDate(customer.visaExpiryDate)}
                    </p>
                  )}
                  {(customer.jobSeekExpiryDate || customer.jobSearchInfo?.jobSeekExpiryDate) && (
                    <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      구직만료일: {formatDate(customer.jobSeekExpiryDate || customer.jobSearchInfo?.jobSeekExpiryDate)}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              <p className="text-xs text-neutral-400 dark:text-neutral-500">등록일: {formatDate(customer.createdAt)}</p>
              <button 
                onClick={(e) => { e.stopPropagation(); fetchHistory(customer); }}
                className="flex items-center gap-1 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
              >
                <History size={14} /> 히스토리 보기
              </button>
            </div>
          </motion.div>
          );
        })}
      </div>

      {/* Customer Form Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden"
            >
              <UploadLockOverlay
                open={
                  isSaving ||
                  isUploadingPhoto ||
                  uploadingCategory !== null ||
                  replacingFileId !== null
                }
                hasFiles={
                  customerUploadHasFiles ||
                  uploadingCategory !== null ||
                  replacingFileId !== null
                }
                progress={customerUploadProgress}
              />
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">
                  {isViewMode ? '고객 정보 조회' : selectedCustomer ? '고객 정보 수정' : '신규 고객 등록'}
                </h3>
                <div className="flex items-center gap-2">
                  {selectedCustomer && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleOpenDriveFolder(selectedCustomer, e);
                      }}
                      className="px-3 py-1.5 text-sm font-bold bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400 rounded-lg hover:bg-amber-100 transition-colors flex items-center gap-1.5"
                      title="Google Drive 전용 폴더 열기"
                    >
                      <Folder size={15} />
                      <span>드라이브</span>
                    </button>
                  )}
                  {isViewMode && ['admin', 'manager'].includes(profile.role) && (
                    <button 
                      type="button"
                      onClick={() => setIsViewMode(false)} 
                      className="px-3 py-1.5 text-sm font-bold bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 rounded-lg hover:bg-blue-100 transition-colors"
                    >
                      수정하기
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (isSaving || isUploadingPhoto || uploadingCategory !== null || replacingFileId !== null) return;
                      if (!selectedCustomer && pendingPhotoFile && !isViewMode) {
                        setIsUnsavedPhotoCloseOpen(true);
                        return;
                      }
                      setIsModalOpen(false);
                    }}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
              <form onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
                <div className="flex justify-center mb-2">
                  <div className={cn(
                    "relative group w-24 h-24 rounded-full border-4 border-white dark:border-neutral-900 shadow-lg overflow-hidden flex items-center justify-center",
                    (!formData.photoUrl || imageErrorIds.has('form')) 
                      ? (formData.type === 'domestic' ? "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" : "bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400")
                      : "bg-neutral-100 dark:bg-neutral-800"
                  )}>
                    {formData.photoUrl && !imageErrorIds.has('form') ? (
                      <AuthDriveImage 
                        src={getSafeImageUrl(formData.photoUrl)} 
                        alt="고객 사진" 
                        referrerPolicy="no-referrer" 
                        className="w-full h-full object-cover cursor-pointer" 
                        onClick={(e) => {
                          e.stopPropagation();
                          const items = buildCustomerModalPreviewItems();
                          if (items.length > 0) {
                            openCustomerDocumentPreview(items, 0);
                          } else {
                            setZoomedPhotoUrl(getSafeImageUrl(formData.photoUrl!));
                          }
                        }}
                        onError={(e) => {
                          const target = e?.currentTarget as HTMLImageElement | undefined;
                          if (target?.src && !target.src.startsWith('blob:')) {
                            const fileIdMatch = target.src.match(/fileId=([^&]+)/) || target.src.match(/\/api\/drive-image\/([^?]+)/);
                            if (fileIdMatch && fileIdMatch[1] && !target.dataset.triedFallback) {
                              target.dataset.triedFallback = 'true';
                              target.src = `https://lh3.googleusercontent.com/d/${fileIdMatch[1]}`;
                              return;
                            }
                          }
                          setImageErrorIds(prev => new Set(prev).add('form'));
                        }} 
                      />
                    ) : (
                      <User size={40} />
                    )}
                    
                    {!isViewMode && (
                      <label className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer text-white">
                        <Camera size={24} />
                        <span className="text-[10px] mt-1 font-medium">{isUploadingPhoto ? '업로드중...' : '사진 변경'}</span>
                        <input type="file" className="hidden" accept="image/*" onChange={handlePhotoUpload} disabled={isUploadingPhoto} />
                      </label>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">고객 유형</label>
                    <div className="flex gap-2 p-1 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl h-[50px]">
                      <button
                        type="button"
                        disabled={isViewMode}
                        onClick={() => setFormData({ ...formData, type: 'domestic' })}
                        className={cn(
                          "flex-1 text-sm font-bold rounded-xl transition-all",
                          formData.type === 'domestic' 
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm" 
                            : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300",
                          isViewMode && "opacity-70 cursor-default"
                        )}
                      >
                        내국인
                      </button>
                      <button
                        type="button"
                        disabled={isViewMode}
                        onClick={() => setFormData({ ...formData, type: 'foreigner' })}
                        className={cn(
                          "flex-1 text-sm font-bold rounded-xl transition-all",
                          formData.type === 'foreigner' 
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm" 
                            : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300",
                          isViewMode && "opacity-70 cursor-default"
                        )}
                      >
                        외국인
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">
                      {formData.type === 'foreigner' ? '성명(영문)' : '고객명'}
                    </label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600" size={16} />
                      <input 
                        required
                        disabled={isViewMode}
                        type="text"
                        className={cn("w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white", isViewMode && "opacity-70")}
                        placeholder=""
                        value={formData.name || ''}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      />
                    </div>

                    {formData.type === 'foreigner' && (
                      <div className="mt-2 space-y-1.5">
                        <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">성명(한글)</label>
                        <div className="relative">
                          <User className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600" size={16} />
                          <input 
                            disabled={isViewMode}
                            type="text"
                            className={cn("w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white", isViewMode && "opacity-70")}
                            placeholder=""
                            value={formData.nameKor || ''}
                            onChange={(e) => setFormData({ ...formData, nameKor: e.target.value })}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">고객 연락처</label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600" size={16} />
                      <input 
                        required
                        disabled={isViewMode}
                        type="text"
                        className={cn("w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white", isViewMode && "opacity-70")}
                        placeholder=""
                        value={formData.contact || ''}
                        onChange={(e) => setFormData({ ...formData, contact: formatPhoneNumber(e.target.value) })}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">고객 이메일</label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600" size={16} />
                      <input 
                        type="email"
                        disabled={isViewMode}
                        className={cn("w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white", isViewMode && "opacity-70")}
                        placeholder=""
                        value={formData.email || ''}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">생년월일</label>
                    <div className="relative">
                      <Baby className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600 z-10" size={16} />
                      <DatePicker
                        selected={parseDate(formData.birthDate)}
                        onChange={(date) => setFormData({ ...formData, birthDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                        dateFormat="yyyy-MM-dd"
                        locale="ko"
                        disabled={isViewMode}
                        placeholderText="날짜 선택"
                        showYearDropdown
                        showMonthDropdown
                        dropdownMode="select"
                        yearDropdownItemNumber={100}
                        scrollableYearDropdown
                        className={cn("w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white", isViewMode && "opacity-70")}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">성별</label>
                    <div className="flex gap-2 p-1 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl h-[50px]">
                      <button
                        type="button"
                        disabled={isViewMode}
                        onClick={() => setFormData({ ...formData, gender: 'male' })}
                        className={cn(
                          "flex-1 text-sm font-bold rounded-xl transition-all",
                          formData.gender === 'male' 
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm" 
                            : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300",
                          isViewMode && "opacity-70 cursor-default"
                        )}
                      >
                        남성
                      </button>
                      <button
                        type="button"
                        disabled={isViewMode}
                        onClick={() => setFormData({ ...formData, gender: 'female' })}
                        className={cn(
                          "flex-1 text-sm font-bold rounded-xl transition-all",
                          formData.gender === 'female' 
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm" 
                            : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300",
                          isViewMode && "opacity-70 cursor-default"
                        )}
                      >
                        여성
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">주소</label>
                    <div className="flex gap-2">
                      <input 
                        type="text"
                        className={cn("w-24 p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all dark:text-white", isViewMode && "opacity-70")}
                        placeholder="우편번호"
                        value={formData.zipCode || ''}
                        onChange={(e) => setFormData({ ...formData, zipCode: e.target.value })}
                        readOnly
                      />
                      <div className="relative flex-1">
                        <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600" size={16} />
                        <input 
                          type="text"
                          disabled={isViewMode}
                          className={cn("w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white", isViewMode && "opacity-70")}
                          placeholder="도로명 주소 또는 지번 주소"
                          value={formData.address || ''}
                          onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                        />
                      </div>
                      {!isViewMode && (
                        <button
                          type="button"
                          onClick={() => setIsPostcodeOpen(true)}
                          className="px-4 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all text-sm whitespace-nowrap"
                        >
                          주소 검색
                        </button>
                      )}
                    </div>
                    <div className="relative mt-2">
                      <input 
                        type="text"
                        disabled={isViewMode}
                        className={cn("w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white", isViewMode && "opacity-70")}
                        placeholder="상세 주소 입력"
                        value={formData.detailedAddress || ''}
                        onChange={(e) => setFormData({ ...formData, detailedAddress: e.target.value })}
                      />
                    </div>
                  </div>
                  
                  {/* Conditional Fields for Foreigners */}
                  <AnimatePresence>
                    {formData.type === 'foreigner' && (
                      <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="md:col-span-2 foreigner-stay-info-container grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5"
                      >
                        <div className="md:col-span-2 flex items-center justify-between mb-2">
                          <div className="foreigner-stay-info-title">
                            <span className="foreigner-stay-info-bullet">●</span>
                            외국인 체류 정보
                          </div>
                          <label className="foreigner-stay-info-checkbox">
                            <input
                              disabled={isViewMode}
                              type="checkbox"
                              checked={formData.isJobSeeker || false}
                              onChange={(e) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  isJobSeeker: e.target.checked,
                                }))
                              }
                            />
                            구직자 등록
                          </label>
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">여권번호</label>
                          <input 
                            type="text"
                            disabled={isViewMode}
                            className={cn("w-full p-3 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white", isViewMode && "opacity-70")}
                            value={formData.passportNumber || ''}
                            onChange={(e) => setFormData({ ...formData, passportNumber: e.target.value })}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">외국인등록번호</label>
                          <input 
                            type="text"
                            disabled={isViewMode}
                            className={cn("w-full p-3 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white", isViewMode && "opacity-70")}
                            value={formData.registrationNumber || ''}
                            onChange={(e) => setFormData({ ...formData, registrationNumber: formatRegistrationNumber(e.target.value) })}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">여권 발급일자</label>
                          <div className="w-full">
                            <DatePicker
                              selected={parseDate(formData.passportIssueDate)}
                              onChange={(date) => setFormData({ ...formData, passportIssueDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              disabled={isViewMode}
                              showYearDropdown
                              showMonthDropdown
                              dropdownMode="select"
                              yearDropdownItemNumber={100}
                              scrollableYearDropdown
                              className={cn("w-full p-3 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white", isViewMode && "opacity-70")}
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">여권 유효기간</label>
                          <div className="w-full">
                            <DatePicker
                              selected={parseDate(formData.passportExpiryDate)}
                              onChange={(date) => setFormData({ ...formData, passportExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              disabled={isViewMode}
                              showYearDropdown
                              showMonthDropdown
                              dropdownMode="select"
                              yearDropdownItemNumber={100}
                              scrollableYearDropdown
                              className={cn("w-full p-3 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white", isViewMode && "opacity-70")}
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5 md:col-span-2">
                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">체류자격 (VISA)</label>
                          <SearchableSelect
                            options={visaTypes.map(v => ({ value: v.code, label: v.name, description: v.description }))}
                            value={formData.visaType || ''}
                            onChange={(val) => setFormData({ ...formData, visaType: val })}
                            disabled={isViewMode}
                            placeholder="체류자격 검색 또는 입력"
                            className={cn(isViewMode && "opacity-70")}
                          />
                          {formData.visaType && (() => {
                            const selectedVisa = visaTypes.find(v => v.code === formData.visaType);
                            return (
                              <div className="mt-2 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                                      {selectedVisa?.name || '직접 입력한 체류자격'}
                                    </p>
                                    {(selectedVisa?.activityScope || selectedVisa?.applicablePersons || selectedVisa?.description) && (
                                      <span title="설명 보기">
                                        <Info 
                                          size={14} 
                                          className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity" 
                                          onClick={() => setSelectedDescriptionModal({ title: selectedVisa.name, content: formatVisaInfoModal(selectedVisa) })} 
                                        />
                                      </span>
                                    )}
                                  </div>
                                  {selectedVisa && (
                                    <div className="flex items-center gap-2">
                                      {selectedVisa.stayPeriod && (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                                          {selectedVisa.stayPeriod}
                                        </span>
                                      )}
                                      <span className={cn(
                                        "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                        selectedVisa.stayType === 'short' 
                                          ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" 
                                          : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                                      )}>
                                        {selectedVisa.stayType === 'short' ? '단기' : '장기'}
                                      </span>
                                    </div>
                                  )}
                                </div>
                                {selectedVisa && formatVisaCardContent(selectedVisa) && (
                                  <div className="text-[11px] text-amber-600 dark:text-amber-500 mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50 prose prose-sm dark:prose-invert max-w-none prose-strong:text-current">
                                    <Markdown 
                                      remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]}
                                      components={{
                                        a: ({node, ...props}) => (
                                          <a 
                                            {...props} 
                                            target="_blank" 
                                            rel="noopener noreferrer" 
                                            className="text-black dark:text-white hover:text-neutral-500 dark:hover:text-neutral-300 transition-colors duration-150 inline-flex items-center gap-1"
                                          />
                                        )
                                      }}
                                    >
                                      {escapeMarkdownLists(formatVisaCardContent(selectedVisa))}
                                    </Markdown>
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        <div className="space-y-1.5 md:col-span-1">
                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">체류만료일</label>
                          <div className="w-full">
                            <DatePicker
                              selected={parseDate(formData.visaExpiryDate)}
                              onChange={(date) => setFormData({ ...formData, visaExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              disabled={isViewMode}
                              showYearDropdown
                              showMonthDropdown
                              dropdownMode="select"
                              yearDropdownItemNumber={100}
                              scrollableYearDropdown
                              className={cn("w-full p-3 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white", isViewMode && "opacity-70")}
                            />
                          </div>
                        </div>

                        <div className="col-span-2 flex gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => setIsIdentityGuarantorOpen(true)}
                            className="flex-1 p-3 bg-blue-50 text-blue-600 font-bold rounded-xl hover:bg-blue-100 dark:bg-blue-900/20 dark:text-blue-400"
                          >
                            신원보증인 {isViewMode ? '조회' : '입력'}
                          </button>
                        </div>
                      </motion.div>
                    )}
                    {formData.type === 'foreigner' && formData.isJobSeeker && (
                      <JobSearchInfoSection
                        jobSearchInfo={formData.jobSearchInfo}
                        onChange={(info) => setFormData(prev => ({ ...prev, jobSearchInfo: info }))}
                        isReadOnly={isViewMode}
                        customerName={formData.name}
                        customerData={formData}
                        onApplyCustomerFields={(fields) => setFormData(prev => ({ ...prev, ...fields }))}
                      />
                    )}
                  </AnimatePresence>

                  {/* Electronic Signature Section */}
                  {selectedCustomer && (
                    <CustomerSignatureSection
                      customer={selectedCustomer}
                      isReadOnly={false}
                      onSignatureUpdated={(newSig: CustomerActiveSignature) => {
                        setSelectedCustomer(prev => prev ? {
                          ...prev,
                          activeSignature: newSig,
                          signatureVersionCount: newSig.version,
                        } : null);
                        setFormData(prev => ({
                          ...prev,
                          activeSignature: newSig,
                          signatureVersionCount: newSig.version,
                        }));
                        setToast({ message: `고객 전자서명이 등록되었습니다 (v${newSig.version})`, type: 'success' });
                      }}
                    />
                  )}

                  {/* CUSTOMER Scope Common Documents Section */}
                  {selectedCustomer && (
                    <div className="md:col-span-2 mt-4 pt-6 border-t border-neutral-200 dark:border-neutral-700">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Folder className="w-5 h-5 text-blue-500" />
                          <h4 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                            고객 공통 서류 (CUSTOMER Scope)
                          </h4>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium">
                            {customerFiles.length}개
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={openCustomerDocHistory}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 rounded-lg cursor-pointer transition-colors"
                          >
                            <History size={13} />
                            <span>문서 이력</span>
                          </button>
                          {!isViewMode && (
                            <label
                              title="서류 등록"
                              aria-label="서류 등록"
                              className="flex items-center justify-center p-1.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
                            >
                              <Upload size={15} />
                              <input
                                type="file"
                                className="hidden"
                                disabled={uploadingCategory !== null}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) {
                                    setUploadDocModal({
                                      file: f,
                                      category: '공통서류',
                                      customName: f.name,
                                    });
                                  }
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          )}
                        </div>
                      </div>

                      {loadingFiles ? (
                        <div className="py-6 text-center text-xs text-neutral-400">서류 목록을 불러오는 중...</div>
                      ) : customerFiles.length === 0 ? (
                        <div className="py-6 px-4 text-center rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-dashed border-neutral-200 dark:border-neutral-700">
                          <p className="text-xs text-neutral-500 dark:text-neutral-400">등록된 고객 공통 서류가 없습니다.</p>
                          <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">여권, 외국인등록증, 프로필사진 등 공통 서류를 등록하면 업무 및 구직자 카드에 자동 반영됩니다.</p>
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                          {customerFiles.map((file, fIdx) => {
                            const isPhoto = file.category === '프로필사진' || file.name.includes('프로필사진');
                            const isPassport = file.category?.includes('여권') || file.name.includes('여권');
                            const isArc = file.category?.includes('외국인등록증') || file.name.includes('외국인등록증');

                            const badgeColor = isPassport
                              ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                              : isArc
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                                : isPhoto
                                  ? "bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400 border-purple-200 dark:border-purple-800"
                                  : "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border-blue-200 dark:border-blue-800";

                            return (
                              <div
                                key={file.id ? `cfile-${file.id}-${fIdx}` : file.driveFileId ? `cfile-${file.driveFileId}-${fIdx}` : `cfile-${fIdx}`}
                                className="p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-xl border border-neutral-200 dark:border-neutral-700 flex items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <FileText size={16} className="text-neutral-400 shrink-0" />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${badgeColor}`}>
                                        {file.category || '공통서류'}
                                      </span>
                                      {(file.syncStatus === 'MISSING' || file.isDriveMissing) && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800">
                                          Drive에서 삭제됨
                                        </span>
                                      )}
                                      {file.syncStatus === 'NEEDS_REVIEW' && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 border-orange-200 dark:border-orange-800">
                                          Drive 위치 변경됨
                                        </span>
                                      )}
                                      <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 truncate">
                                        {file.name}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-neutral-400 mt-0.5">
                                      {((file.size || 0) / 1024).toFixed(1)} KB • {file.uploadedAt ? format(new Date(file.uploadedAt), 'yyyy-MM-dd HH:mm') : '등록됨'}
                                    </p>
                                  </div>
                                </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {(file.driveFileId || file.webViewLink) && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const items = buildCustomerModalPreviewItems();
                                          const target = toPreviewItemFromFile(file);
                                          openCustomerDocumentPreview(items, target);
                                        }}
                                        className="p-1.5 text-neutral-500 hover:text-blue-600 hover:bg-white dark:hover:bg-neutral-700 rounded-lg transition-colors cursor-pointer"
                                        title="미리보기 / 열기"
                                      >
                                        <Eye size={14} />
                                      </button>
                                    )}
                                    {canExportCustomer && file.driveFileId && (
                                      <button
                                        type="button"
                                        onClick={() => downloadAuthenticatedDriveFile(file.driveFileId, file.name, file.webViewLink)}
                                        className="p-1.5 text-neutral-500 hover:text-blue-600 hover:bg-white dark:hover:bg-neutral-700 rounded-lg transition-colors cursor-pointer"
                                        title="다운로드"
                                      >
                                        <Download size={14} />
                                      </button>
                                    )}
                                  {!isViewMode && (
                                    <>
                                      {canEditCustomer && (
                                        <label
                                          className="p-1.5 text-neutral-500 hover:text-emerald-600 hover:bg-white dark:hover:bg-neutral-700 rounded-lg transition-colors cursor-pointer"
                                          title="새 파일로 교체(이전 서류는 보관됨)"
                                        >
                                          <RefreshCw size={14} className={replacingFileId === file.id ? "animate-spin text-emerald-500" : ""} />
                                          <input
                                            type="file"
                                            className="hidden"
                                            disabled={replacingFileId !== null}
                                            onChange={(e) => {
                                              const f = e.target.files?.[0];
                                              if (f) handleReplaceCustomerDoc(file, f);
                                              e.target.value = '';
                                            }}
                                          />
                                        </label>
                                      )}
                                      {canDeleteCustomer && (
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteCustomerDoc(file)}
                                          disabled={deletingFileId === file.id}
                                          className="p-1.5 text-neutral-500 hover:text-red-500 hover:bg-white dark:hover:bg-neutral-700 rounded-lg transition-colors disabled:opacity-50"
                                          title="삭제 (Google Drive 휴지통으로 이동)"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="pt-6 flex gap-3">
                  <button 
                    type="button"
                    onClick={() => {
                      if (isSaving || isUploadingPhoto || uploadingCategory !== null || replacingFileId !== null) return;
                      if (!selectedCustomer && pendingPhotoFile && !isViewMode) {
                        setIsUnsavedPhotoCloseOpen(true);
                        return;
                      }
                      setIsModalOpen(false);
                    }}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    {isViewMode ? '닫기' : '취소'}
                  </button>
                  {!isViewMode && selectedCustomer && canDeleteCustomer && (
                    <button 
                      type="button"
                      onClick={() => {
                        setDeleteConfirmId(selectedCustomer.id);
                      }}
                      className="flex-1 bg-rose-50 dark:bg-rose-900/10 text-rose-600 dark:text-rose-400 font-bold py-4 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors"
                    >
                      삭제
                    </button>
                  )}
                  {!isViewMode && (
                    <button 
                      type="submit"
                      disabled={isSaving}
                      className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Save size={20} />
                      {isSaving ? '저장 중...' : '저장하기'}
                    </button>
                  )}
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ResidenceProviderModal 
        isOpen={isResidenceProviderOpen} 
        onClose={() => setIsResidenceProviderOpen(false)} 
        onSave={(data) => setFormData({ ...formData, residenceProvider: data })}
        profile={profile}
        initialData={formData.residenceProvider || {
          id: crypto.randomUUID(),
          name: '',
          nationality: '',
          gender: 'male',
          registrationNumber: '',
          contact: '',
          relationship: 'relative',
          ownershipType: 'self',
          housingType: 'house',
          providerDate: '',
          foreignerName: formData.name || '',
          foreignerRegistrationNumber: formData.registrationNumber || '',
          foreignerNationality: formData.nationality || '',
          foreignerContact: formData.contact || '',
          foreignerAddress: [formData.address, formData.detailedAddress].filter(Boolean).join(' ') || '',
          companyName: ''
        }}
      />
      <IdentityGuarantorModal 
        isOpen={isIdentityGuarantorOpen} 
        onClose={() => setIsIdentityGuarantorOpen(false)} 
        onSave={(data) => setFormData({ ...formData, identityGuarantor: data })}
        initialData={formData.identityGuarantor}
      />

      {/* Daum Postcode Modal */}
      <AnimatePresence>
        {isPostcodeOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-4 border-b border-neutral-100 flex items-center justify-between">
                <h3 className="font-bold">주소 검색</h3>
                <button onClick={() => setIsPostcodeOpen(false)} className="p-2 hover:bg-neutral-100 rounded-full"><X size={20} /></button>
              </div>
              <div className="p-2">
                <DaumPostcodeEmbed onComplete={handlePostcodeComplete} />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* History Timeline Drawer */}
      <AnimatePresence>
        {isHistoryOpen && (
          <div className="fixed inset-0 z-[110] flex justify-end bg-black/30 backdrop-blur-sm">
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              className="bg-white dark:bg-neutral-900 w-full max-w-md h-full shadow-2xl flex flex-col"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xl font-bold dark:text-white">{selectedCustomer?.name}님 히스토리</h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">과거 업무 진행 이력</p>
                  </div>
                  <button onClick={() => setIsHistoryOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
                </div>
                <div className="flex items-center justify-end gap-3">
                  <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    총 {sortedCustomerHistory.length}건
                  </span>
                  <div className="inline-flex rounded-xl bg-neutral-100 dark:bg-neutral-800 p-0.5 border border-neutral-200 dark:border-neutral-700">
                    <button
                      type="button"
                      onClick={() => setHistorySortOrder('desc')}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-bold transition-colors',
                        historySortOrder === 'desc'
                          ? 'bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm'
                          : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200'
                      )}
                    >
                      최신순
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistorySortOrder('asc')}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-bold transition-colors',
                        historySortOrder === 'asc'
                          ? 'bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm'
                          : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200'
                      )}
                    >
                      오래된순
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-6 space-y-8">
                {sortedCustomerHistory.length > 0 ? (
                  <div className="relative border-l-2 border-neutral-100 dark:border-neutral-800 ml-3 pl-8 space-y-10">
                    {sortedCustomerHistory.map((task, i) => {
                      const baseDate = getHistoryBaseDateValue(task);
                      const statusKey = normalizeTaskStatus(task.status, 'consultation');
                      const statusLabel = STATUS_LABELS[statusKey] || task.status;
                      const taskDetailText = String(task.customTaskContent || task.taskContent || '').trim();
                      return (
                        <div 
                          key={task.id ? `${task.id}-${i}` : `hist-${i}`} 
                          className="relative cursor-pointer group/item"
                          onClick={() => {
                            if (onNavigateToTask) {
                              onNavigateToTask(task.id);
                              setIsHistoryOpen(false);
                            }
                          }}
                        >
                          <div className="absolute -left-[41px] top-0 w-6 h-6 bg-white dark:bg-neutral-900 border-4 border-blue-600 dark:border-blue-400 rounded-full group-hover/item:scale-110 transition-transform" />
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <p className="text-xs font-bold text-neutral-400 dark:text-neutral-500">
                                  {baseDate ? formatDate(baseDate) : '날짜 없음'}
                                </p>
                                {task.serialNumber && (
                                  <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 truncate">
                                    {task.serialNumber}
                                  </span>
                                )}
                              </div>
                              <ChevronRight size={14} className="text-neutral-300 group-hover/item:text-blue-500 transition-colors shrink-0" />
                            </div>
                            <h4 className="font-bold text-lg dark:text-white group-hover/item:text-blue-600 dark:group-hover/item:text-blue-400 transition-colors">
                              {task.type}
                              {taskDetailText && (
                                <span className="block text-sm font-medium text-neutral-600 dark:text-neutral-300 mt-0.5">
                                  {taskDetailText}
                                </span>
                              )}
                            </h4>
                            <div className="flex flex-wrap gap-2">
                              <span className="text-[10px] px-2 py-0.5 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-full font-bold">{statusLabel}</span>
                              {task.isBalancePaid && <span className="text-[10px] px-2 py-0.5 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 rounded-full font-bold">완납</span>}
                            </div>
                            <div className="bg-neutral-50 dark:bg-neutral-800 p-3 rounded-xl text-sm text-neutral-600 dark:text-neutral-300">
                              <div className="flex justify-between mb-1">
                                <span>계약금:</span>
                                <span className="font-bold">{formatCurrency(task.downPayment)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>잔금:</span>
                                <span className="font-bold">{formatCurrency(task.balance)}</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-20 text-neutral-400">
                    <History size={48} className="mx-auto mb-4 opacity-10" />
                    <p>진행된 업무 이력이 없습니다.</p>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Custom Safe Customer Deletion Modal */}
      <AnimatePresence>
        {!!deleteConfirmId && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 rounded-3xl p-6 max-w-lg w-full shadow-2xl border border-neutral-100 dark:border-neutral-800"
            >
              <h3 className="text-xl font-extrabold text-neutral-950 dark:text-white mb-4 flex items-center gap-2">
                <AlertCircle className="text-red-500" size={24} />
                고객 정보 영구 삭제
              </h3>

              {deletePreviewLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-4">
                  <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                  <p className="text-sm font-medium text-neutral-500 dark:text-neutral-400">삭제 가능 여부 및 연관 데이터 확인 중...</p>
                </div>
              ) : deletePreview ? (
                (() => {
                  const hasTasks =
                    deletePreview.activeTasks > 0 ||
                    deletePreview.completedTasks > 0 ||
                    deletePreview.archivedTasks > 0 ||
                    deletePreview.softDeletedTasks > 0;

                  return (
                    <div className="space-y-4">
                      {hasTasks ? (
                        <>
                          <div className="p-4 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 rounded-2xl text-red-700 dark:text-red-300">
                            <h4 className="font-bold mb-1 flex items-center gap-2 text-sm">
                              <X size={18} />
                              삭제가 불가능합니다 (업무 연관 보호)
                            </h4>
                            <p className="text-xs leading-relaxed">
                              이 고객은 연결된 업무({deletePreview.activeTasks + deletePreview.completedTasks + deletePreview.archivedTasks + deletePreview.softDeletedTasks}개)가 남아있어 삭제할 수 없습니다. 모든 업무를 먼저 휴지통에서 완전히 영구 삭제해 주세요.
                            </p>
                          </div>

                          <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2">
                            <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400">남아있는 업무 내역:</p>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div className="flex justify-between border-b pb-1 dark:border-neutral-800">
                                <span className="text-neutral-500">진행중인 업무</span>
                                <span className="font-bold text-neutral-900 dark:text-white">{deletePreview.activeTasks}개</span>
                              </div>
                              <div className="flex justify-between border-b pb-1 dark:border-neutral-800">
                                <span className="text-neutral-500">완료된 업무</span>
                                <span className="font-bold text-neutral-900 dark:text-white">{deletePreview.completedTasks}개</span>
                              </div>
                              <div className="flex justify-between border-b pb-1 dark:border-neutral-800">
                                <span className="text-neutral-500">보관된 업무</span>
                                <span className="font-bold text-neutral-900 dark:text-white">{deletePreview.archivedTasks}개</span>
                              </div>
                              <div className="flex justify-between border-b pb-1 dark:border-neutral-800">
                                <span className="text-neutral-500">휴지통 내 업무</span>
                                <span className="font-bold text-neutral-900 dark:text-white">{deletePreview.softDeletedTasks}개</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex gap-3 mt-6">
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="w-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-3 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm"
                            >
                              닫기
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-2xl text-amber-800 dark:text-amber-300 text-xs leading-relaxed space-y-1">
                            <p className="font-bold">⚠️ 경고: 영구 삭제 시 복구가 절대 불가능합니다.</p>
                            <p>선택하신 고객 &apos;{deletePreview.customerName}&apos; 관련 모든 정보와 구글 드라이브 상의 개인 폴더가 영구 소멸됩니다.</p>
                          </div>

                          <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2">
                            <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400">삭제 예정 항목:</p>
                            <ul className="text-xs space-y-1 text-neutral-600 dark:text-neutral-400 list-disc list-inside">
                              <li>고객 기본 인적사항 및 데이터베이스 정보</li>
                              <li>고객 업로드 문서 ({deletePreview.documentsCount}개)</li>
                              <li>구글 드라이브 파일 및 개인 전용 루트 폴더 ({deletePreview.driveFolderName || "N/A"})</li>
                            </ul>
                          </div>

                          <div className="space-y-2">
                            <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                              삭제하려면 아래에 <span className="text-red-500 font-extrabold">&ldquo;영구 삭제&rdquo;</span>를 정확히 입력하세요:
                            </label>
                            <input
                              type="text"
                              value={typedConfirm}
                              onChange={(e) => setTypedConfirm(e.target.value)}
                              placeholder="영구 삭제"
                              className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl focus:ring-2 focus:ring-red-500 outline-none text-sm dark:text-white"
                            />
                          </div>

                          <div className="flex gap-3 mt-6">
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-3 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm"
                            >
                              취소
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting || typedConfirm !== "영구 삭제"}
                              onClick={() => handleDelete(deleteConfirmId)}
                              className="flex-1 bg-red-600 text-white font-bold py-3 rounded-2xl hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm shadow-lg shadow-red-100 dark:shadow-none flex items-center justify-center gap-2"
                            >
                              {isDeleting ? "삭제 중..." : "영구 삭제"}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()
              ) : (
                <div className="py-6 text-center text-sm text-neutral-500">삭제 정보를 불러올 수 없습니다.</div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={saveConfirm}
        title="저장 확인"
        message="입력하신 고객 정보를 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={executeSave}
        onCancel={() => setSaveConfirm(false)}
        type="info"
        isLoading={isSaving}
      />

      <ConfirmModal
        isOpen={isUnsavedPhotoCloseOpen}
        title="저장하지 않고 닫기"
        message="저장 대기 중인 사진이 있습니다. 저장하지 않고 닫으면 대기 중인 사진이 사라집니다. 닫으시겠습니까?"
        confirmText="닫기"
        cancelText="계속 작성"
        type="warning"
        onConfirm={() => {
          setIsUnsavedPhotoCloseOpen(false);
          setPendingPhotoFile(null);
          setIsModalOpen(false);
        }}
        onCancel={() => setIsUnsavedPhotoCloseOpen(false)}
      />

      <AnimatePresence>
        {toast && (
          <Toast 
            message={toast.message} 
            type={toast.type} 
            onClose={() => setToast(null)} 
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedDescriptionModal && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
            >
              <div className="p-4 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                  {selectedDescriptionModal.title}
                </h3>
                <button
                  onClick={() => setSelectedDescriptionModal(null)}
                  className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar">
                <div className="prose prose-sm sm:prose-base dark:prose-invert max-w-none prose-headings:text-neutral-800 dark:prose-headings:text-neutral-200 prose-p:text-neutral-600 dark:prose-p:text-neutral-400 prose-strong:text-neutral-900 dark:prose-strong:text-white prose-li:text-neutral-600 dark:prose-li:text-neutral-400">
                  <Markdown 
                    remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]}
                    components={{
                      a: ({node, ...props}) => (
                        <a 
                          {...props} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          className="text-black dark:text-white hover:text-neutral-500 dark:hover:text-neutral-300 transition-colors duration-150 inline-flex items-center gap-1"
                        />
                      )
                    }}
                  >
                    {escapeMarkdownLists(selectedDescriptionModal.content)}
                  </Markdown>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Customer Document Upload & Rename Modal */}
      <AnimatePresence>
        {uploadDocModal && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-md overflow-hidden"
            >
              <div className="p-5 border-b border-neutral-100 dark:border-neutral-800 flex justify-between items-center bg-neutral-50 dark:bg-neutral-900/50">
                <h3 className="text-base font-bold text-neutral-950 dark:text-neutral-50 flex items-center gap-2">
                  <Paperclip className="w-5 h-5 text-blue-500" />
                  고객 서류 파일명 확인 및 등록
                </h3>
                <button
                  type="button"
                  onClick={() => setUploadDocModal(null)}
                  className="p-1 hover:bg-neutral-200 dark:hover:bg-neutral-800 rounded-lg text-neutral-500 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    문서 카테고리
                  </label>
                  <select
                    value={uploadDocModal.category}
                    onChange={(e) =>
                      setUploadDocModal((prev) =>
                        prev ? { ...prev, category: e.target.value } : null
                      )
                    }
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 rounded-xl text-sm font-medium text-neutral-900 dark:text-neutral-100 outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="공통서류">공통서류</option>
                    <option value="여권">여권</option>
                    <option value="외국인등록증">외국인등록증</option>
                    <option value="프로필사진">프로필사진</option>
                    <option value="기타">기타</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    저장할 파일명
                  </label>
                  <input
                    type="text"
                    value={uploadDocModal.customName}
                    onChange={(e) =>
                      setUploadDocModal((prev) =>
                        prev ? { ...prev, customName: e.target.value } : null
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        if (e.nativeEvent.isComposing) return;
                        e.preventDefault();
                        handleConfirmUploadDoc();
                      } else if (e.key === "Escape") {
                        setUploadDocModal(null);
                      }
                    }}
                    autoFocus
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 focus:border-blue-500 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl text-sm font-medium text-neutral-900 dark:text-neutral-100 outline-none transition"
                    placeholder="저장할 파일명을 입력하세요"
                  />
                  <p className="text-[11px] text-neutral-400 dark:text-neutral-500 flex items-center justify-between">
                    <span>원본: {uploadDocModal.file.name}</span>
                    <span>({(uploadDocModal.file.size / 1024).toFixed(1)} KB)</span>
                  </p>
                </div>
              </div>

              <div className="p-4 bg-neutral-50 dark:bg-neutral-900/80 border-t border-neutral-100 dark:border-neutral-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUploadDocModal(null)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 rounded-xl transition"
                >
                  취소 (Esc)
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUploadDoc}
                  className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition flex items-center gap-1.5"
                >
                  <Upload size={14} />
                  등록 (Enter)
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={!!docDeleteConfirm}
        title="공통서류 삭제"
        message={docDeleteConfirm?.message || ''}
        confirmText="삭제"
        onConfirm={() => {
          if (docDeleteConfirm) {
            executeDeleteCustomerDoc(docDeleteConfirm.file);
          }
        }}
        onCancel={() => setDocDeleteConfirm(null)}
        type="danger"
        isLoading={deletingFileId !== null}
      />

      {/* Customer Document Version History Modal */}
      <AnimatePresence>
        {docHistoryModal?.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 rounded-xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-lg overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="p-5 border-b border-neutral-100 dark:border-neutral-800 flex justify-between items-center bg-neutral-50 dark:bg-neutral-900/50 shrink-0">
                <h3 className="text-base font-bold text-neutral-950 dark:text-neutral-50 flex items-center gap-2">
                  <History className="w-4 h-4 text-neutral-500" />
                  공통서류 버전 이력
                </h3>
                <button
                  type="button"
                  onClick={() => setDocHistoryModal(null)}
                  className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded text-neutral-500 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-3 overflow-y-auto flex-1 bg-neutral-50/50 dark:bg-neutral-950/20">
                {docHistoryModal.loading ? (
                  <div className="py-10 text-center text-xs text-neutral-400">이력을 불러오는 중...</div>
                ) : docHistoryModal.docs.length === 0 ? (
                  <div className="py-10 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    등록된 문서 이력이 없습니다.
                  </div>
                ) : (
                  docHistoryModal.docs.map((d: any, idx: number) => {
                    const typeLabel =
                      d.documentType === 'passport'
                        ? '여권'
                        : d.documentType === 'profile_image'
                          ? '프로필사진'
                          : d.documentSide === 'front'
                            ? '외국인등록증 (앞면)'
                            : d.documentSide === 'back'
                              ? '외국인등록증 (뒷면)'
                              : '외국인등록증';
                    const uploadedDate = d.uploadedAt
                      ? format(new Date(d.uploadedAt), 'yyyy.MM.dd HH:mm')
                      : '알수없음';
                    const docDateLabel = getCommonDocDateLabel(d, docHistoryModal.docs);
                    return (
                      <div
                        key={d.id || idx}
                        className={`p-3.5 border rounded-xl flex items-center justify-between gap-3 ${
                          d.isCurrent
                            ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/20 dark:bg-emerald-950/10'
                            : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded">
                              {typeLabel}
                            </span>
                            {d.isCurrent ? (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 rounded-full">
                                현재 최신 ({docDateLabel})
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 rounded-full">
                                이전 서류 ({docDateLabel})
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                            {d.fileName}
                          </p>
                          <p className="text-[11px] text-neutral-400">
                            {uploadedDate} · {d.uploadedByName || '알수없음'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {(d.driveFileId || d.webViewLink) && (
                            <button
                              type="button"
                              onClick={() => {
                                const items: SortablePreviewItem[] = docHistoryModal.docs
                                  .filter((x: any) => x.driveFileId || x.webViewLink)
                                  .map((x: any) => ({
                                    key: x.id,
                                    driveFileId: x.driveFileId,
                                    url: x.webViewLink,
                                    fallbackUrl: x.webViewLink,
                                    name: x.fileName,
                                    mimeType: x.mimeType,
                                    subtitle: getCommonDocDateLabel(x, docHistoryModal.docs),
                                  }));
                                const target = items.find((it) => it.key === d.id) || items[0];
                                if (target) openCustomerDocumentPreview(items, target);
                              }}
                              className="p-1.5 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 cursor-pointer"
                              title="미리보기"
                            >
                              <Eye size={14} />
                            </button>
                          )}
                          {canExportCustomer && (d.driveFileId || d.webViewLink) && (
                            <button
                              type="button"
                              onClick={() => downloadAuthenticatedDriveFile(d.driveFileId, d.fileName, d.webViewLink)}
                              className="p-1.5 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 cursor-pointer"
                              title="다운로드"
                            >
                              <Download size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <div className="p-4 bg-neutral-50 dark:bg-neutral-900/50 border-t border-neutral-100 dark:border-neutral-800 flex justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => setDocHistoryModal(null)}
                  className="px-4 py-2 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 rounded-lg text-xs font-semibold text-white dark:text-neutral-950 transition cursor-pointer"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <PhotoPreviewModal
        isOpen={!!zoomedPhotoUrl}
        onClose={() => setZoomedPhotoUrl(null)}
        photoUrl={zoomedPhotoUrl || ''}
        title="고객 프로필 사진 확대"
      />
    </div>
  );
}
