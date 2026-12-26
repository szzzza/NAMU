import React, { useState, useEffect, useRef } from "react";
import { firestoreReadManager } from "../services/firestoreReadManager";
import { processPassportOcr } from "../services/ocr/passportOcrService";
import { processAlienCardOcr } from "../services/ocr/alienCardOcrService";
import { subscribeUnifiedFiles, getUnifiedFiles, getUploadFileScopeAndKey, addUnifiedFile, removeUnifiedFile, replaceUnifiedFile, syncCustomerDocumentReference, syncCustomerProfilePhotoFields, reconcileDriveFolder, resolveCommonDocumentType, buildNewLinkedDocEntry, buildTaskLinkedDocumentsForSave, countOtherTasksUsingDocument } from "../services/unifiedFileService";
import { OcrProgressModal } from "./document-ocr/OcrProgressModal";
import { OcrReviewModal } from "./document-ocr/OcrReviewModal";
import { OcrFieldReview, compareCustomerAndOcr } from "../utils/ocrFieldNormalizer";
import { resolveRequiredDocToTemplateKey, hasUsableTemplatePdf } from "../services/productionPdfTemplateService";
import { findAllMatchingCustomers, mergeCustomerPayload, cleanDigits, cleanAlphaNum, compactName, CustomerMatchCandidate } from "../utils/customerMatcher";
import { lookupExistingCustomerInFirestore } from "../services/customerLookupService";
import {
  hasCustomerNameChanged,
  lookupExistingCustomerForExistingTaskSave,
  normalizeNameValue,
  propagateCustomerNameToEntities,
} from "../services/customerNameSyncService";
import { parseBilingualName, mapDormitory } from "../utils/checklistOcrMapper";
import {
  saveOrUpdateJobSeeker,
  generateJobSeekerManagementNo,
  uploadOrReplaceCustomerStandardFile,
  createSaveFolderCache,
  ensureCustomerFolderCached,
  ensureTaskFolderCached,
  SaveFolderCache,
  FailedUploadFile,
  extractUploadErrorMessage,
  formatUploadFailureToast,
} from "../services/jobSeekerRegistrationService";
import { UploadLockOverlay } from "./common/UploadLockOverlay";
import { ByteProgressTracker } from "../utils/uploadQueueUtils";
import { isFileDirty } from "../utils/fileDirtyUtils";
import { normalizeVisaType } from "../utils/visaNormalizer";
import ForeignJobSeekerFormFields from "./ForeignJobSeekerFormFields";
import DriveSyncStatusBadge from "./DriveSyncStatusBadge";
import { PhotoPreviewModal } from "./PhotoPreviewModal";
import ImmigrationJurisdictionField from "./ImmigrationJurisdictionField";
import JobCenterJurisdictionField from "./JobCenterJurisdictionField";
import {
  fetchEApplicationRules,
  subscribeEApplicationRulesCache,
} from "../services/eApplicationRulesService";
import { evaluateEApplicationRuleDetails } from "../utils/eApplicationRuleUtils";
import {
  isE9Visa,
  isWorkplaceJurisdictionImmigrationTask,
} from "../utils/immigrationJurisdictionUtils";
import {
  uploadFileToDrive,
  deleteFileFromDrive,
  trashDriveFile,
  renameDriveFolder,
  renameDriveFile,
  ensureCustomerFolder,
  ensureTaskFolderInDrive,
  moveDriveFile,
  getDriveFileStreamUrl,
} from "../services/googleApiService";
import { openAuthenticatedDriveFile, downloadAuthenticatedDriveFile } from "../utils/apiAuthClient";
import { canCurrentUserEditPaymentDates, isOwnTaskScope } from "../utils/scopedFirestoreQuery";
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  deleteDoc,
  deleteField,
  getDoc,
  query,
  orderBy,
  where,
  getDocs,
  runTransaction,
  writeBatch,
  limit,
} from "firebase/firestore";
import {
  Plus,
  Search,
  Upload,
  MoreVertical,
  Edit2,
  Pencil,
  Trash2,
  Briefcase,
  Calendar,
  CheckCircle2,
  Check,
  Clock,
  AlertCircle,
  ChevronRight,
  ChevronLeft,
  X,
  Save,
  Coins,
  User,
  FileText,
  Filter,
  ArrowRight,
  Phone,
  MapPin,
  Baby,
  Mail,
  Download,
  RotateCcw,
  Info,
  ChevronDown,
  Eye,
  History,
  RefreshCw,
  Loader2,
  Paperclip,
  UserCheck,
  Unlink,
  UserSearch,
  PenTool,
  FileSignature,
  ClipboardList,
  Maximize2,
  Minimize2,
  Files,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import DaumPostcodeEmbed from "react-daum-postcode";
import DatePicker, { registerLocale } from "react-datepicker";
import { format } from "date-fns";
import { ko } from "date-fns/locale/ko";
import * as XLSX from "xlsx";
import DetailDescriptionRenderer from "./DetailDescriptionRenderer";
import { db, auth, handleFirestoreError, OperationType } from "../firebase";
import ConfirmModal from "./ConfirmModal";
import Toast from "./Toast";
import ImageViewerModal from "./ImageViewerModal";
import ResidenceProviderModal from "./ResidenceProviderModal";
import IdentityGuarantorModal from "./IdentityGuarantorModal";
import SearchableSelect from "./SearchableSelect";
import DelegationContractModal from "./DelegationContractModal";
import IntegratedApplicationModal from "./IntegratedApplicationModal";
import WarrantModal from "./WarrantModal";
import AgencyConfirmationModal from "./AgencyConfirmationModal";
import AgencyReceiptLedgerModal from "./AgencyReceiptLedgerModal";
import BatchDocumentModal from "./BatchDocumentModal";
import {
  findMatchingTemplateDoc,
  getTemplateAutoFillStatus,
  isCanonicalTemplateKey,
  loadStaffPdfTemplateIdSet,
} from "../utils/templateAutoFillUtils";
import DocumentViewerModal from "./DocumentViewerModal";
import { openDocumentPreview } from "../utils/documentPreviewStore";
import {
  openCustomerDocumentPreview,
  openDocumentListPreview,
  sortCustomerDocuments,
  toPreviewItemFromFile,
  type SortablePreviewItem,
} from "../utils/documentPreviewSort";
import { getCommonDocDateLabel } from "../utils/commonDocLabel";
import LinkedExpenseAccordion from "./LinkedExpenseAccordion";
import ContactScheduleSection from "./ContactScheduleSection";
import { DocumentOcrButton } from "./document-ocr/DocumentOcrButton";
import { CustomerSignatureModal } from "./CustomerSignatureModal";
import { Sparkles } from "lucide-react";
import { useData } from "../contexts/DataContext";
import { getTestAccountUids, isTestRecord, canSeeTestRecord } from "../utils/testAccount";
import {
  Task,
  UserProfile,
  Customer,
  TaskStatus,
  TaskSchedule,
  VisaType,
  TaskChecklist,
  ChecklistItem,
  VisaTaskContent,
  CustomerDocument,
  OcrNationalityCandidate,
  OcrNationalitySelectionState,
  ImmigrationTaskDraft,
  TaskOpenOptions,
  EApplicationRule,
} from "../types";
import {
  calculateActiveGroupIds,
  checkVisibility,
  findChecklistWithFallback as findChecklistWithFallbackUtil,
  resolveChecklistWithMeta,
  normalizeChecklistItems,
  cloneChecklistItems,
  resolveChecklistVisaCode,
  isTargetVisaTaskContent,
  evaluateVisaChangePlan,
  hasDraftCustomerVisaMismatch,
  type VisaChangePlan,
} from "../utils/checklistUtils";
import {
  canEditTaskForProfile,
  canDeleteTaskForProfile,
  canUseTaskDocumentsForProfile,
  canManageTaskFeeForProfile,
  getEffectiveTasksViewMode,
} from "../utils/taskPermissionUtils";
import {
  OTHER_TASK_CONTENT,
  isOtherTaskContent,
  getTaskContentLabel,
  getTaskDriveFolderContent,
} from "../utils/taskContentUtils";
import { syncFromTask, propagateChangedSharedFieldsToActiveTasks } from "../utils/entitySync";
import { 
  syncTaskToJobSeeker, 
  syncJobSeekerToTasks,
  loadJobSeekerCommonFieldsForTask, 
  getSharedJobSeekerTaskFields,
  formatHolidaysObjToString,
} from "../services/jobSeekerTaskSyncService";
import {
  normalizeTaskStatus,
  getFullStatusConfig,
  getMatchedTaskStatus,
  getMatchedSeekerStatus,
  resolveDownPaymentStatusUpdate,
  evaluateDownPaymentClear,
  DEFAULT_SEEKER_TYPES,
  type FullStatusConfig,
} from "../services/jobSeekerStatusMappingService";
import { FeeItemDetailModal, FeeItemDetailValue } from "./FeeItemDetailModal";
import {
  subscribeFinanceCategories,
  getFinanceCategoriesSync,
  type FinanceCategoriesConfig,
} from "../services/financeCategoryService";
import {
  SHARED_PERSON_FIELDS,
  pickShared,
  type SharedPersonFieldKey,
  type SharedPersonSyncMeta,
  extractSharedPersonSnapshot,
  getChangedSharedPersonKeys,
  buildSharedPersonSyncPatch,
  diffDocumentUpdates,
  getSharedFieldKeyForEntityProp,
} from "../utils/sharedPersonFields";
import { can, canAccessNavItem, RolePermissionsMap } from "../utils/menuPermissionUtils";
import { usePointsCalculators } from "../hooks/usePointsCalculators";
import {
  findPointsCalculatorsForTask,
  PointsCalculatorMatch,
} from "../utils/pointsEngine";
import {
  buildAutoSelections,
  collectPointsAutoInputs,
  PointsAutoBuildResult,
} from "../utils/pointsAutoFill";
import PointsCalculatorModal, {
  PointsCalculatorTrigger,
  buildPointsAutoSummary,
} from "./PointsCalculatorModal";
import {
  formatDate,
  parseDate,
  formatCurrency,
  cn,
  numberToKorean,
  formatPhoneNumber,
  formatRegistrationNumber,
  formatDateTime,
  buildHierarchy,
  formatVisaInfoModal,
  formatVisaCardContent,
  normalizeName,
  normalizeBirthDate,
  maskContact,
  getKSTFormattedDateTime,
  findNationalitiesByMrzCode,
  resolveGenderFromMrz,
  getTaskCustomerDisplayName,
  removeUndefinedDeep,
} from "../lib/utils";

import {
  WORK_FIELDS,
  TaskListFieldSelection,
  TaskListRecruitmentTab,
  getWorkFieldById,
  getWorkFieldLabel,
  getWorkFieldShortLabel,
} from "../config/workFields";

registerLocale("ko", ko);

const ResidenceCardUploadModal = React.lazy(() => import("./document-ocr/ResidenceCardUploadModal").then(m => ({ default: m.ResidenceCardUploadModal })));
const WorkChecklistUploadOcrModal = React.lazy(() => import("./document-ocr/WorkChecklistUploadOcrModal").then(m => ({ default: m.WorkChecklistUploadOcrModal })));
const ImmigrationTasksForeigners = React.lazy(() => import("./ImmigrationTasksForeigners"));
const ImmigrationTasksJobs = React.lazy(() => import("./ImmigrationTasksJobs"));

interface TaskListProps {
  profile: UserProfile;
  rolePermissionsMap?: RolePermissionsMap;
  selectedFieldId?: TaskListFieldSelection;
  onChangeFieldId?: (fieldId: TaskListFieldSelection) => void;
  selectedListTab?: TaskListRecruitmentTab;
  onChangeListTab?: (tab: TaskListRecruitmentTab) => void;
  taskToOpen?: string | null;
  taskToOpenOptions?: TaskOpenOptions | null;
  onTaskOpened?: () => void;
  taskDraft?: ImmigrationTaskDraft | null;
  onTaskDraftConsumed?: () => void;
  onNavigateToLogs?: (taskId: string) => void;
}

const JOBS_CACHE_TTL_MS = 5 * 60 * 1000;
const DIRECT_JOBS_QUERY_KEY = "jobs:direct:list";
const SNS_JOBS_QUERY_KEY = "jobs:sns:list";

const STATUS_STEPS: TaskStatus[] = [
  "consultation",
  "contract",
  "preparation",
  "submission",
  "supplement",
  "completion",
];
const STATUS_LABELS: Record<TaskStatus, string> = {
  consultation: "상담",
  contract: "계약",
  preparation: "서류준비",
  submission: "접수",
  supplement: "보완",
  completion: "완료",
};

const STATUS_COLORS: Record<TaskStatus, string> = {
  consultation:
    "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-400",
  contract: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  preparation:
    "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  submission:
    "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400",
  supplement:
    "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400",
  completion:
    "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
};

type TaskFormTab = "jobSeeker" | "task" | "fee" | "schedule";

const SHARED_PERSON_FIELD_MAP = SHARED_PERSON_FIELDS.map((field) => ({
  seekerKey: field.seeker,
  taskKey: field.task,
}));

const LINKED_SEEKER_FIELD_NAMES: string[] = SHARED_PERSON_FIELD_MAP.map(
  (entry) => entry.seekerKey,
);

const extractTopSharedSnapshot = (taskObj: any): Record<string, any> => {
  const snap: Record<string, any> = {};
  for (const { taskKey } of SHARED_PERSON_FIELD_MAP) {
    snap[taskKey] = taskObj?.[taskKey] ?? "";
  }
  snap.annualIncome = taskObj?.annualIncome ?? "";
  snap.annualIncomePrevYear2 = taskObj?.annualIncomePrevYear2 ?? "";
  return snap;
};

export const isUploadedFileMatch = (fileName: string, targetText: string) => {
  if (
    targetText.includes("표준규격사진") &&
    (fileName.includes("여권 사진") || fileName.includes("여권사진"))
  )
    return true;

  // If the file is specifically standard photo, it shouldn't match something that just needs '여권' (unless it actually contains '사진')
  if (
    targetText.includes("여권") &&
    !targetText.includes("사진") &&
    (fileName.includes("여권 사진") || fileName.includes("여권사진"))
  ) {
    const cleanName = fileName
      .replace(/여권\s*사진/g, "")
      .replace(/여권사진/g, "");
    if (
      cleanName.includes(targetText) ||
      (targetText.includes("여권") && cleanName.includes("여권"))
    )
      return true;
    return false;
  }

  if (targetText.includes("여권") && fileName.includes("여권")) return true;
  if (
    targetText.includes("외국인등록증") &&
    (fileName.includes("외국인등록증") ||
      fileName.includes("거소증") ||
      fileName.includes("영주증") ||
      fileName.includes("신분증"))
  )
    return true;

  return fileName.includes(targetText);
};

const VISA_TASK_CONTENTS = [
  "외국인 등록 (Alien Registration)",
  "등록사항 변경신고 (Report of Changes in Registered Information)",
  "등록증 재발급 (Re-issuance of Registration Card)",
  "체류자격 부여 (Granting Status of Residence)",
  "체류기간 연장허가 (Extension of Stay)",
  "체류자격 변경허가 (Change of Status of Residence)",
  "체류자격 외 활동허가 (Permission for Activities outside Status of Residence)",
  "근무처변경·추가 (Change or Addition of Workplace)",
  "재입국 허가(단수, 복수) (Re-entry Permit (Single, Multiple))",
] as const;

const SCHEDULE_TYPES = {
  meeting: "미팅",
  submission: "서류제출",
  supplement: "서류보완",
  deadline: "제출마감",
  receipt: "서류수령",
} as const;

export { calculateActiveGroupIds, checkVisibility };

const calculateProgress = (
  items: ChecklistItem[],
  progressIds: string[],
  activeGroupIds?: string[],
) => {
  const mandatoryItems = items.filter((i) => i.isMandatory);

  // 만약 activeGroupIds가 제공되면, requiredIfGroupId가 없거나 activeGroupIds에 포함된 아이템만 필수로 간주
  const effectiveMandatoryItems = activeGroupIds
    ? mandatoryItems.filter((item) =>
        checkVisibility(item.requiredIfGroupId, activeGroupIds),
      )
    : mandatoryItems.filter((item) => !item.requiredIfGroupId); // activeGroupIds가 없으면 연동된 서류는 필수가 아님

  if (effectiveMandatoryItems.length === 0)
    return { total: 0, checked: 0, percentage: 0 };

  const groups: Record<string, ChecklistItem[]> = {};
  const ungrouped: ChecklistItem[] = [];

  effectiveMandatoryItems.forEach((item) => {
    if (item.groupId) {
      if (!groups[item.groupId]) groups[item.groupId] = [];
      groups[item.groupId].push(item);
    } else {
      ungrouped.push(item);
    }
  });

  let total = ungrouped.length + Object.keys(groups).length;
  let checked = ungrouped.filter((item) =>
    progressIds.includes(item.id),
  ).length;

  Object.values(groups).forEach((groupItems) => {
    if (groupItems.some((item) => progressIds.includes(item.id))) {
      checked++;
    }
  });

  const percentage = total > 0 ? Math.round((checked / total) * 100) : 0;
  return { total, checked, percentage };
};

export default function TaskList({
  profile,
  rolePermissionsMap,
  selectedFieldId,
  onChangeFieldId,
  selectedListTab,
  onChangeListTab,
  taskToOpen,
  taskToOpenOptions,
  onTaskOpened,
  taskDraft,
  onTaskDraftConsumed,
  onNavigateToLogs,
}: TaskListProps) {
  const canCreateTask = can(profile, "task-list", "create", { rolePermissionsMap });
  const canExportTasks = can(profile, "task-list", "export", { rolePermissionsMap });
  const canEditTask = (task: Task | null) => canEditTaskForProfile(profile, task);
  const canDeleteTask = (task: Task | null) =>
    canDeleteTaskForProfile(profile, task);
  const canUseTaskDocuments = (task: Task | null) =>
    canUseTaskDocumentsForProfile(profile, task);
  const { calculators: pointsCalculators } = usePointsCalculators();
  const canUsePointsCalc = canAccessNavItem(
    profile,
    "immigration-tasks-points-calculator",
    rolePermissionsMap,
  );
  const canViewJobSeekersScreen = canAccessNavItem(
    profile,
    "immigration-tasks-foreigners",
    rolePermissionsMap,
  );
  const canViewJobsScreen = canAccessNavItem(
    profile,
    "immigration-tasks-jobs",
    rolePermissionsMap,
  );
  const canViewRecruitmentChip = canViewJobSeekersScreen || canViewJobsScreen;
  const [pointsCalcModalState, setPointsCalcModalState] = useState<{
    match: PointsCalculatorMatch;
    autoResult: PointsAutoBuildResult;
    includeSeeker: boolean;
  } | null>(null);

  const {
    users: staff,
    allUsers,
    visaTypes,
    nationalities,
    visaTaskContents,
    taskChecklists,
    templates,
    tasks,
    jobSeekers,
    badgeDescriptions,
    customers,
    loading,
    subscribeTasks,
    subscribeJobSeekers,
  } = useData();

  const testAccountUids = React.useMemo(() => getTestAccountUids(allUsers), [allUsers]);
  const visibleJobSeekersCount = React.useMemo(
    () => jobSeekers.filter((s: any) => canSeeTestRecord(s, testAccountUids, profile)).length,
    [jobSeekers, testAccountUids, profile],
  );

  // 업무관리 진입 -> tasks 및 jobSeekers(구직자 배지/상태 표시용) 세션 Lazy Persistent 구독 및 화면 설정
  useEffect(() => {
    firestoreReadManager.setScreen('TaskList');
    const unsubTasks = subscribeTasks();
    const unsubSeekers = subscribeJobSeekers();
    return () => {
      unsubTasks();
      unsubSeekers();
    };
  }, [subscribeTasks, subscribeJobSeekers]);

  const getWritableTemplateKey = (item: any, resolvedTemplateId?: string): string | null => {
    const matchedTemplate = findMatchingTemplateDoc(item, templates, resolvedTemplateId);

    const canonicalKey = resolveRequiredDocToTemplateKey(item, matchedTemplate);
    if (canonicalKey && isCanonicalTemplateKey(canonicalKey)) {
      const canonicalTemplateDoc = templates.find((t: any) => {
        return resolveRequiredDocToTemplateKey({}, t) === canonicalKey;
      });
      if (!canonicalTemplateDoc) return null;
      return hasUsableTemplatePdf(canonicalTemplateDoc) ? canonicalKey : null;
    }

    if (!matchedTemplate?.id) return null;
    const status = getTemplateAutoFillStatus(matchedTemplate, {
      isCanonical: false,
      hasStaffPdf: staffPdfTemplateIds.has(matchedTemplate.id),
    });
    return status === "ready" ? matchedTemplate.id : null;
  };

  const handleOpenWritableForm = (writableKey: string) => {
    if (!selectedTask) return;
    
    setCurrentApplicationTask(selectedTask);

    if (writableKey === "warrant_general") {
      setWarrantType("normal");
      setIsWarrantModalOpen(true);
    } else if (writableKey === "warrant_immigration") {
      setWarrantType("immigration");
      setIsWarrantModalOpen(true);
    } else if (writableKey === "agency_confirmation") {
      setIsAgencyConfirmationModalOpen(true);
    } else if (writableKey === "delegation_contract") {
      setIsContractModalOpen(true);
    } else if (writableKey === "residence_provider") {
      setIsResidenceProviderModalOpen(true);
    } else if (writableKey === "integrated_application") {
      setIsIntegratedApplicationModalOpen(true);
    } else {
      setBatchInitialSelectedKeys([writableKey]);
      setIsBatchDocumentModalOpen(true);
    }
  };

  const [searchTerm, setSearchTerm] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isModalFullScreen, setIsModalFullScreen] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);

  useEffect(() => {
    if (!isModalOpen) {
      setIsModalFullScreen(false);
    }
  }, [isModalOpen]);
  const [isFeeEditing, setIsFeeEditing] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [saveConfirm, setSaveConfirm] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error" | "info";
  } | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [isRecruitmentView, setIsRecruitmentView] = useState<boolean>(
    () => selectedFieldId === "recruitment",
  );
  const [filterType, setFilterType] = useState<string>(() => {
    if (selectedFieldId === "recruitment") return "all";
    const initialField = getWorkFieldById(selectedFieldId);
    return initialField ? initialField.taskType : "all";
  });
  const [recruitmentTab, setRecruitmentTab] = useState<TaskListRecruitmentTab>(
    () => selectedListTab || "jobSeeker",
  );
  const [jobsTotalCount, setJobsTotalCount] = useState<number | null>(null);

  useEffect(() => {
    if (selectedFieldId === undefined) return;
    if (selectedFieldId === "recruitment") {
      if (!canViewRecruitmentChip) {
        setIsRecruitmentView(false);
        setFilterType("all");
        onChangeFieldId?.(null);
        return;
      }
      setIsRecruitmentView(true);
      setFilterType("all");
      const requestedTab = selectedListTab ?? "jobSeeker";
      const resolvedTab: TaskListRecruitmentTab =
        requestedTab === "jobs"
          ? canViewJobsScreen
            ? "jobs"
            : "jobSeeker"
          : canViewJobSeekersScreen
            ? "jobSeeker"
            : "jobs";
      setRecruitmentTab(resolvedTab);
      return;
    }
    setIsRecruitmentView(false);
    const nextField = getWorkFieldById(selectedFieldId);
    const nextType = nextField ? nextField.taskType : "all";
    setFilterType(nextType);
  }, [
    selectedFieldId,
    selectedListTab,
    canViewRecruitmentChip,
    canViewJobSeekersScreen,
    canViewJobsScreen,
  ]);

  const handleSelectFieldChip = (fieldId: TaskListFieldSelection) => {
    if (fieldId === "recruitment") {
      if (!canViewRecruitmentChip) return;
      setIsRecruitmentView(true);
      setFilterType("all");
      const defaultTab: TaskListRecruitmentTab = canViewJobSeekersScreen
        ? "jobSeeker"
        : "jobs";
      setRecruitmentTab(defaultTab);
      onChangeListTab?.(defaultTab);
      onChangeFieldId?.("recruitment");
      return;
    }
    setIsRecruitmentView(false);
    const nextField = getWorkFieldById(fieldId);
    const nextType = nextField ? nextField.taskType : "all";
    setFilterType(nextType);
    onChangeFieldId?.(nextField ? nextField.id : null);
  };

  const handleSelectRecruitmentTab = (tab: TaskListRecruitmentTab) => {
    if (tab === "jobSeeker" && !canViewJobSeekersScreen) return;
    if (tab === "jobs" && !canViewJobsScreen) return;
    setRecruitmentTab(tab);
    onChangeListTab?.(tab);
  };
  const [activeFormTab, setActiveFormTab] = useState<TaskFormTab>("task");
  const [isJobSeekerNewlyAdded, setIsJobSeekerNewlyAdded] = useState<boolean>(false);
  const [isUnlinkSeekerConfirmOpen, setIsUnlinkSeekerConfirmOpen] = useState<boolean>(false);
  const [seekerExistingFiles, setSeekerExistingFiles] = useState<any[]>([]);
  const [deletingSeekerFileId, setDeletingSeekerFileId] = useState<string | null>(null);
  const [seekerStatusConfig, setSeekerStatusConfig] = useState<FullStatusConfig>({
    mappings: [],
    taskStatuses: [],
    seekerTypes: DEFAULT_SEEKER_TYPES,
  });
  const [isStatusConfigLoaded, setIsStatusConfigLoaded] = useState<boolean>(false);
  const seekerStatusConfigRef = useRef<FullStatusConfig>({
    mappings: [],
    taskStatuses: [],
    seekerTypes: DEFAULT_SEEKER_TYPES,
  });
  const downPaymentDateChangedRef = useRef<boolean>(false);
  const modalScrollContainerRef = useRef<HTMLDivElement>(null);
  const tabBarAnchorRef = useRef<HTMLDivElement>(null);
  const [pendingDepositRevertConfirm, setPendingDepositRevertConfirm] = useState<{
    source: "submit" | "feeOnly";
    overrideItemizedFees?: any[];
    feeOptions?: { successMessage?: string; exitFeeEditing?: boolean };
  } | null>(null);
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);

  const [showMoreCustomerInfo, setShowMoreCustomerInfo] = useState(false);
  const [requiredFieldErrors, setRequiredFieldErrors] = useState<Record<string, boolean>>({});
  const prevHasMoreCustomerRef = useRef<boolean>(false);
  const [financeCategories, setFinanceCategories] = useState<FinanceCategoriesConfig>(() =>
    getFinanceCategoriesSync(),
  );
  const [detailFeeItemId, setDetailFeeItemId] = useState<string | null>(null);
  const [isSavingFeeDetail, setIsSavingFeeDetail] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeFinanceCategories((config) => {
      setFinanceCategories(config);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!isModalOpen) {
      setDetailFeeItemId(null);
    }
  }, [isModalOpen]);

  const getAllowedFeeCategories = (feeType?: string): string[] => {
    const typeUpper = (feeType || "INCOME").toUpperCase();
    if (typeUpper === "EXPENSE" || typeUpper === "REFUND") {
      return financeCategories.expenseCategories || [];
    }
    return (financeCategories.incomeCategories || []).filter(
      (cat) => cat !== "계약금" && cat !== "잔금",
    );
  };

  const isExpensePayerMissing = (item: any): boolean =>
    item?.feeType === "EXPENSE" &&
    (!item.expensePayerType ||
      (item.expensePayerType === "EMPLOYEE" && !item.expensePayerId));

  const hasFeeItemDetail = (item: any): boolean => {
    if (!item) return false;
    const isExpense = item.feeType === "EXPENSE";
    const hasPayer = isExpense && Boolean(item.expensePayerType);
    const hasNonDefaultPayment = Boolean(
      item.paymentMethod && item.paymentMethod !== "bank_transfer",
    );
    return Boolean(
      (item.counterparty || "").trim() ||
        (item.bankAccount || "").trim() ||
        (item.memo || "").trim() ||
        hasPayer ||
        hasNonDefaultPayment,
    );
  };

  const hasMoreCustomerFields = (data: Partial<Task> | null | undefined): boolean => {
    if (!data) return false;
    const commonMore = Boolean(
      (data.customerEmail || "").trim() ||
        (data.bankName || "").trim() ||
        (data.accountNumber || "").trim() ||
        (data.customerPostalCode || "").trim() ||
        (data.customerAddress || "").trim() ||
        (data.customerAddressDetail || "").trim(),
    );
    if (commonMore) return true;
    if (data.customerType === "foreigner") {
      return Boolean(
        (data.job || "").trim() ||
          (data.workplace || "").trim() ||
          String(data.annualIncome || "").trim() ||
          (data.schoolStatus && data.schoolStatus !== "none") ||
          (data.schoolName || "").trim() ||
          (data.schoolPhoneNumber || "").trim() ||
          (data.passportIssueDate || "").trim() ||
          (data.passportExpiryDate || "").trim() ||
          (data.stayStartDate || "").trim(),
      );
    }
    return false;
  };

  const clearRequiredError = (fieldKey: string) => {
    setRequiredFieldErrors((prev) => {
      if (!prev[fieldKey]) return prev;
      const next = { ...prev };
      delete next[fieldKey];
      return next;
    });
  };

  const focusRequiredField = (
    fieldKey: string,
    tab?: TaskFormTab,
  ) => {
    setRequiredFieldErrors((prev) => ({ ...prev, [fieldKey]: true }));
    if (tab) {
      setActiveFormTab(tab);
    }
    window.setTimeout(() => {
      const el = document.getElementById(`task-field-${fieldKey}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const focusable =
          el.matches("input, select, textarea, button")
            ? (el as HTMLElement)
            : (el.querySelector("input, select, textarea, button") as HTMLElement | null);
        if (focusable && typeof focusable.focus === "function") {
          focusable.focus({ preventScroll: true });
        }
      }
    }, 80);
  };

  const ensureStatusConfigLoaded = async (): Promise<FullStatusConfig> => {
    if (isStatusConfigLoaded && seekerStatusConfigRef.current.mappings.length > 0) {
      return seekerStatusConfigRef.current;
    }
    const cfg = await getFullStatusConfig();
    if (cfg) {
      seekerStatusConfigRef.current = cfg;
      setSeekerStatusConfig(cfg);
      setIsStatusConfigLoaded(true);
      return cfg;
    }
    return seekerStatusConfigRef.current;
  };

  useEffect(() => {
    getFullStatusConfig()
      .then((cfg) => {
        if (cfg) {
          seekerStatusConfigRef.current = cfg;
          setSeekerStatusConfig(cfg);
          setIsStatusConfigLoaded(true);
        }
      })
      .catch((err) => console.warn("[TaskList] Failed to load status config:", err));
  }, []);
  const [selectedDescriptionModal, setSelectedDescriptionModal] = useState<{
    title: string;
    content: string;
  } | null>(null);
  const [selectedImage, setSelectedImage] = useState<{
    src: string;
    index: number;
    images: string[];
  } | null>(null);
  const [imageErrorIds, setImageErrorIds] = useState<Set<string>>(new Set());
  const [isResidenceProviderModalOpen, setIsResidenceProviderModalOpen] =
    useState(false);
  const [isIdentityGuarantorModalOpen, setIsIdentityGuarantorModalOpen] =
    useState(false);
  const [isCustomerSignatureModalOpen, setIsCustomerSignatureModalOpen] =
    useState(false);
  const [taskFiles, setTaskFiles] = useState<any[]>([]);
  const [customerCandidates, setCustomerCandidates] = useState<any[]>([]);
  const [isNewCustomerSelected, setIsNewCustomerSelected] = useState<boolean>(false);

  const [uploadChoiceModal, setUploadChoiceModal] = useState<{
    file: File;
    documentType: "passport" | "alien_registration_card" | "profile_image";
    docName?: string;
    existingDoc: CustomerDocument;
  } | null>(null);

  const [uploadRenameModal, setUploadRenameModal] = useState<{
    file: File;
    docName?: string;
    customName: string;
  } | null>(null);

  const [dismissPassportAlert, setDismissPassportAlert] = useState(false);
  const [dismissArcAlert, setDismissArcAlert] = useState(false);

  const [docHistoryModal, setDocHistoryModal] = useState<{
    isOpen: boolean;
    documentType: "passport" | "alien_registration_card" | "profile_image";
    docs: CustomerDocument[];
  } | null>(null);

  const [postUploadOcrModal, setPostUploadOcrModal] = useState<{
    isOpen: boolean;
    documentId: string;
    documentType: "passport" | "alien_registration_card" | "profile_image";
    driveFileId: string;
    mimeType: string;
    file?: File;
  } | null>(null);

  const [linkedDocsData, setLinkedDocsData] = useState<{
    passport?: CustomerDocument;
    profile_image?: CustomerDocument;
    alien_registration_card?: CustomerDocument;
    alien_registration_card_back?: CustomerDocument;
  }>({});

  const [passportFile, setPassportFile] = useState<File | null>(null);
  const [checklistFile, setChecklistFile] = useState<File | null>(null);

  // Visa change protection & draft-vs-customer visa mismatch confirmation states
  const isDraftOriginRef = useRef(false);
  const resolvedVisaMismatchKeyRef = useRef<string | null>(null);
  const [pendingVisaChange, setPendingVisaChange] = useState<{
    scopeLabel: string;
    plan: VisaChangePlan;
    prevTotalFee: number;
    nextTotalFee: number;
    feeDelta: number;
  } | null>(null);
  const [visaMismatchDialog, setVisaMismatchDialog] = useState<{
    mismatchKey: string;
    sourceLabel: string;
    customerName: string;
    draftVisaType: string;
    customerVisaType: string;
    targetVisaType: string;
    taskContent: string;
    plan: VisaChangePlan;
    prevTotalFee: number;
    nextTotalFee: number;
    feeDelta: number;
  } | null>(null);

  const createDefaultSeekerFormData = () => ({
    customerId: '',
    status: '등록',
    fillDate: format(new Date(), 'yyyy.MM.dd'),
    height: '',
    weight: '',
    managementNo: '',
    checklistNo: '',
    name: '',
    nameKor: '',
    registrationNumber: '',
    passportNumber: '',
    birthDate: '',
    gender: 'male',
    nationality: '',
    contact: '',
    email: '',
    maritalStatus: '',
    postalCode: '',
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
    experience: [],
    manualExperience: [],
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
    ],
    desiredJobType: '',
    workingHoursStart: '',
    workingHoursEnd: '',
    desiredJobNotes: '',
    desiredLocation: '',
    availableStartDate: '',
    desiredSalary: '',
    desiredBonus: '',
    desiredWorkDaysPerWeek: '',
    dayNightShift: '',
    shiftWorkPossible: 'Y',
    holidays: '',
    consultant: '',
    notes: '',
    accounts: [
      {
        id: 'acc-1',
        title: '',
        username: '',
        password: '',
      }
    ],
    consent: false,
    delegationDate: '',
    delegatorName: '',
    totalFee: 0,
    downPayment: 0,
    downPaymentDate: "",
    balance: 0,
    balanceDate: "",
  });

  // Simultaneous / Unified Job Seeker Registration & Edit states
  const [seekerFormData, setSeekerFormData] = useState<any>(() => createDefaultSeekerFormData());

  const extractSeekerFieldsFromTaskJobSearchInfo = (taskData?: Partial<Task> | null) => {
    const jsi = taskData?.jobSearchInfo;
    if (!jsi) return {};
    const dc = jsi.desiredJobConditions || {};
    const kl = jsi.koreanLevel || {};
    const holidaysStr = formatHolidaysObjToString(dc.holidays);
    const extracted: Record<string, any> = {};

    if (jsi.jobSeekExpiryDate || taskData?.jobSeekExpiryDate) {
      extracted.jobSeekExpiryDate = jsi.jobSeekExpiryDate || taskData?.jobSeekExpiryDate;
    }
    if (jsi.maritalStatus) extracted.maritalStatus = jsi.maritalStatus;
    if (jsi.educationLevel) extracted.educationLevel = jsi.educationLevel;
    if (jsi.finalSchoolName || taskData?.schoolName) {
      extracted.schoolName = jsi.finalSchoolName || taskData?.schoolName;
    }
    if (jsi.hasDriverLicense) extracted.hasDriverLicense = jsi.hasDriverLicense;
    if (jsi.certifications) extracted.certifications = jsi.certifications;
    if (jsi.height) extracted.height = jsi.height;
    if (jsi.weight) extracted.weight = jsi.weight;
    if (jsi.residencePeriod) extracted.residencePeriod = jsi.residencePeriod;
    if (jsi.desiredVisaType || taskData?.targetVisaType) {
      extracted.desiredVisaType = jsi.desiredVisaType || taskData?.targetVisaType;
    }
    if (kl.topik) extracted.topikLevel = kl.topik;
    if (kl.kiip) extracted.kiipLevel = kl.kiip;
    if (kl.general) extracted.koreanEvaluation = kl.general;
    if (dc.desiredJobType) extracted.desiredJobType = dc.desiredJobType;
    if (dc.workingHoursStart) extracted.workingHoursStart = dc.workingHoursStart;
    if (dc.workingHoursEnd) extracted.workingHoursEnd = dc.workingHoursEnd;
    if (holidaysStr) extracted.holidays = holidaysStr;
    if (dc.desiredWorkArea) extracted.desiredLocation = dc.desiredWorkArea;
    if ((dc as any).availableStartDate) extracted.availableStartDate = (dc as any).availableStartDate;
    if (dc.desiredSalary) extracted.desiredSalary = dc.desiredSalary;
    if (dc.desiredBonus) extracted.desiredBonus = dc.desiredBonus;
    if (dc.workDaysPerWeek) extracted.desiredWorkDaysPerWeek = dc.workDaysPerWeek;
    if (dc.dayNightShift) extracted.dayNightShift = dc.dayNightShift;
    if (dc.rotationShift) {
      extracted.shiftWorkPossible = dc.rotationShift === 'possible' ? 'possible' : 'impossible';
    }
    if (jsi.specialNotes) extracted.notes = jsi.specialNotes;
    if (Array.isArray(jsi.accounts) && jsi.accounts.length > 0) {
      extracted.accounts = jsi.accounts;
    }
    if (jsi.consent !== undefined) extracted.consent = Boolean(jsi.consent);
    if (jsi.delegationDate) extracted.delegationDate = jsi.delegationDate;
    if (jsi.delegatorName) extracted.delegatorName = jsi.delegatorName;

    return extracted;
  };

  const populateSeekerFormFromDoc = (seekerData: any, fallbackTask?: Partial<Task> | null) => {
    const base = createDefaultSeekerFormData();
    const seekerJsi = seekerData?.jobSearchInfo || {};
    const taskJsi = fallbackTask?.jobSearchInfo || {};
    const seekerDc = seekerJsi.desiredJobConditions || {};
    const taskDc = taskJsi.desiredJobConditions || {};

    const prevWorkplaces = Array.isArray(seekerData.prevWorkplaces) && seekerData.prevWorkplaces.length > 0
      ? seekerData.prevWorkplaces
      : base.prevWorkplaces;
    const accounts = Array.isArray(seekerData.accounts) && seekerData.accounts.length > 0
      ? seekerData.accounts
      : (Array.isArray(taskJsi.accounts) && taskJsi.accounts.length > 0 ? taskJsi.accounts : base.accounts);

    const resolvedDesiredJobType =
      seekerData.desiredJobType ||
      seekerDc.desiredJobType ||
      taskDc.desiredJobType ||
      '';
    const resolvedWorkingHoursStart =
      seekerData.workingHoursStart ||
      seekerDc.workingHoursStart ||
      taskDc.workingHoursStart ||
      '';
    const resolvedWorkingHoursEnd =
      seekerData.workingHoursEnd ||
      seekerDc.workingHoursEnd ||
      taskDc.workingHoursEnd ||
      '';
    const resolvedHolidays =
      (typeof seekerData.holidays === 'string' && seekerData.holidays.trim() ? seekerData.holidays : '') ||
      formatHolidaysObjToString(seekerDc.holidays) ||
      formatHolidaysObjToString(taskDc.holidays) ||
      '';
    const resolvedKoreanEvaluation =
      seekerData.koreanEvaluation ||
      seekerJsi.koreanLevel?.general ||
      taskJsi.koreanLevel?.general ||
      '';
    const resolvedConsent = Boolean(
      seekerData.consent || seekerJsi.consent || taskJsi.consent
    );
    const resolvedDelegationDate =
      seekerData.delegationDate ||
      seekerJsi.delegationDate ||
      taskJsi.delegationDate ||
      '';
    const resolvedDelegatorName =
      seekerData.delegatorName ||
      seekerJsi.delegatorName ||
      taskJsi.delegatorName ||
      '';

    return {
      ...base,
      ...seekerData,
      id: seekerData.id,
      status: seekerData.status || '등록',
      prevWorkplaces,
      accounts,
      experience: Array.isArray(seekerData.experience) ? seekerData.experience : [],
      manualExperience: Array.isArray(seekerData.manualExperience) ? seekerData.manualExperience : [],
      desiredJobType: resolvedDesiredJobType,
      workingHoursStart: resolvedWorkingHoursStart,
      workingHoursEnd: resolvedWorkingHoursEnd,
      holidays: resolvedHolidays,
      koreanEvaluation: resolvedKoreanEvaluation,
      annualIncome: seekerData.annualIncome || fallbackTask?.annualIncome || '',
      annualIncomePrevYear2: seekerData.annualIncomePrevYear2 || fallbackTask?.annualIncomePrevYear2 || '',
      consent: resolvedConsent,
      delegationDate: resolvedDelegationDate,
      delegatorName: resolvedDelegatorName,
    };
  };

  const handleDeleteSeekerFile = async (fileRecord: any) => {
    const targetId = fileRecord?.id || fileRecord?.driveFileId;
    if (!targetId || deletingSeekerFileId) return;
    setDeletingSeekerFileId(targetId);
    try {
      if (fileRecord.id) {
        await removeUnifiedFile(fileRecord.id);
      }
      setSeekerExistingFiles((prev) =>
        prev.filter((f) => (f.id || f.driveFileId) !== targetId),
      );
      setToast({ message: "구직자 첨부파일이 삭제되었습니다.", type: "success" });
    } catch (err) {
      console.error("[TaskList] Failed to delete seeker file:", err);
      setToast({ message: "첨부파일 삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setDeletingSeekerFileId(null);
    }
  };

  const findLinkedJobSeekerForTask = (task: Task) => {
    const seekerId = (task as any).foreignJobSeekerId || (task as any).jobSeekerId;
    if (seekerId) {
      const byId = jobSeekers.find((s: any) => s.id === seekerId);
      if (byId) return byId;
    }
    if (task.managementNo) {
      const byMgmt = jobSeekers.find((s: any) => s.managementNo === task.managementNo);
      if (byMgmt) return byMgmt;
    }
    if (task.customerId) {
      const byCust = jobSeekers.find((s: any) => s.customerId === task.customerId);
      if (byCust) return byCust;
    }
    return null;
  };

  const [isChecklistOcrModalOpen, setIsChecklistOcrModalOpen] = useState(false);
  const [postcodeTarget, setPostcodeTarget] = useState<any>(null);

  const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
  const [arcFrontFile, setArcFrontFile] = useState<File | null>(null);
  const [arcBackFile, setArcBackFile] = useState<File | null>(null);
  const [arcFile, setArcFile] = useState<File | null>(null);
  const [commonFiles, setCommonFiles] = useState<File[]>([]);
  const [additionalFiles, setAdditionalFiles] = useState<{ file: File; name: string }[]>([]);
  const [isOcrAnalyzing, setIsOcrAnalyzing] = useState(false);
  const [ocrStep, setOcrStep] = useState("");
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrResult, setOcrResult] = useState<any>(null);
  const [ocrDocumentType, setOcrDocumentType] = useState<"passport" | "alien_registration_card">("passport");
  const [showOcrReview, setShowOcrReview] = useState(false);
  const [showResidenceCardModal, setShowResidenceCardModal] = useState(false);
  const [frontStatus, setFrontStatus] = useState<any>("idle");
  const [backStatus, setBackStatus] = useState<any>("idle");
  const [residenceCardGroupId, setResidenceCardGroupId] = useState<string | null>(null);

  useEffect(() => {
    if (!showResidenceCardModal) {
      setResidenceCardGroupId(null);
    }
  }, [showResidenceCardModal]);

  const [failedTaskUploads, setFailedTaskUploads] = useState<
    { file: File; docName?: string; message: string }[]
  >([]);

  useEffect(() => {
    if (!isModalOpen) {
      setShowResidenceCardModal(false);
      setFailedTaskUploads([]);
      if (ocrAbortControllerRef.current) {
        ocrAbortControllerRef.current.abort();
        ocrAbortControllerRef.current = null;
      }
      setIsOcrAnalyzing(false);
      setOcrAbortController(null);
      setPostUploadOcrModal(null);
      lastPassportAutoOcrFileKeyRef.current = null;
    }
  }, [isModalOpen]);

  const [ocrAbortController, setOcrAbortController] = useState<AbortController | null>(null);
  const ocrAbortControllerRef = useRef<AbortController | null>(null);
  const lastPassportAutoOcrFileKeyRef = useRef<string | null>(null);

  // Temporary Passport OCR Nationality and Gender Resolution State
  const [ocrNationalityCandidates, setOcrNationalityCandidates] = useState<OcrNationalityCandidate[]>([]);
  const [ocrNationalityStatus, setOcrNationalityStatus] = useState<"idle" | "invalid" | "no_match" | "single" | "multiple">("idle");
  const [ocrSelectedNationalityId, setOcrSelectedNationalityId] = useState<string | null>(null);
  const [ocrResolvedGender, setOcrResolvedGender] = useState<"male" | "female" | null>(null);
  const [ocrFields, setOcrFields] = useState<OcrFieldReview[]>([]);
  const [ocrEditedValues, setOcrEditedValues] = useState<Record<string, string>>({});
  const ocrEditedValuesRef = useRef<Record<string, string>>({});
  const passportOcrBaselineRef = useRef<Record<string, string>>({});

  useEffect(() => {
    ocrEditedValuesRef.current = ocrEditedValues;
  }, [ocrEditedValues]);

  const resolveOcrNationality = (rawVal: string) => {
    const normalized = rawVal ? rawVal.trim().toUpperCase() : "";
    if (!normalized || !/^[A-Z]{3}$/.test(normalized)) {
      setOcrNationalityCandidates([]);
      setOcrSelectedNationalityId(null);
      setOcrNationalityStatus("invalid");
      return;
    }

    const matches = findNationalitiesByMrzCode(normalized, nationalities);
    if (matches.length === 0) {
      setOcrNationalityCandidates([]);
      setOcrSelectedNationalityId(null);
      setOcrNationalityStatus("no_match");
    } else if (matches.length === 1) {
      setOcrNationalityCandidates(matches);
      setOcrSelectedNationalityId(matches[0].id);
      setOcrNationalityStatus("single");
    } else {
      setOcrNationalityCandidates(matches);
      setOcrSelectedNationalityId(prevId => {
        if (prevId && matches.some(m => m.id === prevId)) {
          return prevId;
        }
        return null;
      });
      setOcrNationalityStatus("multiple");
    }
  };

  const resolveOcrGender = (rawSex: string) => {
    const resolved = resolveGenderFromMrz(rawSex);
    setOcrResolvedGender(resolved);
  };

  const handleNationalityChange = (val: string, selectedOption?: { value: string; label: string; id?: string }) => {
    const nextVal = val === "기타" ? "기타" : val;
    let nextId: string | undefined = undefined;

    if (selectedOption) {
      if (selectedOption.id) {
        nextId = selectedOption.id;
      } else {
        // Name-only selection: search by exact name match
        const matches = nationalities.filter(n => n.name === nextVal);
        if (nextVal && nextVal !== "기타" && matches.length === 1) {
          nextId = matches[0].id;
        } else {
          nextId = undefined;
        }
      }
    } else {
      // Free-text typing/editing: immediately clear the ID
      nextId = undefined;
    }

    setFormData(prev => ({
      ...prev,
      nationality: nextVal,
      nationalityId: nextId
    }));
  };

  const clearOcrTemporaryState = () => {
    setOcrNationalityCandidates([]);
    setOcrSelectedNationalityId(null);
    setOcrNationalityStatus("idle");
    setOcrResolvedGender(null);
    setOcrFields([]);
    setOcrEditedValues({});
  };

  const [alienRegistrationCardFile, setAlienRegistrationCardFile] = useState<File | null>(null);

  const [pendingFiles, setPendingFiles] = useState<
    {
      name: string;
      size: number;
      type: string;
      data: string;
      driveFileId?: string;
      driveFolderId?: string;
      webViewLink?: string;
    }[]
  >([]);
  const [pendingLocalTaskFiles, setPendingLocalTaskFiles] = useState<
    {
      id: string;
      file: File;
      docName?: string;
      name: string;
      size: number;
      type: string;
      category: string;
      registerAsLatestDocType?: "passport" | "alien_registration_card" | "profile_image";
    }[]
  >([]);
  const [pendingResidenceCardFiles, setPendingResidenceCardFiles] = useState<
    {
      id: string;
      file: File;
      docName: string;
      side: "front" | "back" | "both";
      cardType:
        | "alien_registration_card_blue"
        | "overseas_korean_resident_card_yellow"
        | "permanent_resident_card_green";
      documentGroupId: string;
    }[]
  >([]);
  const [currentDriveFolderId, setCurrentDriveFolderId] = useState<
    string | null
  >(null);
  const [isUploading, setIsUploading] = useState(false);
  const [saveUploadProgress, setSaveUploadProgress] = useState(0);
  const [saveHasFiles, setSaveHasFiles] = useState(false);
  const [saveFailedFiles, setSaveFailedFiles] = useState<FailedUploadFile[]>([]);
  const isSavingRef = useRef(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);
  const [fileToDelete, setFileToDelete] = useState<{
    id: string;
    index?: number;
    warningMessage?: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState("");
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  const [
    isIntegratedApplicationModalOpen,
    setIsIntegratedApplicationModalOpen,
  ] = useState(false);
  const [isWarrantModalOpen, setIsWarrantModalOpen] = useState(false);
  const [isAgencyConfirmationModalOpen, setIsAgencyConfirmationModalOpen] =
    useState(false);
  const [isAgencyReceiptLedgerModalOpen, setIsAgencyReceiptLedgerModalOpen] =
    useState(false);
  const [isBatchDocumentModalOpen, setIsBatchDocumentModalOpen] =
    useState(false);
  const [batchInitialSelectedKeys, setBatchInitialSelectedKeys] = useState<string[] | null>(null);
  const [staffPdfTemplateIds, setStaffPdfTemplateIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!selectedTask?.id || !Array.isArray(templates) || templates.length === 0) return;
    let cancelled = false;
    const nonCanonicalIds = templates
      .filter((t: any) => t?.id && !isCanonicalTemplateKey(resolveRequiredDocToTemplateKey({}, t)))
      .map((t: any) => t.id as string);
    if (nonCanonicalIds.length === 0) return;
    loadStaffPdfTemplateIdSet(nonCanonicalIds).then((set) => {
      if (!cancelled) setStaffPdfTemplateIds(set);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedTask?.id, templates]);
  const [warrantType, setWarrantType] = useState<"normal" | "immigration">(
    "normal",
  );
  const [currentApplicationTask, setCurrentApplicationTask] =
    useState<Task | null>(null);
  const [isDocumentViewerOpen, setIsDocumentViewerOpen] = useState(false);
  const [previewPhotoData, setPreviewPhotoData] = useState<{ url: string; title?: string; subtitle?: string } | null>(null);
  const uploadAbortControllerRef = useRef<AbortController | null>(null);

  const handleOpenTaskPhotoPreview = async (task: Task) => {
    let photoUrl = (task as any).customerPhotoUrl || (task as any).photoUrl || "";

    if (!photoUrl && customers.length > 0) {
      const matched = customers.find(c =>
        (task.customerId && c.id === task.customerId) ||
        (task.customerName && c.name === task.customerName) ||
        (task.customerNameKor && (c.nameKor === task.customerNameKor || c.name === task.customerNameKor))
      );
      if (matched?.photoUrl) {
        photoUrl = matched.photoUrl;
      }
    }

    if (!photoUrl) {
      try {
        const seekerId = (task as any).foreignJobSeekerId || task.jobSeekerId;
        if (seekerId) {
          const sDoc = await getDoc(doc(db, "foreign_job_seekers", seekerId));
          if (sDoc.exists() && sDoc.data()?.photoUrl) {
            photoUrl = sDoc.data()?.photoUrl;
          }
        }
        if (!photoUrl && task.customerId) {
          const qC = query(collection(db, "foreign_job_seekers"), where("customerId", "==", task.customerId));
          const snap = await getDocs(qC);
          if (!snap.empty && snap.docs[0].data()?.photoUrl) {
            photoUrl = snap.docs[0].data().photoUrl;
          }
        }
        if (!photoUrl && task.customerName) {
          const qN = query(collection(db, "foreign_job_seekers"), where("name", "==", task.customerName.trim()));
          const snap = await getDocs(qN);
          if (!snap.empty && snap.docs[0].data()?.photoUrl) {
            photoUrl = snap.docs[0].data().photoUrl;
          }
        }
      } catch (err) {
        console.warn("Failed to fetch job seeker photoUrl:", err);
      }
    }

    // Search task_files for profile photo file (표준규격사진, 프로필사진, 증명사진, 여권사진)
    if (!photoUrl && (task.id || task.customerId)) {
      try {
        const qFiles = query(
          collection(db, "task_files"),
          where("taskId", "==", task.id)
        );
        const snap = await getDocs(qFiles);
        snap.forEach(fDoc => {
          const data = fDoc.data();
          if (data?.status === "archived" || data?.isArchived === true) return;
          const fname = data.name || data.fileName || "";
          const cat = data.category || "";
          const isPhoto =
            cat === "프로필사진" ||
            cat === "표준규격사진" ||
            fname.includes("표준규격사진") ||
            fname.includes("프로필") ||
            fname.includes("증명사진") ||
            fname.includes("여권 사진") ||
            fname.includes("여권사진");
          
          if (isPhoto && (data.driveFileId || data.webViewLink || data.url)) {
            photoUrl = data.driveFileId
              ? `/api/drive-action?action=GET_IMAGE&fileId=${data.driveFileId}`
              : data.webViewLink || data.url;
          }
        });
      } catch (err) {
        console.warn("Failed to fetch profile photo file:", err);
      }
    }

    const displayName = getTaskCustomerDisplayName(task, customers);
    const subtitle =
      task.customerName &&
      task.customerNameKor &&
      task.customerName !== task.customerNameKor
        ? `${displayName} (${task.customerName})`
        : displayName;

    // Gather all documents linked to this task / customer / job seeker so the user can swipe/navigate through them
    let linkedFiles: any[] = [];
    try {
      linkedFiles = await getUnifiedFiles({
        taskId: task.id,
        customerId: task.customerId,
        jobSeekerId: (task as any).foreignJobSeekerId || task.jobSeekerId,
      });
    } catch (err) {
      console.warn("Failed to load linked files for preview:", err);
    }

    const items: SortablePreviewItem[] = linkedFiles
      .filter(
        (f) =>
          f &&
          f.status !== "archived" &&
          f.isArchived !== true &&
          (f.driveFileId || f.webViewLink || f.url || f.data)
      )
      .map((f) => toPreviewItemFromFile(f));

    if (photoUrl) {
      const hasPhotoItem = items.some((it) => {
        const lower = (it.name || it.category || "").toLowerCase();
        return (
          lower.includes("프로필") ||
          lower.includes("증명사진") ||
          lower.includes("표준규격사진") ||
          lower.includes("여권사진") ||
          lower.includes("여권 사진") ||
          (it.url && it.url === photoUrl) ||
          (it.driveFileId && photoUrl.includes(it.driveFileId))
        );
      });
      if (!hasPhotoItem) {
        items.unshift(
          toPreviewItemFromFile(
            {
              key: `profile-photo:${task.id}`,
              name: `${displayName} 프로필 사진`,
              subtitle: subtitle !== displayName ? subtitle : undefined,
              url: photoUrl,
              category: "프로필사진",
              mimeType: "image/jpeg",
            }
          )
        );
      }
    }

    if (items.length > 0) {
      // Sorted: 프로필 사진 > 체크리스트 > 외국인등록증 > 여권 > 추가 첨부
      // Start at the profile photo if present, otherwise first sorted item
      openCustomerDocumentPreview(items, 0);
    } else {
      setToast({ message: "등록된 프로필 사진이 없습니다.", type: "info" });
    }
  };

  const cancelUpload = () => {
    if (uploadAbortControllerRef.current) {
      uploadAbortControllerRef.current.abort();
      uploadAbortControllerRef.current = null;
      setIsUploading(false);
      setUploadProgress(0);
      setUploadStatusText("");
      setToast({ message: "업로드가 취소되었습니다.", type: "info" });
    }
  };
  const [isSaving, setIsSaving] = useState(false);
  const [editingFileId, setEditingFileId] = useState<string | null>(null);
  const [editingFileName, setEditingFileName] = useState<string>("");

  const handleDriveSync = async () => {
    if (isSyncingDrive || !selectedTask) return;
    setIsSyncingDrive(true);
    let successCount = 0;
    let addedFiles: string[] = [];
    let deletedFiles: string[] = [];
    let renamedFiles: string[] = [];
    let errorMsgs: string[] = [];

    try {
      const customerId = selectedTask.customerId || formData.customerId || "";
      const jobSeekerId = selectedTask.jobSeekerId || (selectedTask as any).foreignJobSeekerId || formData.jobSeekerId || "";
      const managementNo = selectedTask.managementNo || formData.managementNo || "";
      const taskId = selectedTask.id;

      const context = {
        customerId,
        jobSeekerId,
        taskId,
        managementNo
      };

      // 1. Sync Task Folder
      if (selectedTask.driveFolderId) {
        try {
          const res = await reconcileDriveFolder(
            selectedTask.driveFolderId,
            "TASK",
            context
          );
          addedFiles.push(...res.added);
          deletedFiles.push(...res.deleted);
          renamedFiles.push(...res.renamed);
          errorMsgs.push(...res.errors);
        } catch (err: any) {
          console.error("Task drive sync error:", err);
          errorMsgs.push(`업무 폴더 동기화 실패: ${err.message}`);
        }
      }

      // 2. Sync Customer Common Folders (if customerId is present)
      if (customerId) {
        try {
          const custFolders = await ensureCustomerFolder(customerId, selectedTask.customerName || formData.customerName || "고객");
          if (custFolders?.subfolders) {
            const syncedFolderIds = new Set<string>();
            const subfolderEntries: Array<{ id: string; category: string }> = [
              { id: custFolders.subfolders.common, category: "공통서류" },
              { id: custFolders.subfolders.passport, category: "여권" },
              { id: custFolders.subfolders.alien_registration_card, category: "외국인등록증" },
              { id: custFolders.subfolders.etc, category: "기타" },
            ];

            for (const item of subfolderEntries) {
              if (item.id && !syncedFolderIds.has(item.id)) {
                syncedFolderIds.add(item.id);
                const res = await reconcileDriveFolder(
                  item.id,
                  "CUSTOMER",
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
          console.error("Customer folders drive sync error:", err);
          errorMsgs.push(`고객 공통폴더 동기화 실패: ${err.message}`);
        }
      }

      let summaryText = "구글 드라이브 동기화가 완료되었습니다.\n";
      if (addedFiles.length > 0) {
        summaryText += `\n📥 새로 감지되어 추가된 파일 (${addedFiles.length}개):\n- ${addedFiles.join("\n- ")}`;
      }
      if (deletedFiles.length > 0) {
        summaryText += `\n\n⚠️ 드라이브에서 직접 삭제/이동된 파일 (${deletedFiles.length}개)을 감지하고 상태를 '삭제됨'으로 조정했습니다:\n- ${deletedFiles.join("\n- ")}`;
      }
      if (renamedFiles.length > 0) {
        summaryText += `\n\n✏️ 이름이 변경된 파일 (${renamedFiles.length}개)의 파일명을 최신으로 갱신했습니다:\n- ${renamedFiles.join("\n- ")}`;
      }
      if (addedFiles.length === 0 && deletedFiles.length === 0 && renamedFiles.length === 0) {
        summaryText += "\n변경사항이 없습니다. 모든 파일이 구글 드라이브와 완벽하게 일치합니다.";
      }
      if (errorMsgs.length > 0) {
        summaryText += `\n\n⚠️ 일부 경고/오류가 있습니다:\n- ${errorMsgs.join("\n- ")}`;
      }

      alert(summaryText);
    } catch (e: any) {
      console.error("Drive Sync Handler Error:", e);
      alert(`동기화 중 오류가 발생했습니다: ${e.message}`);
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const [transferMessage, setTransferMessage] = useState("");
  const [selectedTransferStaffId, setSelectedTransferStaffId] = useState("");
  const [expandedReqGroups, setExpandedReqGroups] = useState<Set<string>>(new Set());

  const allTaskContents = React.useMemo(() => {
    const contents: string[] = [];
    const seen = new Set<string>();

    const addIfUnique = (content: string) => {
      if (content && !seen.has(content)) {
        seen.add(content);
        contents.push(content);
      }
    };

    // 1. Add from visaTaskContents (Firestore)
    visaTaskContents.forEach((item) => addIfUnique(item.content));

    // 2. If Firestore list is empty, use the hardcoded default list
    if (visaTaskContents.length === 0) {
      VISA_TASK_CONTENTS.forEach((content) => addIfUnique(content));
    }

    // 3. Add from taskChecklists (Firestore)
    taskChecklists.forEach((c) => addIfUnique(c.taskContent));

    // 4. Always append "기타" at the end (without modifying Firestore visa_task_contents or duplicating)
    addIfUnique(OTHER_TASK_CONTENT);

    return contents;
  }, [visaTaskContents, taskChecklists]);

  const findChecklistWithFallback = (
    content: string,
    visaCode: string | undefined,
  ) =>
    findChecklistWithFallbackUtil(taskChecklists, content, visaCode, visaTypes);

  const getAutoFeeForState = (
    mainTaskContent: string | undefined,
    mainVisaType: string | undefined,
    mainTargetVisaType: string | undefined,
    additionalTasks: any[] | undefined
  ) => {
    let total = 0;

    if (!isOtherTaskContent(mainTaskContent)) {
      const mainVisaCode = resolveChecklistVisaCode(
        mainTaskContent,
        mainVisaType,
        mainTargetVisaType,
      );
      const mainChecklist = findChecklistWithFallback(mainTaskContent || "", mainVisaCode);
      if (mainChecklist?.defaultFee !== undefined) {
        total += mainChecklist.defaultFee;
      }
    }

    if (additionalTasks && additionalTasks.length > 0) {
      additionalTasks.forEach(subTask => {
        if (isOtherTaskContent(subTask.taskContent)) return;
        const subVisaCode = resolveChecklistVisaCode(
          subTask.taskContent,
          mainVisaType,
          subTask.targetVisaType,
        );
        const subChecklist = findChecklistWithFallback(subTask.taskContent || "", subVisaCode);
        if (subChecklist?.defaultFee !== undefined) {
          total += subChecklist.defaultFee;
        }
      });
    }

    return total;
  };

  const calculateFeeUpdate = (
    oldTaskContent: string | undefined,
    oldVisaType: string | undefined,
    oldTargetVisaType: string | undefined,
    oldAdditionalTasks: any[] | undefined,
    newTaskContent: string | undefined,
    newVisaType: string | undefined,
    newTargetVisaType: string | undefined,
    newAdditionalTasks: any[] | undefined,
    currentTotalFee: number | undefined,
    downPayment: number | undefined
  ) => {
    const oldAutoFee = getAutoFeeForState(oldTaskContent, oldVisaType, oldTargetVisaType, oldAdditionalTasks);
    const newAutoFee = getAutoFeeForState(newTaskContent, newVisaType, newTargetVisaType, newAdditionalTasks);
    
    const delta = newAutoFee - oldAutoFee;
    if (delta !== 0) {
      const newTotalFee = Math.max(0, (currentTotalFee || 0) + delta);
      return {
        totalFee: newTotalFee,
        balance: newTotalFee - (downPayment || 0)
      };
    }
    return {};
  };

  const getVisaDisplayLabel = (code: string | undefined) => {
    if (!code || !code.trim()) return "미지정";
    const matched = visaTypes.find((v) => v.code === code);
    return matched ? matched.name : code;
  };

  const applyCommittedVisaChangePlan = (plan: VisaChangePlan) => {
    if (plan.isBlocked) return;

    setFormData((prev) => {
      if (plan.scope === "current") {
        const nextVisa = plan.nextVisa;
        const mainEval = plan.mainEvaluation;
        const nextAdd = prev.additionalTasks
          ? prev.additionalTasks.map((subTask, idx) => {
              const subEval = plan.subEvaluations.find(
                (item) => item.subTaskIndex === idx,
              );
              if (
                !subEval ||
                subEval.transition.isSameChecklist ||
                !subEval.transition.nextChecklist
              ) {
                return subTask;
              }
              return {
                ...subTask,
                requirements: cloneChecklistItems(
                  subEval.transition.nextChecklist.requirements,
                ),
                requiredDocuments: cloneChecklistItems(
                  subEval.transition.nextChecklist.requiredDocuments,
                ),
                checklistProgress: {
                  requirements: [],
                  requiredDocuments: [],
                },
              };
            })
          : prev.additionalTasks;

        const feeUpdate = calculateFeeUpdate(
          prev.taskContent,
          prev.visaType,
          prev.targetVisaType,
          prev.additionalTasks,
          prev.taskContent,
          nextVisa,
          prev.targetVisaType,
          nextAdd,
          prev.totalFee,
          prev.downPayment,
        );

        const shouldUpdateMainChecklist = Boolean(
          mainEval &&
            mainEval.transition.checklistChanged &&
            mainEval.transition.nextChecklist,
        );

        return {
          ...prev,
          visaType: nextVisa,
          ...(shouldUpdateMainChecklist && mainEval?.transition.nextChecklist
            ? {
                requirements: cloneChecklistItems(
                  mainEval.transition.nextChecklist.requirements,
                ),
                requiredDocuments: cloneChecklistItems(
                  mainEval.transition.nextChecklist.requiredDocuments,
                ),
                checklistProgress: {
                  requirements: [],
                  requiredDocuments: [],
                },
              }
            : {}),
          ...(nextAdd !== undefined ? { additionalTasks: nextAdd } : {}),
          ...feeUpdate,
        };
      }

      if (plan.scope === "target") {
        const nextVisa = plan.nextVisa;
        const mainEval = plan.mainEvaluation;
        const feeUpdate = calculateFeeUpdate(
          prev.taskContent,
          prev.visaType,
          prev.targetVisaType,
          prev.additionalTasks,
          prev.taskContent,
          prev.visaType,
          nextVisa,
          prev.additionalTasks,
          prev.totalFee,
          prev.downPayment,
        );

        const shouldUpdateMainChecklist = Boolean(
          mainEval &&
            mainEval.transition.checklistChanged &&
            mainEval.transition.nextChecklist,
        );

        return {
          ...prev,
          targetVisaType: nextVisa,
          ...(shouldUpdateMainChecklist && mainEval?.transition.nextChecklist
            ? {
                requirements: cloneChecklistItems(
                  mainEval.transition.nextChecklist.requirements,
                ),
                requiredDocuments: cloneChecklistItems(
                  mainEval.transition.nextChecklist.requiredDocuments,
                ),
                checklistProgress: {
                  requirements: [],
                  requiredDocuments: [],
                },
              }
            : {}),
          ...feeUpdate,
        };
      }

      const idx = plan.subTaskIndex ?? -1;
      const existingAdd = prev.additionalTasks || [];
      if (idx < 0 || idx >= existingAdd.length) return prev;

      const subEval = plan.subEvaluations.find(
        (item) => item.subTaskIndex === idx,
      );
      const shouldUpdateSubChecklist = Boolean(
        subEval &&
          subEval.transition.checklistChanged &&
          subEval.transition.nextChecklist,
      );

      const newAdd = [...existingAdd];
      const currentSub = newAdd[idx];
      newAdd[idx] =
        shouldUpdateSubChecklist && subEval?.transition.nextChecklist
          ? {
              ...currentSub,
              targetVisaType: plan.nextVisa,
              requirements: cloneChecklistItems(
                subEval.transition.nextChecklist.requirements,
              ),
              requiredDocuments: cloneChecklistItems(
                subEval.transition.nextChecklist.requiredDocuments,
              ),
              checklistProgress: {
                requirements: [],
                requiredDocuments: [],
              },
            }
          : {
              ...currentSub,
              targetVisaType: plan.nextVisa,
            };

      const feeUpdate = calculateFeeUpdate(
        prev.taskContent,
        prev.visaType,
        prev.targetVisaType,
        prev.additionalTasks,
        prev.taskContent,
        prev.visaType,
        prev.targetVisaType,
        newAdd,
        prev.totalFee,
        prev.downPayment,
      );

      return {
        ...prev,
        additionalTasks: newAdd,
        ...feeUpdate,
      };
    });
  };

  const requestVisaChange = (
    scope: "current" | "target" | "subTaskTarget",
    rawVal: string,
    subTaskIndex?: number,
  ) => {
    const nextVisa = (rawVal || "").trim();
    const prevVisa =
      scope === "current"
        ? (formData.visaType || "").trim()
        : scope === "target"
          ? (formData.targetVisaType || "").trim()
          : (formData.additionalTasks?.[subTaskIndex ?? -1]?.targetVisaType || "").trim();

    if (nextVisa === prevVisa) return;
    if (
      scope === "subTaskTarget" &&
      (subTaskIndex === undefined || !formData.additionalTasks?.[subTaskIndex])
    ) {
      return;
    }

    const plan = evaluateVisaChangePlan({
      scope,
      subTaskIndex,
      taskChecklists,
      visaTypes,
      mainTaskType: formData.type,
      mainTaskContent: formData.taskContent,
      prevVisaType: formData.visaType,
      prevTargetVisaType: formData.targetVisaType,
      nextVisa,
      mainRequirements: formData.requirements,
      mainRequiredDocuments: formData.requiredDocuments,
      mainProgress: formData.checklistProgress,
      additionalTasks: formData.additionalTasks,
      isExistingTask: Boolean(selectedTask),
    });

    const previewAdd =
      scope === "subTaskTarget" && subTaskIndex !== undefined
        ? (formData.additionalTasks || []).map((st, i) =>
            i === subTaskIndex ? { ...st, targetVisaType: nextVisa } : st,
          )
        : formData.additionalTasks;

    const feeUpdate = calculateFeeUpdate(
      formData.taskContent,
      formData.visaType,
      formData.targetVisaType,
      formData.additionalTasks,
      formData.taskContent,
      scope === "current" ? nextVisa : formData.visaType,
      scope === "target" ? nextVisa : formData.targetVisaType,
      previewAdd,
      formData.totalFee,
      formData.downPayment,
    );
    const prevTotalFee = formData.totalFee || 0;
    const nextTotalFee =
      feeUpdate.totalFee !== undefined ? feeUpdate.totalFee : prevTotalFee;

    const scopeLabel =
      scope === "current"
        ? "현재 체류자격"
        : scope === "target"
          ? "희망 체류자격"
          : `추가 업무 #${(subTaskIndex ?? 0) + 1} 희망 체류자격`;

    if (plan.isBlocked || plan.needsConfirmation) {
      setPendingVisaChange({
        scopeLabel,
        plan,
        prevTotalFee,
        nextTotalFee,
        feeDelta: nextTotalFee - prevTotalFee,
      });
      return;
    }

    applyCommittedVisaChangePlan(plan);
  };

  const openCustomerVisaMismatchDialog = (params: {
    sourceLabel: string;
    customerId?: string;
    customerName: string;
    currentForm: Partial<Task>;
    incomingVisaType: string;
  }) => {
    const draftVisa = (params.currentForm.visaType || "").trim();
    const customerVisa = (params.incomingVisaType || "").trim();
    if (
      !hasDraftCustomerVisaMismatch({
        isDraftOrigin: isDraftOriginRef.current,
        isExistingTask: Boolean(selectedTask),
        currentVisaType: draftVisa,
        incomingVisaType: customerVisa,
      })
    ) {
      return;
    }

    const mismatchKey = `${params.customerId || params.customerName || "customer"}::${draftVisa}::${customerVisa}`;
    if (resolvedVisaMismatchKeyRef.current === mismatchKey) {
      return;
    }

    const plan = evaluateVisaChangePlan({
      scope: "current",
      taskChecklists,
      visaTypes,
      mainTaskType: params.currentForm.type,
      mainTaskContent: params.currentForm.taskContent,
      prevVisaType: draftVisa,
      prevTargetVisaType: params.currentForm.targetVisaType,
      nextVisa: customerVisa,
      mainRequirements: params.currentForm.requirements,
      mainRequiredDocuments: params.currentForm.requiredDocuments,
      mainProgress: params.currentForm.checklistProgress,
      additionalTasks: params.currentForm.additionalTasks,
      isExistingTask: false,
    });

    const feeUpdate = calculateFeeUpdate(
      params.currentForm.taskContent,
      draftVisa,
      params.currentForm.targetVisaType,
      params.currentForm.additionalTasks,
      params.currentForm.taskContent,
      customerVisa,
      params.currentForm.targetVisaType,
      params.currentForm.additionalTasks,
      params.currentForm.totalFee,
      params.currentForm.downPayment,
    );
    const prevTotalFee = params.currentForm.totalFee || 0;
    const nextTotalFee =
      feeUpdate.totalFee !== undefined ? feeUpdate.totalFee : prevTotalFee;

    setVisaMismatchDialog((prevDialog) => {
      if (prevDialog && prevDialog.mismatchKey === mismatchKey) {
        return prevDialog;
      }
      return {
        mismatchKey,
        sourceLabel: params.sourceLabel,
        customerName: params.customerName || "연결된 고객",
        draftVisaType: draftVisa,
        customerVisaType: customerVisa,
        targetVisaType: params.currentForm.targetVisaType || "",
        taskContent: params.currentForm.taskContent || "",
        plan,
        prevTotalFee,
        nextTotalFee,
        feeDelta: nextTotalFee - prevTotalFee,
      };
    });
  };

  const handleKeepDraftVisaFromMismatch = () => {
    if (!visaMismatchDialog) return;
    resolvedVisaMismatchKeyRef.current = visaMismatchDialog.mismatchKey;
    const keptVisa = visaMismatchDialog.draftVisaType;
    setVisaMismatchDialog(null);
    setToast({
      message: `출입국 업무 조회에서 선택한 체류자격(${keptVisa})을 유지했습니다.`,
      type: "info",
    });
  };

  const handleApplyCustomerVisaFromMismatch = () => {
    if (!visaMismatchDialog) return;
    if (visaMismatchDialog.plan.isBlocked) {
      setToast({
        message: `선택한 고객 체류자격(${visaMismatchDialog.customerVisaType})에 등록된 체크리스트가 없어 적용할 수 없습니다. 기존 조회 체류자격이 보호됩니다.`,
        type: "error",
      });
      return;
    }
    resolvedVisaMismatchKeyRef.current = visaMismatchDialog.mismatchKey;
    const { customerVisaType, plan } = visaMismatchDialog;
    applyCommittedVisaChangePlan(plan);
    setVisaMismatchDialog(null);
    setToast({
      message:
        plan.affectedItems.length === 0
          ? `고객정보의 체류자격(${customerVisaType})을 적용했습니다. 기존 체크리스트와 선택 상태가 유지됩니다.`
          : `고객정보의 체류자격(${customerVisaType})을 적용하여 체크리스트와 수임료를 재평가했습니다.`,
      type: "info",
    });
  };

  const generateSerialNumber = async (type: string, peek: boolean = false) => {
    const typeMap: Record<string, string> = {
      "출입국(VISA)": "0",
      인허가: "1",
      기업인증: "2",
      토지보상: "3",
      기타: "4",
    };
    const typeChar = typeMap[type] || "4";
    const now = new Date();
    const year = now.getFullYear();
    const yy = String(year).slice(2);
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const dateStr = `${yy}${mm}${dd}`;

    const counterRef = doc(db, "counters", `tasks_${year}_${typeChar}`);
    let sequence = 1;

    try {
      if (peek) {
        const snap = await getDoc(counterRef);
        if (snap.exists()) {
          sequence = snap.data().count + 1;
        }
      } else {
        await runTransaction(db, async (transaction) => {
          const counterDoc = await transaction.get(counterRef);
          if (counterDoc.exists()) {
            sequence = counterDoc.data().count + 1;
            transaction.update(counterRef, { count: sequence });
          } else {
            transaction.set(counterRef, { count: 1 });
          }
        });
      }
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

  const consumedDraftIdRef = useRef<string | null>(null);

  // Handle taskToOpen from props
  useEffect(() => {
    if (taskToOpen && tasks.length > 0) {
      const task = tasks.find((t) => t.id === taskToOpen);
      if (task) {
        const viewMode = getEffectiveTasksViewMode(profile);
        if (viewMode === "own" && task.assignedStaffId !== profile.uid) {
          setToast({ message: "해당 업무를 조회할 권한이 없습니다.", type: "error" });
          if (onTaskOpened) onTaskOpened();
          return;
        }
        const openReadOnly =
          taskToOpenOptions?.readOnly !== undefined
            ? taskToOpenOptions.readOnly
            : true;
        handleOpenModal(
          task,
          openReadOnly || !canEditTask(task),
          null,
          taskToOpenOptions?.initialTab,
        );
        if (onTaskOpened) onTaskOpened();
      }
    }
  }, [taskToOpen, taskToOpenOptions, tasks]);

  // Handle one-time ImmigrationTaskDraft handoff for New Task Registration only
  useEffect(() => {
    if (!taskDraft) return;
    if (consumedDraftIdRef.current === taskDraft.draftId) return;
    consumedDraftIdRef.current = taskDraft.draftId;
    if (!canCreateTask) {
      setToast({ message: "업무를 등록할 권한이 없습니다.", type: "error" });
      if (onTaskDraftConsumed) onTaskDraftConsumed();
      return;
    }
    handleOpenModal(undefined, false, taskDraft);
    if (onTaskDraftConsumed) onTaskDraftConsumed();
  }, [taskDraft]);

  // Form State
  const [formData, setFormData] = useState<Partial<Task>>({
    customerName: "",
    customerContact: "",
    customerEmail: "",
    customerBirthDate: "",
    customerGender: "male",
    customerAddress: "",
    customerPostalCode: "",
    customerAddressDetail: "",
    customerType: "domestic",
    registrationNumber: "",
    passportNumber: "",
    passportIssueDate: "",
    passportExpiryDate: "",
    visaType: "",
    targetVisaType: "",
    stayStartDate: "",
    stayEndDate: "",
    bankName: "",
    accountNumber: "",
    nationality: "",
    nationalityId: "",
    job: "",
    annualIncome: "",
    annualIncomePrevYear2: "",
    isJobSeeker: false,
    schoolStatus: "none",
    schoolType: "accredited",
    workplace: "",
    schoolName: "",
    type: "출입국(VISA)",
    taskContent: "",
    customTaskContent: "",
    status: "consultation",
    contractDate: format(new Date(), "yyyy-MM-dd"),
    receptionDate: format(new Date(), "yyyy-MM-dd"),
    submissionDeadline: "",
    totalFee: 0,
    downPayment: 0,
    balance: 0,
    isDownPaymentPaid: false,
    downPaymentDate: "",
    isBalancePaid: false,
    balanceDate: "",
    itemizedFees: [],
    assignedStaffId: profile.uid,
    schedules: [],
    lastContactAt: "",
    nextContactDate: "",
    isContactRequired: false,
    isContactCompleted: false,
    description: "",
  });
  const [otherTaskContentErrors, setOtherTaskContentErrors] = useState<{
    main?: boolean;
    subIndices?: Record<number, boolean>;
  }>({});
  const formDataRef = useRef<Partial<Task>>(formData);
  formDataRef.current = formData;

  const [eApplicationRules, setEApplicationRules] = useState<EApplicationRule[]>([]);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = subscribeEApplicationRulesCache((list) => {
      if (mounted) setEApplicationRules(list);
    });
    fetchEApplicationRules()
      .then((list) => {
        if (mounted) setEApplicationRules(list);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const eApplicationDetails = React.useMemo(
    () =>
      evaluateEApplicationRuleDetails(eApplicationRules, {
        taskContent: getTaskContentLabel(
          formData.taskContent,
          formData.customTaskContent,
        ),
        currentVisaType: formData.visaType,
        targetVisaType: formData.targetVisaType,
      }),
    [
      eApplicationRules,
      formData.taskContent,
      formData.customTaskContent,
      formData.visaType,
      formData.targetVisaType,
    ],
  );

  const linkedJobCompanyInfo = React.useMemo(() => {
    if (
      seekerFormData?.id ||
      seekerFormData?.targetJobId ||
      seekerFormData?.targetJobCompany ||
      seekerFormData?.currentWorkplace ||
      seekerFormData?.currentWorkplaceAddress
    ) {
      return {
        targetJobId: (seekerFormData?.targetJobId || "") as string,
        targetJobCompany: (seekerFormData?.targetJobCompany || "") as string,
        targetJobAddress: (seekerFormData?.targetJobAddress || "") as string,
        targetJobLocation: (seekerFormData?.targetJobLocation || "") as string,
        currentWorkplace: (seekerFormData?.currentWorkplace || "") as string,
        currentWorkplaceAddress: (seekerFormData?.currentWorkplaceAddress || "") as string,
      };
    }

    const linkedSeekerId =
      formData.jobSeekerId ||
      formData.foreignJobSeekerId ||
      selectedTask?.jobSeekerId ||
      selectedTask?.foreignJobSeekerId;
    const normalizedMgmtNo = (selectedTask?.managementNo || "").trim();
    const normalizedRegNo = (
      formData.registrationNumber ||
      selectedTask?.registrationNumber ||
      ""
    ).trim();

    const matchedSeeker =
      (linkedSeekerId
        ? jobSeekers.find((s: any) => s.id === linkedSeekerId)
        : undefined) ||
      (selectedTask?.id
        ? jobSeekers.find((s: any) => s.taskId === selectedTask.id)
        : undefined) ||
      (normalizedMgmtNo
        ? jobSeekers.find(
            (s: any) => (s.managementNo || "").trim() === normalizedMgmtNo,
          )
        : undefined) ||
      (formData.customerId
        ? jobSeekers.find((s: any) => s.customerId === formData.customerId)
        : undefined) ||
      (normalizedRegNo
        ? jobSeekers.find(
            (s: any) =>
              (s.registrationNumber || "").trim() === normalizedRegNo,
          )
        : undefined);

    return {
      targetJobId: (matchedSeeker?.targetJobId || "") as string,
      targetJobCompany: (matchedSeeker?.targetJobCompany || "") as string,
      targetJobAddress: (matchedSeeker?.targetJobAddress || "") as string,
      targetJobLocation: (matchedSeeker?.targetJobLocation || "") as string,
      currentWorkplace: (matchedSeeker?.currentWorkplace || "") as string,
      currentWorkplaceAddress: (matchedSeeker?.currentWorkplaceAddress || "") as string,
    };
  }, [
    seekerFormData?.id,
    seekerFormData?.targetJobId,
    seekerFormData?.targetJobCompany,
    seekerFormData?.targetJobAddress,
    seekerFormData?.targetJobLocation,
    seekerFormData?.currentWorkplace,
    seekerFormData?.currentWorkplaceAddress,
    formData.jobSeekerId,
    formData.foreignJobSeekerId,
    formData.customerId,
    formData.registrationNumber,
    selectedTask?.id,
    selectedTask?.managementNo,
    selectedTask?.registrationNumber,
    selectedTask?.jobSeekerId,
    selectedTask?.foreignJobSeekerId,
    jobSeekers,
  ]);

  const useWorkplaceAddressForImmigration = React.useMemo(
    () =>
      isWorkplaceJurisdictionImmigrationTask(
        getTaskContentLabel(formData.taskContent, formData.customTaskContent),
        formData.targetVisaType,
      ),
    [formData.taskContent, formData.customTaskContent, formData.targetVisaType],
  );

  const [customerDocs, setCustomerDocs] = useState<{
    passport?: CustomerDocument;
    alien_registration_card?: CustomerDocument;
    alien_registration_card_back?: CustomerDocument;
    profile_image?: CustomerDocument;
  }>({});
  const [allCustomerDocs, setAllCustomerDocs] = useState<CustomerDocument[]>([]);

  // Effective common docs for THIS task:
  // Always prefer task's linkedDocuments version (linkedDocsData).
  // Fall back to customer's current active docs (customerDocs) ONLY if this task has no linkedDocuments entry for that type yet.
  const effectiveCommonDocs = React.useMemo(() => {
    const ld = formData.linkedDocuments;
    const hasPassportLink = Boolean(ld?.passport?.customerDocumentId);
    const hasProfileLink = Boolean(ld?.profile_image?.customerDocumentId);
    const hasArcLink = Boolean(
      ld?.alien_registration_card?.customerDocumentId ||
        ld?.alien_registration_card?.front?.customerDocumentId ||
        ld?.alien_registration_card?.back?.customerDocumentId
    );
    return {
      passport: hasPassportLink ? linkedDocsData.passport : customerDocs.passport,
      profile_image: hasProfileLink ? linkedDocsData.profile_image : customerDocs.profile_image,
      alien_registration_card: hasArcLink
        ? linkedDocsData.alien_registration_card
        : customerDocs.alien_registration_card,
      alien_registration_card_back: hasArcLink
        ? linkedDocsData.alien_registration_card_back
        : customerDocs.alien_registration_card_back,
    };
  }, [formData.linkedDocuments, linkedDocsData, customerDocs]);

  const commonCustomerFiles = React.useMemo(() => {
    const list: any[] = [];
    if (effectiveCommonDocs.passport) {
      const p = effectiveCommonDocs.passport;
      const dateLabel = getCommonDocDateLabel(p, allCustomerDocs);
      list.push({
        id: p.id,
        name: `[공통서류] ${p.fileName}`,
        size: p.size,
        type: p.mimeType,
        data: p.webViewLink,
        webViewLink: p.webViewLink,
        driveFileId: p.driveFileId,
        isCommonDoc: true,
        customerId: p.customerId,
        documentType: "passport",
        uploadedAt: p.uploadedAt,
        version: p.version,
        dateLabel,
        subtitle: dateLabel,
        customerDocumentId: p.id,
      });
    }
    if (effectiveCommonDocs.profile_image) {
      const img = effectiveCommonDocs.profile_image;
      const dateLabel = getCommonDocDateLabel(img, allCustomerDocs);
      list.push({
        id: img.id,
        name: `[공통서류/프로필사진] ${img.fileName}`,
        size: img.size,
        type: img.mimeType,
        data: img.webViewLink,
        webViewLink: img.webViewLink,
        driveFileId: img.driveFileId,
        isCommonDoc: true,
        customerId: img.customerId,
        documentType: "profile_image",
        uploadedAt: img.uploadedAt,
        version: img.version,
        dateLabel,
        subtitle: dateLabel,
        customerDocumentId: img.id,
      });
    }
    if (effectiveCommonDocs.alien_registration_card) {
      const arc = effectiveCommonDocs.alien_registration_card;
      const dateLabel = getCommonDocDateLabel(arc, allCustomerDocs);
      const sideLabel =
        (arc as any).documentSide === "front"
          ? "앞면"
          : (arc as any).documentSide === "back"
            ? "뒷면"
            : "등록증";
      list.push({
        id: arc.id,
        name: `[공통서류/${sideLabel}] ${arc.fileName}`,
        size: arc.size,
        type: arc.mimeType,
        data: arc.webViewLink,
        webViewLink: arc.webViewLink,
        driveFileId: arc.driveFileId,
        isCommonDoc: true,
        customerId: arc.customerId,
        documentType: "alien_registration_card",
        documentSide: (arc as any).documentSide,
        uploadedAt: arc.uploadedAt,
        version: arc.version,
        dateLabel,
        subtitle: dateLabel,
        customerDocumentId: arc.id,
      });
    }
    if (effectiveCommonDocs.alien_registration_card_back) {
      const arcBack = effectiveCommonDocs.alien_registration_card_back;
      const dateLabel = getCommonDocDateLabel(
        { ...arcBack, documentSide: (arcBack as any).documentSide || "back" },
        allCustomerDocs
      );
      list.push({
        id: arcBack.id,
        name: `[공통서류/뒷면] ${arcBack.fileName}`,
        size: arcBack.size,
        type: arcBack.mimeType,
        data: arcBack.webViewLink,
        webViewLink: arcBack.webViewLink,
        driveFileId: arcBack.driveFileId,
        isCommonDoc: true,
        customerId: arcBack.customerId,
        documentType: "alien_registration_card",
        documentSide: "back",
        uploadedAt: arcBack.uploadedAt,
        version: arcBack.version,
        dateLabel,
        subtitle: dateLabel,
        customerDocumentId: arcBack.id,
      });
    }
    return list;
  }, [effectiveCommonDocs, allCustomerDocs]);

  // Task attachment files excluding archived old common doc records and any common doc
  // already resolved through effectiveCommonDocs (so old tasks never show a newer version).
  const visibleTaskFiles = React.useMemo(() => {
    const representedTypes = new Set<string>();
    if (effectiveCommonDocs.passport) representedTypes.add("passport");
    if (effectiveCommonDocs.profile_image) representedTypes.add("profile_image");
    if (effectiveCommonDocs.alien_registration_card || effectiveCommonDocs.alien_registration_card_back) {
      representedTypes.add("alien_registration_card");
    }
    const ld = formData.linkedDocuments;
    return taskFiles.filter((f: any) => {
      if (f?.status === "archived" || f?.isArchived === true) return false;
      if (f?.fileScope === "CUSTOMER") {
        const resolved = resolveCommonDocumentType(f?.category, f?.name);
        if (resolved) {
          const isExplicitlyLinked =
            (resolved.documentType === "passport" && Boolean(ld?.passport?.customerDocumentId)) ||
            (resolved.documentType === "profile_image" && Boolean(ld?.profile_image?.customerDocumentId)) ||
            (resolved.documentType === "alien_registration_card" &&
              Boolean(
                ld?.alien_registration_card?.customerDocumentId ||
                  ld?.alien_registration_card?.front?.customerDocumentId ||
                  ld?.alien_registration_card?.back?.customerDocumentId
              ));
          if (isExplicitlyLinked || representedTypes.has(resolved.documentType)) {
            return false;
          }
        }
      }
      return true;
    });
  }, [taskFiles, effectiveCommonDocs, formData.linkedDocuments]);

  const fetchCustomerDocuments = async (customerId: string) => {
    try {
      const q = query(
        collection(db, "customer_documents"),
        where("customerId", "==", customerId)
      );
      const snap = await getDocs(q);
      const docsObj: { passport?: CustomerDocument; alien_registration_card?: CustomerDocument; alien_registration_card_back?: CustomerDocument; profile_image?: CustomerDocument } = {};
      const nonDeletedDocs: CustomerDocument[] = [];
      
      snap.docs.forEach((docSnap) => {
        const data = { ...(docSnap.data() as CustomerDocument), id: docSnap.id };
        if ((data as any).status === "deleted") return;
        nonDeletedDocs.push(data);
        if ((data as any).status === "active" && data.isCurrent === true) {
          if (data.documentType === "passport") {
            docsObj.passport = data;
          } else if (data.documentType === "profile_image") {
            docsObj.profile_image = data;
          } else if (data.documentType === "alien_registration_card") {
            if ((data as any).documentSide === "back") {
              docsObj.alien_registration_card_back = data;
            } else {
              docsObj.alien_registration_card = data;
            }
          }
        }
      });
      setAllCustomerDocs(nonDeletedDocs);
      setCustomerDocs(docsObj);
      return docsObj;
    } catch (err) {
      console.error("Failed to fetch customer documents:", err);
      return null;
    }
  };

  useEffect(() => {
    if (formData.customerId) {
      fetchCustomerDocuments(formData.customerId);
    } else {
      setCustomerDocs({});
      setAllCustomerDocs([]);
    }
  }, [formData.customerId]);

  useEffect(() => {
    if (Object.keys(effectiveCommonDocs).length === 0) return;
    
    setFormData(prev => {
      const requiredDocs = prev.requiredDocuments || [];
      const checklistProgress = prev.checklistProgress || { requirements: [], requiredDocuments: [] };
      const currentProgressDocs = [...(checklistProgress.requiredDocuments || [])];
      let updated = false;

      if (effectiveCommonDocs.passport) {
        const passportDoc = requiredDocs.find(d => d.text.includes("여권") && !d.text.includes("사진"));
        if (passportDoc && !currentProgressDocs.includes(passportDoc.id)) {
          currentProgressDocs.push(passportDoc.id);
          updated = true;
        }
      }

      if (effectiveCommonDocs.profile_image) {
        const photoDoc = requiredDocs.find(d => d.text.includes("표준규격사진") || d.text.includes("여권 사진") || d.text.includes("여권사진") || d.text.includes("프로필 사진") || d.text.includes("프로필사진"));
        if (photoDoc && !currentProgressDocs.includes(photoDoc.id)) {
          currentProgressDocs.push(photoDoc.id);
          updated = true;
        }
      }

      if (effectiveCommonDocs.alien_registration_card || effectiveCommonDocs.alien_registration_card_back) {
        const arcDoc = requiredDocs.find(d => d.text.includes("외국인등록증") || d.text.includes("거소증") || d.text.includes("영주증"));
        if (arcDoc && !currentProgressDocs.includes(arcDoc.id)) {
          currentProgressDocs.push(arcDoc.id);
          updated = true;
        }
      }

      if (updated) {
        return {
          ...prev,
          checklistProgress: {
            ...checklistProgress,
            requiredDocuments: currentProgressDocs,
          }
        };
      }
      return prev;
    });
  }, [effectiveCommonDocs, formData.requiredDocuments]);

  // 계약금 입금일에 따른 상태/계약일/구직자 유형 변경은 입금일 입력 핸들러(handleDownPaymentDateChange)에서만 처리
  // (창을 열거나 저장된 입금일을 불러올 때는 상태와 계약일을 변경하지 않음)

  const handleTransferRequest = async () => {
    if (!selectedTask || !selectedTransferStaffId) return;
    try {
      const toStaff = staff.find((s) => s.uid === selectedTransferStaffId);
      if (!toStaff) return;

      const customerDisplayName = getTaskCustomerDisplayName(selectedTask, customers);
      await addDoc(collection(db, "task_transfer_requests"), {
        taskId: selectedTask.id,
        customerName: customerDisplayName,
        taskType: selectedTask.type,
        fromUserId: profile.uid,
        fromUserName: profile.displayName,
        toUserId: selectedTransferStaffId,
        toUserName: toStaff.displayName,
        status: "pending",
        message: transferMessage,
        createdAt: new Date().toISOString(),
      });

      // Notify recipient
      await addDoc(collection(db, "notifications"), {
        userId: selectedTransferStaffId,
        taskId: selectedTask.id,
        title: "업무이관 요청",
        message: `[${customerDisplayName}] 고객님의 업무이관 요청이 도착했습니다.`,
        type: "info",
        isRead: false,
        createdAt: new Date().toISOString(),
      });

      setToast({ message: "업무이관 요청을 보냈습니다.", type: "success" });
      setTransferMessage("");
      setSelectedTransferStaffId("");
    } catch (error) {
      console.error("Error requesting transfer:", error);
      setToast({ message: "요청 중 오류가 발생했습니다.", type: "error" });
    }
  };

  // Auto-fill customer info when name (English or Korean) and contact (or birthDate) match
  useEffect(() => {
    const fetchCustomerInfo = async () => {
      // 1. If we are editing an existing task, do NOT auto-switch customer
      if (selectedTask) return;

      // 2. If the customers cache is currently loading, wait
      if (loading) return;

      const candName = formData.customerName?.trim();
      const candNameKor = formData.customerNameKor?.trim();
      const candContact = formData.customerContact?.trim();
      const candBirthDate = formData.customerBirthDate?.trim();
      const cleanCandContactDigits = cleanDigits(candContact);

      const hasName = !!(candName && candName.length >= 2) || !!(candNameKor && candNameKor.length >= 1) || !!(candName && /[가-힣]/.test(candName) && candName.length >= 1);
      const hasContact = cleanCandContactDigits.length >= 8;
      const hasBirthDate = !!candBirthDate && !!normalizeBirthDate(candBirthDate);
      const hasRegNo = cleanAlphaNum(formData.registrationNumber).length >= 7;
      const hasPassport = cleanAlphaNum(formData.passportNumber).length >= 6;

      const canMatch = (hasName && hasContact) || (hasName && hasBirthDate) || hasRegNo || hasPassport;

      if (!canMatch) {
        setCustomerCandidates([]);
        setIsNewCustomerSelected(false);
        if (!hasName && !candContact && !candBirthDate && !formData.customerId) {
          setFormData(prev => ({ ...prev, customerId: undefined }));
        }
        return;
      }

      try {
        const candidate: CustomerMatchCandidate = {
          name: candName,
          nameKor: candNameKor,
          contact: candContact,
          birthDate: candBirthDate,
          registrationNumber: formData.registrationNumber,
          passportNumber: formData.passportNumber,
        };

        const matches = findAllMatchingCustomers(candidate, customers || []);

        if (matches.length === 0) {
          setCustomerCandidates([]);
          setIsNewCustomerSelected(false);
        } else if (matches.length === 1) {
          const matchedCust = matches[0];
          setCustomerCandidates([]);
          setIsNewCustomerSelected(false);

          if (formData.customerId !== matchedCust.id) {
            const hasVisaMismatch = hasDraftCustomerVisaMismatch({
              isDraftOrigin: isDraftOriginRef.current,
              isExistingTask: Boolean(selectedTask),
              currentVisaType: formData.visaType,
              incomingVisaType: matchedCust.visaType,
            });
            const currentScopeId = selectedTask?.id || "new";
            setFormData(prev => {
              const nextForm = {
                ...prev,
                customerId: matchedCust.id,
                customerName: matchedCust.name || prev.customerName,
                customerNameKor: matchedCust.nameKor || prev.customerNameKor,
                customerContact: matchedCust.contact ? formatPhoneNumber(matchedCust.contact) : prev.customerContact,
                customerEmail: matchedCust.email || prev.customerEmail,
                customerType: matchedCust.type || prev.customerType,
                customerBirthDate: matchedCust.birthDate || prev.customerBirthDate,
                customerGender: matchedCust.gender || prev.customerGender,
                customerAddress: matchedCust.address || prev.customerAddress,
                customerPostalCode: matchedCust.zipCode || prev.customerPostalCode,
                customerAddressDetail: matchedCust.detailedAddress || prev.customerAddressDetail,
                registrationNumber: matchedCust.registrationNumber || prev.registrationNumber,
                passportNumber: matchedCust.passportNumber || prev.passportNumber,
                passportIssueDate: matchedCust.passportIssueDate || prev.passportIssueDate,
                passportExpiryDate: matchedCust.passportExpiryDate || prev.passportExpiryDate,
                visaType: hasVisaMismatch ? prev.visaType : (matchedCust.visaType || prev.visaType),
                stayStartDate: matchedCust.stayStartDate || prev.stayStartDate,
                stayEndDate: matchedCust.visaExpiryDate || prev.stayEndDate,
                bankName: matchedCust.bankName || prev.bankName,
                accountNumber: matchedCust.accountNumber || prev.accountNumber,
                nationality: matchedCust.nationality || prev.nationality,
                job: matchedCust.job || prev.job,
                annualIncome: matchedCust.annualIncome || prev.annualIncome,
                isJobSeeker: matchedCust.isJobSeeker !== undefined ? matchedCust.isJobSeeker : prev.isJobSeeker,
                schoolStatus: matchedCust.schoolStatus || prev.schoolStatus,
                schoolType: matchedCust.schoolType || prev.schoolType,
                workplace: matchedCust.workplace || prev.workplace,
                schoolName: matchedCust.schoolName || prev.schoolName,
                residenceProvider: matchedCust.residenceProvider || prev.residenceProvider,
                identityGuarantor: matchedCust.identityGuarantor || prev.identityGuarantor,
              };
              mergeAutoLoadedIntoSharedBaseline(prev, nextForm, currentScopeId);
              return nextForm;
            });
            if (hasVisaMismatch && matchedCust.visaType) {
              openCustomerVisaMismatchDialog({
                sourceLabel: "기존 고객정보",
                customerId: matchedCust.id,
                customerName: matchedCust.name || matchedCust.nameKor || "",
                currentForm: formData,
                incomingVisaType: matchedCust.visaType,
              });
            }
            setToast({ message: `기존 고객 정보(${matchedCust.name || matchedCust.nameKor})를 자동으로 불러왔습니다.`, type: "info" });
            if (matchedCust.isJobSeeker || matchedCust.type === "foreigner" || matchedCust.id) {
              loadAndApplyJobSeekerFields(matchedCust.id, matchedCust.registrationNumber, matchedCust.name);
            }
          }
        } else {
          // Multiple matches exist
          let finalMatches = matches;
          if (formData.nationality) {
            finalMatches = matches.filter(c => c.nationality === formData.nationality);
          }

          if (finalMatches.length === 1) {
            const matchedCust = finalMatches[0];
            setCustomerCandidates([]);
            setIsNewCustomerSelected(false);

            if (formData.customerId !== matchedCust.id) {
              const hasVisaMismatch = hasDraftCustomerVisaMismatch({
                isDraftOrigin: isDraftOriginRef.current,
                isExistingTask: Boolean(selectedTask),
                currentVisaType: formData.visaType,
                incomingVisaType: matchedCust.visaType,
              });
              const currentScopeId = selectedTask?.id || "new";
              setFormData(prev => {
                const nextForm = {
                  ...prev,
                  customerId: matchedCust.id,
                  customerName: matchedCust.name || prev.customerName,
                  customerNameKor: matchedCust.nameKor || prev.customerNameKor,
                  customerContact: matchedCust.contact ? formatPhoneNumber(matchedCust.contact) : prev.customerContact,
                  customerEmail: matchedCust.email || prev.customerEmail,
                  customerType: matchedCust.type || prev.customerType,
                  customerBirthDate: matchedCust.birthDate || prev.customerBirthDate,
                  customerGender: matchedCust.gender || prev.customerGender,
                  customerAddress: matchedCust.address || prev.customerAddress,
                  customerPostalCode: matchedCust.zipCode || prev.customerPostalCode,
                  customerAddressDetail: matchedCust.detailedAddress || prev.customerAddressDetail,
                  registrationNumber: matchedCust.registrationNumber || prev.registrationNumber,
                  passportNumber: matchedCust.passportNumber || prev.passportNumber,
                  passportIssueDate: matchedCust.passportIssueDate || prev.passportIssueDate,
                  passportExpiryDate: matchedCust.passportExpiryDate || prev.passportExpiryDate,
                  visaType: hasVisaMismatch ? prev.visaType : (matchedCust.visaType || prev.visaType),
                  stayStartDate: matchedCust.stayStartDate || prev.stayStartDate,
                  stayEndDate: matchedCust.visaExpiryDate || prev.stayEndDate,
                  bankName: matchedCust.bankName || prev.bankName,
                  accountNumber: matchedCust.accountNumber || prev.accountNumber,
                  nationality: matchedCust.nationality || prev.nationality,
                  job: matchedCust.job || prev.job,
                  annualIncome: matchedCust.annualIncome || prev.annualIncome,
                  isJobSeeker: matchedCust.isJobSeeker !== undefined ? matchedCust.isJobSeeker : prev.isJobSeeker,
                  schoolStatus: matchedCust.schoolStatus || prev.schoolStatus,
                  schoolType: matchedCust.schoolType || prev.schoolType,
                  workplace: matchedCust.workplace || prev.workplace,
                  schoolName: matchedCust.schoolName || prev.schoolName,
                  residenceProvider: matchedCust.residenceProvider || prev.residenceProvider,
                  identityGuarantor: matchedCust.identityGuarantor || prev.identityGuarantor,
                };
                mergeAutoLoadedIntoSharedBaseline(prev, nextForm, currentScopeId);
                return nextForm;
              });
              if (hasVisaMismatch && matchedCust.visaType) {
                openCustomerVisaMismatchDialog({
                  sourceLabel: "기존 고객정보",
                  customerId: matchedCust.id,
                  customerName: matchedCust.name || matchedCust.nameKor || "",
                  currentForm: formData,
                  incomingVisaType: matchedCust.visaType,
                });
              }
              setToast({ message: `기존 국적 일치 고객 정보(${matchedCust.name || matchedCust.nameKor})를 불러왔습니다.`, type: "info" });
              if (matchedCust.isJobSeeker || matchedCust.type === "foreigner" || matchedCust.id) {
                loadAndApplyJobSeekerFields(matchedCust.id, matchedCust.registrationNumber, matchedCust.name);
              }
            }
          } else {
            // Display candidate selection UI and do not pick a default one (Requirement 7)
            const isAlreadySelected = matches.some(m => m.id === formData.customerId);
            if (!isAlreadySelected && !isNewCustomerSelected) {
              setFormData(prev => ({ ...prev, customerId: undefined }));
            }
            setCustomerCandidates(matches);
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, "customers");
      }
    };

    const timeoutId = setTimeout(fetchCustomerInfo, 300);
    return () => clearTimeout(timeoutId);
  }, [formData.customerName, formData.customerNameKor, formData.customerContact, formData.customerBirthDate, formData.registrationNumber, formData.passportNumber, formData.nationality, customers, loading, formData.customerId, selectedTask, isNewCustomerSelected]);

  const handleResidenceCardSave = async (
    cardType: "alien_registration_card_blue" | "overseas_korean_resident_card_yellow" | "permanent_resident_card_green",
    frontFile: File | null,
    backFile: File | null,
    performOcr: boolean,
    reviewedFields?: any | null,
    saveMeta?: {
      detectedCardType?: string;
      saveFiles?: Array<{ file: File; docName: string; side: "front" | "back" | "both" }>;
      hasFront?: boolean;
      hasBack?: boolean;
    } | null
  ): Promise<boolean> => {
    let documentGroupId = residenceCardGroupId;
    if (!documentGroupId) {
      documentGroupId = `arc_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      setResidenceCardGroupId(documentGroupId);
    }

    const legacyBase =
      cardType === "overseas_korean_resident_card_yellow"
        ? "거소증"
        : cardType === "permanent_resident_card_green"
          ? "영주증"
          : "외국인등록증";

    const nextQueuedItems: typeof pendingResidenceCardFiles = [];

    if (saveMeta?.saveFiles && saveMeta.saveFiles.length > 0) {
      saveMeta.saveFiles.forEach((item, idx) => {
        nextQueuedItems.push({
          id: `res_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
          file: item.file,
          docName: item.docName,
          side: item.side,
          cardType,
          documentGroupId,
        });
      });
    } else {
      if (frontFile) {
        nextQueuedItems.push({
          id: `res_${Date.now()}_front_${Math.random().toString(36).slice(2, 7)}`,
          file: frontFile,
          docName: `${legacyBase}(앞면)`,
          side: "front",
          cardType,
          documentGroupId,
        });
      }
      if (backFile) {
        nextQueuedItems.push({
          id: `res_${Date.now()}_back_${Math.random().toString(36).slice(2, 7)}`,
          file: backFile,
          docName: `${legacyBase}(뒷면)`,
          side: "back",
          cardType,
          documentGroupId,
        });
      }
    }

    if (nextQueuedItems.length === 0) {
      setToast({ message: "저장할 신분증 파일이 없습니다.", type: "error" });
      return false;
    }

    // Queue locally — actual Drive upload happens once when the user clicks "저장"
    setPendingResidenceCardFiles(nextQueuedItems);
    const hasFrontQueued = nextQueuedItems.some((it) => it.side === "front" || it.side === "both");
    const hasBackQueued = nextQueuedItems.some((it) => it.side === "back" || it.side === "both");
    if (hasFrontQueued) setFrontStatus("selected");
    if (hasBackQueued) setBackStatus("selected");

    if (performOcr && reviewedFields) {
      try {
        await handleApplyOcrToCustomer(reviewedFields, false);
        setToast({
          message: "인식 정보가 반영되었으며, 신분증 파일은 '저장 대기' 상태입니다. 저장 버튼을 누르면 함께 업로드됩니다.",
          type: "success",
        });
      } catch (err) {
        console.error("Failed to apply reviewed values:", err);
        setToast({
          message: "신분증 파일은 '저장 대기' 상태로 추가되었지만, 정보 반영 중 오류가 발생했습니다.",
          type: "error",
        });
      }
    } else {
      setToast({
        message: "신분증 파일이 '저장 대기' 상태로 추가되었습니다. 저장 버튼을 누르면 함께 업로드됩니다.",
        type: "info",
      });
    }

    return true;
  };

  const getPassportFileKey = (f: File) =>
    `${f.name}:${f.size}:${f.lastModified}:${f.type}`;

  const handleStartPassportOcr = async (
    preserveUserEdits: boolean = false,
    overrideFile?: File
  ) => {
    const targetFile = overrideFile || passportFile;
    if (!targetFile) return;

    const shouldPreserve = preserveUserEdits === true;
    const prevEditedSnapshot = shouldPreserve ? { ...ocrEditedValuesRef.current } : {};
    const prevBaselineSnapshot = shouldPreserve ? { ...passportOcrBaselineRef.current } : {};

    if (ocrAbortControllerRef.current) {
      ocrAbortControllerRef.current.abort();
      ocrAbortControllerRef.current = null;
    }
    if (ocrAbortController) {
      ocrAbortController.abort();
    }
    const controller = new AbortController();
    ocrAbortControllerRef.current = controller;
    setOcrAbortController(controller);
    lastPassportAutoOcrFileKeyRef.current = getPassportFileKey(targetFile);
    setIsOcrAnalyzing(true);
    setOcrProgress(0.05);
    setOcrStep("문서 원본 이미지 로딩 중...");

    const applyReviewsWithPreservation = (nextOcrData: any) => {
      const latestEdited = shouldPreserve ? { ...prevEditedSnapshot, ...ocrEditedValuesRef.current } : {};
      const reviews = compareCustomerAndOcr(formDataRef.current || formData, nextOcrData || {}, true);
      const mergedEdits: Record<string, string> = {};
      const nextBaseline: Record<string, string> = {};

      const mergedReviews = reviews.map((f) => {
        const wasUserEdited =
          shouldPreserve &&
          f.key in latestEdited &&
          latestEdited[f.key] !== prevBaselineSnapshot[f.key];
        if (wasUserEdited) {
          const preservedVal = latestEdited[f.key];
          mergedEdits[f.key] = preservedVal;
          nextBaseline[f.key] = prevBaselineSnapshot[f.key] ?? f.ocrValue;
          return {
            ...f,
            ocrValue: preservedVal,
            shouldApply: Boolean(preservedVal) && f.currentValue !== preservedVal,
          };
        }
        mergedEdits[f.key] = f.ocrValue;
        nextBaseline[f.key] = f.ocrValue;
        return f;
      });

      passportOcrBaselineRef.current = nextBaseline;
      setOcrFields(mergedReviews);
      setOcrEditedValues(mergedEdits);

      const nationalityReview = mergedReviews.find(r => r.key === "nationality");
      const genderReview = mergedReviews.find(r => r.key === "customerGender");

      if (nationalityReview) {
        resolveOcrNationality(nationalityReview.ocrValue);
      }
      if (genderReview) {
        resolveOcrGender(genderReview.ocrValue);
      }
    };

    // Yield to allow React to render the progress modal before blocking
    await new Promise(resolve => setTimeout(resolve, 50));
    if (controller.signal.aborted) return;

    try {
      setOcrDocumentType("passport");
      const result = await processPassportOcr(
        targetFile,
        (stepText, progressVal) => {
          if (controller.signal.aborted) return;
          setOcrStep(stepText);
          setOcrProgress(progressVal);
        },
        controller.signal
      );

      if (controller.signal.aborted) return;

      ocrAbortControllerRef.current = null;
      setIsOcrAnalyzing(false);
      setOcrAbortController(null);

      if (!shouldPreserve) {
        clearOcrTemporaryState();
      }
      const normalizedResult =
        result.ocrStatus === "failed"
          ? {
              ...result,
              ocrData: result.ocrData || {
                failureReason: "mrz_not_found",
                aiErrorMessage: result.validationErrors?.[0],
              },
            }
          : result;

      setOcrResult(normalizedResult);
      applyReviewsWithPreservation(normalizedResult.ocrData || {});
      setShowOcrReview(true);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.message === "OCR cancelled")) {
        console.log("OCR was cancelled by user.");
        return;
      }
      ocrAbortControllerRef.current = null;
      setIsOcrAnalyzing(false);
      setOcrAbortController(null);
      console.error("OCR Error:", err);
      const errorMsg =
        err instanceof Error
          ? err.message
          : "여권 정보를 정확히 인식하지 못했습니다. 원본 문서를 확인하거나 직접 입력해 주세요.";
      const failedResult = {
        ocrStatus: "failed",
        ocrData: {
          failureReason: "ocr_error",
          aiErrorMessage: errorMsg,
        },
        ocrConfidence: 0,
        validationErrors: [errorMsg],
      };
      setOcrResult(failedResult);
      applyReviewsWithPreservation(failedResult.ocrData);
      setShowOcrReview(true);
    }
  };

  const handlePassportFileSelected = (file: File | null) => {
    if (!file) {
      if (ocrAbortControllerRef.current) {
        ocrAbortControllerRef.current.abort();
        ocrAbortControllerRef.current = null;
      }
      setIsOcrAnalyzing(false);
      setOcrAbortController(null);
      setPassportFile(null);
      setOcrResult(null);
      setShowOcrReview(false);
      clearOcrTemporaryState();
      lastPassportAutoOcrFileKeyRef.current = null;
      passportOcrBaselineRef.current = {};
      return;
    }

    const isSupportedPassportFile =
      file.type.startsWith("image/") ||
      file.type === "application/pdf" ||
      /\.pdf$/i.test(file.name);
    if (!isSupportedPassportFile) {
      setToast({ message: "이미지(JPG, PNG, WEBP) 또는 PDF 파일만 올릴 수 있습니다.", type: "error" });
      return;
    }

    const fileKey = getPassportFileKey(file);
    // Avoid duplicate OCR calls for the exact same file if already analyzing or already recognized
    if (
      lastPassportAutoOcrFileKeyRef.current === fileKey &&
      (ocrAbortControllerRef.current || ocrResult)
    ) {
      return;
    }

    setPassportFile(file);
    setOcrResult(null);
    setShowOcrReview(false);
    clearOcrTemporaryState();
    passportOcrBaselineRef.current = {};
    void handleStartPassportOcr(false, file);
  };

  const loadAndApplyJobSeekerFields = async (customerId?: string, regNum?: string, name?: string) => {
    try {
      let seekerData: any = null;
      if (customerId) {
        const qC = query(collection(db, "foreign_job_seekers"), where("customerId", "==", customerId));
        const sC = await getDocs(qC);
        if (!sC.empty) seekerData = { id: sC.docs[0].id, ...sC.docs[0].data() };
      }
      if (!seekerData && regNum) {
        const qR = query(collection(db, "foreign_job_seekers"), where("registrationNumber", "==", regNum.trim()));
        const sR = await getDocs(qR);
        if (!sR.empty) seekerData = { id: sR.docs[0].id, ...sR.docs[0].data() };
      }
      if (!seekerData && name) {
        const qN = query(collection(db, "foreign_job_seekers"), where("name", "==", name.trim()));
        const sN = await getDocs(qN);
        if (!sN.empty) seekerData = { id: sN.docs[0].id, ...sN.docs[0].data() };
      }
      if (seekerData) {
        const currentSnapshot = formDataRef.current;
        const incomingSeekerVisa = (seekerData.visaType || "").trim();
        const hasSeekerVisaMismatch = hasDraftCustomerVisaMismatch({
          isDraftOrigin: isDraftOriginRef.current,
          isExistingTask: Boolean(selectedTask),
          currentVisaType: currentSnapshot.visaType,
          incomingVisaType: incomingSeekerVisa,
        });

        const sharedFields = getSharedJobSeekerTaskFields(seekerData, currentSnapshot);
        // Exclude all fee, payment, and task-specific properties
        delete (sharedFields as any).totalFee;
        delete (sharedFields as any).downPayment;
        delete (sharedFields as any).downPaymentDate;
        delete (sharedFields as any).isDownPaymentPaid;
        delete (sharedFields as any).balance;
        delete (sharedFields as any).balanceDate;
        delete (sharedFields as any).isBalancePaid;
        delete (sharedFields as any).itemizedFees;
        delete (sharedFields as any).contractDate;
        delete (sharedFields as any).schedules;
        delete (sharedFields as any).taskContent;
        delete (sharedFields as any).customTaskContent;
        delete (sharedFields as any).status;

        const preserveDraftVisaNow =
          isDraftOriginRef.current && !selectedTask && Boolean(currentSnapshot.visaType);
        const preserveDraftTargetVisaNow =
          isDraftOriginRef.current && !selectedTask && Boolean(currentSnapshot.targetVisaType);
        const mergedTopPreview = {
          ...currentSnapshot,
          ...sharedFields,
          visaType:
            hasSeekerVisaMismatch || preserveDraftVisaNow
              ? currentSnapshot.visaType
              : sharedFields.visaType || currentSnapshot.visaType,
          targetVisaType: preserveDraftTargetVisaNow
            ? currentSnapshot.targetVisaType
            : sharedFields.targetVisaType || currentSnapshot.targetVisaType,
        };
        const mergedSeeker = {
          ...populateSeekerFormFromDoc(seekerData, mergedTopPreview),
          ...pickShared("task", "seeker", mergedTopPreview, seekerData),
        };
        prevTopSharedRef.current = extractTopSharedSnapshot(mergedTopPreview);
        seekerFormDataRef.current = mergedSeeker;
        setSeekerFormData(mergedSeeker);

        setFormData(prev => {
          const prevSharedFields = getSharedJobSeekerTaskFields(seekerData, prev);
          delete (prevSharedFields as any).totalFee;
          delete (prevSharedFields as any).downPayment;
          delete (prevSharedFields as any).downPaymentDate;
          delete (prevSharedFields as any).isDownPaymentPaid;
          delete (prevSharedFields as any).balance;
          delete (prevSharedFields as any).balanceDate;
          delete (prevSharedFields as any).isBalancePaid;
          delete (prevSharedFields as any).itemizedFees;
          delete (prevSharedFields as any).contractDate;
          delete (prevSharedFields as any).schedules;
          delete (prevSharedFields as any).taskContent;
          delete (prevSharedFields as any).customTaskContent;
          delete (prevSharedFields as any).status;

          const hasPrevVisaMismatch = hasDraftCustomerVisaMismatch({
            isDraftOrigin: isDraftOriginRef.current,
            isExistingTask: Boolean(selectedTask),
            currentVisaType: prev.visaType,
            incomingVisaType: incomingSeekerVisa,
          });

          const preserveDraftVisa =
            isDraftOriginRef.current && !selectedTask && Boolean(prev.visaType);
          const preserveDraftTargetVisa =
            isDraftOriginRef.current && !selectedTask && Boolean(prev.targetVisaType);

          const nextForm = {
            ...prev,
            ...prevSharedFields,
            visaType:
              hasPrevVisaMismatch || preserveDraftVisa
                ? prev.visaType
                : prevSharedFields.visaType || prev.visaType,
            targetVisaType: preserveDraftTargetVisa
              ? prev.targetVisaType
              : prevSharedFields.targetVisaType || prev.targetVisaType,
            jobSeekerId: seekerData.id,
            foreignJobSeekerId: seekerData.id,
            managementNo: seekerData.managementNo || prev.managementNo,
            isJobSeeker: true,
            // When creating a new task, preserve any auto-calculated task fees while keeping payment flags fresh
            ...(!selectedTask ? {
              totalFee: prev.totalFee || 0,
              downPayment: prev.downPayment || 0,
              downPaymentDate: prev.downPaymentDate || "",
              isDownPaymentPaid: prev.isDownPaymentPaid || false,
              balance: (prev.totalFee || 0) - (prev.downPayment || 0),
              balanceDate: prev.balanceDate || "",
              isBalancePaid: prev.isBalancePaid || false,
              itemizedFees: prev.itemizedFees || [],
              taskContent: prev.taskContent || "",
              customTaskContent: prev.customTaskContent || "",
              schedules: prev.schedules || [],
              status: prev.status || "consultation"
            } : {})
          };
          prevTopSharedRef.current = extractTopSharedSnapshot(nextForm);
          mergeAutoLoadedIntoSharedBaseline(prev, nextForm, selectedTask?.id || "new");
          return nextForm;
        });

        if (hasSeekerVisaMismatch && incomingSeekerVisa) {
          openCustomerVisaMismatchDialog({
            sourceLabel: "구직자 정보",
            customerId: seekerData.customerId || seekerData.id,
            customerName: seekerData.name || seekerData.nameKor || name || "",
            currentForm: currentSnapshot,
            incomingVisaType: incomingSeekerVisa,
          });
        }
      }
    } catch (err) {
      console.warn("Failed to auto-populate job seeker fields:", err);
    }
  };

  const handleSelectCandidate = (candidate: any) => {
    const hasVisaMismatch = hasDraftCustomerVisaMismatch({
      isDraftOrigin: isDraftOriginRef.current,
      isExistingTask: Boolean(selectedTask),
      currentVisaType: formData.visaType,
      incomingVisaType: candidate.visaType,
    });

    const currentScopeId = selectedTask?.id || "new";
    setFormData(prev => {
      const nextForm = {
        ...prev,
        customerId: candidate.id,
        customerName: candidate.name,
        customerNameKor: candidate.nameKor || prev.customerNameKor,
        customerContact: candidate.contact || prev.customerContact,
        customerEmail: candidate.email || prev.customerEmail,
        customerType: candidate.type || prev.customerType,
        customerBirthDate: candidate.birthDate || prev.customerBirthDate,
        customerGender: candidate.gender || prev.customerGender,
        customerAddress: candidate.address || prev.customerAddress,
        customerPostalCode: candidate.zipCode || prev.customerPostalCode,
        customerAddressDetail: candidate.detailedAddress || prev.customerAddressDetail,
        registrationNumber: candidate.registrationNumber || prev.registrationNumber,
        passportNumber: candidate.passportNumber || prev.passportNumber,
        passportIssueDate: candidate.passportIssueDate || prev.passportIssueDate,
        passportExpiryDate: candidate.passportExpiryDate || prev.passportExpiryDate,
        visaType: hasVisaMismatch ? prev.visaType : (candidate.visaType || prev.visaType),
        stayStartDate: candidate.stayStartDate || prev.stayStartDate,
        stayEndDate: candidate.visaExpiryDate || prev.stayEndDate,
        bankName: candidate.bankName || prev.bankName,
        accountNumber: candidate.accountNumber || prev.accountNumber,
        nationality: candidate.nationality || prev.nationality,
        job: candidate.job || prev.job,
        annualIncome: candidate.annualIncome || prev.annualIncome,
        isJobSeeker: candidate.isJobSeeker !== undefined ? candidate.isJobSeeker : prev.isJobSeeker,
        schoolStatus: candidate.schoolStatus || prev.schoolStatus,
        schoolType: candidate.schoolType || prev.schoolType,
        workplace: candidate.workplace || prev.workplace,
        schoolName: candidate.schoolName || prev.schoolName,
        residenceProvider: candidate.residenceProvider || prev.residenceProvider,
        identityGuarantor: candidate.identityGuarantor || prev.identityGuarantor,
        // For a new task registration, preserve any pre-populated auto-fee and task fields
        ...(!selectedTask ? {
          totalFee: prev.totalFee || 0,
          downPayment: prev.downPayment || 0,
          downPaymentDate: prev.downPaymentDate || "",
          isDownPaymentPaid: prev.isDownPaymentPaid || false,
          balance: (prev.totalFee || 0) - (prev.downPayment || 0),
          balanceDate: prev.balanceDate || "",
          isBalancePaid: prev.isBalancePaid || false,
          itemizedFees: prev.itemizedFees || [],
          taskContent: prev.taskContent || "",
          customTaskContent: prev.customTaskContent || "",
          schedules: prev.schedules || [],
          status: prev.status || "consultation"
        } : {})
      };
      mergeAutoLoadedIntoSharedBaseline(prev, nextForm, currentScopeId);
      return nextForm;
    });
    if (hasVisaMismatch && candidate.visaType) {
      openCustomerVisaMismatchDialog({
        sourceLabel: "기존 고객정보",
        customerId: candidate.id,
        customerName: candidate.name || candidate.nameKor || "",
        currentForm: formData,
        incomingVisaType: candidate.visaType,
      });
    }
    setCustomerCandidates([]);
    setIsNewCustomerSelected(false);
    setToast({ message: "선택한 기존 고객 정보를 연결했습니다.", type: "success" });

    // Bidirectional sync: if candidate is a job seeker or foreigner, auto-load all common fields from foreign_job_seekers
    if (candidate.isJobSeeker || candidate.type === "foreigner" || candidate.id) {
      loadAndApplyJobSeekerFields(candidate.id, candidate.registrationNumber, candidate.name);
    }
  };

  const handleSelectNewCustomer = () => {
    setFormData(prev => ({ ...prev, customerId: undefined }));
    setIsNewCustomerSelected(true);
    setCustomerCandidates([]);
    setToast({ message: "새로운 고객으로 등록합니다.", type: "info" });
  };

  useEffect(() => {
    if (selectedTask) {
      const links = {
        taskId: selectedTask.id,
        taskOnly: true
      };

      const unsubscribe = subscribeUnifiedFiles(
        links,
        (files) => {
          setTaskFiles(files as any);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, "task_files");
        }
      );
      return () => unsubscribe();
    } else {
      setTaskFiles([]);
    }
  }, [selectedTask?.id]);

  // Real-time subscription for linked job seeker files in [구직 정보] tab.
  // Only passes selectedTask?.id (never seekerFormData.taskId) so TASK-scoped files from other tasks never leak in.
  const activeSeekerIdForFiles = (
    seekerFormData?.id ||
    (formData as any).foreignJobSeekerId ||
    (formData as any).jobSeekerId ||
    (selectedTask as any)?.foreignJobSeekerId ||
    (selectedTask as any)?.jobSeekerId ||
    ""
  ).trim();
  const activeSeekerCustomerIdForFiles = (
    seekerFormData?.customerId ||
    formData.customerId ||
    selectedTask?.customerId ||
    ""
  ).trim();
  const activeSeekerManagementNoForFiles = (
    seekerFormData?.managementNo ||
    formData.managementNo ||
    selectedTask?.managementNo ||
    ""
  ).trim();
  const activeSeekerTaskIdForFiles = (selectedTask?.id || "").trim();
  const isSeekerFileSubscriptionActive =
    isModalOpen &&
    formData.isJobSeeker !== false &&
    Boolean(activeSeekerIdForFiles);

  useEffect(() => {
    if (!isSeekerFileSubscriptionActive) {
      setSeekerExistingFiles([]);
      return;
    }

    const unsubscribe = subscribeUnifiedFiles(
      {
        jobSeekerId: activeSeekerIdForFiles,
        customerId: activeSeekerCustomerIdForFiles || undefined,
        managementNo: activeSeekerManagementNoForFiles || undefined,
        taskId: activeSeekerTaskIdForFiles || undefined,
      },
      (files) => {
        const activeFiles = (files || []).filter(
          (f: any) => f?.status !== "archived" && f?.isArchived !== true
        );
        setSeekerExistingFiles(activeFiles);
      },
      (error) => {
        console.warn("[TaskList] Failed to subscribe seeker existing files:", error);
        handleFirestoreError(error, OperationType.LIST, "task_files");
      },
    );

    return () => {
      unsubscribe();
    };
  }, [
    isSeekerFileSubscriptionActive,
    activeSeekerIdForFiles,
    activeSeekerCustomerIdForFiles,
    activeSeekerManagementNoForFiles,
    activeSeekerTaskIdForFiles,
  ]);

  // Auto-expand "추가 정보 더보기" whenever extra customer fields become populated (e.g. customer connect / OCR / seeker load)
  useEffect(() => {
    if (!isModalOpen) return;
    const hasMore = hasMoreCustomerFields(formData);
    if (hasMore && !prevHasMoreCustomerRef.current) {
      setShowMoreCustomerInfo(true);
    }
    prevHasMoreCustomerRef.current = hasMore;
  }, [
    isModalOpen,
    formData.customerType,
    formData.customerEmail,
    formData.bankName,
    formData.accountNumber,
    formData.customerPostalCode,
    formData.customerAddress,
    formData.customerAddressDetail,
    formData.job,
    formData.workplace,
    formData.annualIncome,
    formData.schoolStatus,
    formData.schoolName,
    formData.schoolPhoneNumber,
    formData.passportIssueDate,
    formData.passportExpiryDate,
    formData.stayStartDate,
  ]);

  // Bidirectional shared person sync: Top (formData) -> Bottom (seekerFormData)
  const seekerFormDataRef = useRef<any>(seekerFormData);
  seekerFormDataRef.current = seekerFormData;
  const prevTopSharedRef = useRef<Record<string, any>>(extractTopSharedSnapshot(formData));
  const initialTaskCustomerSnapshotRef = useRef<{
    taskId: string;
    name: string;
    nameKor: string;
    contact: string;
    registrationNumber: string;
    passportNumber: string;
    birthDate: string;
    email: string;
  } | null>(null);
  const initialTaskSharedSnapshotRef = useRef<{
    scopeId: string;
    values: Record<SharedPersonFieldKey, string>;
  } | null>(null);
  const touchedSharedKeysRef = useRef<Set<SharedPersonFieldKey>>(new Set());

  const resetSharedPersonTracking = (
    scopeId: string,
    source: Record<string, any> | null | undefined,
  ) => {
    initialTaskSharedSnapshotRef.current = {
      scopeId,
      values: extractSharedPersonSnapshot("task", source || {}),
    };
    touchedSharedKeysRef.current = new Set();
  };

  const markSharedKeysTouched = (keys: Iterable<SharedPersonFieldKey>) => {
    for (const key of keys) {
      touchedSharedKeysRef.current.add(key);
    }
  };

  const markTaskPropRecordTouched = (record: Record<string, any> | null | undefined) => {
    if (!record) return;
    for (const [prop, val] of Object.entries(record)) {
      if (val === undefined) continue;
      const sharedKey = getSharedFieldKeyForEntityProp("task", prop);
      if (sharedKey) {
        touchedSharedKeysRef.current.add(sharedKey);
      }
    }
  };

  const mergeAutoLoadedIntoSharedBaseline = (
    prevForm: Record<string, any> | null | undefined,
    nextForm: Record<string, any> | null | undefined,
    expectedScopeId?: string,
  ) => {
    const current = initialTaskSharedSnapshotRef.current;
    if (!current) return;
    if (expectedScopeId && current.scopeId !== expectedScopeId) return;
    const prevSnap = extractSharedPersonSnapshot("task", prevForm || {});
    const nextSnap = extractSharedPersonSnapshot("task", nextForm || {});
    const updatedValues = { ...current.values };
    for (const field of SHARED_PERSON_FIELDS) {
      if (nextSnap[field.key] !== prevSnap[field.key] && !touchedSharedKeysRef.current.has(field.key)) {
        updatedValues[field.key] = nextSnap[field.key];
      }
    }
    initialTaskSharedSnapshotRef.current = {
      ...current,
      values: updatedValues,
    };
  };

  useEffect(() => {
    if (!isModalOpen) return;
    if (formData.customerType !== "foreigner" || !formData.isJobSeeker) {
      prevTopSharedRef.current = extractTopSharedSnapshot(formData);
      return;
    }

    const prevTop = prevTopSharedRef.current || {};
    const nextTopSnap = extractTopSharedSnapshot(formData);

    setSeekerFormData((prevSeeker: any) => {
      let changed = false;
      const updates: Record<string, any> = {};
      for (const { seekerKey, taskKey } of SHARED_PERSON_FIELD_MAP) {
        const taskVal = nextTopSnap[taskKey] ?? "";
        const prevTaskVal = prevTop[taskKey] ?? "";
        const seekerVal = prevSeeker?.[seekerKey] ?? "";
        // Propagate whenever the top field actually changed, OR when top has a value and bottom is blank
        const topChanged = taskVal !== prevTaskVal;
        const fillBlankBottom = taskVal !== "" && seekerVal === "";
        if ((topChanged || fillBlankBottom) && seekerVal !== taskVal) {
          updates[seekerKey] = taskVal;
          changed = true;
        }
      }
      for (const incomeKey of ["annualIncome", "annualIncomePrevYear2"] as const) {
        const taskVal = nextTopSnap[incomeKey] ?? "";
        const prevTaskVal = prevTop[incomeKey] ?? "";
        const seekerVal = prevSeeker?.[incomeKey] ?? "";
        const topChanged = taskVal !== prevTaskVal;
        const fillBlankBottom = taskVal !== "" && seekerVal === "";
        if ((topChanged || fillBlankBottom) && seekerVal !== taskVal) {
          updates[incomeKey] = taskVal;
          changed = true;
        }
      }
      const taskCustomerId = formData.customerId || "";
      if ((prevSeeker?.customerId || "") !== taskCustomerId) {
        updates.customerId = taskCustomerId;
        changed = true;
      }
      if (!changed) return prevSeeker;
      const next = { ...prevSeeker, ...updates };
      seekerFormDataRef.current = next;
      return next;
    });

    prevTopSharedRef.current = nextTopSnap;
  }, [
    isModalOpen,
    formData.customerType,
    formData.isJobSeeker,
    formData.customerId,
    formData.customerName,
    formData.customerNameKor,
    formData.customerGender,
    formData.customerBirthDate,
    formData.registrationNumber,
    formData.passportNumber,
    formData.customerContact,
    formData.customerEmail,
    formData.nationality,
    formData.customerPostalCode,
    formData.customerAddress,
    formData.customerAddressDetail,
    formData.visaType,
    formData.stayEndDate,
    formData.annualIncome,
    formData.annualIncomePrevYear2,
  ]);

  // Bidirectional shared person sync: Bottom (seekerFormData) -> Top (formData)
  const handleLinkedSeekerFormDataChange: React.Dispatch<React.SetStateAction<any>> = (
    updater,
  ) => {
    const prevSeeker = seekerFormDataRef.current;
    const nextSeeker = typeof updater === "function" ? updater(prevSeeker) : updater;
    if (!nextSeeker || nextSeeker === prevSeeker) return;

    seekerFormDataRef.current = nextSeeker;
    setSeekerFormData(nextSeeker);

    const taskUpdates: Record<string, any> = {};
    let hasTaskUpdate = false;
    for (const { seekerKey, taskKey } of SHARED_PERSON_FIELD_MAP) {
      const prevVal = prevSeeker?.[seekerKey] ?? "";
      const nextVal = nextSeeker?.[seekerKey] ?? "";
      if (nextVal !== prevVal) {
        taskUpdates[taskKey] = nextVal;
        const sharedKey = getSharedFieldKeyForEntityProp("task", taskKey);
        if (sharedKey) {
          touchedSharedKeysRef.current.add(sharedKey);
        }
        prevTopSharedRef.current = {
          ...prevTopSharedRef.current,
          [taskKey]: nextVal,
        };
        hasTaskUpdate = true;
      }
    }
    for (const incomeKey of ["annualIncome", "annualIncomePrevYear2"] as const) {
      const prevVal = prevSeeker?.[incomeKey] ?? "";
      const nextVal = nextSeeker?.[incomeKey] ?? "";
      if (nextVal !== prevVal) {
        taskUpdates[incomeKey] = nextVal;
        prevTopSharedRef.current = {
          ...prevTopSharedRef.current,
          [incomeKey]: nextVal,
        };
        hasTaskUpdate = true;
      }
    }

    if (hasTaskUpdate) {
      if (taskUpdates.customerName && String(taskUpdates.customerName).trim()) {
        clearRequiredError("customerName");
      }
      if (taskUpdates.customerContact && String(taskUpdates.customerContact).trim()) {
        clearRequiredError("customerContact");
      }
      setFormData((prevTask) => {
        let changed = false;
        const patched: Record<string, any> = {};
        for (const [k, v] of Object.entries(taskUpdates)) {
          if (((prevTask as any)[k] ?? "") !== (v ?? "")) {
            patched[k] = v;
            changed = true;
          }
        }
        return changed ? { ...prevTask, ...patched } : prevTask;
      });
    }
  };

  // Unified customer selection from [구직 정보] tab (reuses top customer connection flow)
  const handleSelectCustomerFromSeekerForm = (customerId: string) => {
    if (!customerId) {
      setFormData((prev) => ({
        ...prev,
        customerId: undefined,
      }));
      setIsNewCustomerSelected(false);
      setCustomerCandidates([]);
      setToast({
        message: "고객 연결이 해제되었습니다. 새로운 검색이 가능합니다.",
        type: "info",
      });
      return;
    }

    const found = customers.find((c) => c.id === customerId);
    if (found) {
      handleSelectCandidate(found);
    } else {
      getDoc(doc(db, "customers", customerId))
        .then((snap) => {
          if (snap.exists()) {
            handleSelectCandidate({ id: snap.id, ...snap.data() });
          }
        })
        .catch((err) => console.warn("[TaskList] Failed to load selected customer:", err));
    }
  };

  useEffect(() => {
    let cancelled = false;
    const fetchLinkedDocs = async () => {
      const linkedDocs = formData.linkedDocuments;
      if (!linkedDocs) {
        setLinkedDocsData({});
        return;
      }
      const dataObj: typeof linkedDocsData = {};
      try {
        if (linkedDocs.passport?.customerDocumentId) {
          const docSnap = await getDoc(doc(db, "customer_documents", linkedDocs.passport.customerDocumentId));
          if (docSnap.exists()) {
            const d = { id: docSnap.id, ...docSnap.data() } as CustomerDocument;
            if ((d as any).status !== "deleted") dataObj.passport = d;
          }
        }
        if (linkedDocs.profile_image?.customerDocumentId) {
          const docSnap = await getDoc(doc(db, "customer_documents", linkedDocs.profile_image.customerDocumentId));
          if (docSnap.exists()) {
            const d = { id: docSnap.id, ...docSnap.data() } as CustomerDocument;
            if ((d as any).status !== "deleted") dataObj.profile_image = d;
          }
        }
        const arcEntry = linkedDocs.alien_registration_card;
        if (arcEntry) {
          const frontId = arcEntry.front?.customerDocumentId;
          const backId = arcEntry.back?.customerDocumentId;
          if (frontId) {
            const snap = await getDoc(doc(db, "customer_documents", frontId));
            if (snap.exists()) {
              const d = { id: snap.id, ...snap.data() } as CustomerDocument;
              if ((d as any).status !== "deleted") dataObj.alien_registration_card = d;
            }
          }
          if (backId && backId !== frontId) {
            const snap = await getDoc(doc(db, "customer_documents", backId));
            if (snap.exists()) {
              const d = { id: snap.id, ...snap.data() } as CustomerDocument;
              if ((d as any).status !== "deleted") dataObj.alien_registration_card_back = d;
            }
          }
          // Fallback to top-level customerDocumentId if neither front nor back was populated
          if (!dataObj.alien_registration_card && !dataObj.alien_registration_card_back && arcEntry.customerDocumentId) {
            const snap = await getDoc(doc(db, "customer_documents", arcEntry.customerDocumentId));
            if (snap.exists()) {
              const d = { id: snap.id, ...snap.data() } as CustomerDocument;
              if ((d as any).status !== "deleted") {
                if ((d as any).documentSide === "back") {
                  dataObj.alien_registration_card_back = d;
                } else {
                  dataObj.alien_registration_card = d;
                }
              }
            }
          }
        }
        if (!cancelled) {
          setLinkedDocsData(dataObj);
        }
      } catch (err) {
        console.error("Failed to fetch linked customer documents:", err);
      }
    };
    fetchLinkedDocs();
    return () => {
      cancelled = true;
    };
  }, [formData.linkedDocuments]);

  const handleFileDelete = async (fileId: string, index?: number) => {
    let warningMessage: string | undefined = undefined;
    if (fileId && formData.customerId) {
      const targetFile =
        taskFiles.find((f: any) => f.id === fileId || f.driveFileId === fileId) ||
        commonCustomerFiles.find((f: any) => f.id === fileId || f.driveFileId === fileId);
      const isCommon =
        Boolean(targetFile?.isCommonDoc) ||
        targetFile?.fileScope === "CUSTOMER" ||
        resolveCommonDocumentType(targetFile?.category, targetFile?.name) !== null;
      if (isCommon) {
        const usage = await countOtherTasksUsingDocument({
          customerId: formData.customerId,
          customerDocumentId: targetFile?.customerDocumentId || (targetFile?.isCommonDoc ? targetFile?.id : undefined),
          driveFileId: targetFile?.driveFileId,
          excludeTaskId: selectedTask?.id,
        });
        if (usage.count > 0) {
          const previewList = usage.taskTitles.slice(0, 3).join(", ");
          const suffix = usage.count > 3 ? ` 외 ${usage.count - 3}건` : "";
          warningMessage = `이 서류는 다른 업무 ${usage.count}건(${previewList}${suffix})에서 사용 중입니다.\n삭제하면 해당 업무에서도 더 이상 열 수 없습니다. 정말 삭제하시겠습니까?`;
        }
      }
    }
    setFileToDelete({ id: fileId, index, warningMessage });
  };

  const executeFileDelete = async (fileId: string, index?: number) => {
    setIsDeleting(true);
    try {
      if (fileId) {
        // Optimistic local update
        setTaskFiles((prev) => prev.filter((f) => f.id !== fileId && f.driveFileId !== fileId));
        await removeUnifiedFile(fileId);
        if (formData.customerId) {
          await fetchCustomerDocuments(formData.customerId);
        }
        setToast({ message: "파일이 삭제되었습니다.", type: "success" });
      } else if (index !== undefined) {
        const fileToDel = pendingFiles[index];
        if (fileToDel && fileToDel.driveFileId) {
          try {
            await trashDriveFile(fileToDel.driveFileId);
          } catch (driveErr) {
            console.error("Failed to move pending file to trash in Drive:", driveErr);
          }
        }
        setPendingFiles((prev) => prev.filter((_, i) => i !== index));
        setToast({ message: "파일이 삭제되었습니다.", type: "success" });
      }
    } catch (error) {
      console.error("Error deleting file:", error);
      setToast({ message: "파일 삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
      setFileToDelete(null);
    }
  };

  const handleSaveRename = async (file: any, isPending: boolean, originalIndex?: number) => {
    if (!editingFileName.trim()) return;

    const lastDotIndex = file.name.lastIndexOf(".");
    const ext = lastDotIndex !== -1 ? file.name.substring(lastDotIndex) : "";
    let newBaseName = editingFileName.trim();
    if (newBaseName.endsWith(ext) && ext) {
      newBaseName = newBaseName.substring(0, newBaseName.length - ext.length);
    }
    const finalNewName = `${newBaseName}${ext}`;

    if (isPending && originalIndex !== undefined) {
      setPendingFiles((prev) => {
        const updated = [...prev];
        updated[originalIndex] = {
          ...updated[originalIndex],
          name: finalNewName,
        };
        return updated;
      });
      setToast({ message: "대기 파일명이 변경되었습니다.", type: "success" });
    } else if (file?.__localTaskId) {
      setPendingLocalTaskFiles((prev) =>
        prev.map((item) =>
          item.id === file.__localTaskId
            ? {
                ...item,
                name: finalNewName,
                file: new File([item.file], finalNewName, { type: item.file.type }),
              }
            : item
        )
      );
      setToast({ message: "대기 파일명이 변경되었습니다.", type: "success" });
    } else if (file.id) {
      try {
        setIsSaving(true);
        if (file.driveFileId) {
          await renameDriveFile(file.driveFileId, finalNewName);
        }
        await updateDoc(doc(db, "task_files", file.id), {
          name: finalNewName,
        });
        setToast({ message: "파일명이 정상적으로 변경되었습니다.", type: "success" });
      } catch (err: any) {
        console.error("Failed to rename file:", err);
        setToast({ message: err.message || "파일명 변경 중 오류가 발생했습니다.", type: "error" });
      } finally {
        setIsSaving(false);
      }
    }
    setEditingFileId(null);
    setEditingFileName("");
  };

  const buildTaskCustomerPreviewItems = (): SortablePreviewItem[] => {
    const items: SortablePreviewItem[] = [];

    pendingResidenceCardFiles.forEach((rf) => {
      items.push(
        toPreviewItemFromFile(rf.file, {
          key: `pending-res-${rf.id}`,
          name: `${rf.docName}_${rf.file.name}`,
          category: "외국인등록증",
        })
      );
    });

    if (passportFile) {
      items.push(
        toPreviewItemFromFile(passportFile, {
          key: "pending-passport",
          category: "여권",
        })
      );
    }

    if (checklistFile) {
      items.push(
        toPreviewItemFromFile(checklistFile, {
          key: "pending-checklist",
          category: "체크리스트",
        })
      );
    }

    if (profilePhotoFile) {
      items.push(
        toPreviewItemFromFile(profilePhotoFile, {
          key: "pending-profile-photo",
          category: "프로필사진",
        })
      );
    }

    pendingLocalTaskFiles.forEach((lf) => {
      items.push(
        toPreviewItemFromFile(lf.file, {
          key: `pending-local-${lf.id}`,
          name: lf.name,
          category: lf.category || "기타",
        })
      );
    });

    pendingFiles.forEach((pf, idx) => {
      items.push(
        toPreviewItemFromFile(pf, {
          key: `pending-${idx}`,
        })
      );
    });

    visibleTaskFiles.forEach((f) => {
      items.push(toPreviewItemFromFile(f));
    });

    commonCustomerFiles.forEach((f) => {
      items.push(toPreviewItemFromFile(f));
    });

    // Include customer/task profile photo if not already present as a file record
    const matchedCust = customers.find(
      (c) =>
        (formData.customerId && c.id === formData.customerId) ||
        (formData.customerName && c.name === formData.customerName)
    );
    const fallbackPhotoUrl =
      (formData as any).customerPhotoUrl ||
      (formData as any).photoUrl ||
      matchedCust?.profilePhotoUrl ||
      matchedCust?.photoUrl ||
      "";
    if (fallbackPhotoUrl) {
      const hasPhotoItem = items.some((it) => {
        const label = `${it.category || ""} ${it.name || ""}`.toLowerCase();
        return (
          label.includes("프로필") ||
          label.includes("증명사진") ||
          label.includes("표준규격사진") ||
          label.includes("여권사진") ||
          label.includes("여권 사진") ||
          (it.url && it.url === fallbackPhotoUrl) ||
          (it.driveFileId && fallbackPhotoUrl.includes(it.driveFileId))
        );
      });
      if (!hasPhotoItem) {
        items.push(
          toPreviewItemFromFile({
            key: `profile-photo:${formData.customerId || selectedTask?.id || "current"}`,
            name: `${formData.customerNameKor || formData.customerName || "고객"} 프로필 사진`,
            url: fallbackPhotoUrl,
            category: "프로필사진",
            mimeType: "image/jpeg",
          })
        );
      }
    }

    return items;
  };

  const handleFileDownload = async (file: any, forceDownload = false) => {
    const fileId = file.driveFileId || (file.id && typeof file.id === "string" && !file.id.startsWith("temp") && file.id.length > 20 ? file.id : null);
    if (!forceDownload) {
      const items = buildTaskCustomerPreviewItems();
      const targetItem = toPreviewItemFromFile(file, {
        driveFileId: fileId || undefined,
      });
      if (items.length > 0) {
        // Ensure clicked item is present even if not yet in state arrays
        const exists = items.some(
          (it) =>
            (targetItem.key && it.key === targetItem.key) ||
            (targetItem.driveFileId && it.driveFileId === targetItem.driveFileId) ||
            (targetItem.blob && it.blob === targetItem.blob) ||
            (targetItem.url && it.url === targetItem.url)
        );
        const list = exists ? items : [targetItem, ...items];
        openCustomerDocumentPreview(list, targetItem);
        return;
      }
      if (fileId) {
        await openAuthenticatedDriveFile(fileId, file.webViewLink, {
          name: file.name || file.fileName,
          mimeType: file.type || file.mimeType,
        });
        return;
      }
      const viewUrl =
        file.webViewLink ||
        (file.data?.startsWith("http") ? file.data : "");
      if (viewUrl && viewUrl.startsWith("http")) {
        await openAuthenticatedDriveFile(viewUrl, undefined, {
          name: file.name || file.fileName,
          mimeType: file.type || file.mimeType,
        });
        return;
      } else if (file.data && (file.data.startsWith("data:") || file.data.startsWith("blob:"))) {
        openDocumentPreview({
          url: file.data,
          name: file.name || file.fileName,
          mimeType: file.type || file.mimeType,
        });
        return;
      }
    }

    if (fileId) {
      await downloadAuthenticatedDriveFile(fileId, file.name, file.webViewLink);
      return;
    }

    if (file.data) {
      const link = document.createElement("a");
      link.href = file.data;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const downloadTemplate = (templateId: string) => {
    const template = templates.find((t) => t.id === templateId);
    if (!template) {
      setToast({ message: "서식 파일을 찾을 수 없습니다.", type: "error" });
      return;
    }

    if (template.files && template.files.length > 0) {
      const downloadableFiles = template.files.filter(
        (f: any) =>
          f.useFor === "both" ||
          f.useFor === "download" ||
          f.useFor === "download_1" ||
          f.useFor === "download_2",
      );
      const download1File = downloadableFiles.find(
        (f: any) => f.useFor === "download_1",
      );
      const download2File = downloadableFiles.find(
        (f: any) => f.useFor === "download_2",
      );
      const docFile = downloadableFiles.find(
        (f: any) => f.fileCategory === "hwp" || f.fileCategory === "word",
      );

      const fileToDownload =
        download1File ||
        download2File ||
        docFile ||
        downloadableFiles[0] ||
        template.files[0];

      if (fileToDownload.driveFileId) {
        downloadAuthenticatedDriveFile(fileToDownload.driveFileId, fileToDownload.fileName, fileToDownload.webViewLink)
          .catch((err) => console.error("[TaskList] template download failed:", err));
        return;
      } else if (fileToDownload.fileData) {
        const link = document.createElement("a");
        link.href = fileToDownload.fileData;
        link.download = fileToDownload.fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }
    }

    if (!template.fileData && !template.driveFileId) {
      setToast({ message: "서식 파일을 찾을 수 없습니다.", type: "error" });
      return;
    }

    if (template.driveFileId) {
      downloadAuthenticatedDriveFile(template.driveFileId, template.fileName, template.webViewLink)
        .catch((err) => console.error("[TaskList] template download failed:", err));
      return;
    }

    const link = document.createElement("a");
    link.href = template.fileData;
    link.download = template.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenModal = async (
    task?: Task,
    readOnly: boolean = false,
    draft?: ImmigrationTaskDraft | null,
    initialTab?: TaskFormTab,
  ) => {
    if (!task) {
      if (!canCreateTask) {
        setToast({ message: "업무를 등록할 권한이 없습니다.", type: "error" });
        return;
      }
    } else {
      const viewMode = getEffectiveTasksViewMode(profile);
      if (viewMode === "own" && task.assignedStaffId !== profile.uid) {
        setToast({ message: "해당 업무를 조회할 권한이 없습니다.", type: "error" });
        return;
      }
    }
    const effectiveReadOnly = task && !readOnly && !canEditTask(task) ? true : readOnly;
    setPendingFiles([]);
    setPendingLocalTaskFiles([]);
    setPendingResidenceCardFiles([]);
    setSaveFailedFiles([]);
    setSaveUploadProgress(0);
    setSaveHasFiles(false);
    setIsReadOnly(effectiveReadOnly);
    setIsFeeEditing(false);
    setPendingVisaChange(null);
    setVisaMismatchDialog(null);
    setOtherTaskContentErrors({});
    setRequiredFieldErrors({});
    setIsJobSeekerNewlyAdded(false);
    setIsUnlinkSeekerConfirmOpen(false);
    setSeekerExistingFiles([]);
    setProfilePhotoFile(null);
    setArcFrontFile(null);
    setArcBackFile(null);
    setArcFile(null);
    setCommonFiles([]);
    setAdditionalFiles([]);
    setSeekerFormData(createDefaultSeekerFormData());
    downPaymentDateChangedRef.current = false;
    resolvedVisaMismatchKeyRef.current = null;
    initialTaskCustomerSnapshotRef.current = null;
    clearOcrTemporaryState();

    if (task) {
      isDraftOriginRef.current = false;
      const normalizedTask = {
        ...task,
        status: normalizeTaskStatus(task.status, "consultation"),
      };
      initialTaskCustomerSnapshotRef.current = {
        taskId: normalizedTask.id,
        name: normalizeNameValue(normalizedTask.customerName),
        nameKor: normalizeNameValue(normalizedTask.customerNameKor),
        contact: (normalizedTask.customerContact || "").trim(),
        registrationNumber: (normalizedTask.registrationNumber || "").trim(),
        passportNumber: (normalizedTask.passportNumber || "").trim(),
        birthDate: (normalizedTask.customerBirthDate || "").trim(),
        email: (normalizedTask.customerEmail || "").trim(),
      };
      setSelectedTask(normalizedTask);
      prevTopSharedRef.current = extractTopSharedSnapshot(normalizedTask);
      resetSharedPersonTracking(normalizedTask.id, normalizedTask);
      setFormData(normalizedTask);

      const initialHasMore = hasMoreCustomerFields(normalizedTask);
      prevHasMoreCustomerRef.current = initialHasMore;
      setShowMoreCustomerInfo(initialHasMore);

      const seekerId = (task as any).foreignJobSeekerId || (task as any).jobSeekerId;
      const shouldLoadSeeker =
        task.isJobSeeker === true || (task.isJobSeeker === undefined && Boolean(seekerId));
      const isForeignerSeekerTask =
        normalizedTask.customerType === "foreigner" && shouldLoadSeeker;
      const resolvedInitialTab: TaskFormTab =
        initialTab === "fee" || initialTab === "schedule" || initialTab === "task"
          ? initialTab
          : initialTab === "jobSeeker"
            ? (isForeignerSeekerTask ? "jobSeeker" : "task")
            : (isForeignerSeekerTask ? "jobSeeker" : "task");
      setActiveFormTab(resolvedInitialTab);

      if (shouldLoadSeeker) {
        // Hydrate immediately from task shared fields + task.jobSearchInfo so saved values show without flicker
        const immediateSeeker = {
          ...createDefaultSeekerFormData(),
          ...extractSeekerFieldsFromTaskJobSearchInfo(normalizedTask),
          ...pickShared("task", "seeker", normalizedTask),
          managementNo: normalizedTask.managementNo || "",
          desiredVisaType: normalizedTask.jobSearchInfo?.desiredVisaType || normalizedTask.targetVisaType || "",
          annualIncome: normalizedTask.annualIncome || "",
          annualIncomePrevYear2: normalizedTask.annualIncomePrevYear2 || "",
        };
        seekerFormDataRef.current = immediateSeeker;
        setSeekerFormData(immediateSeeker);

        // Load linked foreign_job_seekers document for both shared person fields and [구직 정보] tab
        (async () => {
          try {
            let seekerData: any = null;
            if (seekerId) {
              const sDoc = await getDoc(doc(db, "foreign_job_seekers", seekerId));
              if (sDoc.exists()) seekerData = { id: sDoc.id, ...sDoc.data() };
            }
            if (!seekerData && task.managementNo) {
              const qMgmt = query(collection(db, "foreign_job_seekers"), where("managementNo", "==", task.managementNo));
              const snapMgmt = await getDocs(qMgmt);
              if (!snapMgmt.empty) seekerData = { id: snapMgmt.docs[0].id, ...snapMgmt.docs[0].data() };
            }
            if (!seekerData && task.customerId) {
              const q = query(collection(db, "foreign_job_seekers"), where("customerId", "==", task.customerId));
              const snap = await getDocs(q);
              if (!snap.empty) seekerData = { id: snap.docs[0].id, ...snap.docs[0].data() };
            }
            if (!seekerData && task.registrationNumber) {
              const qReg = query(collection(db, "foreign_job_seekers"), where("registrationNumber", "==", task.registrationNumber.trim()));
              const snapReg = await getDocs(qReg);
              if (!snapReg.empty) seekerData = { id: snapReg.docs[0].id, ...snapReg.docs[0].data() };
            }
            if (!seekerData && task.customerName) {
              const q = query(collection(db, "foreign_job_seekers"), where("name", "==", task.customerName.trim()));
              const snap = await getDocs(q);
              if (!snap.empty) seekerData = { id: snap.docs[0].id, ...snap.docs[0].data() };
            }
            if (seekerData) {
              // Merge seeker values into empty task fields FIRST before syncing top->bottom
              const shared = getSharedJobSeekerTaskFields(seekerData, task);
              const mergedTop = {
                ...normalizedTask,
                ...shared,
              };
              const hydratedSeeker = {
                ...populateSeekerFormFromDoc(seekerData, mergedTop),
                ...pickShared("task", "seeker", mergedTop, seekerData),
              };
              prevTopSharedRef.current = extractTopSharedSnapshot(mergedTop);
              seekerFormDataRef.current = hydratedSeeker;
              setSeekerFormData(hydratedSeeker);

              setFormData((prev) => {
                const nextForm = {
                  ...prev,
                  ...shared,
                  // Strictly preserve this specific task's fees, contract, and content
                  totalFee: task.totalFee ?? prev.totalFee ?? 0,
                  downPayment: task.downPayment ?? prev.downPayment ?? 0,
                  downPaymentDate: task.downPaymentDate ?? prev.downPaymentDate ?? "",
                  isDownPaymentPaid: task.isDownPaymentPaid ?? prev.isDownPaymentPaid ?? false,
                  balance: task.balance ?? prev.balance ?? 0,
                  balanceDate: task.balanceDate ?? prev.balanceDate ?? "",
                  isBalancePaid: task.isBalancePaid ?? prev.isBalancePaid ?? false,
                  itemizedFees: task.itemizedFees ?? prev.itemizedFees ?? [],
                  contractDate: task.contractDate ?? prev.contractDate,
                  taskContent: task.taskContent ?? prev.taskContent,
                  customTaskContent: task.customTaskContent ?? prev.customTaskContent,
                  status: normalizeTaskStatus(task.status, prev.status || "consultation"),
                  jobSeekerId: seekerData.id,
                  foreignJobSeekerId: seekerData.id,
                  managementNo: seekerData.managementNo || prev.managementNo,
                  isJobSeeker: true,
                };
                prevTopSharedRef.current = extractTopSharedSnapshot(nextForm);
                mergeAutoLoadedIntoSharedBaseline(prev, nextForm, normalizedTask.id);
                if (
                  initialTaskCustomerSnapshotRef.current &&
                  initialTaskCustomerSnapshotRef.current.taskId === normalizedTask.id &&
                  !hasCustomerNameChanged(initialTaskCustomerSnapshotRef.current, {
                    name: prev.customerName,
                    nameKor: prev.customerNameKor,
                  })
                ) {
                  initialTaskCustomerSnapshotRef.current = {
                    ...initialTaskCustomerSnapshotRef.current,
                    name: normalizeNameValue(nextForm.customerName),
                    nameKor: normalizeNameValue(nextForm.customerNameKor),
                  };
                }
                return nextForm;
              });
              if (initialTab === "jobSeeker") {
                setActiveFormTab("jobSeeker");
              }
            } else if (task.isJobSeeker) {
              // Task marked as isJobSeeker but no seeker doc found yet: prefill from task shared fields + task.jobSearchInfo + peeked managementNo
              const peekedNo = await generateJobSeekerManagementNo(true);
              const fallbackSeeker = {
                ...createDefaultSeekerFormData(),
                ...extractSeekerFieldsFromTaskJobSearchInfo(task),
                ...pickShared("task", "seeker", normalizedTask),
                managementNo: task.managementNo || peekedNo,
                desiredVisaType: task.jobSearchInfo?.desiredVisaType || task.targetVisaType || "",
                annualIncome: task.annualIncome || "",
                annualIncomePrevYear2: task.annualIncomePrevYear2 || "",
              };
              seekerFormDataRef.current = fallbackSeeker;
              setSeekerFormData(fallbackSeeker);
            }
          } catch (loadErr) {
            console.warn("Failed to auto-load shared fields from foreign_job_seekers:", loadErr);
          }
        })();
      }
    } else {
      setSelectedTask(null);
      setPassportFile(null);
      setChecklistFile(null);
      setAlienRegistrationCardFile(null);
      prevHasMoreCustomerRef.current = false;
      setShowMoreCustomerInfo(false);
      const defaultType = (
        draft?.type ||
        (filterType !== "all" ? filterType : "출입국(VISA)")
      ) as Task["type"];
      const serialNumber = await generateSerialNumber(defaultType, true);

      if (draft) {
        const isJobSeekerDraft = Boolean(draft.isJobSeeker);
        const isLookupDraft = Boolean(
          draft.sourceChecklistId || draft.taskContent || draft.visaType || draft.targetVisaType,
        );
        isDraftOriginRef.current = isLookupDraft;
        const draftRequirements = cloneChecklistItems(draft.requirements || []);
        const draftDocuments = cloneChecklistItems(draft.requiredDocuments || []);
        const validReqIds = new Set(draftRequirements.map((r) => r.id));
        const selectedReqIds = Array.from(
          new Set(
            (draft.selectedRequirementIds || []).filter((id) =>
              validReqIds.has(id),
            ),
          ),
        );
        const autoFee = isLookupDraft
          ? getAutoFeeForState(
              draft.taskContent,
              draft.visaType,
              draft.targetVisaType,
              [],
            )
          : 0;

        const initialDraftForm: Partial<Task> = {
          serialNumber,
          customerName: "",
          customerContact: "",
          customerEmail: "",
          customerBirthDate: "",
          customerGender: "male",
          customerPostalCode: "",
          customerAddress: "",
          customerAddressDetail: "",
          customerType: draft.customerType || "foreigner",
          registrationNumber: "",
          passportNumber: "",
          passportIssueDate: "",
          passportExpiryDate: "",
          visaType: draft.visaType || "",
          targetVisaType: draft.targetVisaType || "",
          stayStartDate: "",
          stayEndDate: "",
          bankName: "",
          accountNumber: "",
          nationality: "",
          job: "",
          annualIncome: "",
          annualIncomePrevYear2: "",
          isJobSeeker: isJobSeekerDraft,
          schoolStatus: "none",
          schoolType: "accredited",
          workplace: "",
          schoolName: "",
          type: defaultType,
          taskContent: draft.taskContent || "",
          customTaskContent: "",
          requirements: draftRequirements,
          requiredDocuments: draftDocuments,
          checklistProgress: {
            requirements: selectedReqIds,
            requiredDocuments: [],
          },
          status: "consultation",
          contractDate: format(new Date(), "yyyy-MM-dd"),
          receptionDate: format(new Date(), "yyyy-MM-dd"),
          submissionDeadline: "",
          totalFee: autoFee,
          downPayment: 0,
          balance: autoFee,
          isDownPaymentPaid: false,
          downPaymentDate: "",
          isBalancePaid: false,
          balanceDate: "",
          assignedStaffId: profile.uid,
          schedules: [],
          lastContactAt: "",
          nextContactDate: "",
          isContactRequired: false,
          isContactCompleted: false,
          description: "",
        };
        prevTopSharedRef.current = extractTopSharedSnapshot(initialDraftForm);
        resetSharedPersonTracking("new", initialDraftForm);
        setFormData(initialDraftForm);

        if (isJobSeekerDraft) {
          const peekedNo = await generateJobSeekerManagementNo(true);
          const initialSeeker = {
            ...createDefaultSeekerFormData(),
            ...pickShared("task", "seeker", initialDraftForm),
            managementNo: peekedNo,
            desiredVisaType: draft.targetVisaType || "",
          };
          seekerFormDataRef.current = initialSeeker;
          setSeekerFormData(initialSeeker);
        }
        setActiveFormTab(
          draft.initialTab || (isJobSeekerDraft ? "jobSeeker" : "task"),
        );

        if (isLookupDraft) {
          setToast({
            message:
              "출입국 업무 조회에서 선택한 내용을 신규 업무등록 창에 반영했습니다.",
            type: "info",
          });
        }
      } else {
        isDraftOriginRef.current = false;
        setActiveFormTab(
          initialTab && initialTab !== "jobSeeker" ? initialTab : "task",
        );
        const initialNewForm: Partial<Task> = {
          serialNumber,
          customerName: "",
          customerContact: "",
          customerEmail: "",
          customerBirthDate: "",
          customerGender: "male",
          customerPostalCode: "",
          customerAddress: "",
          customerAddressDetail: "",
          customerType: "domestic",
          registrationNumber: "",
          passportNumber: "",
          passportIssueDate: "",
          passportExpiryDate: "",
          visaType: "",
          targetVisaType: "",
          stayStartDate: "",
          stayEndDate: "",
          bankName: "",
          accountNumber: "",
          nationality: "",
          job: "",
          annualIncome: "",
          annualIncomePrevYear2: "",
          isJobSeeker: false,
          schoolStatus: "none",
          schoolType: "accredited",
          workplace: "",
          schoolName: "",
          type: defaultType,
          taskContent: "",
          customTaskContent: "",
          status: "consultation",
          contractDate: format(new Date(), "yyyy-MM-dd"),
          receptionDate: format(new Date(), "yyyy-MM-dd"),
          submissionDeadline: "",
          totalFee: 0,
          downPayment: 0,
          balance: 0,
          isDownPaymentPaid: false,
          downPaymentDate: "",
          isBalancePaid: false,
          balanceDate: "",
          assignedStaffId: profile.uid,
          schedules: [],
          lastContactAt: "",
          nextContactDate: "",
          isContactRequired: false,
          isContactCompleted: false,
          description: "",
        };
        prevTopSharedRef.current = extractTopSharedSnapshot(initialNewForm);
        resetSharedPersonTracking("new", initialNewForm);
        setFormData(initialNewForm);
      }
    }
    setIsModalOpen(true);
  };

  const handleToggleJobSeeker = async (nextChecked: boolean) => {
    if (formData.isDeleted || isReadOnly) return;

    if (nextChecked) {
      setFormData((prev) => ({ ...prev, isJobSeeker: true }));
      setIsJobSeekerNewlyAdded(true);

      // Hydrate existing seeker if task already had a linked seekerId, otherwise peek a new managementNo
      const existingSeekerId =
        seekerFormData?.id ||
        (formData as any).foreignJobSeekerId ||
        (formData as any).jobSeekerId ||
        (selectedTask as any)?.foreignJobSeekerId ||
        (selectedTask as any)?.jobSeekerId;

      if (existingSeekerId && !seekerFormData?.id) {
        try {
          const sDoc = await getDoc(doc(db, "foreign_job_seekers", existingSeekerId));
          if (sDoc.exists()) {
            const sData = { id: sDoc.id, ...sDoc.data() };
            const shared = getSharedJobSeekerTaskFields(sData, formData);
            const mergedTop = { ...formData, ...shared, isJobSeeker: true };
            const mergedSeeker = {
              ...populateSeekerFormFromDoc(sData, mergedTop),
              ...pickShared("task", "seeker", mergedTop, sData),
            };
            prevTopSharedRef.current = extractTopSharedSnapshot(mergedTop);
            seekerFormDataRef.current = mergedSeeker;
            setSeekerFormData(mergedSeeker);
            setFormData((prev) => {
              const nextForm = { ...prev, ...shared, isJobSeeker: true };
              mergeAutoLoadedIntoSharedBaseline(prev, nextForm, selectedTask?.id || "new");
              return nextForm;
            });
            return;
          }
        } catch (err) {
          console.warn("[TaskList] Failed to reload existing seeker on toggle ON:", err);
        }
      }

      // Sync all 14 current top shared fields into seekerFormData when toggling ON
      prevTopSharedRef.current = extractTopSharedSnapshot(formData);
      if (!seekerFormData?.managementNo) {
        try {
          const [peekedNo, loadedStatusConfig] = await Promise.all([
            generateJobSeekerManagementNo(true),
            ensureStatusConfigLoaded(),
          ]);
          const matchedSeekerStatus = getMatchedSeekerStatus(
            normalizeTaskStatus(formData.status, "consultation"),
            loadedStatusConfig.mappings,
            seekerFormData?.status || null,
          );
          const legacyFromTask = extractSeekerFieldsFromTaskJobSearchInfo(formData);
          setSeekerFormData((prev: any) => {
            const next = {
              ...prev,
              ...legacyFromTask,
              ...pickShared("task", "seeker", formData, prev),
              fillDate: prev.fillDate || format(new Date(), "yyyy.MM.dd"),
              managementNo: prev.managementNo || peekedNo,
              desiredVisaType: prev.desiredVisaType || legacyFromTask.desiredVisaType || formData.targetVisaType || "",
              annualIncome: prev.annualIncome || formData.annualIncome || "",
              annualIncomePrevYear2: prev.annualIncomePrevYear2 || formData.annualIncomePrevYear2 || "",
              status: matchedSeekerStatus || prev.status || "등록",
            };
            seekerFormDataRef.current = next;
            return next;
          });
        } catch (err) {
          console.warn("[TaskList] Failed to peek managementNo:", err);
        }
      } else {
        setSeekerFormData((prev: any) => {
          const next = {
            ...prev,
            ...pickShared("task", "seeker", formData, prev),
          };
          seekerFormDataRef.current = next;
          return next;
        });
      }
      return;
    }

    // Turning OFF
    const wasLinkedSeeker = Boolean(
      selectedTask &&
        (selectedTask.isJobSeeker ||
          seekerFormData?.id ||
          (selectedTask as any).foreignJobSeekerId ||
          (selectedTask as any).jobSeekerId),
    );
    if (wasLinkedSeeker) {
      setIsUnlinkSeekerConfirmOpen(true);
      return;
    }

    setFormData((prev) => ({ ...prev, isJobSeeker: false }));
    setIsJobSeekerNewlyAdded(false);
    if (activeFormTab === "jobSeeker") {
      setActiveFormTab("task");
    }
  };

  const handleConfirmUnlinkJobSeeker = () => {
    setFormData((prev) => ({ ...prev, isJobSeeker: false }));
    setIsJobSeekerNewlyAdded(false);
    if (activeFormTab === "jobSeeker") {
      setActiveFormTab("task");
    }
    setIsUnlinkSeekerConfirmOpen(false);
  };

  const handleTaskStatusChange = async (rawStatus: string) => {
    const nextTaskStatus = normalizeTaskStatus(rawStatus, "consultation");
    setFormData((prev) => ({
      ...prev,
      status: nextTaskStatus,
    }));
    if (formData.customerType === "foreigner" && formData.isJobSeeker) {
      try {
        const cfg = isStatusConfigLoaded
          ? seekerStatusConfigRef.current
          : await ensureStatusConfigLoaded();
        const currentSeekerStatus = seekerFormDataRef.current?.status || seekerFormData?.status || null;
        const matchedSeeker = getMatchedSeekerStatus(
          nextTaskStatus,
          cfg.mappings,
          currentSeekerStatus,
        );
        if (matchedSeeker && matchedSeeker !== currentSeekerStatus) {
          setSeekerFormData((prev: any) => {
            const next = { ...prev, status: matchedSeeker };
            seekerFormDataRef.current = next;
            return next;
          });
        }
      } catch (err) {
        console.warn("[TaskList] Failed to sync seeker status on task status change:", err);
      }
    }
  };

  const handleSeekerStatusChange = async (nextSeekerStatus: string) => {
    setSeekerFormData((prev: any) => {
      const next = { ...prev, status: nextSeekerStatus };
      seekerFormDataRef.current = next;
      return next;
    });
    try {
      const cfg = isStatusConfigLoaded
        ? seekerStatusConfigRef.current
        : await ensureStatusConfigLoaded();
      setFormData((prev) => {
        const matchedTask = getMatchedTaskStatus(
          nextSeekerStatus,
          cfg.mappings,
          cfg.taskStatuses,
          prev.status,
        );
        if (!matchedTask) return prev;
        const nextTaskStatus = normalizeTaskStatus(matchedTask, prev.status || "consultation");
        if (nextTaskStatus === prev.status) return prev;
        return {
          ...prev,
          status: nextTaskStatus,
        };
      });
    } catch (err) {
      console.warn("[TaskList] Failed to sync task status on seeker status change:", err);
    }
  };

  const handleDownPaymentDateChange = (dateStr: string) => {
    const prevDownPaymentDate = (formData.downPaymentDate || "").trim();
    const nextDateStr = (dateStr || "").trim();
    const isActualChange = nextDateStr !== prevDownPaymentDate;
    if (isActualChange) {
      downPaymentDateChangedRef.current = true;
    }

    const isLinkedSeeker = Boolean(
      formData.customerType === "foreigner" &&
        (formData.isJobSeeker ||
          seekerFormDataRef.current?.id ||
          (selectedTask as any)?.jobSeekerId ||
          (selectedTask as any)?.foreignJobSeekerId),
    );

    const resolved = isActualChange
      ? resolveDownPaymentStatusUpdate({
          newDownPaymentDate: nextDateStr,
          currentTaskStatus: formData.status,
          currentContractDate: formData.contractDate,
          currentSeekerStatus: seekerFormDataRef.current?.status || seekerFormData?.status,
          isLinkedSeeker,
          mappings: isStatusConfigLoaded ? seekerStatusConfigRef.current.mappings : undefined,
        })
      : null;

    setFormData((prev) => ({
      ...prev,
      downPaymentDate: nextDateStr,
      isDownPaymentPaid: !!nextDateStr,
      ...(resolved && resolved.contractDateChanged && resolved.nextContractDate
        ? { contractDate: resolved.nextContractDate }
        : {}),
      ...(resolved && resolved.taskStatusChanged && resolved.nextTaskStatus
        ? { status: resolved.nextTaskStatus }
        : {}),
    }));

    if (isLinkedSeeker) {
      setSeekerFormData((prev: any) => {
        const next = {
          ...prev,
          downPaymentDate: nextDateStr,
          isDownPaymentPaid: !!nextDateStr,
          ...(resolved && resolved.seekerStatusChanged && resolved.nextSeekerStatus
            ? { status: resolved.nextSeekerStatus, statusUpdatedAt: new Date().toISOString() }
            : {}),
        };
        seekerFormDataRef.current = next;
        return next;
      });
    }
  };

  const handleSelectFormTab = (nextTab: TaskFormTab) => {
    const scrollEl = modalScrollContainerRef.current;
    const anchorEl = tabBarAnchorRef.current;
    let stuckScrollTop: number | null = null;
    if (scrollEl && anchorEl) {
      const anchorTop =
        anchorEl.getBoundingClientRect().top -
        scrollEl.getBoundingClientRect().top +
        scrollEl.scrollTop;
      if (scrollEl.scrollTop > anchorTop) {
        stuckScrollTop = Math.max(0, anchorTop);
      }
    }

    setActiveFormTab(nextTab);
    if (nextTab === "jobSeeker") {
      setIsJobSeekerNewlyAdded(false);
    }

    if (stuckScrollTop !== null && scrollEl) {
      const targetTop = stuckScrollTop;
      requestAnimationFrame(() => {
        if (modalScrollContainerRef.current) {
          modalScrollContainerRef.current.scrollTop = targetTop;
        }
      });
    }
  };

  const hasUnsavedQueuedFiles = () => {
    return Boolean(
      pendingFiles.length > 0 ||
        pendingLocalTaskFiles.length > 0 ||
        pendingResidenceCardFiles.length > 0 ||
        passportFile ||
        checklistFile ||
        alienRegistrationCardFile ||
        profilePhotoFile ||
        arcFrontFile ||
        arcBackFile ||
        arcFile ||
        commonFiles.length > 0 ||
        additionalFiles.length > 0 ||
        currentDriveFolderId
    );
  };

  const handleCloseModal = () => {
    if (isSavingRef.current || isSaving) return;
    downPaymentDateChangedRef.current = false;
    setPendingDepositRevertConfirm(null);
    setPendingFiles([]);
    setPendingLocalTaskFiles([]);
    setPendingResidenceCardFiles([]);
    setSaveFailedFiles([]);
    setSaveUploadProgress(0);
    setSaveHasFiles(false);
    setPassportFile(null);
    setChecklistFile(null);
    setAlienRegistrationCardFile(null);
    setProfilePhotoFile(null);
    setArcFrontFile(null);
    setArcBackFile(null);
    setArcFile(null);
    setCommonFiles([]);
    setAdditionalFiles([]);
    setSeekerExistingFiles([]);
    setSeekerFormData(createDefaultSeekerFormData());
    setActiveFormTab("task");
    setIsJobSeekerNewlyAdded(false);
    setIsUnlinkSeekerConfirmOpen(false);
    setCurrentDriveFolderId(null);
    setSaveConfirm(false);
    setIsModalOpen(false);
    setIsModalFullScreen(false);
    setIsCancelConfirmOpen(false);
    setIsFeeEditing(false);
    isDraftOriginRef.current = false;
    setPendingVisaChange(null);
    setVisaMismatchDialog(null);
    setOtherTaskContentErrors({});
    resolvedVisaMismatchKeyRef.current = null;
    clearOcrTemporaryState();
  };

  const handleCancel = () => {
    if (isSavingRef.current || isSaving) return;
    setOtherTaskContentErrors({});

    if (hasUnsavedQueuedFiles() && !isReadOnly) {
      setIsCancelConfirmOpen(true);
      return;
    }

    // If we are currently editing an existing task, go back to read-only view
    if (selectedTask && !isReadOnly) {
      setIsReadOnly(true);
      setIsFeeEditing(false);
      setIsJobSeekerNewlyAdded(false);
      setIsUnlinkSeekerConfirmOpen(false);
      setFormData({
        ...selectedTask,
        status: normalizeTaskStatus(selectedTask.status, "consultation"),
      }); // Reset form data to original task values
      if (!selectedTask.isJobSeeker && activeFormTab === "jobSeeker") {
        setActiveFormTab("task");
      }
      return;
    }

    setIsFeeEditing(false);
    handleCloseModal();
  };

  const handleCancelConfirm = async () => {
    setIsDeleting(true);
    const folderId =
      currentDriveFolderId ||
      (pendingFiles.length > 0 ? pendingFiles[0].driveFolderId : null);
    if (folderId) {
      try {
        // Delete the whole task folder (serial number folder)
        await deleteFileFromDrive(folderId);
      } catch (err) {
        console.error("Cleanup failed on cancel", err);
      }
    }
    setIsDeleting(false);
    handleCloseModal();
  };

  const archiveCustomerDocument = async (
    customerId: string,
    documentType: "passport" | "alien_registration_card" | "profile_image",
    fileName: string,
    driveFileId: string,
    webViewLink: string,
    size: number,
    mimeType: string,
    documentSide?: "front" | "back",
    _documentGroupId?: string,
    explicitTaskId?: string
  ): Promise<string | null> => {
    let category = "기타";
    if (documentType === "profile_image") category = "프로필사진";
    else if (documentType === "passport") category = "여권";
    else if (documentType === "alien_registration_card") {
      category = documentSide === "front" ? "외국인등록증_앞면" : (documentSide === "back" ? "외국인등록증_뒷면" : "외국인등록증");
    }

    return await syncCustomerDocumentReference(
      customerId,
      category,
      fileName,
      driveFileId,
      webViewLink,
      size,
      mimeType,
      profile.uid,
      profile.displayName,
      explicitTaskId || selectedTask?.id,
      documentSide
    );
  };

  const handleSetRepresentativeDoc = async (docId: string, type: "passport" | "alien_registration_card" | "profile_image") => {
    if (!formData.customerId) return;
    if (profile.role !== "admin" && profile.role !== "manager") {
      setToast({ message: "대표 문서를 변경할 권한이 없습니다. (관리자 또는 팀장만 가능)", type: "error" });
      return;
    }

    try {
      // 1. Query existing documents
      const q = query(
        collection(db, "customer_documents"),
        where("customerId", "==", formData.customerId),
        where("documentType", "==", type)
      );
      const snap = await getDocs(q);
      const targetDoc = snap.docs.find((d) => d.id === docId);
      const targetSide = targetDoc?.data()?.documentSide as "front" | "back" | undefined;

      await runTransaction(db, async (transaction) => {
        for (const docSnap of snap.docs) {
          const transSnap = await transaction.get(docSnap.ref);
          if (!transSnap.exists()) continue;
          const dData = transSnap.data();
          if (dData.status === "deleted") continue;
          if (transSnap.id === docId) {
            transaction.update(docSnap.ref, {
              isCurrent: true,
              status: "active"
            });
          } else {
            // Side-aware: if setting one side of ARC as current, keep the opposite side active!
            const keepOppositeSide =
              type === "alien_registration_card" &&
              targetSide &&
              dData.documentSide &&
              dData.documentSide !== targetSide &&
              dData.isCurrent === true;
            if (!keepOppositeSide) {
              transaction.update(docSnap.ref, {
                isCurrent: false,
                status: "archived"
              });
            }
          }
        }
      });

      if (type === "profile_image" && targetDoc?.data()?.driveFileId) {
        await syncCustomerProfilePhotoFields(formData.customerId, targetDoc.data().driveFileId);
      }

      setToast({ message: "대표 문서가 변경되었습니다.", type: "success" });
      
      // Re-fetch history & representative docs
      await fetchCustomerDocuments(formData.customerId);
      
      // Re-open history modal with updated docs
      const updatedQ = query(
        collection(db, "customer_documents"),
        where("customerId", "==", formData.customerId),
        where("documentType", "==", type),
        orderBy("uploadedAt", "desc")
      );
      const updatedSnap = await getDocs(updatedQ);
      const updatedDocs = updatedSnap.docs
        .map(d => ({ ...d.data(), id: d.id }) as CustomerDocument)
        .filter((d: any) => d.status !== "deleted");
      setDocHistoryModal({
        isOpen: true,
        documentType: type,
        docs: updatedDocs
      });
    } catch (err) {
      console.error("Failed to set representative doc:", err);
      setToast({ message: "대표 문서 설정에 실패했습니다.", type: "error" });
    }
  };

  const handleApplyVersionToCurrentTask = async (
    targetDoc: CustomerDocument,
    type: "passport" | "alien_registration_card" | "profile_image"
  ) => {
    try {
      const side = (targetDoc as any).documentSide as "front" | "back" | undefined;
      const newRef = {
        customerDocumentId: targetDoc.id,
        version: targetDoc.version || 1,
        linkedAt: new Date().toISOString(),
        ...(side ? { documentSide: side } : {}),
      };
      const existingEntry = (formData.linkedDocuments as any)?.[type];
      const nextEntry = buildNewLinkedDocEntry(type, existingEntry, newRef, side);
      const updatedLinkedDocs = {
        ...(formData.linkedDocuments || {}),
        [type]: nextEntry,
      };

      setFormData(prev => ({
        ...prev,
        linkedDocuments: updatedLinkedDocs
      }));

      if (selectedTask?.id) {
        await updateDoc(doc(db, "tasks", selectedTask.id), {
          linkedDocuments: updatedLinkedDocs
        });
        setSelectedTask(prev =>
          prev && prev.id === selectedTask.id
            ? { ...prev, linkedDocuments: updatedLinkedDocs }
            : prev
        );
      }

      const appliedDateLabel = getCommonDocDateLabel(
        targetDoc,
        docHistoryModal?.docs?.length ? docHistoryModal.docs : allCustomerDocs
      );
      setToast({ message: `이 업무에만 ${appliedDateLabel} 문서가 적용되었습니다.`, type: "success" });
    } catch (err) {
      console.error("Failed to apply version to current task:", err);
      setToast({ message: "이 업무에 버전 적용 중 오류가 발생했습니다.", type: "error" });
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const canModifyModal = selectedTask ? canEditTask(selectedTask) : canCreateTask;
    if (!isReadOnly && canModifyModal) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const canModifyModal = selectedTask ? canEditTask(selectedTask) : canCreateTask;
    if (isReadOnly || isUploading || !canModifyModal) return;

    const files = Array.from(e.dataTransfer.files) as File[];
    if (files.length === 1) {
      // Process first file and prompt for renaming before upload
      const file = files[0];
      setUploadRenameModal({
        file,
        customName: file.name,
      });
    } else if (files.length > 1) {
      uploadMultipleFiles(files);
    }
  };

  const updateChecklistProgressForFile = (fileName: string, docName?: string) => {
    let inferredDocName = docName;
    if (!inferredDocName) {
      const matchedDoc = formData.requiredDocuments?.find(
        (d) =>
          fileName.includes(d.text) ||
          (d.text.includes("표준규격사진") &&
            fileName.includes("여권 사진")),
      );
      if (matchedDoc) {
        inferredDocName = matchedDoc.text;
      } else {
        const matchedReq = formData.requirements?.find((r) =>
          fileName.includes(r.text),
        );
        if (matchedReq) inferredDocName = matchedReq.text;
      }
    }

    if (inferredDocName) {
      let matchedId: string | null = null;
      let matchedType: "requirements" | "requiredDocuments" | null = null;

      const reqDoc = (formData.requiredDocuments || []).find(
        (d) => d.text === inferredDocName,
      );
      if (reqDoc) {
        matchedId = reqDoc.id;
        matchedType = "requiredDocuments";
      } else {
        const req = (formData.requirements || []).find(
          (r) => r.text === inferredDocName,
        );
        if (req) {
          matchedId = req.id;
          matchedType = "requirements";
        }
      }

      if (matchedId && matchedType) {
        const currentList = formData.checklistProgress?.[matchedType] || [];
        if (!currentList.includes(matchedId)) {
          const updatedList = [...currentList, matchedId];
          const updatedProgress = {
            ...formData.checklistProgress,
            [matchedType]: updatedList,
          };
          setFormData((prev) => ({
            ...prev,
            checklistProgress: updatedProgress,
          }));

          if (selectedTask && isReadOnly) {
            updateDoc(doc(db, "tasks", selectedTask.id), {
              checklistProgress: updatedProgress,
            }).catch((err) =>
              console.error("Failed to update checklist progress:", err),
            );
          }
        }
      }
    }
  };

  const syncCustomerPhotoIfApplicable = async (fileName: string, driveFileId: string, webViewLink: string) => {
    // Disabled according to Section 12 requirements: Passport or ARC upload must not auto-sync profile photos.
    return;
  };

  const handleOcrComplete = async (
    documentId: string,
    ocrStatus: string,
    ocrData: any,
    ocrConfidence: number,
    validationErrors: string[]
  ) => {
    try {
      const docRef = doc(db, "customer_documents", documentId);
      await updateDoc(docRef, {
        ocrStatus,
        ocrData,
        ocrConfidence,
        validationErrors,
        ocrEngine: "tesseract-browser-local",
        ocrProcessedAt: new Date().toISOString(),
      });

      if (formData.customerId) {
        await fetchCustomerDocuments(formData.customerId);
      }

      setToast({ message: "문서 자동인식 결과가 저장되었습니다.", type: "success" });
    } catch (err) {
      console.error("Failed to save OCR results to document:", err);
      setToast({ message: "OCR 결과 저장 중 오류가 발생했습니다.", type: "error" });
    }
  };

  const handleApplyOcrToCustomer = async (
    selectedFields: Record<string, any>,
    saveOnlyOcr: boolean
  ) => {
    try {
      if (!saveOnlyOcr && Object.keys(selectedFields).length > 0) {
        // Filter out empty strings/arrays so missing sides never overwrite existing saved values
        const mappedFields: Record<string, any> = {};
        for (const [k, v] of Object.entries(selectedFields)) {
          if (v === undefined || v === null) continue;
          if (typeof v === "string" && v.trim() === "") continue;
          if (Array.isArray(v) && v.filter(Boolean).length === 0) continue;
          mappedFields[k] = v;
        }
        if (mappedFields.gender !== undefined) {
          const normGender = String(mappedFields.gender).trim();
          if (normGender === "남성" || normGender === "M" || normGender === "male") {
            mappedFields.customerGender = "male";
          } else if (normGender === "여성" || normGender === "F" || normGender === "female") {
            mappedFields.customerGender = "female";
          }
        }
        if (mappedFields.marriageStatus !== undefined || mappedFields.maritalStatus !== undefined) {
          const normMarriage = String(mappedFields.marriageStatus || mappedFields.maritalStatus).trim();
          if (normMarriage.includes("미혼")) {
            mappedFields.maritalStatus = "single";
          } else if (normMarriage.includes("결혼") || normMarriage.includes("기혼")) {
            mappedFields.maritalStatus = "married";
          }
        }

        if (Object.keys(mappedFields).length === 0) {
          return;
        }

        // 1. Update local formData state & mark OCR-applied shared fields as directly changed
        markTaskPropRecordTouched(mappedFields);
        const ocrChangedSharedKeys: SharedPersonFieldKey[] = [];
        for (const prop of Object.keys(mappedFields)) {
          const sk = getSharedFieldKeyForEntityProp("task", prop);
          if (sk && !ocrChangedSharedKeys.includes(sk)) {
            ocrChangedSharedKeys.push(sk);
          }
        }
        setFormData(prev => ({
          ...prev,
          ...mappedFields
        }));

        // 2. Update Firestore customers collection (only changed fields)
        if (formData.customerId) {
          const customerUpdate: Record<string, any> = {};
          if (mappedFields.customerName !== undefined) {
            customerUpdate.name = mappedFields.customerName;
            customerUpdate.normalizedName = normalizeName(mappedFields.customerName);
          }
          if (mappedFields.customerNameKor !== undefined) {
            customerUpdate.nameKor = mappedFields.customerNameKor;
          }
          if (mappedFields.customerBirthDate !== undefined) {
            customerUpdate.birthDate = mappedFields.customerBirthDate;
          }
          if (mappedFields.customerGender !== undefined) {
            customerUpdate.gender = mappedFields.customerGender;
          }
          if (mappedFields.registrationNumber !== undefined) {
            customerUpdate.registrationNumber = mappedFields.registrationNumber;
          }
          if (mappedFields.visaType !== undefined) {
            customerUpdate.visaType = mappedFields.visaType;
          }
          if (mappedFields.stayEndDate !== undefined) {
            customerUpdate.visaExpiryDate = mappedFields.stayEndDate;
          }
          if (mappedFields.stayStartDate !== undefined) {
            customerUpdate.stayStartDate = mappedFields.stayStartDate;
          }
          if (mappedFields.customerAddress !== undefined) {
            customerUpdate.address = mappedFields.customerAddress;
          }
          if (mappedFields.passportNumber !== undefined) {
            customerUpdate.passportNumber = mappedFields.passportNumber;
          }
          if (mappedFields.passportExpiryDate !== undefined) {
            customerUpdate.passportExpiryDate = mappedFields.passportExpiryDate;
          }
          if (mappedFields.passportIssueDate !== undefined) {
            customerUpdate.passportIssueDate = mappedFields.passportIssueDate;
          }
          if (mappedFields.nationality !== undefined) {
            customerUpdate.nationality = mappedFields.nationality;
          }

          if (Object.keys(customerUpdate).length > 0) {
            const customerRef = doc(db, "customers", formData.customerId);
            const existingCustSnap = await getDoc(customerRef);
            const existingCustDoc = existingCustSnap.exists() ? existingCustSnap.data() : null;
            const customerDiff = diffDocumentUpdates(existingCustDoc, customerUpdate);
            if (Object.keys(customerDiff).length > 0) {
              await updateDoc(customerRef, customerDiff);
            }
          }
        }

        // 3. Update active task in Firestore if exists (only changed fields)
        if (selectedTask?.id) {
          const taskRef = doc(db, "tasks", selectedTask.id);
          const taskDiff = diffDocumentUpdates(selectedTask as any, mappedFields);
          if (Object.keys(taskDiff).length > 0) {
            await updateDoc(taskRef, taskDiff);
          }
        }

        // 4. Propagate OCR-changed shared fields to other non-completed tasks of this customer
        if (formData.customerId && ocrChangedSharedKeys.length > 0) {
          try {
            await propagateChangedSharedFieldsToActiveTasks({
              customerId: formData.customerId,
              from: "task",
              source: mappedFields,
              meta: {
                mode: "propagate-changed-only",
                changedKeys: ocrChangedSharedKeys,
                allowClearing: false,
              },
              excludeTaskId: selectedTask?.id,
            });
          } catch (propErr) {
            console.warn("Failed to propagate OCR shared fields to active tasks:", propErr);
          }
        }

        setToast({ message: "고객 프로필 및 업무 정보에 반영되었습니다.", type: "success" });
      } else if (saveOnlyOcr) {
        setToast({ message: "OCR 정보가 보관되었습니다.", type: "info" });
      }
    } catch (err) {
      console.error("Failed to apply OCR fields:", err);
      setToast({ message: "정보 반영 중 오류가 발생했습니다.", type: "error" });
    }
  };

  const uploadAsLatestDocument = async (
    file: File,
    documentType: "passport" | "alien_registration_card" | "profile_image",
    docName?: string,
    skipOcrModal?: boolean,
    documentSide?: "front" | "back",
    documentGroupId?: string,
    options?: {
      customerId?: string;
      taskId?: string;
      folderCache?: SaveFolderCache;
      onProgress?: (pct: number) => void;
      suppressToast?: boolean;
    }
  ): Promise<string | undefined> => {
    if (!options?.suppressToast) {
      setIsUploading(true);
      setUploadProgress(0);
    }
    const abortController = new AbortController();
    uploadAbortControllerRef.current = abortController;

    try {
      const customerId = options?.customerId || formData.customerId || "";
      if (!customerId) {
        throw new Error("고객 정보가 확정되지 않아 파일을 업로드할 수 없습니다.");
      }
      const customerName = formData.customerName || "알수없음";

      // 1. Ensure the customer folder structure in Google Drive (cached per save)
      const folderResult = await ensureCustomerFolderCached(
        options?.folderCache,
        customerId,
        customerName
      );
      const targetFolderId = folderResult?.subfolders?.common || folderResult?.folderId;

      // 2. Prepare file with custom filename
      const kstTime = getKSTFormattedDateTime();
      const lastDotIndex = file.name.lastIndexOf(".");
      const ext = lastDotIndex !== -1 ? file.name.substring(lastDotIndex) : "";
      const baseDocName = docName || (
        documentType === "passport" 
          ? "여권 사본" 
          : documentType === "profile_image"
            ? "여권 사진"
            : "외국인등록증"
      );
      const finalFileName = `${baseDocName}_${kstTime}${ext}`;

      const uploadFileObj = new File([file], finalFileName, { type: file.type });

      // 3. Upload to Google Drive directly in that specific folder
      const driveFile = await uploadFileToDrive(
        uploadFileObj,
        "고객 공통서류",
        customerName,
        (progress) => {
          if (options?.onProgress) options.onProgress(progress);
          else setUploadProgress(progress);
        },
        abortController.signal,
        undefined,
        targetFolderId
      );

      const targetTaskId = options?.taskId || selectedTask?.id || "";

      // 4. Archive old and write new version (with createdAt task versioning & pinning)
      const newDocId = await archiveCustomerDocument(
        customerId,
        documentType,
        uploadFileObj.name,
        driveFile.id,
        driveFile.webViewLink || "",
        uploadFileObj.size,
        uploadFileObj.type || "application/octet-stream",
        documentSide,
        documentGroupId,
        targetTaskId
      );

      if (newDocId) {
        // 5. Query the newly created document inside customer_documents to confirm version
        const newDocSnap = await getDoc(doc(db, "customer_documents", newDocId));
        const newVersion = newDocSnap.exists() ? (newDocSnap.data().version || 1) : 1;
        const linkedAt = new Date().toISOString();

        const newRef = {
          customerDocumentId: newDocId,
          version: newVersion,
          linkedAt,
          ...(documentSide ? { documentSide } : {}),
        };

        setFormData(prev => {
          const existingEntry = (prev.linkedDocuments as any)?.[documentType];
          const nextEntry = buildNewLinkedDocEntry(documentType, existingEntry, newRef, documentSide);
          const updatedLinkedDocs = {
            ...(prev.linkedDocuments || {}),
            [documentType]: nextEntry,
          };
          return {
            ...prev,
            linkedDocuments: updatedLinkedDocs,
          };
        });

        // Synchronize with task_files master via unifiedFileService (skipCustomerDocSync: true prevents duplicate version!)
        const docCategory = documentType === "passport" 
          ? "여권" 
          : documentType === "profile_image" 
            ? "프로필사진" 
            : documentSide === "front"
              ? "외국인등록증_앞면"
              : documentSide === "back"
                ? "외국인등록증_뒷면"
                : "외국인등록증";

        const customerIdVal = customerId;
        const jobSeekerIdVal = selectedTask?.jobSeekerId || (selectedTask as any)?.foreignJobSeekerId || formData.jobSeekerId || (formData as any)?.foreignJobSeekerId || "";
        const managementNoVal = selectedTask?.managementNo || formData.managementNo || "";

        const existingSameCategory = taskFiles.find(
          (f: any) => f.category === docCategory && f.status !== "archived" && f.isArchived !== true
        );

        const unifiedPayload = {
          customerId: customerIdVal,
          taskId: targetTaskId,
          jobSeekerId: jobSeekerIdVal,
          managementNo: managementNoVal,
          name: uploadFileObj.name,
          size: uploadFileObj.size,
          type: uploadFileObj.type,
          data: driveFile.webViewLink || "",
          driveFileId: driveFile.id,
          driveFolderId: targetFolderId || driveFile.folderId || "",
          webViewLink: driveFile.webViewLink || "",
          category: docCategory,
          fileScope: "CUSTOMER" as const,
          scopeKey: `CUSTOMER:${customerIdVal}`,
          skipCustomerDocSync: true,
        };

        const updaterProfile = {
          uid: profile.uid,
          displayName: profile.displayName || "담당자",
        };

        if (existingSameCategory?.id) {
          try {
            await replaceUnifiedFile(existingSameCategory.id, unifiedPayload, updaterProfile, { skipCustomerDocSync: true });
          } catch (repErr) {
            console.warn("replaceUnifiedFile failed, fallback to addUnifiedFile:", repErr);
            await addUnifiedFile(unifiedPayload, updaterProfile);
          }
        } else {
          await addUnifiedFile(unifiedPayload, updaterProfile);
        }

        updateChecklistProgressForFile(uploadFileObj.name, docName);
        await syncCustomerPhotoIfApplicable(uploadFileObj.name, driveFile.id, driveFile.webViewLink);

        if (!options?.suppressToast) {
          setToast({ message: "최신 고객 공통문서로 등록 및 업무에 연결되었습니다.", type: "success" });
        }
        await fetchCustomerDocuments(customerId);

        if (!skipOcrModal && documentType === "passport") {
          handlePassportFileSelected(uploadFileObj);
        } else if (!skipOcrModal && documentType === "alien_registration_card") {
          setPostUploadOcrModal({
            isOpen: true,
            documentId: newDocId,
            documentType,
            driveFileId: driveFile.id,
            mimeType: uploadFileObj.type || "image/jpeg",
            file: uploadFileObj
          });
        }
        return newDocId;
      }
    } catch (err: any) {
      console.error("Failed to upload as latest document:", err);
      if (!options?.suppressToast) {
        setToast({ message: err.message || "파일 업로드 중 오류가 발생했습니다.", type: "error" });
      } else {
        throw err;
      }
    } finally {
      if (!options?.suppressToast) {
        setIsUploading(false);
        setUploadProgress(0);
      }
      uploadAbortControllerRef.current = null;
      setUploadChoiceModal(null);
    }
  };

  const uploadSingleTaskFile = async (
    file: File,
    docName?: string,
    abortSignal?: AbortSignal,
    onProgress?: (pct: number) => void,
    explicitTargetFolderId?: string,
    options?: {
      suppressToast?: boolean;
      folderCache?: SaveFolderCache;
      taskId?: string;
      customerId?: string;
      serialNumber?: string;
      taskContent?: string;
      customTaskContent?: string;
      taskDriveFolderId?: string;
      jobSeekerId?: string;
      managementNo?: string;
    }
  ) => {

    try {
      let uploadFileObj = file;
      let finalSubfolder = undefined;
      const effectiveTaskId = options?.taskId || selectedTask?.id || "";
      const effectiveCustomerId = options?.customerId || selectedTask?.customerId || formData.customerId || "";
      const effectiveSerialNumber = options?.serialNumber || selectedTask?.serialNumber || formData.serialNumber || "";
      const effectiveTaskContent = options?.taskContent ?? selectedTask?.taskContent ?? formData.taskContent;
      const effectiveCustomTaskContent = options?.customTaskContent ?? selectedTask?.customTaskContent ?? formData.customTaskContent;
      const effectiveJobSeekerId =
        options?.jobSeekerId ||
        selectedTask?.jobSeekerId ||
        (selectedTask as any)?.foreignJobSeekerId ||
        formData.jobSeekerId ||
        (formData as any)?.foreignJobSeekerId ||
        "";
      const effectiveManagementNo = options?.managementNo || selectedTask?.managementNo || formData.managementNo || "";
      const today = format(new Date(), "yyMMdd");
      const docFolder =
        getTaskDriveFolderContent(
          effectiveTaskContent,
          effectiveCustomTaskContent,
        ) || "신규업무";
      finalSubfolder = `${today}_${docFolder}`;

      const now = new Date();
      const formattedDateTime = format(now, "yyMMdd_HHmmss");
      const lastDotIndex = file.name.lastIndexOf(".");
      let ext = "";
      let baseName = file.name;
      if (lastDotIndex !== -1 && lastDotIndex !== 0) {
        ext = file.name.substring(lastDotIndex);
        baseName = file.name.substring(0, lastDotIndex);
      }

      let finalFileName = `${baseName}_${formattedDateTime}`;

      if (docName) {
        const cleanDocName = docName.replace(/\.[^/.]+$/, "");
        const isBasicDoc =
          cleanDocName.includes("표준규격사진") ||
          cleanDocName.includes("여권") ||
          cleanDocName.includes("외국인등록증");

        if (isBasicDoc) {
          let baseDocName = cleanDocName;
          if (cleanDocName.includes("표준규격사진")) baseDocName = "여권 사진";
          else if (cleanDocName.includes("여권")) baseDocName = "여권 사본";
          else if (cleanDocName.includes("외국인등록증")) baseDocName = "외국인등록증";

          finalFileName = `${baseDocName}_${formattedDateTime}`;
          finalSubfolder = "기본 서류";
        } else {
          finalFileName = `${cleanDocName}_${formattedDateTime}`;
        }
      }

      uploadFileObj = new File([file], `${finalFileName}${ext}`, {
        type: file.type,
      });

      let targetFolderId: string | undefined = explicitTargetFolderId || options?.taskDriveFolderId || currentDriveFolderId || undefined;

      if (effectiveTaskId) {
        const categoryVal = docName || "기타";
        const { fileScope } = getUploadFileScopeAndKey(
          categoryVal,
          uploadFileObj.name,
          { customerId: effectiveCustomerId, jobSeekerId: effectiveJobSeekerId, taskId: effectiveTaskId }
        );

        if (fileScope === "CUSTOMER") {
          try {
            if (!effectiveCustomerId) {
              throw new Error("고객 정보가 확정되지 않아 공통서류 폴더를 준비할 수 없습니다.");
            }
            const folderResult = await ensureCustomerFolderCached(
              options?.folderCache,
              effectiveCustomerId,
              formData.customerName || "알수없음"
            );
            targetFolderId = folderResult.subfolders.common || folderResult.folderId;
          } catch (err) {
            console.error("Failed to ensure customer folder for customer scope file:", err);
          }
        } else if (fileScope === "TASK") {
          const existingTaskFolderId = options?.taskDriveFolderId || selectedTask?.driveFolderId || targetFolderId;
          if (existingTaskFolderId) {
            targetFolderId = existingTaskFolderId;
          } else if (effectiveCustomerId) {
            try {
              const taskFolderRes = await ensureTaskFolderCached(options?.folderCache, {
                customerId: effectiveCustomerId,
                taskId: effectiveTaskId,
                serialNumber: effectiveSerialNumber,
                taskContent: docFolder,
                customerName: formData.customerName || "",
              });
              targetFolderId = taskFolderRes.driveFolderId;

              // Save it in Firestore and local selectedTask
              await updateDoc(doc(db, "tasks", effectiveTaskId), {
                driveFolderId: taskFolderRes.driveFolderId,
                driveFolderWebViewLink: taskFolderRes.driveFolderWebViewLink,
                driveFolderName: taskFolderRes.driveFolderName,
              });
              if (selectedTask && selectedTask.id === effectiveTaskId) {
                selectedTask.driveFolderId = taskFolderRes.driveFolderId;
                selectedTask.driveFolderWebViewLink = taskFolderRes.driveFolderWebViewLink;
                selectedTask.driveFolderName = taskFolderRes.driveFolderName;
              }
            } catch (folderErr) {
              console.error("Failed to create task folder during upload:", folderErr);
            }
          }
        }
      }

      const driveFile = await uploadFileToDrive(
        uploadFileObj,
        "업무 제출서류",
        formData.customerName || "알수없음",
        (progress) => {
          if (onProgress) onProgress(progress);
          else setUploadProgress(progress);
        },
        abortSignal || uploadAbortControllerRef.current?.signal,
        finalSubfolder,
        targetFolderId,
      );

      if (!driveFile?.id) {
        throw new Error("Google Drive 업로드 결과를 받지 못했습니다.");
      }

      if (driveFile.folderId && !options?.suppressToast) {
        setCurrentDriveFolderId(driveFile.folderId);
      }

      if (effectiveTaskId) {
        if (!options?.taskDriveFolderId && selectedTask && !selectedTask.driveFolderId && driveFile.folderId && !targetFolderId) {
          await updateDoc(doc(db, "tasks", effectiveTaskId), {
            driveFolderId: driveFile.folderId,
          });
          selectedTask.driveFolderId = driveFile.folderId;
        }

        await addUnifiedFile({
          taskId: effectiveTaskId,
          customerId: effectiveCustomerId,
          jobSeekerId: effectiveJobSeekerId,
          managementNo: effectiveManagementNo,
          name: uploadFileObj.name,
          size: uploadFileObj.size,
          type: uploadFileObj.type,
          data: driveFile.webViewLink,
          driveFileId: driveFile.id,
          driveFolderId: targetFolderId || driveFile.folderId || "",
          webViewLink: driveFile.webViewLink,
          category: docName || "기타",
          uploadedById: profile.uid,
          uploadedByName: profile.displayName,
          uploadedAt: new Date().toISOString(),
        }, {
          uid: profile.uid,
          displayName: profile.displayName
        });

        if (!options?.suppressToast) {
          setToast({
            message: "파일이 등록되었습니다.",
            type: "success",
          });
        }
      } else {
        setPendingFiles((prev) => [
          ...prev,
          {
            name: uploadFileObj.name,
            size: uploadFileObj.size,
            type: uploadFileObj.type,
            driveFileId: driveFile.id,
            driveFolderId: driveFile.folderId,
            data: driveFile.webViewLink || "",
            webViewLink: driveFile.webViewLink || "",
            category: docName || "기타",
            uploadedById: profile.uid,
            uploadedByName: profile.displayName,
            uploadedAt: new Date().toISOString(),
          },
        ]);
        if (!options?.suppressToast) {
          setToast({
            message: "파일이 추가되었습니다.",
            type: "info",
          });
        }
      }

      updateChecklistProgressForFile(uploadFileObj.name, docName);
      await syncCustomerPhotoIfApplicable(uploadFileObj.name, driveFile.id, driveFile.webViewLink);
      return driveFile;
    } catch (err: any) {
      console.error("Failed to upload single task file:", err);
      throw err;
    }
  };

  const uploadAsTaskFileOnly = async (file: File, docName?: string) => {
    setIsUploading(true);
    setUploadProgress(0);
    setUploadStatusText(`파일 업로드 중: ${file.name}`);
    const abortController = new AbortController();
    uploadAbortControllerRef.current = abortController;

    try {
      await uploadSingleTaskFile(file, docName, abortController.signal, (progress) => {
        setUploadProgress(progress);
      }, undefined, { suppressToast: true });

      setFailedTaskUploads((prev) =>
        prev.filter((item) => !(item.file === file && item.docName === docName))
      );
      setToast({
        message: selectedTask ? "파일이 등록되었습니다." : "파일이 추가되었습니다.",
        type: "success",
      });
    } catch (err: any) {
      if (abortController.signal.aborted) {
        setToast({ message: "업로드가 취소되었습니다.", type: "info" });
      } else {
        console.error("Failed to upload as task file only:", err);
        const errMsg = extractUploadErrorMessage(err);
        const failedEntry: FailedUploadFile = {
          name: file.name,
          category: docName || "추가첨부파일",
          message: errMsg,
        };
        setFailedTaskUploads((prev) => [
          ...prev.filter((item) => !(item.file === file && item.docName === docName)),
          { file, docName, message: errMsg },
        ]);
        setToast({ message: formatUploadFailureToast([failedEntry]), type: "error" });
      }
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      setUploadStatusText("");
      uploadAbortControllerRef.current = null;
      setUploadChoiceModal(null);
    }
  };

  async function uploadMultipleFiles(
    files: File[],
    docName?: string
  ): Promise<{ successCount: number; failedFiles: FailedUploadFile[] }> {
    if (!files || files.length === 0) return { successCount: 0, failedFiles: [] };

    const MAX_SIZE = 1000 * 1024 * 1024;
    const oversized = files.filter((f) => f.size > MAX_SIZE);
    if (oversized.length > 0) {
      const oversizedFailures: FailedUploadFile[] = oversized.map((f) => ({
        name: f.name,
        category: docName || "추가첨부파일",
        message: "최대 1GB 제한 초과",
      }));
      setToast({
        message: formatUploadFailureToast(oversizedFailures),
        type: "error",
      });
      return { successCount: 0, failedFiles: oversizedFailures };
    }

    setIsUploading(true);
    setUploadProgress(0);
    const abortController = new AbortController();
    uploadAbortControllerRef.current = abortController;

    let successCount = 0;
    const failedFiles: FailedUploadFile[] = [];
    const failedRawEntries: { file: File; docName?: string; message: string }[] = [];
    const totalCount = files.length;
    const batchFolderCache = createSaveFolderCache();
    let sharedFolderId = currentDriveFolderId || (selectedTask?.driveFolderId ? selectedTask.driveFolderId : undefined);

    try {
      // Ensure task folder once before parallel uploads so concurrent uploads never create duplicate folders
      if (selectedTask && !sharedFolderId) {
        const customerIdVal = selectedTask.customerId || formData.customerId || "";
        if (customerIdVal && selectedTask.serialNumber) {
          setUploadStatusText("드라이브 폴더 준비 중");
          try {
            const taskFolderRes = await ensureTaskFolderInDrive({
              customerId: customerIdVal,
              taskId: selectedTask.id,
              serialNumber: selectedTask.serialNumber,
              taskContent: getTaskDriveFolderContent(
                selectedTask.taskContent,
                selectedTask.customTaskContent,
              ),
              customerName: formData.customerName || "",
            });
            sharedFolderId = taskFolderRes.driveFolderId;
            await updateDoc(doc(db, "tasks", selectedTask.id), {
              driveFolderId: taskFolderRes.driveFolderId,
              driveFolderWebViewLink: taskFolderRes.driveFolderWebViewLink,
              driveFolderName: taskFolderRes.driveFolderName,
            });
            selectedTask.driveFolderId = taskFolderRes.driveFolderId;
            selectedTask.driveFolderWebViewLink = taskFolderRes.driveFolderWebViewLink;
            selectedTask.driveFolderName = taskFolderRes.driveFolderName;
          } catch (folderErr) {
            console.error("Failed to prepare task folder before multi-file upload:", folderErr);
          }
        }
      }

      let completedCount = 0;
      const perFileProgress = new Array<number>(totalCount).fill(0);
      setUploadStatusText(`파일 업로드 중 (0/${totalCount})`);

      const settledResults = await Promise.allSettled(
        files.map(async (currentFile, idx) => {
          try {
            const driveRes = await uploadSingleTaskFile(
              currentFile,
              docName,
              abortController.signal,
              (filePct) => {
                perFileProgress[idx] = filePct;
                const sum = perFileProgress.reduce((acc, v) => acc + v, 0);
                setUploadProgress(Math.round(sum / totalCount));
              },
              sharedFolderId,
              { suppressToast: true, folderCache: batchFolderCache }
            );
            perFileProgress[idx] = 100;
            return driveRes;
          } finally {
            completedCount += 1;
            const sum = perFileProgress.reduce((acc, v) => acc + v, 0);
            setUploadProgress(Math.round(sum / totalCount));
            setUploadStatusText(`파일 업로드 중 (${completedCount}/${totalCount})`);
          }
        })
      );

      settledResults.forEach((settled, idx) => {
        const currentFile = files[idx];
        if (settled.status === "fulfilled") {
          successCount += 1;
        } else if (!abortController.signal.aborted) {
          const errMsg = extractUploadErrorMessage(settled.reason);
          console.error(`Failed to upload additional task file (${currentFile.name}):`, settled.reason);
          failedFiles.push({
            name: currentFile.name,
            category: docName || "추가첨부파일",
            message: errMsg,
          });
          failedRawEntries.push({
            file: currentFile,
            docName,
            message: errMsg,
          });
        }
      });

      const uploadedFileSet = new Set(files);
      setFailedTaskUploads((prev) => [
        ...prev.filter((item) => !uploadedFileSet.has(item.file)),
        ...failedRawEntries,
      ]);

      if (abortController.signal.aborted) {
        setToast({ message: "업로드가 취소되었습니다.", type: "info" });
      } else if (failedFiles.length > 0) {
        setToast({
          message: formatUploadFailureToast(failedFiles),
          type: "error",
        });
      } else if (successCount > 0) {
        setToast({
          message: `${successCount}개의 파일이 성공적으로 추가되었습니다.`,
          type: "success",
        });
      }
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      setUploadStatusText("");
      uploadAbortControllerRef.current = null;
      setUploadChoiceModal(null);
    }

    return { successCount, failedFiles };
  }

  const queueLocalTaskFile = (
    file: File,
    docName?: string,
    registerAsLatestDocType?: "passport" | "alien_registration_card" | "profile_image"
  ) => {
    const MAX_SIZE = 1000 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setToast({
        message: `파일 크기가 너무 큽니다. (최대 1GB 지원. 현재: ${(file.size / (1024 * 1024)).toFixed(1)}MB)`,
        type: "error",
      });
      return;
    }

    const newItem = {
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      docName,
      name: file.name,
      size: file.size,
      type: file.type,
      category: docName || "기타",
      registerAsLatestDocType,
    };

    setPendingLocalTaskFiles((prev) => [...prev, newItem]);
    setUploadChoiceModal(null);
    setToast({
      message: `'${file.name}' 파일이 '저장 대기' 상태로 추가되었습니다. 저장 버튼을 누르면 함께 업로드됩니다.`,
      type: "info",
    });
  };

  const uploadFile = async (file: File, docName?: string) => {
    // Check file size (1GB)
    const MAX_SIZE = 1000 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setToast({
        message: `파일 크기가 너무 큽니다. (최대 1GB 지원. 현재: ${(file.size / (1024 * 1024)).toFixed(1)}MB)`,
        type: "error",
      });
      return;
    }

    const resolvedDoc = resolveCommonDocumentType(docName, file.name);
    const documentType = resolvedDoc?.documentType || null;

    if (formData.customerId && documentType) {
      const existingDoc = documentType === "passport" 
        ? effectiveCommonDocs.passport 
        : documentType === "profile_image"
          ? effectiveCommonDocs.profile_image
          : (resolvedDoc?.documentSide === "back"
              ? effectiveCommonDocs.alien_registration_card_back
              : effectiveCommonDocs.alien_registration_card);
      if (existingDoc) {
        setUploadChoiceModal({
          file,
          documentType,
          docName,
          existingDoc
        });
        return;
      } else {
        queueLocalTaskFile(file, docName, documentType);
        return;
      }
    }

    // Queue locally — upload happens once when the user clicks "저장"
    queueLocalTaskFile(file, docName);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    e.target.value = "";

    if (files.length === 1) {
      setUploadRenameModal({
        file: files[0],
        customName: files[0].name,
      });
    } else {
      files.forEach((f) => queueLocalTaskFile(f));
    }
  };

  const handleSpecificFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    docName: string,
  ) => {
    if (isUploading || isSaving) return;
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    e.target.value = "";

    if (files.length === 1) {
      setUploadRenameModal({
        file: files[0],
        docName,
        customName: files[0].name,
      });
    } else {
      files.forEach((f) => queueLocalTaskFile(f, docName));
    }
  };

  const handleConfirmUploadRename = async () => {
    if (!uploadRenameModal) return;
    const { file, docName, customName } = uploadRenameModal;
    const finalName = customName.trim() || file.name;
    const renamedFile = new File([file], finalName, { type: file.type });
    setUploadRenameModal(null);
    await uploadFile(renamedFile, docName);
  };

  const handleSubmit = async (
    e?: React.FormEvent,
    depositClearDecision?: "revert" | "keep",
    skipSaveConfirm?: boolean,
  ) => {
    if (e) e.preventDefault();
    if (selectedTask ? !canEditTask(selectedTask) : !canCreateTask) {
      setToast({
        message: selectedTask ? "해당 업무를 수정할 권한이 없습니다." : "업무를 등록할 권한이 없습니다.",
        type: "error",
      });
      return;
    }

    const isForeignerJobSeeker =
      formData.customerType === "foreigner" && Boolean(formData.isJobSeeker);

    // 1. Validate person info & all 4 tabs before saving (switch tab only when needed + scroll + focus + red border)
    const nextFieldErrors: Record<string, boolean> = {};
    let firstMissing: {
      key: string;
      tab?: TaskFormTab;
      message: string;
    } | null = null;

    if (!formData.customerType) {
      nextFieldErrors.customerType = true;
      if (!firstMissing) {
        firstMissing = {
          key: "customerType",
          message: "고객 유형을 선택해주세요.",
        };
      }
    }

    if (!(formData.customerName || "").trim()) {
      nextFieldErrors.customerName = true;
      if (!firstMissing) {
        firstMissing = {
          key: "customerName",
          message: "고객 성명을 입력해주세요.",
        };
      }
    }

    if (!formData.isJobSeeker && !(formData.customerContact || "").trim()) {
      nextFieldErrors.customerContact = true;
      if (!firstMissing) {
        firstMissing = {
          key: "customerContact",
          message: "고객 연락처를 입력해주세요.",
        };
      }
    }

    if (!(formData.assignedStaffId || "").trim()) {
      nextFieldErrors.assignedStaffId = true;
      if (!firstMissing) {
        firstMissing = {
          key: "assignedStaffId",
          tab: "task",
          message: "담당자를 선택해주세요.",
        };
      }
    }

    if (!(formData.type || "").trim()) {
      nextFieldErrors.type = true;
      if (!firstMissing) {
        firstMissing = {
          key: "type",
          tab: "task",
          message: "업무 유형을 선택해주세요.",
        };
      }
    }

    // Validation for submissionDeadline (업무 탭)
    if (formData.status === "preparation" && !formData.submissionDeadline) {
      nextFieldErrors.submissionDeadline = true;
      if (!firstMissing) {
        firstMissing = {
          key: "submissionDeadline",
          tab: "task",
          message: "서류준비 단계에서는 제출마감일을 반드시 설정해야 합니다.",
        };
      }
    }

    // Validation for "기타" customTaskContent (main & subtasks, 업무 탭)
    const mainOtherMissing =
      isOtherTaskContent(formData.taskContent) &&
      !(formData.customTaskContent || "").trim();
    const subOtherMissingIndices: Record<number, boolean> = {};
    (formData.additionalTasks || []).forEach((st, idx) => {
      if (
        isOtherTaskContent(st.taskContent) &&
        !(st.customTaskContent || "").trim()
      ) {
        subOtherMissingIndices[idx] = true;
        nextFieldErrors[`subTaskCustomContent-${idx}`] = true;
      }
    });
    if (mainOtherMissing) {
      nextFieldErrors.customTaskContent = true;
      if (!firstMissing) {
        firstMissing = {
          key: "customTaskContent",
          tab: "task",
          message: "기타 업무 내용을 입력해 주세요.",
        };
      }
    } else if (Object.keys(subOtherMissingIndices).length > 0) {
      const firstSubIdx = Number(Object.keys(subOtherMissingIndices)[0]);
      if (!firstMissing) {
        firstMissing = {
          key: `subTaskCustomContent-${firstSubIdx}`,
          tab: "task",
          message: "기타 업무 내용을 입력해 주세요.",
        };
      }
    }

    // 항목별 수임료 항목명 필수 선택 검증 ([수임료] 탭)
    (formData.itemizedFees || []).forEach((item: any) => {
      if (!(item.label || "").trim()) {
        nextFieldErrors[`feeLabel-${item.id}`] = true;
        if (!firstMissing) {
          firstMissing = {
            key: `feeLabel-${item.id}`,
            tab: "fee",
            message: "수임료 항목을 선택해주세요.",
          };
        }
      }
    });

    // 신규 지출/정산 항목의 비용 부담자 필수 선택 검증 ([수임료] 탭)
    const missingExpensePayer = (formData.itemizedFees || []).find(
      (item: any) =>
        item.feeType === "EXPENSE" &&
        item._isNewExpense &&
        (!item.expensePayerType || (item.expensePayerType === "EMPLOYEE" && !item.expensePayerId))
    );
    if (missingExpensePayer) {
      nextFieldErrors[`expensePayer-${missingExpensePayer.id}`] = true;
      if (!firstMissing) {
        firstMissing = {
          key: `expensePayer-${missingExpensePayer.id}`,
          tab: "fee",
          message: "신규 지출/정산 항목의 비용 부담자를 선택해주세요.",
        };
      }
    }

    if (firstMissing) {
      setRequiredFieldErrors(nextFieldErrors);
      if (mainOtherMissing || Object.keys(subOtherMissingIndices).length > 0) {
        setOtherTaskContentErrors({
          main: mainOtherMissing,
          subIndices: subOtherMissingIndices,
        });
      }
      focusRequiredField(
        firstMissing.key,
        firstMissing.tab,
      );
      setToast({ message: firstMissing.message, type: "error" });
      return;
    }

    // 구직 정보 탭 지출 부담자 검증
    if (isForeignerJobSeeker) {
      const missingSeekerExpensePayer = ((seekerFormData as any).itemizedFees || []).find(
        (item: any) =>
          item.feeType === "EXPENSE" &&
          item._isNewExpense &&
          (!item.expensePayerType || (item.expensePayerType === "EMPLOYEE" && !item.expensePayerId))
      );
      if (missingSeekerExpensePayer) {
        setActiveFormTab("jobSeeker");
        setToast({ message: "신규 지출/정산 항목의 비용 부담자를 선택해주세요.", type: "error" });
        return;
      }
    }

    // Block creating new customer while cache/loading is in progress
    if (loading && !formData.customerId) {
      setToast({
        message: "고객 정보를 로딩하는 중입니다. 완료 후 다시 시도해주세요.",
        type: "error",
      });
      return;
    }

    setRequiredFieldErrors({});
    setOtherTaskContentErrors({});

    const hasLinkedSeekerForClear = Boolean(
      isForeignerJobSeeker ||
        seekerFormDataRef.current?.id ||
        (selectedTask as any)?.jobSeekerId ||
        (selectedTask as any)?.foreignJobSeekerId,
    );
    const depositClearEval = selectedTask
      ? evaluateDownPaymentClear({
          savedDownPaymentDate: selectedTask.downPaymentDate,
          nextDownPaymentDate: formData.downPaymentDate,
          currentTaskStatus: formData.status,
          currentContractDate: formData.contractDate,
          currentSeekerStatus: seekerFormDataRef.current?.status || seekerFormData?.status,
          isLinkedSeeker: hasLinkedSeekerForClear,
          mappings: isStatusConfigLoaded ? seekerStatusConfigRef.current.mappings : undefined,
        })
      : {
          isClearedFromSaved: false,
          needsConfirm: false,
          shouldAutoRevert: false,
          shouldClearContractDate: false,
          clearedDate: "",
        };

    if (depositClearEval.needsConfirm && !depositClearDecision) {
      setSaveConfirm(false);
      setPendingDepositRevertConfirm({ source: "submit" });
      return;
    }

    if (!skipSaveConfirm && !depositClearDecision && !saveConfirm) {
      setSaveConfirm(true);
      return;
    }

    const effectiveClearAction: "revert" | "keep" | undefined =
      depositClearEval.isClearedFromSaved
        ? depositClearDecision || (depositClearEval.shouldAutoRevert ? "revert" : "keep")
        : undefined;
    const effectiveSubmitTaskStatus =
      effectiveClearAction === "revert"
        ? "consultation"
        : normalizeTaskStatus(formData.status, "consultation");
    const effectiveSubmitContractDate =
      effectiveClearAction === "revert" && depositClearEval.shouldClearContractDate
        ? ""
        : formData.contractDate;
    const effectiveSubmitDownPaymentDate = effectiveClearAction
      ? ""
      : formData.downPaymentDate;
    const effectiveSubmitIsDownPaymentPaid = effectiveClearAction
      ? false
      : !!formData.downPaymentDate;

    if (isSavingRef.current || isSaving) return;
    isSavingRef.current = true;
    setIsSaving(true);
    setSaveFailedFiles([]);

    // Register ALL queued files in ONE monotonic byte-weighted progress tracker (0 → 99% during upload, 100% after DB save finishes)
    const trackerSlotIndexMap = new Map<string, number>();
    const trackerSizes: number[] = [];
    const registerTrackerSlot = (key: string, fileSize: number) => {
      if (!trackerSlotIndexMap.has(key)) {
        trackerSlotIndexMap.set(key, trackerSizes.length);
        trackerSizes.push(fileSize > 0 ? fileSize : 1);
      }
    };
    if (isForeignerJobSeeker) {
      if (profilePhotoFile) registerTrackerSlot("profilePhotoFile", profilePhotoFile.size);
      if (arcFrontFile) registerTrackerSlot("arcFrontFile", arcFrontFile.size);
      if (arcBackFile) registerTrackerSlot("arcBackFile", arcBackFile.size);
      if (checklistFile) registerTrackerSlot("checklistFile", checklistFile.size);
      commonFiles.forEach((f, idx) => registerTrackerSlot(`commonFile:${idx}`, f.size));
      additionalFiles.forEach((item, idx) => registerTrackerSlot(`additionalFile:${idx}`, item.file.size));
    } else if (checklistFile) {
      registerTrackerSlot("checklistFile", checklistFile.size);
    }
    if (passportFile) registerTrackerSlot("passportFile", passportFile.size);
    if (arcFile) registerTrackerSlot("arcFile", arcFile.size);
    pendingResidenceCardFiles.forEach((rf) => registerTrackerSlot(`res:${rf.id}`, rf.file.size));
    pendingLocalTaskFiles.forEach((lf) => registerTrackerSlot(`local:${lf.id}`, lf.file.size));

    const hasQueuedUploads = trackerSizes.length > 0;
    setSaveHasFiles(hasQueuedUploads);
    setSaveUploadProgress(0);
    const byteTracker = hasQueuedUploads
      ? new ByteProgressTracker(trackerSizes, (pct) => setSaveUploadProgress(pct))
      : null;
    const reportTrackerProgress = (key: string, pct: number) => {
      const idx = trackerSlotIndexMap.get(key);
      if (idx !== undefined && byteTracker) {
        byteTracker.updateFilePercent(idx, pct);
      }
    };
    const markTrackerSlotDone = (key: string) => {
      const idx = trackerSlotIndexMap.get(key);
      if (idx !== undefined && byteTracker) {
        byteTracker.markFileUploaded(idx);
      }
    };

    // Build shared linkedDocuments & normalized task fields:
    // - Existing tasks MUST keep their formData.linkedDocuments (fill only empty slots from effectiveCommonDocs)
    // - Newly created tasks link the customer's latest active documents (customerDocs)
    const newTaskLinkedDocsObj = buildTaskLinkedDocumentsForSave({
      isExistingTask: false,
      existingLinkedDocuments: formData.linkedDocuments,
      effectiveCommonDocs,
      latestCustomerDocs: customerDocs,
    });
    const existingTaskLinkedDocsObj = buildTaskLinkedDocumentsForSave({
      isExistingTask: true,
      existingLinkedDocuments: formData.linkedDocuments,
      effectiveCommonDocs,
      latestCustomerDocs: customerDocs,
    });
    const linkedDocsForSave = selectedTask ? existingTaskLinkedDocsObj : newTaskLinkedDocsObj;

    const updatedChecklistProgress = formData.checklistProgress || {
      requirements: [],
      requiredDocuments: [],
    };

    const normalizedCustomTaskContent = isOtherTaskContent(formData.taskContent)
      ? (formData.customTaskContent || "").trim()
      : "";
    const normalizedAdditionalTasks = formData.additionalTasks
      ? formData.additionalTasks.map((st) => ({
          ...st,
          customTaskContent: isOtherTaskContent(st.taskContent)
            ? (st.customTaskContent || "").trim()
            : "",
        }))
      : formData.additionalTasks;
    const nextDriveTaskContent = getTaskDriveFolderContent(
      formData.taskContent,
      normalizedCustomTaskContent,
    );
    const cleanedTaskItemizedFees = (formData.itemizedFees || []).map((item: any) => {
      const { _isNewExpense, ...rest } = item;
      return rest;
    });

    // Helper: compile foreign_job_seekers payload with shared person fields ALWAYS from top formData
    const buildCompiledSeekerPayload = (overrides?: {
      id?: string;
      customerId?: string;
      taskId?: string;
      taskSerialNumber?: string;
      taskContent?: string;
      forceBlankVisas?: boolean;
      name?: string;
      nameKor?: string;
    }) => {
      const cleanedSeekerFees = Array.isArray((seekerFormData as any).itemizedFees)
        ? (seekerFormData as any).itemizedFees.map((item: any) => {
            const { _isNewExpense, ...rest } = item;
            return rest;
          })
        : [];
      const resolvedDesiredVisa =
        (seekerFormData.desiredVisaType || "").trim() ||
        (formData.targetVisaType || "").trim() ||
        "";
      const resolvedVisaType = (formData.visaType || "").trim();

      const existingJobSearchInfo = formData.jobSearchInfo || selectedTask?.jobSearchInfo || {};
      const existingDesiredCond = existingJobSearchInfo.desiredJobConditions || {};

      const baseCompiled = {
        ...seekerFormData,
        ...(overrides?.id !== undefined ? { id: overrides.id } : {}),
        customerId: overrides?.customerId ?? formData.customerId ?? seekerFormData.customerId ?? "",
        name: overrides?.name !== undefined ? overrides.name.trim() : (formData.customerName || "").trim(),
        nameKor: overrides?.nameKor !== undefined ? overrides.nameKor.trim() : (formData.customerNameKor || "").trim(),
        gender: formData.customerGender || seekerFormData.gender || "male",
        birthDate: formData.customerBirthDate || "",
        registrationNumber: formData.registrationNumber || "",
        passportNumber: formData.passportNumber || "",
        contact: formData.customerContact || "",
        email: formData.customerEmail || "",
        nationality: formData.nationality || "",
        residence: formData.customerAddress || "",
        detailedResidence: formData.customerAddressDetail || "",
        visaType: overrides?.forceBlankVisas ? "" : resolvedVisaType,
        desiredVisaType: overrides?.forceBlankVisas ? "" : resolvedDesiredVisa,
        visaExpiryDate: formData.stayEndDate || "",
        annualIncome: (formData.annualIncome || seekerFormData.annualIncome || "").trim(),
        annualIncomePrevYear2: (formData.annualIncomePrevYear2 || seekerFormData.annualIncomePrevYear2 || "").trim(),
        desiredJobType: seekerFormData.desiredJobType || existingDesiredCond.desiredJobType || "",
        workingHoursStart: seekerFormData.workingHoursStart || existingDesiredCond.workingHoursStart || "",
        workingHoursEnd: seekerFormData.workingHoursEnd || existingDesiredCond.workingHoursEnd || "",
        consent: Boolean(seekerFormData.consent || existingJobSearchInfo.consent),
        delegationDate: seekerFormData.delegationDate || existingJobSearchInfo.delegationDate || "",
        delegatorName: seekerFormData.delegatorName || existingJobSearchInfo.delegatorName || "",
        totalFee: formData.totalFee ?? seekerFormData.totalFee ?? 0,
        downPayment: formData.downPayment ?? seekerFormData.downPayment ?? 0,
        downPaymentDate: effectiveClearAction
          ? ""
          : (formData.downPaymentDate ?? seekerFormData.downPaymentDate ?? ""),
        isDownPaymentPaid: effectiveClearAction
          ? false
          : !!(formData.downPaymentDate ?? seekerFormData.downPaymentDate),
        ...(effectiveClearAction === "revert"
          ? {
              status: "등록",
              statusUpdatedAt: new Date().toISOString(),
              downPaymentClearAction: "revert" as const,
              clearedDownPaymentDate: depositClearEval.clearedDate,
            }
          : effectiveClearAction === "keep"
            ? {
                downPaymentClearAction: "keep" as const,
                clearedDownPaymentDate: depositClearEval.clearedDate,
              }
            : {}),
        balance: formData.balance ?? seekerFormData.balance ?? 0,
        balanceDate: formData.balanceDate ?? seekerFormData.balanceDate ?? "",
        itemizedFees:
          cleanedTaskItemizedFees.length > 0
            ? cleanedTaskItemizedFees
            : cleanedSeekerFees,
        ...(overrides?.taskId !== undefined ? { taskId: overrides.taskId } : {}),
        ...(overrides?.taskSerialNumber !== undefined
          ? { taskSerialNumber: overrides.taskSerialNumber }
          : {}),
        ...(overrides?.taskContent !== undefined
          ? { taskContent: overrides.taskContent }
          : {}),
      };

      const freshJobSearchInfo = getSharedJobSeekerTaskFields(
        {
          ...baseCompiled,
          visaType: resolvedVisaType,
          desiredVisaType: resolvedDesiredVisa,
        },
        selectedTask || (formData.jobSearchInfo ? formData : undefined),
      ).jobSearchInfo;

      return {
        ...baseCompiled,
        jobSearchInfo: freshJobSearchInfo,
      };
    };

    // Share a single Drive folder cache across this save so ensureCustomerFolder / ensureJobSeekerFolder run at most once
    const saveFolderCache = createSaveFolderCache();

    // Helper: upload selected passportFile / arcFile once in parallel after customerId is confirmed
    const uploadSelectedCustomerDocs = async (params: {
      customerId: string;
      taskId?: string;
      jobSeekerId?: string;
      managementNo?: string;
      customerName: string;
      customerNameKor?: string;
      customerContact?: string;
      folderCache?: SaveFolderCache;
    }): Promise<{
      failedFiles: FailedUploadFile[];
      uploadedPassport: boolean;
      uploadedArc: boolean;
      updatedLinkedDocuments?: any;
    }> => {
      const failedFiles: FailedUploadFile[] = [];
      let uploadedPassport = false;
      let uploadedArc = false;
      const activeFolderCache = params.folderCache || saveFolderCache;

      const docJobs: (() => Promise<void>)[] = [];
      if (passportFile) {
        const selectedPassport = passportFile;
        docJobs.push(async () => {
          try {
            await uploadOrReplaceCustomerStandardFile({
              file: selectedPassport,
              category: "여권",
              customerId: params.customerId,
              customerName: params.customerName,
              customerNameKor: params.customerNameKor,
              customerContact: params.customerContact,
              taskId: params.taskId,
              jobSeekerId: params.jobSeekerId,
              managementNo: params.managementNo,
              currentUserId: profile.uid || "system",
              currentUserName: profile.displayName || "담당자",
              folderCache: activeFolderCache,
              onProgress: (pct) => reportTrackerProgress("passportFile", pct),
            });
            markTrackerSlotDone("passportFile");
            uploadedPassport = true;
            setPassportFile(null);
            setOcrResult(null);
            setShowOcrReview(false);
          } catch (err) {
            console.error("Failed to upload passport file:", err);
            failedFiles.push({
              name: selectedPassport.name || "여권",
              category: "여권",
              message: extractUploadErrorMessage(err),
              slot: "passportFile",
            });
          }
        });
      }

      if (arcFile) {
        const selectedArc = arcFile;
        docJobs.push(async () => {
          try {
            await uploadOrReplaceCustomerStandardFile({
              file: selectedArc,
              category: "외국인등록증",
              customerId: params.customerId,
              customerName: params.customerName,
              customerNameKor: params.customerNameKor,
              customerContact: params.customerContact,
              taskId: params.taskId,
              jobSeekerId: params.jobSeekerId,
              managementNo: params.managementNo,
              currentUserId: profile.uid || "system",
              currentUserName: profile.displayName || "담당자",
              folderCache: activeFolderCache,
              onProgress: (pct) => reportTrackerProgress("arcFile", pct),
            });
            markTrackerSlotDone("arcFile");
            uploadedArc = true;
            setArcFile(null);
          } catch (err) {
            console.error("Failed to upload ARC file:", err);
            failedFiles.push({
              name: selectedArc.name || "외국인등록증",
              category: "외국인등록증",
              message: extractUploadErrorMessage(err),
              slot: "arcFile",
            });
          }
        });
      }

      if (docJobs.length > 0) {
        await Promise.allSettled(docJobs.map((job) => job()));
      }

      let updatedLinkedDocuments: any = undefined;

      if ((uploadedPassport || uploadedArc) && params.customerId) {
        const latestCustomerDocs = await fetchCustomerDocuments(params.customerId);
        if (latestCustomerDocs && params.taskId) {
          const nextLinkedDocs: any = { ...linkedDocsForSave };
          let linkedChanged = false;
          if (uploadedPassport && latestCustomerDocs.passport) {
            nextLinkedDocs.passport = {
              customerDocumentId: latestCustomerDocs.passport.id,
              version: latestCustomerDocs.passport.version,
              linkedAt: latestCustomerDocs.passport.uploadedAt || new Date().toISOString(),
            };
            linkedChanged = true;
          }
          const arcFront = latestCustomerDocs.alien_registration_card;
          const arcBack = latestCustomerDocs.alien_registration_card_back;
          if (uploadedArc && (arcFront || arcBack)) {
            if (arcFront && arcBack) {
              const latest =
                (arcBack.uploadedAt || "") >= (arcFront.uploadedAt || "") ? arcBack : arcFront;
              nextLinkedDocs.alien_registration_card = {
                customerDocumentId: latest.id,
                version: latest.version,
                linkedAt: latest.uploadedAt || new Date().toISOString(),
                front: {
                  customerDocumentId: arcFront.id,
                  version: arcFront.version,
                  linkedAt: arcFront.uploadedAt || new Date().toISOString(),
                  documentSide: "front",
                },
                back: {
                  customerDocumentId: arcBack.id,
                  version: arcBack.version,
                  linkedAt: arcBack.uploadedAt || new Date().toISOString(),
                  documentSide: "back",
                },
              };
            } else {
              const latestArc = (arcFront || arcBack)!;
              const side = (latestArc as any).documentSide as "front" | "back" | undefined;
              nextLinkedDocs.alien_registration_card = {
                customerDocumentId: latestArc.id,
                version: latestArc.version,
                linkedAt: latestArc.uploadedAt || new Date().toISOString(),
                ...(side
                  ? {
                      documentSide: side,
                      [side]: {
                        customerDocumentId: latestArc.id,
                        version: latestArc.version,
                        linkedAt: latestArc.uploadedAt || new Date().toISOString(),
                        documentSide: side,
                      },
                    }
                  : {}),
              };
            }
            linkedChanged = true;
          }
          if (linkedChanged) {
            try {
              await updateDoc(doc(db, "tasks", params.taskId), {
                linkedDocuments: nextLinkedDocs,
              });
              updatedLinkedDocuments = nextLinkedDocs;
              setFormData((prev) => ({ ...prev, linkedDocuments: nextLinkedDocs }));
              setSelectedTask((prev) =>
                prev && prev.id === params.taskId
                  ? { ...prev, linkedDocuments: nextLinkedDocs }
                  : prev
              );
            } catch (linkErr) {
              console.warn("Failed to update linkedDocuments after customer doc upload:", linkErr);
            }
          }
        }
      }

      return { failedFiles, uploadedPassport, uploadedArc, updatedLinkedDocuments };
    };

    // Helper: upload queued residence card files & local task attachment files AFTER customerId & taskId are guaranteed
    const uploadQueuedExtraFiles = async (params: {
      customerId: string;
      taskId: string;
      jobSeekerId?: string;
      managementNo?: string;
      customerName: string;
      serialNumber?: string;
      taskDriveFolderId?: string;
      taskContent?: string;
      customTaskContent?: string;
    }): Promise<{
      failedFiles: FailedUploadFile[];
      succeededResidenceIds: Set<string>;
      succeededLocalIds: Set<string>;
    }> => {
      const failedFiles: FailedUploadFile[] = [];
      const succeededResidenceIds = new Set<string>();
      const succeededLocalIds = new Set<string>();

      for (const rf of pendingResidenceCardFiles) {
        try {
          if (!params.customerId) {
            throw new Error("고객 정보가 확정되지 않아 등록증을 업로드할 수 없습니다.");
          }
          await uploadAsLatestDocument(
            rf.file,
            "alien_registration_card",
            rf.docName,
            true,
            rf.side === "front" ? "front" : rf.side === "back" ? "back" : undefined,
            rf.documentGroupId,
            {
              customerId: params.customerId,
              taskId: params.taskId,
              folderCache: saveFolderCache,
              suppressToast: true,
              onProgress: (pct) => reportTrackerProgress(`res:${rf.id}`, pct),
            }
          );
          markTrackerSlotDone(`res:${rf.id}`);
          succeededResidenceIds.add(rf.id);
        } catch (err) {
          console.error("Failed to upload queued residence card:", err);
          failedFiles.push({
            name: rf.file.name || rf.docName,
            category: "외국인등록증",
            message: extractUploadErrorMessage(err),
          });
        }
      }

      for (const lf of pendingLocalTaskFiles) {
        try {
          if (lf.registerAsLatestDocType) {
            if (!params.customerId) {
              throw new Error("고객 정보가 확정되지 않아 파일을 업로드할 수 없습니다.");
            }
            await uploadAsLatestDocument(
              lf.file,
              lf.registerAsLatestDocType,
              lf.docName,
              true,
              undefined,
              undefined,
              {
                customerId: params.customerId,
                taskId: params.taskId,
                folderCache: saveFolderCache,
                suppressToast: true,
                onProgress: (pct) => reportTrackerProgress(`local:${lf.id}`, pct),
              }
            );
          } else {
            await uploadSingleTaskFile(
              lf.file,
              lf.docName,
              undefined,
              (pct) => reportTrackerProgress(`local:${lf.id}`, pct),
              params.taskDriveFolderId || undefined,
              {
                suppressToast: true,
                folderCache: saveFolderCache,
                taskId: params.taskId,
                customerId: params.customerId,
                serialNumber: params.serialNumber,
                taskContent: params.taskContent,
                customTaskContent: params.customTaskContent,
                taskDriveFolderId: params.taskDriveFolderId,
                jobSeekerId: params.jobSeekerId,
                managementNo: params.managementNo,
              }
            );
          }
          markTrackerSlotDone(`local:${lf.id}`);
          succeededLocalIds.add(lf.id);
        } catch (err) {
          console.error("Failed to upload queued local task file:", err);
          failedFiles.push({
            name: lf.name || lf.file.name,
            category: lf.category || "추가첨부파일",
            message: extractUploadErrorMessage(err),
          });
        }
      }

      return { failedFiles, succeededResidenceIds, succeededLocalIds };
    };

    // CASE A: New task + 외국인 + 구직자로도 등록 (1 task + 1 job seeker, NEVER 2 tasks)
    if (isForeignerJobSeeker && !selectedTask) {
      try {
        const compiledSeekerFormData = buildCompiledSeekerPayload();
        const seekerFilesPayload = {
          profilePhotoFile,
          passportFile: null, // uploaded once below after customerId & finalTaskId are confirmed
          arcFrontFile,
          arcBackFile,
          arcFile: null, // uploaded once below after customerId & finalTaskId are confirmed
          checklistFile,
          commonFiles,
          additionalFiles,
        };

        const caseABaseline =
          initialTaskSharedSnapshotRef.current?.values ||
          extractSharedPersonSnapshot("task", { customerGender: "male" });
        const caseAChangedSharedKeys = getChangedSharedPersonKeys(
          "task",
          caseABaseline,
          formData,
          touchedSharedKeysRef.current,
        );
        const caseASharedSyncMeta: SharedPersonSyncMeta = {
          mode: "new-source-existing-customer",
          changedKeys: caseAChangedSharedKeys,
          allowClearing: false,
        };

        const result = await saveOrUpdateJobSeeker(
          compiledSeekerFormData,
          seekerFilesPayload,
          [],
          profile.uid || "system",
          profile.displayName || "담당자",
          customers,
          profile.uid || "system",
          profile.displayName || "담당자",
          undefined,
          {
            folderCache: saveFolderCache,
            onFileByteProgress: (slotKey, pct) => reportTrackerProgress(slotKey, pct),
            sharedPersonSyncMeta: caseASharedSyncMeta,
          },
        );

        const sharedFieldsForTask = getSharedJobSeekerTaskFields(
          {
            ...compiledSeekerFormData,
            id: result.savedSeekerId,
            managementNo: result.managementNo,
            visaType: normalizeVisaType(compiledSeekerFormData.visaType || ""),
            desiredVisaType: normalizeVisaType(compiledSeekerFormData.desiredVisaType || ""),
          },
          formData.jobSearchInfo ? formData : undefined,
        );

        let finalTaskId = "";
        let finalSerialNumber = "";
        let finalSavedTaskData: any = null;

        if (result.createdTasks && result.createdTasks.length > 0) {
          // Reuse the single auto-created task and merge all [업무] tab & Person Info fields into it
          const autoTask = result.createdTasks[0];
          finalTaskId = autoTask.id;
          finalSerialNumber = autoTask.serialNumber || "";

          const userTaskContent = (formData.taskContent || "").trim();
          const finalTaskContent = userTaskContent || autoTask.content || "";
          const finalCustomTaskContent = userTaskContent ? normalizedCustomTaskContent : "";
          const hasUserAdditionalTasks =
            Array.isArray(normalizedAdditionalTasks) && normalizedAdditionalTasks.length > 0;

          finalSavedTaskData = JSON.parse(
            JSON.stringify(
              removeUndefinedDeep({
                ...formData,
                customerType: "foreigner",
                customerId: result.customerId || formData.customerId || "",
                jobSeekerId: result.savedSeekerId,
                foreignJobSeekerId: result.savedSeekerId,
                managementNo: result.managementNo,
                isJobSeeker: true,
                serialNumber: finalSerialNumber,
                taskContent: finalTaskContent,
                customTaskContent: finalCustomTaskContent,
                ...(hasUserAdditionalTasks
                  ? { additionalTasks: normalizedAdditionalTasks }
                  : {}),
                itemizedFees: cleanedTaskItemizedFees,
                status: normalizeTaskStatus(formData.status, "consultation"),
                checklistProgress: updatedChecklistProgress,
                jobSearchInfo: sharedFieldsForTask.jobSearchInfo,
                linkedDocuments:
                  Object.keys(newTaskLinkedDocsObj).length > 0 ? newTaskLinkedDocsObj : undefined,
                immigrationOfficeId:
                  formData.type === "출입국(VISA)" && formData.immigrationOfficeId
                    ? formData.immigrationOfficeId
                    : undefined,
                jobCenterId:
                  isE9Visa(formData.visaType) && formData.jobCenterId
                    ? formData.jobCenterId
                    : undefined,
              }),
            ),
          );

          if (!canCurrentUserEditPaymentDates(profile)) {
            delete finalSavedTaskData.downPaymentDate;
            delete finalSavedTaskData.balanceDate;
            delete finalSavedTaskData.isDownPaymentPaid;
            delete finalSavedTaskData.isBalancePaid;
          }
          if (isOwnTaskScope(profile) && profile.uid) {
            finalSavedTaskData.assignedStaffId = profile.uid;
            finalSavedTaskData.assignedStaffName =
              profile.displayName || finalSavedTaskData.assignedStaffName || "";
          }

          await updateDoc(doc(db, "tasks", finalTaskId), finalSavedTaskData);

          // Reflect user-chosen taskContent back onto seeker doc
          if (userTaskContent) {
            await updateDoc(doc(db, "foreign_job_seekers", result.savedSeekerId), {
              taskId: finalTaskId,
              taskSerialNumber: finalSerialNumber,
              taskContent: getTaskContentLabel(finalTaskContent, finalCustomTaskContent),
            });
          }
        } else {
          // Neither current visa nor desired visa was filled -> create exactly 1 linked task
          finalSerialNumber = await generateSerialNumber(formData.type || "출입국(VISA)");
          const finalTaskPayload = JSON.parse(
            JSON.stringify(
              removeUndefinedDeep({
                ...formData,
                customerType: "foreigner",
                customerId: result.customerId || formData.customerId || "",
                jobSeekerId: result.savedSeekerId,
                foreignJobSeekerId: result.savedSeekerId,
                managementNo: result.managementNo,
                isJobSeeker: true,
                serialNumber: finalSerialNumber,
                customTaskContent: normalizedCustomTaskContent,
                ...(normalizedAdditionalTasks !== undefined
                  ? { additionalTasks: normalizedAdditionalTasks }
                  : {}),
                itemizedFees: cleanedTaskItemizedFees,
                status: normalizeTaskStatus(formData.status, "consultation"),
                checklistProgress: updatedChecklistProgress,
                jobSearchInfo: sharedFieldsForTask.jobSearchInfo,
                driveFolderId: null,
                driveFolderWebViewLink: "",
                driveFolderName: "",
                createdAt: new Date().toISOString(),
                linkedDocuments:
                  Object.keys(newTaskLinkedDocsObj).length > 0 ? newTaskLinkedDocsObj : undefined,
                immigrationOfficeId:
                  formData.type === "출입국(VISA)" && formData.immigrationOfficeId
                    ? formData.immigrationOfficeId
                    : undefined,
                jobCenterId:
                  isE9Visa(formData.visaType) && formData.jobCenterId
                    ? formData.jobCenterId
                    : undefined,
              }),
            ),
          );

          if (isOwnTaskScope(profile) && profile.uid) {
            finalTaskPayload.assignedStaffId = profile.uid;
            finalTaskPayload.assignedStaffName =
              profile.displayName || finalTaskPayload.assignedStaffName || "";
          } else if (!finalTaskPayload.assignedStaffId && profile.uid) {
            finalTaskPayload.assignedStaffId = profile.uid;
            finalTaskPayload.assignedStaffName =
              profile.displayName || finalTaskPayload.assignedStaffName || "";
          }

          const docRef = await addDoc(collection(db, "tasks"), finalTaskPayload);
          finalTaskId = docRef.id;
          finalSavedTaskData = finalTaskPayload;

          await updateDoc(doc(db, "foreign_job_seekers", result.savedSeekerId), {
            taskId: finalTaskId,
            taskSerialNumber: finalSerialNumber,
            taskContent: getTaskContentLabel(formData.taskContent, normalizedCustomTaskContent),
          });

          try {
            await addDoc(collection(db, "notifications"), {
              userId: formData.assignedStaffId,
              taskId: finalTaskId,
              title: "신규 업무 배정",
              message: `[${formData.customerName}] 고객님의 신규 업무가 배정되었습니다.`,
              type: "success",
              isRead: false,
              createdAt: new Date().toISOString(),
            });
          } catch (notifErr) {
            console.error("Failed to send assignment notification:", notifErr);
          }
        }

        // Merge extra top Person Info fields into customers doc if created/matched (Rules 3 & 5)
        if (result.customerId) {
          try {
            const custSnap = await getDoc(doc(db, "customers", result.customerId));
            const existingCust: Record<string, any> | null = custSnap.exists()
              ? { id: custSnap.id, ...custSnap.data() }
              : null;
            const sharedCustomerPatch = buildSharedPersonSyncPatch({
              from: "task",
              to: "customer",
              source: {
                ...formData,
                customerName: (formData.customerName || "").trim(),
              },
              targetExisting: existingCust,
              meta: caseASharedSyncMeta,
            });
            const nonSharedExtraCust = {
              type: existingCust?.type || "foreigner",
              jobSeekExpiryDate: seekerFormData.jobSeekExpiryDate || existingCust?.jobSeekExpiryDate || "",
              stayStartDate: formData.stayStartDate || existingCust?.stayStartDate || "",
              passportIssueDate: formData.passportIssueDate || existingCust?.passportIssueDate || "",
              passportExpiryDate: formData.passportExpiryDate || existingCust?.passportExpiryDate || "",
              bankName: formData.bankName || existingCust?.bankName || "",
              accountNumber: formData.accountNumber || existingCust?.accountNumber || "",
              job: formData.job || existingCust?.job || "",
              annualIncome: formData.annualIncome || existingCust?.annualIncome || "",
              isJobSeeker: true,
              schoolStatus: formData.schoolStatus || existingCust?.schoolStatus || "none",
              schoolType: formData.schoolType || existingCust?.schoolType || "accredited",
              workplace: formData.workplace || existingCust?.workplace || "",
              residenceProvider: formData.residenceProvider || existingCust?.residenceProvider || null,
              identityGuarantor: formData.identityGuarantor || existingCust?.identityGuarantor || null,
            };
            const customerDiff = diffDocumentUpdates(existingCust, {
              ...sharedCustomerPatch,
              ...nonSharedExtraCust,
            });
            if (Object.keys(customerDiff).length > 0) {
              await updateDoc(doc(db, "customers", result.customerId), customerDiff);
            }
          } catch (custMergeErr) {
            console.warn("Failed to merge extra person info into customer:", custMergeErr);
          }
        }

        // Attach any task-tab pending files to the final task (catching per-file errors so remaining files continue)
        const caseAFailedPendingIndices = new Set<number>();
        const caseAPendingFailedFiles: FailedUploadFile[] = [];
        for (let idx = 0; idx < pendingFiles.length; idx++) {
          const file = pendingFiles[idx];
          try {
            const categoryVal = (file as any).category || "기타";
            const { fileScope, scopeKey } = getUploadFileScopeAndKey(
              categoryVal,
              file.name,
              {
                customerId: result.customerId || "",
                jobSeekerId: result.savedSeekerId,
                taskId: finalTaskId,
              },
            );
            await addUnifiedFile(
              {
                taskId: finalTaskId,
                customerId: result.customerId || "",
                jobSeekerId: result.savedSeekerId,
                managementNo: result.managementNo || "",
                name: file.name,
                size: file.size,
                type: file.type,
                data: file.webViewLink || file.data,
                driveFileId: file.driveFileId,
                driveFolderId: file.driveFolderId || "",
                webViewLink: file.webViewLink || "",
                category: categoryVal,
                uploadedById: profile.uid,
                uploadedByName: profile.displayName,
                uploadedAt: new Date().toISOString(),
                fileScope,
                scopeKey,
              },
              {
                uid: profile.uid,
                displayName: profile.displayName,
              },
            );
          } catch (fileErr) {
            console.error("Failed to attach pending task file:", fileErr);
            caseAFailedPendingIndices.add(idx);
            caseAPendingFailedFiles.push({
              name: file.name,
              category: (file as any).category || "추가첨부파일",
              message: extractUploadErrorMessage(fileErr),
            });
          }
        }

        // Final cross-entity sync
        try {
          const syncPayload = {
            id: finalTaskId,
            ...finalSavedTaskData,
            jobSeekerId: result.savedSeekerId,
            foreignJobSeekerId: result.savedSeekerId,
            managementNo: result.managementNo,
            customerId: result.customerId || formData.customerId,
            sharedPersonSyncMeta: caseASharedSyncMeta,
          };
          await syncTaskToJobSeeker(syncPayload);
          await syncFromTask(syncPayload);
        } catch (syncErr) {
          console.error("Failed to sync unified registration:", syncErr);
        }

        // Upload selected passportFile / arcFile once after customerId & taskId are finalized
        const caseACustomerId = result.customerId || formData.customerId || "";
        let caseADocUploadResult: {
          failedFiles: FailedUploadFile[];
          uploadedPassport: boolean;
          uploadedArc: boolean;
          updatedLinkedDocuments?: any;
        } = {
          failedFiles: [],
          uploadedPassport: false,
          uploadedArc: false,
        };
        if (passportFile || arcFile) {
          if (caseACustomerId) {
            caseADocUploadResult = await uploadSelectedCustomerDocs({
              customerId: caseACustomerId,
              taskId: finalTaskId,
              jobSeekerId: result.savedSeekerId,
              managementNo: result.managementNo,
              customerName: (formData.customerName || "").trim(),
              customerNameKor: (formData.customerNameKor || "").trim(),
              customerContact: formData.customerContact || "",
              folderCache: saveFolderCache,
            });
          } else {
            caseADocUploadResult.failedFiles = [
              ...(passportFile
                ? [{
                    name: passportFile.name || "여권",
                    category: "여권",
                    message: "고객 정보가 확정되지 않았습니다.",
                    slot: "passportFile" as const,
                  }]
                : []),
              ...(arcFile
                ? [{
                    name: arcFile.name || "외국인등록증",
                    category: "외국인등록증",
                    message: "고객 정보가 확정되지 않았습니다.",
                    slot: "arcFile" as const,
                  }]
                : []),
            ];
          }
        }

        let caseAExtraUploadResult: {
          failedFiles: FailedUploadFile[];
          succeededResidenceIds: Set<string>;
          succeededLocalIds: Set<string>;
        } = {
          failedFiles: [],
          succeededResidenceIds: new Set<string>(),
          succeededLocalIds: new Set<string>(),
        };
        if (pendingResidenceCardFiles.length > 0 || pendingLocalTaskFiles.length > 0) {
          caseAExtraUploadResult = await uploadQueuedExtraFiles({
            customerId: caseACustomerId,
            taskId: finalTaskId,
            jobSeekerId: result.savedSeekerId,
            managementNo: result.managementNo,
            customerName: (formData.customerName || "").trim(),
            serialNumber: finalSerialNumber,
            taskDriveFolderId: finalSavedTaskData?.driveFolderId || "",
            taskContent: finalSavedTaskData?.taskContent || formData.taskContent,
            customTaskContent: finalSavedTaskData?.customTaskContent ?? normalizedCustomTaskContent,
          });
        }

        const caseAAllFailedFiles: FailedUploadFile[] = [
          ...(result.failedFiles || []),
          ...caseAPendingFailedFiles,
          ...(caseADocUploadResult.failedFiles || []),
          ...caseAExtraUploadResult.failedFiles,
        ];

        if (caseAAllFailedFiles.length > 0) {
          // Keep the newly created task & seeker bound so retry updates instead of duplicating, and preserve ONLY failed file(s)
          const savedTaskSnapshot = {
            id: finalTaskId,
            ...finalSavedTaskData,
            customerId: caseACustomerId,
            jobSeekerId: result.savedSeekerId,
            foreignJobSeekerId: result.savedSeekerId,
            managementNo: result.managementNo,
            serialNumber: finalSerialNumber,
            ...(caseADocUploadResult.updatedLinkedDocuments
              ? { linkedDocuments: caseADocUploadResult.updatedLinkedDocuments }
              : {}),
          } as Task;
          setSelectedTask(savedTaskSnapshot);
          setFormData((prev) => ({
            ...prev,
            customerId: caseACustomerId,
            jobSeekerId: result.savedSeekerId,
            foreignJobSeekerId: result.savedSeekerId,
            managementNo: result.managementNo,
            serialNumber: finalSerialNumber,
          }));
          setSeekerFormData((prev: any) => ({
            ...prev,
            id: result.savedSeekerId,
            customerId: caseACustomerId,
            managementNo: result.managementNo,
            taskId: finalTaskId,
            taskSerialNumber: finalSerialNumber,
            ...(result.driveFolderInfo?.driveFolderId
              ? {
                  driveFolderId: result.driveFolderInfo.driveFolderId,
                  driveFolderName: result.driveFolderInfo.driveFolderName || "",
                  driveFolderWebViewLink: result.driveFolderInfo.driveFolderWebViewLink || "",
                }
              : {}),
          }));

          const failedSlots = new Set(caseAAllFailedFiles.map((f) => f.slot).filter(Boolean));
          const failedCommonIndices = new Set(
            caseAAllFailedFiles
              .filter((f) => f.slot === "commonFile" && typeof f.itemIndex === "number")
              .map((f) => f.itemIndex as number)
          );
          const failedAdditionalIndices = new Set(
            caseAAllFailedFiles
              .filter((f) => f.slot === "additionalFile" && typeof f.itemIndex === "number")
              .map((f) => f.itemIndex as number)
          );

          setPendingFiles((prev) => prev.filter((_, idx) => caseAFailedPendingIndices.has(idx)));
          setPendingResidenceCardFiles((prev) =>
            prev.filter((rf) => !caseAExtraUploadResult.succeededResidenceIds.has(rf.id))
          );
          setPendingLocalTaskFiles((prev) =>
            prev.filter((lf) => !caseAExtraUploadResult.succeededLocalIds.has(lf.id))
          );
          if (!failedSlots.has("profilePhotoFile")) setProfilePhotoFile(null);
          if (!failedSlots.has("passportFile")) {
            setPassportFile(null);
            clearOcrTemporaryState();
          }
          if (!failedSlots.has("arcFile")) setArcFile(null);
          if (!failedSlots.has("arcFrontFile")) setArcFrontFile(null);
          if (!failedSlots.has("arcBackFile")) setArcBackFile(null);
          if (!failedSlots.has("checklistFile")) setChecklistFile(null);
          setAlienRegistrationCardFile(null);
          setCommonFiles((prev) => prev.filter((_, idx) => failedCommonIndices.has(idx)));
          setAdditionalFiles((prev) => prev.filter((_, idx) => failedAdditionalIndices.has(idx)));
          setCurrentDriveFolderId(null);
          setSaveConfirm(false);
          setIsJobSeekerNewlyAdded(false);
          setSaveFailedFiles(caseAAllFailedFiles);

          setToast({
            message: formatUploadFailureToast(caseAAllFailedFiles),
            type: "error",
          });
          return;
        }

        byteTracker?.markComplete();
        setPendingFiles([]);
        setPendingLocalTaskFiles([]);
        setPendingResidenceCardFiles([]);
        setSaveFailedFiles([]);
        setPassportFile(null);
        setChecklistFile(null);
        setAlienRegistrationCardFile(null);
        setProfilePhotoFile(null);
        setArcFrontFile(null);
        setArcBackFile(null);
        setArcFile(null);
        setCommonFiles([]);
        setAdditionalFiles([]);
        setSeekerExistingFiles([]);
        setCurrentDriveFolderId(null);
        setSaveConfirm(false);
        clearOcrTemporaryState();
        setSeekerFormData(createDefaultSeekerFormData());
        setActiveFormTab("task");
        setIsJobSeekerNewlyAdded(false);
        setIsModalOpen(false);

        setToast({
          message: "업무와 구직 외국인 정보가 함께 등록되었습니다.",
          type: "success",
        });
      } catch (error: any) {
        console.error("Failed to simultaneously register seeker & task:", error);
        setToast({
          message: `저장 중 오류가 발생했습니다: ${error?.message || error}`,
          type: "error",
        });
      } finally {
        isSavingRef.current = false;
        setIsSaving(false);
        setSaveUploadProgress(0);
        setSaveHasFiles(false);
        setSaveConfirm(false);
      }
      return;
    }

    try {
      // Check if any file modifications exist (including newly queued local/residence files)
      const taskHasFileChanges =
        isFileDirty({
          pendingFiles,
          passportFile,
          arcFile,
          commonFiles,
          additionalFiles,
        }) ||
        pendingLocalTaskFiles.length > 0 ||
        pendingResidenceCardFiles.length > 0 ||
        Boolean(checklistFile);

      const isUnlinkingSeeker = Boolean(
        selectedTask &&
          !formData.isJobSeeker &&
          (selectedTask.isJobSeeker ||
            (selectedTask as any).foreignJobSeekerId ||
            (selectedTask as any).jobSeekerId),
      );

      // 0. Direct Firestore duplicate customer check BEFORE creating/updating task or customer.
      // Fail-closed: if this lookup fails (network/permission), throw immediately so saving stops
      // without creating an orphan task or duplicate customer. Executed at most ONCE per save.
      const isExistingTask = Boolean(selectedTask);
      const initialCustomerSnapshot =
        isExistingTask && initialTaskCustomerSnapshotRef.current?.taskId === selectedTask?.id
          ? initialTaskCustomerSnapshotRef.current
          : isExistingTask
            ? {
                taskId: selectedTask!.id,
                name: normalizeNameValue(selectedTask!.customerName),
                nameKor: normalizeNameValue(selectedTask!.customerNameKor),
                contact: (selectedTask!.customerContact || "").trim(),
                registrationNumber: (selectedTask!.registrationNumber || "").trim(),
                passportNumber: (selectedTask!.passportNumber || "").trim(),
                birthDate: (selectedTask!.customerBirthDate || "").trim(),
                email: (selectedTask!.customerEmail || "").trim(),
              }
            : null;

      const submittedCustomerName = normalizeNameValue(formData.customerName);
      const submittedCustomerNameKor = normalizeNameValue(formData.customerNameKor);
      const initialSnapshotNameKor = normalizeNameValue(initialCustomerSnapshot?.nameKor);
      const didDirectlyClearCustomerNameKor =
        isExistingTask && initialSnapshotNameKor !== "" && submittedCustomerNameKor === "";
      const didDirectlyChangeCustomerName = isExistingTask
        ? hasCustomerNameChanged(initialCustomerSnapshot, {
            name: submittedCustomerName,
            nameKor: submittedCustomerNameKor,
          })
        : false;

      let preLookedUpCustomer: Customer | null = null;
      if (isExistingTask) {
        if (
          formData.customerId ||
          selectedTask?.customerId ||
          submittedCustomerName ||
          initialCustomerSnapshot?.name ||
          initialCustomerSnapshot?.nameKor
        ) {
          preLookedUpCustomer = await lookupExistingCustomerForExistingTaskSave({
            customerId: formData.customerId || selectedTask?.customerId || null,
            initialName: initialCustomerSnapshot?.name,
            initialNameKor: initialCustomerSnapshot?.nameKor,
            initialContact: initialCustomerSnapshot?.contact,
            currentName: submittedCustomerName,
            currentNameKor: submittedCustomerNameKor,
            currentContact: formData.customerContact,
            registrationNumber: formData.registrationNumber || initialCustomerSnapshot?.registrationNumber,
            passportNumber: formData.passportNumber || initialCustomerSnapshot?.passportNumber,
            birthDate: formData.customerBirthDate || initialCustomerSnapshot?.birthDate,
            email: formData.customerEmail || initialCustomerSnapshot?.email,
          });
        }
      } else if (submittedCustomerName) {
        const preCandidate: CustomerMatchCandidate = {
          customerId: formData.customerId || null,
          name: submittedCustomerName,
          nameKor: formData.customerNameKor,
          registrationNumber: formData.registrationNumber,
          passportNumber: formData.passportNumber,
          birthDate: formData.customerBirthDate,
          contact: formData.customerContact,
          email: formData.customerEmail,
        };
        preLookedUpCustomer = await lookupExistingCustomerInFirestore(preCandidate);
      }

      const latestMatchedCustName = normalizeNameValue(preLookedUpCustomer?.name);
      const latestMatchedCustNameKor = normalizeNameValue(preLookedUpCustomer?.nameKor);
      const shouldSkipCustomerNameOverwrite =
        isExistingTask && !didDirectlyChangeCustomerName && Boolean(preLookedUpCustomer);

      const effectiveCustomerName =
        shouldSkipCustomerNameOverwrite && latestMatchedCustName
          ? latestMatchedCustName
          : submittedCustomerName;
      const effectiveCustomerNameKor = shouldSkipCustomerNameOverwrite
        ? (latestMatchedCustNameKor || submittedCustomerNameKor)
        : (!didDirectlyClearCustomerNameKor && !submittedCustomerNameKor && latestMatchedCustNameKor)
          ? latestMatchedCustNameKor
          : submittedCustomerNameKor;

      // 1. Save or Update Task
      let taskId = selectedTask?.id;
      let savedData: any;

      if (selectedTask) {
        // Check if folder rename is needed
        const prevDriveTaskContent = getTaskDriveFolderContent(
          selectedTask.taskContent,
          selectedTask.customTaskContent,
        );
        if (
          selectedTask.driveFolderId &&
          prevDriveTaskContent !== nextDriveTaskContent
        ) {
          try {
            const createdDate = new Date(selectedTask.createdAt || Date.now());
            const formattedDate = format(createdDate, "yyMMdd");
            const newFolderName = `${formattedDate}_${nextDriveTaskContent || "신규업무"}`;
            await renameDriveFolder(selectedTask.driveFolderId, newFolderName);
          } catch (renameErr) {
            console.error("Failed to rename drive folder:", renameErr);
          }
        }

        // Sanitize data to remove undefined values before sending to Firestore
        savedData = JSON.parse(
          JSON.stringify({
            ...formData,
            customerName: effectiveCustomerName,
            customerNameKor: effectiveCustomerNameKor,
            customTaskContent: normalizedCustomTaskContent,
            ...(normalizedAdditionalTasks !== undefined
              ? { additionalTasks: normalizedAdditionalTasks }
              : {}),
            itemizedFees: cleanedTaskItemizedFees,
            status: effectiveSubmitTaskStatus,
            contractDate: effectiveSubmitContractDate,
            downPaymentDate: effectiveSubmitDownPaymentDate,
            isDownPaymentPaid: effectiveSubmitIsDownPaymentPaid,
            checklistProgress: updatedChecklistProgress,
            linkedDocuments: Object.keys(existingTaskLinkedDocsObj).length > 0 ? existingTaskLinkedDocsObj : undefined,
            immigrationOfficeId:
              formData.type === "출입국(VISA)" && formData.immigrationOfficeId
                ? formData.immigrationOfficeId
                : undefined,
            jobCenterId:
              isE9Visa(formData.visaType) && formData.jobCenterId
                ? formData.jobCenterId
                : undefined,
            updatedAt: new Date().toISOString(),
          }),
        );
        if (
          selectedTask.immigrationOfficeId &&
          !(formData.type === "출입국(VISA)" && formData.immigrationOfficeId)
        ) {
          savedData.immigrationOfficeId = deleteField();
        }
        if (
          selectedTask.jobCenterId &&
          !(isE9Visa(formData.visaType) && formData.jobCenterId)
        ) {
          savedData.jobCenterId = deleteField();
        }
        if (!canCurrentUserEditPaymentDates(profile)) {
          delete savedData.downPaymentDate;
          delete savedData.balanceDate;
          delete savedData.isDownPaymentPaid;
          delete savedData.isBalancePaid;
        }
        try {
          await updateDoc(doc(db, "tasks", selectedTask.id), savedData);
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.UPDATE,
            `tasks/${selectedTask.id}`,
          );
        }

        // Send notification if status changed
        if (selectedTask.status !== formData.status) {
          try {
            await addDoc(collection(db, "notifications"), {
              userId: formData.assignedStaffId,
              taskId: selectedTask.id,
              title: "업무 상태 변경",
              message: `[${formData.customerName}] 고객님의 업무 상태가 '${STATUS_LABELS[formData.status as TaskStatus]}'로 변경되었습니다.`,
              type: "info",
              isRead: false,
              createdAt: new Date().toISOString(),
            });
          } catch (err) {
            console.error("Failed to send notification:", err);
          }
        }
      } else {
        // Generate actual serial number and increment counter on save
        const actualSerialNumber = await generateSerialNumber(
          formData.type || "출입국(VISA)",
        );

        const finalFormData = {
          ...formData,
          customTaskContent: normalizedCustomTaskContent,
          ...(normalizedAdditionalTasks !== undefined
            ? { additionalTasks: normalizedAdditionalTasks }
            : {}),
          itemizedFees: cleanedTaskItemizedFees,
          status: normalizeTaskStatus(formData.status, "consultation"),
          serialNumber: actualSerialNumber,
          driveFolderId: null,
          driveFolderWebViewLink: "",
          driveFolderName: "",
          createdAt: new Date().toISOString(),
          linkedDocuments: Object.keys(newTaskLinkedDocsObj).length > 0 ? newTaskLinkedDocsObj : undefined,
          immigrationOfficeId:
            formData.type === "출입국(VISA)" && formData.immigrationOfficeId
              ? formData.immigrationOfficeId
              : undefined,
          jobCenterId:
            isE9Visa(formData.visaType) && formData.jobCenterId
              ? formData.jobCenterId
              : undefined,
        };

        // Sanitize data
        savedData = JSON.parse(JSON.stringify(finalFormData));
        if (isOwnTaskScope(profile) && profile.uid) {
          savedData.assignedStaffId = profile.uid;
          savedData.assignedStaffName =
            profile.displayName || savedData.assignedStaffName || "";
        } else if (!savedData.assignedStaffId && profile.uid) {
          savedData.assignedStaffId = profile.uid;
          savedData.assignedStaffName =
            profile.displayName || savedData.assignedStaffName || "";
        }

        try {
          const docRef = await addDoc(collection(db, "tasks"), savedData);
          taskId = docRef.id;
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, "tasks");
        }

        // NOTE: Do NOT create Drive folders here when customerId isn't created/linked yet!
        // Task Drive folder creation runs AFTER step 2 establishes matchedCustomerId to prevent "Missing customerId".

        // Send notification for new task
        try {
          await addDoc(collection(db, "notifications"), {
            userId: formData.assignedStaffId,
            taskId: taskId,
            title: "신규 업무 배정",
            message: `[${formData.customerName}] 고객님의 신규 업무가 배정되었습니다.`,
            type: "success",
            isRead: false,
            createdAt: new Date().toISOString(),
          });
        } catch (err) {
          console.error("Failed to send assignment notification:", err);
        }
      }

      // Record any pending task-tab files to Firestore (works for both new creation and retry after partial failure)
      const failedPendingIndices = new Set<number>();
      const pendingFailedFiles: FailedUploadFile[] = [];
      const resolvedPendingTaskFolderId =
        savedData?.driveFolderId || selectedTask?.driveFolderId || "";

      if (taskId && pendingFiles.length > 0) {
        for (let idx = 0; idx < pendingFiles.length; idx++) {
          const file = pendingFiles[idx];
          try {
            const customerIdVal = formData.customerId || selectedTask?.customerId || "";
            const jobSeekerIdVal =
              formData.jobSeekerId ||
              (formData as any).foreignJobSeekerId ||
              selectedTask?.jobSeekerId ||
              "";
            const categoryVal = (file as any).category || "기타";
            const { fileScope, scopeKey } = getUploadFileScopeAndKey(
              categoryVal,
              file.name,
              { customerId: customerIdVal, jobSeekerId: jobSeekerIdVal, taskId }
            );

            let finalFileDriveFolderId = file.driveFolderId || "";
            let finalFileWebViewLink = file.webViewLink || "";

            if (fileScope === "TASK" && resolvedPendingTaskFolderId && file.driveFileId && file.driveFolderId !== resolvedPendingTaskFolderId) {
              try {
                const moveRes = await moveDriveFile(
                  file.driveFileId,
                  resolvedPendingTaskFolderId,
                  file.driveFolderId || undefined
                );
                if (moveRes.success) {
                  finalFileDriveFolderId = resolvedPendingTaskFolderId;
                  if (moveRes.file?.webViewLink) {
                    finalFileWebViewLink = moveRes.file.webViewLink;
                  }
                }
              } catch (moveErr) {
                console.error(`Failed to move pending file ${file.name} to task folder:`, moveErr);
              }
            }

            await addUnifiedFile({
              taskId,
              customerId: customerIdVal,
              jobSeekerId: jobSeekerIdVal,
              managementNo: formData.managementNo || selectedTask?.managementNo || "",
              name: file.name,
              size: file.size,
              type: file.type,
              data: finalFileWebViewLink || file.data,
              driveFileId: file.driveFileId,
              driveFolderId: finalFileDriveFolderId,
              webViewLink: finalFileWebViewLink || "",
              category: categoryVal,
              uploadedById: profile.uid,
              uploadedByName: profile.displayName,
              uploadedAt: new Date().toISOString(),
              fileScope,
              scopeKey,
            }, {
              uid: profile.uid,
              displayName: profile.displayName
            });
          } catch (err) {
            console.error("Failed to save file metadata:", err);
            failedPendingIndices.add(idx);
            pendingFailedFiles.push({
              name: file.name,
              category: (file as any).category || "추가첨부파일",
              message: extractUploadErrorMessage(err),
            });
          }
        }
      }

      // 2. Automate Customer Registration/Update with Smart Duplicate Prevention
      const customerName = savedData.customerName?.trim();
      const customerBirthDate = savedData.customerBirthDate;
      let matchedCustomerId: string | null = formData.customerId || selectedTask?.customerId || null;
      let resolvedSeekerId =
        seekerFormData?.id ||
        formData.jobSeekerId ||
        (formData as any).foreignJobSeekerId ||
        (selectedTask as any)?.foreignJobSeekerId ||
        (selectedTask as any)?.jobSeekerId ||
        "";
      let resolvedManagementNo =
        formData.managementNo ||
        selectedTask?.managementNo ||
        seekerFormData?.managementNo ||
        "";
      let seekerFailedFiles: FailedUploadFile[] = [];
      const standaloneFailedFiles: FailedUploadFile[] = [];
      let seekerSavedInThisSubmit = false;
      let updatedTaskExtraFields: Partial<Task> = isExistingTask
        ? {
            customerName: effectiveCustomerName,
            customerNameKor: effectiveCustomerNameKor,
          }
        : {};

      if (customerName) {
        try {
          const now = new Date().toISOString();

          // Reuse direct Firestore lookup result fetched once before task save
          const matchedCustomer = preLookedUpCustomer;
          matchedCustomerId = matchedCustomer ? matchedCustomer.id : null;

          let currentPhotoUrl = (formData as any).customerPhotoUrl || (formData as any).photoUrl || "";
          const photoFile = pendingFiles.find(
            (f: any) =>
              f.name &&
              (f.name.includes("여권 사진") ||
                f.name.includes("여권사진") ||
                f.name.includes("프로필사진") ||
                f.name.includes("프로필 사진") ||
                f.category === "프로필사진" ||
                f.category === "여권 사진" ||
                f.category === "공통서류")
          );
          if (photoFile && photoFile.driveFileId) {
            currentPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${photoFile.driveFileId}`;
          } else if (photoFile && photoFile.webViewLink) {
            currentPhotoUrl = photoFile.webViewLink;
          }

          let existingData: any = matchedCustomer || null;
          if (matchedCustomerId && !existingData) {
            const custDoc = await getDoc(doc(db, "customers", matchedCustomerId));
            if (custDoc.exists()) {
              existingData = { id: custDoc.id, ...custDoc.data() };
            }
          }

          const baselineSharedValues =
            isExistingTask && initialTaskSharedSnapshotRef.current?.scopeId === selectedTask?.id
              ? initialTaskSharedSnapshotRef.current.values
              : isExistingTask
                ? extractSharedPersonSnapshot("task", selectedTask || {})
                : initialTaskSharedSnapshotRef.current?.values ||
                  extractSharedPersonSnapshot("task", { customerGender: "male" });

          const sharedSourceRecord = {
            ...savedData,
            customerName: isExistingTask ? effectiveCustomerName : customerName,
            customerNameKor: isExistingTask ? effectiveCustomerNameKor : savedData.customerNameKor,
            customerBirthDate,
          };

          const changedSharedKeys = getChangedSharedPersonKeys(
            "task",
            baselineSharedValues,
            sharedSourceRecord,
            touchedSharedKeysRef.current,
          );

          const taskSharedSyncMeta: SharedPersonSyncMeta = isExistingTask
            ? {
                mode: "existing-source",
                changedKeys: changedSharedKeys,
                allowClearing: true,
                skipNameOverwrite: shouldSkipCustomerNameOverwrite,
              }
            : {
                mode: "new-source-existing-customer",
                changedKeys: changedSharedKeys,
                allowClearing: false,
              };

          let customerDisplayNameForFolder =
            existingData?.nameKor || existingData?.name || savedData.customerNameKor || customerName || "고객";

          if (matchedCustomerId) {
            const sharedCustomerPatch = buildSharedPersonSyncPatch({
              from: "task",
              to: "customer",
              source: sharedSourceRecord,
              targetExisting: existingData,
              meta: taskSharedSyncMeta,
            });

            if (isExistingTask && didDirectlyChangeCustomerName) {
              if (effectiveCustomerName) {
                sharedCustomerPatch.name = effectiveCustomerName;
                sharedCustomerPatch.normalizedName = normalizeName(effectiveCustomerName);
              }
              if (effectiveCustomerNameKor || didDirectlyClearCustomerNameKor) {
                sharedCustomerPatch.nameKor = effectiveCustomerNameKor;
              }
            }

            const nonSharedCustomerCandidate: Record<string, any> = {
              type: existingData?.type || savedData.customerType || (savedData.visaType ? "foreigner" : "domestic"),
              jobSeekExpiryDate:
                savedData.jobSeekExpiryDate ||
                savedData.jobSearchInfo?.jobSeekExpiryDate ||
                existingData?.jobSeekExpiryDate ||
                "",
              stayStartDate: savedData.stayStartDate || existingData?.stayStartDate || "",
              passportIssueDate: savedData.passportIssueDate || existingData?.passportIssueDate || "",
              passportExpiryDate: savedData.passportExpiryDate || existingData?.passportExpiryDate || "",
              bankName: savedData.bankName || existingData?.bankName || "",
              accountNumber: savedData.accountNumber || existingData?.accountNumber || "",
              job: savedData.job || existingData?.job || "",
              annualIncome: savedData.annualIncome || existingData?.annualIncome || "",
              // Preserve existing isJobSeeker=true on customer when only unlinking from this task
              isJobSeeker: isUnlinkingSeeker
                ? Boolean(existingData?.isJobSeeker)
                : Boolean(savedData.isJobSeeker || existingData?.isJobSeeker),
              schoolStatus: savedData.schoolStatus || existingData?.schoolStatus || "none",
              schoolType: savedData.schoolType || existingData?.schoolType || "accredited",
              workplace: savedData.workplace || existingData?.workplace || "",
              residenceProvider: savedData.residenceProvider || existingData?.residenceProvider || null,
              identityGuarantor: savedData.identityGuarantor || existingData?.identityGuarantor || null,
            };

            if (currentPhotoUrl) {
              nonSharedCustomerCandidate.photoUrl = currentPhotoUrl;
            }
            if (existingData && !existingData.createdAt) {
              nonSharedCustomerCandidate.createdAt = now;
            }

            const customerDiff = diffDocumentUpdates(existingData, {
              ...sharedCustomerPatch,
              ...nonSharedCustomerCandidate,
            });

            if (Object.keys(customerDiff).length > 0) {
              await updateDoc(doc(db, "customers", matchedCustomerId), customerDiff);
            }

            customerDisplayNameForFolder =
              sharedCustomerPatch.nameKor ||
              sharedCustomerPatch.name ||
              existingData?.nameKor ||
              existingData?.name ||
              customerName ||
              "고객";
          } else {
            const customerData = mergeCustomerPayload(null, {
              name: customerName,
              nameKor: savedData.customerNameKor,
              contact: savedData.customerContact,
              email: savedData.customerEmail,
              birthDate: customerBirthDate,
              gender: savedData.customerGender,
              type: savedData.customerType || (savedData.visaType ? 'foreigner' : 'domestic'),
              registrationNumber: savedData.registrationNumber,
              visaType: savedData.visaType,
              visaExpiryDate: savedData.stayEndDate,
              jobSeekExpiryDate: savedData.jobSeekExpiryDate || savedData.jobSearchInfo?.jobSeekExpiryDate || "",
              stayStartDate: savedData.stayStartDate,
              address: savedData.customerAddress,
              zipCode: savedData.customerPostalCode,
              detailedAddress: savedData.customerAddressDetail,
              passportNumber: savedData.passportNumber,
              passportIssueDate: savedData.passportIssueDate,
              passportExpiryDate: savedData.passportExpiryDate,
              bankName: savedData.bankName,
              accountNumber: savedData.accountNumber,
              nationality: savedData.nationality,
              job: savedData.job,
              annualIncome: savedData.annualIncome,
              isJobSeeker: savedData.isJobSeeker || false,
              schoolStatus: savedData.schoolStatus || "none",
              schoolType: savedData.schoolType || "accredited",
              workplace: savedData.workplace,
              residenceProvider: savedData.residenceProvider || null,
              identityGuarantor: savedData.identityGuarantor || null,
            });
            if (currentPhotoUrl) {
              customerData.photoUrl = currentPhotoUrl;
            }
            const newCustDoc = await addDoc(collection(db, "customers"), {
              ...customerData,
              createdAt: now,
            });
            matchedCustomerId = newCustDoc.id;
            customerDisplayNameForFolder = customerData.nameKor || customerData.name || "고객";
          }

          if (matchedCustomerId) {
            setFormData(prev => ({
              ...prev,
              customerId: matchedCustomerId!,
              ...(isExistingTask
                ? {
                    customerName: effectiveCustomerName,
                    customerNameKor: effectiveCustomerNameKor,
                  }
                : {}),
            }));
            if (selectedTask) {
              setSelectedTask(prev => prev ? {
                ...prev,
                customerId: matchedCustomerId!,
                customerName: effectiveCustomerName,
                customerNameKor: effectiveCustomerNameKor,
              } : null);
            }
          }

          if (taskId && matchedCustomerId && savedData.customerId !== matchedCustomerId) {
            await updateDoc(doc(db, "tasks", taskId), {
              customerId: matchedCustomerId,
            });
            updatedTaskExtraFields.customerId = matchedCustomerId;
          }

          if (matchedCustomerId && taskHasFileChanges) {
            try {
              const custName = customerDisplayNameForFolder || "고객";
              const folderResult = await ensureCustomerFolderCached(saveFolderCache, matchedCustomerId, custName);
              if (folderResult && folderResult.folderId) {
                await updateDoc(doc(db, "customers", matchedCustomerId), {
                  driveFolderId: folderResult.folderId
                });
              }
            } catch (folderErr) {
              console.error("Failed to ensure customer folder structure on Drive:", folderErr);
              setToast({ message: "고객정보는 저장되었지만 문서 폴더를 준비하지 못했습니다.", type: "error" });
            }

            // Now that matchedCustomerId is guaranteed, ensure the task subfolder ONCE via saveFolderCache
            if (taskId && !(savedData?.driveFolderId || selectedTask?.driveFolderId)) {
              const needsTaskSubfolder =
                pendingFiles.length > 0 ||
                pendingLocalTaskFiles.some((lf) => !lf.registerAsLatestDocType) ||
                (Boolean(checklistFile) && !(selectedTask && isForeignerJobSeeker));
              if (needsTaskSubfolder) {
                try {
                  const taskFolderRes = await ensureTaskFolderCached(saveFolderCache, {
                    customerId: matchedCustomerId,
                    taskId,
                    serialNumber: savedData?.serialNumber || selectedTask?.serialNumber || "",
                    taskContent: nextDriveTaskContent,
                    customerName: customerName || formData.customerName || "",
                  });
                  await updateDoc(doc(db, "tasks", taskId), {
                    driveFolderId: taskFolderRes.driveFolderId,
                    driveFolderWebViewLink: taskFolderRes.driveFolderWebViewLink,
                    driveFolderName: taskFolderRes.driveFolderName,
                  });
                  savedData = {
                    ...savedData,
                    driveFolderId: taskFolderRes.driveFolderId,
                    driveFolderWebViewLink: taskFolderRes.driveFolderWebViewLink,
                    driveFolderName: taskFolderRes.driveFolderName,
                  };
                  updatedTaskExtraFields = {
                    ...updatedTaskExtraFields,
                    driveFolderId: taskFolderRes.driveFolderId,
                    driveFolderWebViewLink: taskFolderRes.driveFolderWebViewLink,
                    driveFolderName: taskFolderRes.driveFolderName,
                  };
                } catch (taskFolderErr) {
                  console.error("Failed to create task-specific subfolder:", taskFolderErr);
                }
              }
            }
          }

          for (const pFile of pendingFiles) {
            const resolved = resolveCommonDocumentType((pFile as any).category, pFile.name);
            if (resolved && pFile.driveFileId) {
              await archiveCustomerDocument(
                matchedCustomerId,
                resolved.documentType,
                pFile.name,
                pFile.driveFileId,
                pFile.webViewLink || "",
                pFile.size,
                pFile.type || "application/octet-stream",
                resolved.documentSide,
                undefined,
                selectedTask?.id
              );
            }
          }

          // CASE B & C: Existing task with 외국인 + 구직자로도 등록 ON
          // Save or create linked foreign_job_seekers doc via saveOrUpdateJobSeeker WITHOUT creating a duplicate task
          if (selectedTask && isForeignerJobSeeker) {
            const existingSeekerId =
              seekerFormData?.id ||
              (selectedTask as any).foreignJobSeekerId ||
              (selectedTask as any).jobSeekerId ||
              (formData as any).foreignJobSeekerId ||
              (formData as any).jobSeekerId ||
              undefined;

            const compiledForSave = buildCompiledSeekerPayload({
              id: existingSeekerId,
              customerId: matchedCustomerId || "",
              taskId: selectedTask.id,
              taskSerialNumber: selectedTask.serialNumber || "",
              taskContent: getTaskContentLabel(formData.taskContent, normalizedCustomTaskContent),
              // Prevent saveOrUpdateJobSeeker from auto-creating a duplicate second task
              forceBlankVisas: true,
              name: effectiveCustomerName,
              nameKor: effectiveCustomerNameKor,
            });

            const seekerFilesPayload = {
              profilePhotoFile,
              passportFile: null, // uploaded once below after customerId is confirmed
              arcFrontFile,
              arcBackFile,
              arcFile: null, // uploaded once below after customerId is confirmed
              checklistFile,
              commonFiles,
              additionalFiles,
            };

            const existingSavedSeeker = existingSeekerId
              ? jobSeekers.find((s: any) => s.id === existingSeekerId)
              : undefined;

            const seekerResult = await saveOrUpdateJobSeeker(
              compiledForSave,
              seekerFilesPayload,
              seekerExistingFiles,
              profile.uid || "system",
              profile.displayName || "담당자",
              customers,
              profile.uid || "system",
              profile.displayName || "담당자",
              undefined,
              {
                previousManagementNo: existingSavedSeeker?.managementNo,
                folderCache: saveFolderCache,
                onFileByteProgress: (slotKey, pct) => reportTrackerProgress(slotKey, pct),
                preserveExplicitEmptyNameKor: isExistingTask && didDirectlyClearCustomerNameKor,
                skipCustomerNameOverwrite: shouldSkipCustomerNameOverwrite,
                sharedPersonSyncMeta: taskSharedSyncMeta,
              },
            );

            resolvedSeekerId = seekerResult.savedSeekerId;
            resolvedManagementNo = seekerResult.managementNo;
            seekerFailedFiles = seekerResult.failedFiles || [];
            seekerSavedInThisSubmit = true;

            const normalizedCurrentVisa = normalizeVisaType(formData.visaType || "");
            const normalizedDesiredVisa = normalizeVisaType(
              (seekerFormData.desiredVisaType || "").trim() ||
                (formData.targetVisaType || "").trim(),
            );
            const taskContentLabel = getTaskContentLabel(
              formData.taskContent,
              normalizedCustomTaskContent,
            );

            // Restore visas & task linkage onto the saved foreign_job_seekers doc
            await updateDoc(
              doc(db, "foreign_job_seekers", resolvedSeekerId),
              removeUndefinedDeep({
                visaType: normalizedCurrentVisa,
                desiredVisaType: normalizedDesiredVisa,
                taskId: selectedTask.id,
                taskSerialNumber: selectedTask.serialNumber || "",
                taskContent: taskContentLabel,
              }),
            );

            const sharedFieldsForTask = getSharedJobSeekerTaskFields(
              {
                ...compiledForSave,
                id: resolvedSeekerId,
                managementNo: resolvedManagementNo,
                visaType: normalizedCurrentVisa,
                desiredVisaType: normalizedDesiredVisa,
              },
              selectedTask || (formData.jobSearchInfo ? formData : undefined),
            );

            const taskLinkUpdate = removeUndefinedDeep({
              jobSeekerId: resolvedSeekerId,
              foreignJobSeekerId: resolvedSeekerId,
              managementNo: resolvedManagementNo,
              isJobSeeker: true,
              jobSearchInfo: sharedFieldsForTask.jobSearchInfo,
            });

            await updateDoc(doc(db, "tasks", selectedTask.id), taskLinkUpdate);
            updatedTaskExtraFields = { ...updatedTaskExtraFields, ...taskLinkUpdate };

            const updatedSeekerState = {
              ...compiledForSave,
              id: resolvedSeekerId,
              managementNo: resolvedManagementNo,
              visaType: normalizedCurrentVisa,
              desiredVisaType: normalizedDesiredVisa,
              customerId: matchedCustomerId || seekerResult.customerId || "",
              ...(seekerResult.driveFolderInfo?.driveFolderId
                ? {
                    driveFolderId: seekerResult.driveFolderInfo.driveFolderId,
                    driveFolderName: seekerResult.driveFolderInfo.driveFolderName || "",
                    driveFolderWebViewLink: seekerResult.driveFolderInfo.driveFolderWebViewLink || "",
                  }
                : {}),
            };
            setSeekerFormData(updatedSeekerState);
            setFormData((prev) => ({ ...prev, ...taskLinkUpdate }));
          }

          // Cross-entity synchronization across tasks, customers, and foreign_job_seekers
          // Skip syncing to foreign_job_seekers when user explicitly unlinked this task from job seeker (Case D)
          if (!isUnlinkingSeeker) {
            try {
              const finalTaskId = selectedTask ? selectedTask.id : (taskId || '');
              const syncPayload: any = {
                id: finalTaskId,
                ...savedData,
                ...updatedTaskExtraFields,
                ...(isExistingTask
                  ? {
                      customerName: effectiveCustomerName,
                      customerNameKor: effectiveCustomerNameKor,
                      explicitNameSync: didDirectlyChangeCustomerName,
                      explicitClearNameKor: didDirectlyClearCustomerNameKor,
                      skipCustomerNameOverwrite: shouldSkipCustomerNameOverwrite,
                    }
                  : {}),
                jobSeekerId: resolvedSeekerId || undefined,
                foreignJobSeekerId: resolvedSeekerId || undefined,
                managementNo: resolvedManagementNo || undefined,
                customerId: matchedCustomerId || formData.customerId || selectedTask?.customerId,
                ...(effectiveClearAction === "revert"
                  ? { explicitSeekerStatus: "등록" }
                  : effectiveClearAction === "keep"
                    ? { skipSeekerStatusSync: true }
                    : {}),
                sharedPersonSyncMeta: taskSharedSyncMeta,
              };
              await syncTaskToJobSeeker(syncPayload);
              await syncFromTask(syncPayload);
            } catch (syncErr) {
              console.error("Failed to sync task data to customer and job seekers:", syncErr);
            }
          } else if (
            isExistingTask &&
            matchedCustomerId &&
            taskSharedSyncMeta.changedKeys.length > 0
          ) {
            try {
              await propagateChangedSharedFieldsToActiveTasks({
                customerId: matchedCustomerId,
                from: "task",
                source: sharedSourceRecord,
                meta: {
                  mode: "propagate-changed-only",
                  changedKeys: taskSharedSyncMeta.changedKeys,
                  allowClearing: true,
                  skipNameOverwrite: shouldSkipCustomerNameOverwrite,
                },
                excludeTaskId: selectedTask?.id,
              });
            } catch (propErr) {
              console.error("Failed to propagate shared fields to active tasks on unlink:", propErr);
            }
          }

          // Requirement 1: When an existing task's customer name was directly changed,
          // propagate the new name/nameKor (including cleared "") to the customer doc,
          // ALL other non-deleted tasks (including completed tasks), and linked job seekers.
          if (
            isExistingTask &&
            didDirectlyChangeCustomerName &&
            matchedCustomerId &&
            effectiveCustomerName
          ) {
            try {
              await propagateCustomerNameToEntities({
                customerId: matchedCustomerId,
                name: effectiveCustomerName,
                nameKor: effectiveCustomerNameKor,
                excludeTaskId: selectedTask?.id,
                extraSeekerIds: resolvedSeekerId ? [resolvedSeekerId] : undefined,
                updateCustomerDoc: true,
                allowClearNameKor: didDirectlyClearCustomerNameKor,
              });
            } catch (nameSyncErr) {
              console.error("Failed to propagate renamed customer name across entities:", nameSyncErr);
            }
          }

          // Standalone checklist file upload (skip if saveOrUpdateJobSeeker already uploaded it)
          if (checklistFile && !seekerSavedInThisSubmit) {
            try {
              const today = format(new Date(), "yyMMdd");
              const cName = formData.customerName || "알수없음";
              const lastDotIndex = checklistFile.name.lastIndexOf(".");
              const ext = lastDotIndex !== -1 ? checklistFile.name.substring(lastDotIndex) : "";
              const finalFileName = `${today}_${cName}_체크리스트${ext}`;

              const uploadFileObj = new File([checklistFile], finalFileName, { type: checklistFile.type });

              let checklistTargetFolderId: string | undefined =
                savedData?.driveFolderId || selectedTask?.driveFolderId || undefined;
              const checklistCustomerId = matchedCustomerId || formData.customerId || "";
              if (!checklistTargetFolderId && checklistCustomerId && taskId) {
                try {
                  const taskFolderRes = await ensureTaskFolderCached(saveFolderCache, {
                    customerId: checklistCustomerId,
                    taskId,
                    serialNumber: savedData?.serialNumber || selectedTask?.serialNumber || "",
                    taskContent: nextDriveTaskContent,
                    customerName: cName,
                  });
                  checklistTargetFolderId = taskFolderRes.driveFolderId;
                } catch (folderErr) {
                  console.warn("Failed to ensure task folder for checklist:", folderErr);
                }
              }

              const driveFile = await uploadFileToDrive(
                uploadFileObj,
                "업무 제출서류",
                cName,
                (pct) => reportTrackerProgress("checklistFile", pct),
                undefined,
                `${today}_신규업무`,
                checklistTargetFolderId
              );
              markTrackerSlotDone("checklistFile");

              if (!driveFile?.id) {
                throw new Error("Google Drive 업로드 결과를 받지 못했습니다.");
              }

              if (taskId) {
                const customerIdVal = matchedCustomerId || formData.customerId || "";
                const jobSeekerIdVal = resolvedSeekerId || "";

                await addUnifiedFile({
                  taskId,
                  customerId: customerIdVal,
                  jobSeekerId: jobSeekerIdVal,
                  managementNo: resolvedManagementNo || "",
                  name: uploadFileObj.name,
                  size: uploadFileObj.size,
                  type: uploadFileObj.type,
                  data: driveFile.webViewLink || "",
                  driveFileId: driveFile.id,
                  driveFolderId: driveFile.folderId || "",
                  webViewLink: driveFile.webViewLink || "",
                  category: "체크리스트",
                  uploadedById: profile.uid,
                  uploadedByName: profile.displayName,
                  uploadedAt: new Date().toISOString(),
                }, {
                  uid: profile.uid,
                  displayName: profile.displayName
                });
              }
            } catch (err) {
              console.error("Failed to upload checklist file during task submit:", err);
              standaloneFailedFiles.push({
                name: checklistFile.name || "체크리스트",
                category: "체크리스트",
                message: extractUploadErrorMessage(err),
                slot: "checklistFile",
              });
            }
          }
        } catch (err) {
          console.error("Failed to register/update customer or linked job seeker:", err);
        }
      }

      // Upload selected passportFile / arcFile once after customerId is confirmed
      const finalCustomerIdForDocs =
        matchedCustomerId || formData.customerId || selectedTask?.customerId || "";
      const finalTaskIdForDocs = selectedTask ? selectedTask.id : (taskId || "");
      let docUploadResult: {
        failedFiles: FailedUploadFile[];
        uploadedPassport: boolean;
        uploadedArc: boolean;
        updatedLinkedDocuments?: any;
      } = {
        failedFiles: [],
        uploadedPassport: false,
        uploadedArc: false,
      };

      if (passportFile || arcFile) {
        if (finalCustomerIdForDocs) {
          docUploadResult = await uploadSelectedCustomerDocs({
            customerId: finalCustomerIdForDocs,
            taskId: finalTaskIdForDocs,
            jobSeekerId: resolvedSeekerId || "",
            managementNo: resolvedManagementNo || "",
            customerName: (formData.customerName || savedData?.customerName || "").trim(),
            customerNameKor: (formData.customerNameKor || savedData?.customerNameKor || "").trim(),
            customerContact: formData.customerContact || savedData?.customerContact || "",
            folderCache: saveFolderCache,
          });
        } else {
          docUploadResult.failedFiles = [
            ...(passportFile
              ? [{
                  name: passportFile.name || "여권",
                  category: "여권",
                  message: "고객 정보가 확정되지 않았습니다.",
                  slot: "passportFile" as const,
                }]
              : []),
            ...(arcFile
              ? [{
                  name: arcFile.name || "외국인등록증",
                  category: "외국인등록증",
                  message: "고객 정보가 확정되지 않았습니다.",
                  slot: "arcFile" as const,
                }]
              : []),
          ];
        }
      }

      if (docUploadResult.updatedLinkedDocuments) {
        updatedTaskExtraFields = {
          ...updatedTaskExtraFields,
          linkedDocuments: docUploadResult.updatedLinkedDocuments,
        };
      }

      let extraUploadResult: {
        failedFiles: FailedUploadFile[];
        succeededResidenceIds: Set<string>;
        succeededLocalIds: Set<string>;
      } = {
        failedFiles: [],
        succeededResidenceIds: new Set<string>(),
        succeededLocalIds: new Set<string>(),
      };
      if (pendingResidenceCardFiles.length > 0 || pendingLocalTaskFiles.length > 0) {
        extraUploadResult = await uploadQueuedExtraFiles({
          customerId: finalCustomerIdForDocs,
          taskId: finalTaskIdForDocs,
          jobSeekerId: resolvedSeekerId || "",
          managementNo: resolvedManagementNo || "",
          customerName: (formData.customerName || savedData?.customerName || "").trim(),
          serialNumber: savedData?.serialNumber || selectedTask?.serialNumber || "",
          taskDriveFolderId: savedData?.driveFolderId || selectedTask?.driveFolderId || "",
          taskContent: savedData?.taskContent || formData.taskContent,
          customTaskContent: savedData?.customTaskContent ?? normalizedCustomTaskContent,
        });
      }

      const allFailedFiles: FailedUploadFile[] = [
        ...pendingFailedFiles,
        ...seekerFailedFiles,
        ...standaloneFailedFiles,
        ...(docUploadResult.failedFiles || []),
        ...extraUploadResult.failedFiles,
      ];

      if (allFailedFiles.length > 0) {
        const failedSlots = new Set(allFailedFiles.map((f) => f.slot).filter(Boolean));
        const failedCommonIndices = new Set(
          allFailedFiles
            .filter((f) => f.slot === "commonFile" && typeof f.itemIndex === "number")
            .map((f) => f.itemIndex as number)
        );
        const failedAdditionalIndices = new Set(
          allFailedFiles
            .filter((f) => f.slot === "additionalFile" && typeof f.itemIndex === "number")
            .map((f) => f.itemIndex as number)
        );

        setPendingFiles((prev) => prev.filter((_, idx) => failedPendingIndices.has(idx)));
        setPendingResidenceCardFiles((prev) =>
          prev.filter((rf) => !extraUploadResult.succeededResidenceIds.has(rf.id))
        );
        setPendingLocalTaskFiles((prev) =>
          prev.filter((lf) => !extraUploadResult.succeededLocalIds.has(lf.id))
        );
        if (!failedSlots.has("checklistFile")) setChecklistFile(null);
        setAlienRegistrationCardFile(null);
        if (!failedSlots.has("profilePhotoFile")) setProfilePhotoFile(null);
        if (!failedSlots.has("passportFile")) {
          setPassportFile(null);
          clearOcrTemporaryState();
        }
        if (!failedSlots.has("arcFile")) setArcFile(null);
        if (!failedSlots.has("arcFrontFile")) setArcFrontFile(null);
        if (!failedSlots.has("arcBackFile")) setArcBackFile(null);
        setCommonFiles((prev) => prev.filter((_, idx) => failedCommonIndices.has(idx)));
        setAdditionalFiles((prev) => prev.filter((_, idx) => failedAdditionalIndices.has(idx)));
        setCurrentDriveFolderId(null);
        setSaveConfirm(false);
        setIsJobSeekerNewlyAdded(false);
        setSaveFailedFiles(allFailedFiles);

        if (selectedTask) {
          const refreshedTask = { ...selectedTask, ...formData, ...updatedTaskExtraFields } as Task;
          setSelectedTask(refreshedTask);
          setFormData((prev) => ({
            ...prev,
            customerName: effectiveCustomerName,
            customerNameKor: effectiveCustomerNameKor,
          }));
          initialTaskCustomerSnapshotRef.current = {
            taskId: selectedTask.id,
            name: effectiveCustomerName,
            nameKor: effectiveCustomerNameKor,
            contact: (refreshedTask.customerContact || "").trim(),
            registrationNumber: (refreshedTask.registrationNumber || "").trim(),
            passportNumber: (refreshedTask.passportNumber || "").trim(),
            birthDate: (refreshedTask.customerBirthDate || "").trim(),
            email: (refreshedTask.customerEmail || "").trim(),
          };
          resetSharedPersonTracking(selectedTask.id, {
            ...refreshedTask,
            customerName: effectiveCustomerName,
            customerNameKor: effectiveCustomerNameKor,
          });
        } else if (finalTaskIdForDocs) {
          setSelectedTask({
            id: finalTaskIdForDocs,
            ...savedData,
            ...updatedTaskExtraFields,
          } as Task);
        }

        setToast({
          message: formatUploadFailureToast(allFailedFiles),
          type: "error",
        });
        return;
      }

      byteTracker?.markComplete();
      setPendingFiles([]);
      setPendingLocalTaskFiles([]);
      setPendingResidenceCardFiles([]);
      setSaveFailedFiles([]);
      setPassportFile(null);
      setChecklistFile(null);
      setAlienRegistrationCardFile(null);
      setProfilePhotoFile(null);
      setArcFrontFile(null);
      setArcBackFile(null);
      setArcFile(null);
      setCommonFiles([]);
      setAdditionalFiles([]);
      setCurrentDriveFolderId(null);
      setSaveConfirm(false);
      setIsJobSeekerNewlyAdded(false);
      clearOcrTemporaryState();

      if (selectedTask) {
        setIsReadOnly(true);
        const refreshedTask = { ...selectedTask, ...formData, ...updatedTaskExtraFields } as Task;
        setSelectedTask(refreshedTask);
        setFormData((prev) => ({
          ...prev,
          customerName: effectiveCustomerName,
          customerNameKor: effectiveCustomerNameKor,
        }));
        initialTaskCustomerSnapshotRef.current = {
          taskId: selectedTask.id,
          name: effectiveCustomerName,
          nameKor: effectiveCustomerNameKor,
          contact: (refreshedTask.customerContact || "").trim(),
          registrationNumber: (refreshedTask.registrationNumber || "").trim(),
          passportNumber: (refreshedTask.passportNumber || "").trim(),
          birthDate: (refreshedTask.customerBirthDate || "").trim(),
          email: (refreshedTask.customerEmail || "").trim(),
        };
        resetSharedPersonTracking(selectedTask.id, {
          ...refreshedTask,
          customerName: effectiveCustomerName,
          customerNameKor: effectiveCustomerNameKor,
        });
      } else {
        setIsModalOpen(false);
      }

      setToast({
        message: selectedTask
          ? seekerSavedInThisSubmit
            ? "업무 및 구직자 정보가 성공적으로 수정되었습니다."
            : "업무가 성공적으로 수정되었습니다."
          : "새로운 업무가 등록되었습니다.",
        type: "success",
      });
    } catch (error: any) {
      console.error("Error saving task:", error);
      let message = "업무 저장 중 오류가 발생했습니다.";
      try {
        const errorData = JSON.parse(error.message);
        if (errorData.error) {
          message = `저장 실패: ${errorData.error}`;
        }
      } catch (e) {
        if (error.code === "permission-denied") {
          message = "권한이 없습니다. (Firestore Rules)";
        }
      }
      setToast({ message, type: "error" });
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
      setSaveUploadProgress(0);
      setSaveHasFiles(false);
    }
  };

  const handlePostcodeComplete = (data: any) => {
    let fullAddress = data.address;
    let extraAddress = "";

    if (data.addressType === "R") {
      if (data.bname !== "") {
        extraAddress += data.bname;
      }
      if (data.buildingName !== "") {
        extraAddress +=
          extraAddress !== "" ? `, ${data.buildingName}` : data.buildingName;
      }
      fullAddress += extraAddress !== "" ? ` (${extraAddress})` : "";
    }

    if (postcodeTarget) {
      if (postcodeTarget.type === 'residence') {
        const nextZonecode = data.zonecode || "";
        setSeekerFormData((prev: any) => {
          const next = {
            ...prev,
            postalCode: nextZonecode || prev.postalCode || "",
            residence: fullAddress,
          };
          seekerFormDataRef.current = next;
          return next;
        });
        setFormData((prev) => {
          const next = {
            ...prev,
            customerPostalCode: nextZonecode || prev.customerPostalCode,
            customerAddress: fullAddress,
          };
          prevTopSharedRef.current = {
            ...prevTopSharedRef.current,
            customerPostalCode: next.customerPostalCode ?? "",
            customerAddress: next.customerAddress ?? "",
          };
          return next;
        });
      } else if (postcodeTarget.type === 'currentWorkplace') {
        setSeekerFormData((prev: any) => ({
          ...prev,
          currentWorkplaceAddress: fullAddress
        }));
      } else if (postcodeTarget.type === 'prevWorkplace') {
        const idx = postcodeTarget.index;
        setSeekerFormData((prev: any) => {
          const updated = [...(prev.prevWorkplaces || [])];
          if (updated[idx]) {
            updated[idx] = { ...updated[idx], address: fullAddress };
          }
          return { ...prev, prevWorkplaces: updated };
        });
      }
    } else {
      setFormData((prev) => ({
        ...prev,
        customerPostalCode: data.zonecode,
        customerAddress: fullAddress,
      }));
      if (formData.customerType === "foreigner" && formData.isJobSeeker) {
        setSeekerFormData((prev: any) => {
          const next = { ...prev, residence: fullAddress };
          seekerFormDataRef.current = next;
          return next;
        });
      }
    }
    setIsPostcodeOpen(false);
    setPostcodeTarget(null);
  };

  const handleChecklistOcrApply = (data: {
    customerUpdates: any;
    jobSearchInfoUpdates: any;
    rawOcrData: Record<string, string>;
    file?: File | null;
  }) => {
    const { customerUpdates, jobSearchInfoUpdates, rawOcrData, file } = data;
    if (file) {
      setChecklistFile(file);
    }

    const regNum = customerUpdates.registrationNumber || rawOcrData.registrationNumber || '';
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

    let extractedVisaExpiryDate = '';
    if (rawOcrData.visaExpiryDate) {
      const m = rawOcrData.visaExpiryDate.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
      if (m) {
        extractedVisaExpiryDate = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      }
    }

    let mStatus = '';
    if (jobSearchInfoUpdates.maritalStatus === 'single' || jobSearchInfoUpdates.maritalStatus === 'married') {
      mStatus = jobSearchInfoUpdates.maritalStatus;
    }

    let eduLevel = '';
    if (jobSearchInfoUpdates.educationLevel === 'high' || jobSearchInfoUpdates.educationLevel === 'associate' || jobSearchInfoUpdates.educationLevel === 'bachelor' || jobSearchInfoUpdates.educationLevel === 'master' || jobSearchInfoUpdates.educationLevel === 'doctor') {
      eduLevel = jobSearchInfoUpdates.educationLevel;
    }

    let driverLic = '';
    if (jobSearchInfoUpdates.hasDriverLicense === 'yes' || jobSearchInfoUpdates.hasDriverLicense === 'no') {
      driverLic = jobSearchInfoUpdates.hasDriverLicense;
    }

    let topik = '';
    if (jobSearchInfoUpdates.topikLevel) {
      topik = jobSearchInfoUpdates.topikLevel.replace(/[^1-6]/g, '');
    }

    let kiip = '';
    if (jobSearchInfoUpdates.kiipLevel) {
      kiip = jobSearchInfoUpdates.kiipLevel.replace(/[^1-5]/g, '');
    }

    let kEval = '';
    if (jobSearchInfoUpdates.koreanEvaluation === 'high' || jobSearchInfoUpdates.koreanEvaluation === 'mid' || jobSearchInfoUpdates.koreanEvaluation === 'low') {
      kEval = jobSearchInfoUpdates.koreanEvaluation;
    }

    let shiftPossible = 'Y';
    if (jobSearchInfoUpdates.desiredJobConditions?.rotationShift === 'impossible' || rawOcrData.shiftRotation?.includes('X') || rawOcrData.shiftRotation?.includes('불가')) {
      shiftPossible = 'N';
    }

    let dNight = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.workShift === 'day' || jobSearchInfoUpdates.desiredJobConditions?.workShift === 'night' || jobSearchInfoUpdates.desiredJobConditions?.workShift === 'none') {
      dNight = jobSearchInfoUpdates.desiredJobConditions?.workShift;
    }

    let consultDate = '';
    if (jobSearchInfoUpdates.consultationDate) {
      const m = jobSearchInfoUpdates.consultationDate.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
      if (m) {
        consultDate = `${m[1]}.${m[2].padStart(2, '0')}.${m[3].padStart(2, '0')}`;
      }
    }

    let mealsStr = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.mealsProvided === 'yes' || rawOcrData.mealsProvided === 'yes') {
      mealsStr = 'Y';
    } else if (rawOcrData.mealsProvided) {
      mealsStr = rawOcrData.mealsProvided;
    }

    let dormStr = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.dormitoryStatus) {
      dormStr = jobSearchInfoUpdates.desiredJobConditions.dormitoryStatus === 'yes' ? 'O' : (jobSearchInfoUpdates.desiredJobConditions.dormitoryStatus === 'no' ? 'X' : '관계없음');
    } else if (rawOcrData.dormitory) {
      const d = mapDormitory(rawOcrData.dormitory);
      dormStr = d === 'yes' ? 'O' : (d === 'no' ? 'X' : (d === 'none' ? '관계없음' : rawOcrData.dormitory));
    }

    let daysOffStr = '';
    if (rawOcrData.holidayPreference) {
      daysOffStr = rawOcrData.holidayPreference;
    }

    let experiences: any[] = [];
    if (jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name) {
      experiences.push({
        id: 'exp-current',
        sourceType: 'current',
        sourceLabel: '직전 근무처',
        companyName: jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name || '',
        jobTitle: jobSearchInfoUpdates.prevWorkplace1?.jobRole || rawOcrData.prevCompany1_job || '',
        period: jobSearchInfoUpdates.prevWorkplace1?.period || rawOcrData.prevCompany1_period || ''
      });
    }
    if (jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name) {
      experiences.push({
        id: 'exp-prev-0',
        sourceType: 'prev',
        sourceLabel: '이전 근무처 1',
        sourceIndex: 0,
        companyName: jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name || '',
        jobTitle: jobSearchInfoUpdates.prevWorkplace2?.jobRole || rawOcrData.prevCompany2_job || '',
        period: jobSearchInfoUpdates.prevWorkplace2?.period || rawOcrData.prevCompany2_period || ''
      });
    }

    setSeekerFormData((prev: any) => {
      const rawName = customerUpdates.name || rawOcrData.customerName || prev.name;
      const parsedName = parseBilingualName(rawName);
      const finalEngName = customerUpdates.name || parsedName.nameEng || rawName;
      const finalKorName = customerUpdates.nameKor || parsedName.nameKor || prev.nameKor || '';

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
        gender: (customerUpdates.gender || (customerUpdates.customerGender === 'female' ? 'female' : 'male')) || prev.gender,
        birthDate: extractedBirthDate || prev.birthDate,
        contact: customerUpdates.contact || rawOcrData.customerContact || prev.contact,
        nationality: customerUpdates.nationality || rawOcrData.nationality || prev.nationality,
        maritalStatus: mStatus || prev.maritalStatus,
        residence: customerUpdates.address || rawOcrData.customerAddress || prev.residence,
        visaType: normalizeVisaType(customerUpdates.visaType || rawOcrData.currentVisa || prev.visaType),
        desiredVisaType: normalizeVisaType(jobSearchInfoUpdates.desiredVisaType || rawOcrData.desiredVisa || rawOcrData.targetVisa || prev.desiredVisaType),
        visaExpiryDate: extractedVisaExpiryDate || prev.visaExpiryDate,
        residencePeriod: jobSearchInfoUpdates.residencePeriod || rawOcrData.stayPeriod || prev.residencePeriod,
        jobSeekExpiryDate: jobSearchInfoUpdates.jobSeekExpiryDate || rawOcrData.jobSeekingPeriod || rawOcrData.jobSeekExpiryDate || prev.jobSeekExpiryDate,
        educationLevel: eduLevel || prev.educationLevel,
        schoolName: jobSearchInfoUpdates.finalSchoolName || rawOcrData.finalSchoolName || prev.schoolName,
        hasDriverLicense: driverLic || prev.hasDriverLicense,
        certifications: jobSearchInfoUpdates.certifications || rawOcrData.certifications || prev.certifications,
        topikLevel: topik || prev.topikLevel,
        kiipLevel: kiip || prev.kiipLevel,
        koreanEvaluation: kEval || prev.koreanEvaluation,
        reasonForLeaving: prev.reasonForLeaving,
        experience: experiences.length > 0 ? experiences : prev.experience,

        currentWorkplace: jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name || prev.currentWorkplace,
        currentManager: jobSearchInfoUpdates.prevWorkplace1?.representative || rawOcrData.prevCompany1_ceo || prev.currentManager,
        currentWorkplaceContact: jobSearchInfoUpdates.prevWorkplace1?.contact || rawOcrData.prevCompany1_phone || prev.currentWorkplaceContact,
        currentJobDescription: jobSearchInfoUpdates.prevWorkplace1?.jobRole || rawOcrData.prevCompany1_job || prev.currentJobDescription,
        currentSalary: jobSearchInfoUpdates.prevWorkplace1?.salary || rawOcrData.prevCompany1_wage || prev.currentSalary,
        currentWorkplaceAddress: jobSearchInfoUpdates.prevWorkplace1?.location || rawOcrData.prevCompany1_location || prev.currentWorkplaceAddress,
        mealsProvided: mealsStr || prev.mealsProvided,
        dormitoryProvided: dormStr || prev.dormitoryProvided,
        daysOff: daysOffStr || prev.daysOff,
        workDaysPerWeek: rawOcrData.workDays || prev.workDaysPerWeek,
        shiftWork: rawOcrShiftWork(rawOcrData.workShift),
        workPeriod: jobSearchInfoUpdates.prevWorkplace1?.period || rawOcrData.prevCompany1_period || prev.workPeriod,

        prevWorkplaces: (() => {
          const p2Company = jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name;
          const p2Job = jobSearchInfoUpdates.prevWorkplace2?.jobRole || rawOcrData.prevCompany2_job;
          const p2Period = jobSearchInfoUpdates.prevWorkplace2?.period || rawOcrData.prevCompany2_period;
          if (p2Company || p2Job || p2Period) {
            const firstItem = {
              id: prev.prevWorkplaces?.[0]?.id || 'prev-1',
              companyName: p2Company || prev.prevWorkplaces?.[0]?.companyName || '',
              ceo: jobSearchInfoUpdates.prevWorkplace2?.representative || rawOcrData.prevCompany2_ceo || prev.prevWorkplaces?.[0]?.ceo || '',
              job: p2Job || prev.prevWorkplaces?.[0]?.job || '',
              contact: jobSearchInfoUpdates.prevWorkplace2?.contact || rawOcrData.prevCompany2_phone || prev.prevWorkplaces?.[0]?.contact || '',
              period: p2Period || prev.prevWorkplaces?.[0]?.period || '',
              salary: jobSearchInfoUpdates.prevWorkplace2?.salary || rawOcrData.prevCompany2_wage || prev.prevWorkplaces?.[0]?.salary || '',
              address: jobSearchInfoUpdates.prevWorkplace2?.location || rawOcrData.prevCompany2_location || prev.prevWorkplaces?.[0]?.address || ''
            };
            const rest = (prev.prevWorkplaces || []).slice(1);
            return [firstItem, ...rest];
          }
          return prev.prevWorkplaces && prev.prevWorkplaces.length > 0 ? prev.prevWorkplaces : [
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
          ];
        })(),

        desiredJob1: jobSearchInfoUpdates.desiredJobConditions?.desiredJobType || rawOcrData.desiredJob || prev.desiredJob1,
        desiredJobNotes: rawOcrData.desiredJob || prev.desiredJobNotes,
        desiredLocation: jobSearchInfoUpdates.desiredJobConditions?.desiredWorkArea || rawOcrData.desiredLocation || prev.desiredLocation,
        desiredSalary: jobSearchInfoUpdates.desiredJobConditions?.desiredSalary || rawOcrData.desiredSalary || prev.desiredSalary,
        desiredBonus: jobSearchInfoUpdates.desiredJobConditions?.desiredBonus || rawOcrData.desiredBonus || prev.desiredBonus,
        desiredWorkDaysPerWeek: jobSearchInfoUpdates.desiredJobConditions?.workDaysPerWeek || rawOcrData.workDays || prev.desiredWorkDaysPerWeek,
        dayNightShift: dNight || prev.dayNightShift,
        shiftWorkPossible: shiftPossible,
        holidays: daysOffStr || prev.holidays,

        consultationDate: consultDate || prev.consultationDate,
        notes: rawOcrData.specialNotes || prev.notes,
      };
    });

    // Mirror extracted shared person fields into the top Person Info (formData)
    const rawNameVal = customerUpdates.name || rawOcrData.customerName || '';
    const parsedOcrName = parseBilingualName(rawNameVal);
    const ocrEngName = customerUpdates.name || parsedOcrName.nameEng || rawNameVal;
    const ocrKorName = customerUpdates.nameKor || parsedOcrName.nameKor || '';
    const ocrVisa = normalizeVisaType(customerUpdates.visaType || rawOcrData.currentVisa || '');
    const ocrDesiredVisa = normalizeVisaType(jobSearchInfoUpdates.desiredVisaType || rawOcrData.desiredVisa || rawOcrData.targetVisa || '');
    const checklistTaskPatch: Record<string, any> = {};
    if (ocrEngName) checklistTaskPatch.customerName = ocrEngName;
    if (ocrKorName) checklistTaskPatch.customerNameKor = ocrKorName;
    if (regNum) checklistTaskPatch.registrationNumber = formatRegistrationNumber(regNum);
    if (extractedBirthDate) checklistTaskPatch.customerBirthDate = extractedBirthDate;
    const resolvedChecklistGender =
      customerUpdates.gender ||
      (customerUpdates.customerGender === 'female' ? 'female' : customerUpdates.customerGender === 'male' ? 'male' : undefined);
    if (resolvedChecklistGender) checklistTaskPatch.customerGender = resolvedChecklistGender;
    if (customerUpdates.contact || rawOcrData.customerContact) {
      checklistTaskPatch.customerContact = formatPhoneNumber(customerUpdates.contact || rawOcrData.customerContact);
    }
    if (customerUpdates.nationality || rawOcrData.nationality) {
      checklistTaskPatch.nationality = customerUpdates.nationality || rawOcrData.nationality;
    }
    if (customerUpdates.address || rawOcrData.customerAddress) {
      checklistTaskPatch.customerAddress = customerUpdates.address || rawOcrData.customerAddress;
    }
    if (ocrVisa) checklistTaskPatch.visaType = ocrVisa;
    if (extractedVisaExpiryDate) checklistTaskPatch.stayEndDate = extractedVisaExpiryDate;
    markTaskPropRecordTouched(checklistTaskPatch);

    setFormData((prev) => ({
      ...prev,
      ...checklistTaskPatch,
      targetVisaType: prev.targetVisaType || ocrDesiredVisa,
    }));
  };

  const rawOcrShiftWork = (shift: string | undefined): string => {
    if (!shift) return "";
    if (shift.includes("야")) return "night";
    if (shift.includes("주")) return "day";
    return "";
  };

  const handleDelete = async (id: string) => {
    if (isDeleting) return;
    const taskToDelete = tasks.find((t) => t.id === id);
    if (!taskToDelete) return;
    if (!canDeleteTask(taskToDelete)) {
      setToast({ message: "해당 업무를 삭제할 권한이 없습니다.", type: "error" });
      setDeleteConfirmId(null);
      return;
    }

    setIsDeleting(true);
    try {
      if (taskToDelete.isDeleted) {
        // --- Permanent hard-delete via trusted backend endpoint with fallback ---
        let success = false;
        let deleteMsg = "업무 및 연동된 구직 외국인 등록이 영구 삭제되었습니다.";

        try {
          const idToken = await auth.currentUser?.getIdToken();
          if (idToken) {
            const res = await fetch("/api/task-hard-delete", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${idToken}`
              },
              body: JSON.stringify({
                taskId: id,
                idempotencyKey: `task_hard_delete_${id}_${Date.now()}`
              })
            });

            if (res.ok) {
              const result = await res.json();
              deleteMsg = result.message || deleteMsg;
              success = true;
            } else {
              const errData = await res.json().catch(() => ({}));
              console.warn("[TaskList] Backend task hard delete returned error, falling back to client-side cleanup:", errData);
            }
          }
        } catch (apiErr) {
          console.warn("[TaskList] Failed to call /api/task-hard-delete, proceeding with direct cleanup:", apiErr);
        }

        // Direct client Firestore cleanup fallback if backend was not successful
        if (!success) {
          // 1. Delete associated task_files
          try {
            const tfSnap = await getDocs(query(collection(db, "task_files"), where("taskId", "==", id)));
            for (const tfDoc of tfSnap.docs) {
              await removeUnifiedFile(tfDoc.id);
            }
          } catch (tfErr) {
            console.warn("[TaskList] Error deleting task_files in fallback:", tfErr);
          }

          // 2. Delete linked foreign_job_seekers (by taskId, jobSeekerId, foreignJobSeekerId, managementNo)
          const seekerIdsToDelete = new Set<string>();
          if (taskToDelete.foreignJobSeekerId) seekerIdsToDelete.add(taskToDelete.foreignJobSeekerId);
          if (taskToDelete.jobSeekerId) seekerIdsToDelete.add(taskToDelete.jobSeekerId);

          try {
            const fjsSnap = await getDocs(query(collection(db, "foreign_job_seekers"), where("taskId", "==", id)));
            fjsSnap.forEach((d) => seekerIdsToDelete.add(d.id));
          } catch (fErr) {
            console.warn("[TaskList] Error querying foreign_job_seekers by taskId in fallback:", fErr);
          }

          if (taskToDelete.managementNo) {
            try {
              const fjsMgtSnap = await getDocs(query(collection(db, "foreign_job_seekers"), where("managementNo", "==", taskToDelete.managementNo)));
              fjsMgtSnap.forEach((d) => seekerIdsToDelete.add(d.id));
            } catch (fErr) {
              console.warn("[TaskList] Error querying foreign_job_seekers by managementNo in fallback:", fErr);
            }
          }

          for (const sId of seekerIdsToDelete) {
            try {
              await deleteDoc(doc(db, "foreign_job_seekers", sId));
            } catch (sErr) {
              console.warn(`[TaskList] Error deleting linked foreign_job_seeker ${sId}:`, sErr);
            }
          }

          // 3. Delete the task document itself (Preserving customer card intact)
          await deleteDoc(doc(db, "tasks", id));
          success = true;
        }

        setDeleteConfirmId(null);
        setIsModalOpen(false);
        setToast({
          message: deleteMsg,
          type: "success",
        });
      } else {
        // --- Soft-delete (First click) ---
        await updateDoc(doc(db, "tasks", id), { isDeleted: true });

        setDeleteConfirmId(null);
        setIsModalOpen(false);
        setToast({ message: "업무가 삭제 처리되었습니다.", type: "success" });
      }
    } catch (error: any) {
      console.error("Error deleting task:", error);
      setToast({ message: error.message || "업무 삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestore = async (id: string) => {
    const taskToRestore = tasks.find((t) => t.id === id);
    if (!taskToRestore || !canDeleteTask(taskToRestore)) {
      setToast({ message: "해당 업무를 복구할 권한이 없습니다.", type: "error" });
      return;
    }
    try {
      await updateDoc(doc(db, "tasks", id), { isDeleted: false });
      setIsModalOpen(false);
      setToast({ message: "업무가 복구되었습니다.", type: "success" });
    } catch (error) {
      console.error("Error restoring task:", error);
      setToast({ message: "업무 복구 중 오류가 발생했습니다.", type: "error" });
    }
  };

  const addReceivableFee = () => {
    const allowed = getAllowedFeeCategories("RECEIVABLE");
    const newItem = {
      id: crypto.randomUUID(),
      label: allowed.includes("미수금") ? "미수금" : "",
      amount: 0,
      isPaid: false,
      date: "",
      feeType: "RECEIVABLE" as const,
      counterparty: "",
      paymentMethod: "bank_transfer",
      bankAccount: "",
      memo: "",
    };
    const currentItemized = [...(formData.itemizedFees || []), newItem];
    const sumItemized = currentItemized.filter(item => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc, item) => acc + (item.amount || 0), 0);
    const balanceVal = Math.max(0, (formData.totalFee || 0) - (formData.downPayment || 0) - sumItemized);

    setFormData({
      ...formData,
      itemizedFees: currentItemized,
      balance: balanceVal,
    });
  };

  const addExpenseFee = () => {
    const allowed = getAllowedFeeCategories("EXPENSE");
    const newItem: any = {
      id: crypto.randomUUID(),
      label: allowed.includes("지출/정산") ? "지출/정산" : "",
      amount: 0,
      isPaid: false,
      date: "",
      feeType: "EXPENSE" as const,
      counterparty: "",
      paymentMethod: "bank_transfer",
      bankAccount: "",
      expensePayerType: "",
      expensePayerId: "",
      expensePayerName: "",
      memo: "",
      _isNewExpense: true,
    };
    const currentItemized = [...(formData.itemizedFees || []), newItem];
    setFormData({
      ...formData,
      itemizedFees: currentItemized,
    });
  };

  const addRefundFee = () => {
    const allowed = getAllowedFeeCategories("REFUND");
    const newItem = {
      id: crypto.randomUUID(),
      label: allowed.includes("환불/매출조정") ? "환불/매출조정" : "",
      amount: 0,
      isPaid: false,
      date: "",
      feeType: "REFUND" as const,
      counterparty: "",
      paymentMethod: "bank_transfer",
      bankAccount: "",
      memo: "",
    };
    const currentItemized = [...(formData.itemizedFees || []), newItem];
    setFormData({
      ...formData,
      itemizedFees: currentItemized,
    });
  };

  const addItemizedFee = () => {
    const newItem = {
      id: crypto.randomUUID(),
      label: "",
      amount: 0,
      isPaid: false,
      date: "",
      feeType: "INCOME" as const,
      counterparty: "",
      paymentMethod: "bank_transfer",
      bankAccount: "",
      memo: "",
    };
    const currentItemized = [...(formData.itemizedFees || []), newItem];
    const sumItemized = currentItemized.filter(item => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc, item) => acc + (item.amount || 0), 0);
    const balanceVal = Math.max(0, (formData.totalFee || 0) - (formData.downPayment || 0) - sumItemized);

    setFormData({
      ...formData,
      itemizedFees: currentItemized,
      balance: balanceVal,
    });
  };

  const removeItemizedFee = (id: string) => {
    const currentItemized = (formData.itemizedFees || []).filter((item) => item.id !== id);
    const sumItemized = currentItemized.filter(item => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc, item) => acc + (item.amount || 0), 0);
    const balanceVal = Math.max(0, (formData.totalFee || 0) - (formData.downPayment || 0) - sumItemized);

    clearRequiredError(`feeLabel-${id}`);
    clearRequiredError(`expensePayer-${id}`);
    setFormData({
      ...formData,
      itemizedFees: currentItemized,
      balance: balanceVal,
    });
  };

  const updateItemizedFeeItem = (
    id: string,
    updates: Partial<{
      label: string;
      amount: number;
      isPaid: boolean;
      date: string;
      feeType?: string;
      counterparty?: string;
      paymentMethod?: string;
      bankAccount?: string;
      expensePayerType?: 'COMPANY' | 'EMPLOYEE' | 'EXCLUDED' | '';
      expensePayerId?: string;
      expensePayerName?: string;
      memo?: string;
    }>
  ) => {
    let sanitizedUpdates = { ...updates };
    if (updates.amount !== undefined) {
      const targetItem = (formData.itemizedFees || []).find(item => item.id === id);
      const isIncomeOrReceivable = !targetItem || targetItem.feeType === 'INCOME' || targetItem.feeType === 'RECEIVABLE' || !targetItem.feeType;
      if (isIncomeOrReceivable && updates.amount < 0) {
        setToast({ message: "지출 또는 환불 항목은 별도 기능을 이용해주세요.", type: "error" });
        sanitizedUpdates.amount = Math.abs(updates.amount);
      } else if (updates.amount < 0) {
        sanitizedUpdates.amount = Math.abs(updates.amount);
      }
    }

    const currentItemized = (formData.itemizedFees || []).map((item) => {
      if (item.id === id) {
        const updated = { ...item, ...sanitizedUpdates };
        if (sanitizedUpdates.date !== undefined) {
          updated.isPaid = !!sanitizedUpdates.date;
        }
        return updated;
      }
      return item;
    });
    const sumItemized = currentItemized.filter(item => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc, item) => acc + (item.amount || 0), 0);
    const balanceVal = Math.max(0, (formData.totalFee || 0) - (formData.downPayment || 0) - sumItemized);

    setFormData({
      ...formData,
      itemizedFees: currentItemized,
      balance: balanceVal,
    });
  };

  const handleSaveFee = async (
    overrideItemizedFees?: any[],
    options?: {
      successMessage?: string;
      exitFeeEditing?: boolean;
      depositClearDecision?: "revert" | "keep";
    }
  ): Promise<boolean> => {
    if (!selectedTask) return false;
    const targetFees = Array.isArray(overrideItemizedFees)
      ? overrideItemizedFees
      : (formData.itemizedFees || []);

    const missingLabelItem = targetFees.find((item: any) => !(item.label || "").trim());
    if (missingLabelItem) {
      setRequiredFieldErrors((prev) => ({
        ...prev,
        [`feeLabel-${missingLabelItem.id}`]: true,
      }));
      focusRequiredField(`feeLabel-${missingLabelItem.id}`, "fee");
      setToast({ message: "수임료 항목을 선택해주세요.", type: "error" });
      return false;
    }

    const missingExpensePayer = targetFees.find(
      (item: any) =>
        item.feeType === "EXPENSE" &&
        item._isNewExpense &&
        (!item.expensePayerType || (item.expensePayerType === "EMPLOYEE" && !item.expensePayerId))
    );
    if (missingExpensePayer) {
      setRequiredFieldErrors((prev) => ({
        ...prev,
        [`expensePayer-${missingExpensePayer.id}`]: true,
      }));
      focusRequiredField(`expensePayer-${missingExpensePayer.id}`, "fee");
      setToast({ message: "신규 지출/정산 항목의 비용 부담자를 선택해주세요.", type: "error" });
      return false;
    }

    const isLinkedSeeker = Boolean(
      (formData.customerType === "foreigner" && formData.isJobSeeker) ||
        seekerFormDataRef.current?.id ||
        (selectedTask as any)?.jobSeekerId ||
        (selectedTask as any)?.foreignJobSeekerId,
    );
    const depositClearEval = evaluateDownPaymentClear({
      savedDownPaymentDate: selectedTask.downPaymentDate,
      nextDownPaymentDate: formData.downPaymentDate,
      currentTaskStatus: formData.status || selectedTask.status,
      currentContractDate: formData.contractDate ?? selectedTask.contractDate,
      currentSeekerStatus: seekerFormDataRef.current?.status || seekerFormData?.status,
      isLinkedSeeker,
      mappings: isStatusConfigLoaded ? seekerStatusConfigRef.current.mappings : undefined,
    });

    if (depositClearEval.needsConfirm && !options?.depositClearDecision) {
      setPendingDepositRevertConfirm({
        source: "feeOnly",
        overrideItemizedFees,
        feeOptions: {
          successMessage: options?.successMessage,
          exitFeeEditing: options?.exitFeeEditing,
        },
      });
      return false;
    }

    const effectiveClearAction: "revert" | "keep" | undefined =
      depositClearEval.isClearedFromSaved
        ? options?.depositClearDecision ||
          (depositClearEval.shouldAutoRevert ? "revert" : "keep")
        : undefined;

    try {
      const cleanedItemizedFees = targetFees.map((item: any) => {
        const { _isNewExpense, ...rest } = item;
        return rest;
      });
      const sumItemized = cleanedItemizedFees
        .filter(
          (item: any) =>
            item.feeType !== "EXPENSE" &&
            item.feeType !== "REFUND" &&
            item.feeType !== "RECEIVABLE",
        )
        .reduce((acc: number, item: any) => acc + (item.amount || 0), 0);
      const nextBalance = Math.max(
        0,
        (formData.totalFee || 0) - (formData.downPayment || 0) - sumItemized,
      );
      const feeUpdates: any = {
        totalFee: formData.totalFee || 0,
        downPayment: formData.downPayment || 0,
        downPaymentDate: effectiveClearAction ? "" : (formData.downPaymentDate || ""),
        isDownPaymentPaid: effectiveClearAction ? false : !!formData.downPaymentDate,
        itemizedFees: cleanedItemizedFees,
        balance: nextBalance,
        balanceDate: formData.balanceDate || "",
        isBalancePaid: !!formData.balanceDate,
      };

      const nextNormalizedStatus =
        effectiveClearAction === "revert"
          ? "consultation"
          : formData.status
            ? normalizeTaskStatus(formData.status, "consultation")
            : normalizeTaskStatus(selectedTask.status, "consultation");
      if (nextNormalizedStatus !== normalizeTaskStatus(selectedTask.status, "consultation")) {
        feeUpdates.status = nextNormalizedStatus;
      }
      if (effectiveClearAction === "revert" && depositClearEval.shouldClearContractDate) {
        feeUpdates.contractDate = "";
      } else if (formData.contractDate && formData.contractDate !== selectedTask.contractDate) {
        feeUpdates.contractDate = formData.contractDate;
      }

      if (!canCurrentUserEditPaymentDates(profile)) {
        delete feeUpdates.downPaymentDate;
        delete feeUpdates.balanceDate;
        delete feeUpdates.isDownPaymentPaid;
        delete feeUpdates.isBalancePaid;
      }

      await updateDoc(doc(db, "tasks", selectedTask.id), feeUpdates);
      
      // Cross-entity sync fee to foreign_job_seekers and customer
      try {
        const currentSeekerStatus = seekerFormDataRef.current?.status || seekerFormData?.status;
        const syncPayload: any = {
          ...selectedTask,
          id: selectedTask.id,
          ...formData,
          ...feeUpdates,
          jobSeekerId: (selectedTask as any)?.jobSeekerId || (selectedTask as any)?.foreignJobSeekerId || formData.jobSeekerId,
          foreignJobSeekerId: (selectedTask as any)?.jobSeekerId || (selectedTask as any)?.foreignJobSeekerId || formData.jobSeekerId,
          managementNo: (selectedTask as any)?.managementNo || formData.managementNo,
          customerId: (selectedTask as any)?.customerId || formData.customerId,
          skipCustomerNameOverwrite: true,
          sharedPersonSyncMeta: {
            mode: "existing-source" as const,
            changedKeys: [],
            allowClearing: false,
            skipNameOverwrite: true,
          },
          ...(effectiveClearAction === "revert"
            ? { explicitSeekerStatus: "등록" }
            : effectiveClearAction === "keep"
              ? { skipSeekerStatusSync: true }
              : downPaymentDateChangedRef.current && formData.downPaymentDate && currentSeekerStatus
                ? { explicitSeekerStatus: currentSeekerStatus }
                : {}),
        };
        await syncTaskToJobSeeker(syncPayload);
        await syncFromTask(syncPayload);
      } catch (syncErr) {
        console.error("Failed to sync fee updates from task:", syncErr);
      }

      if (effectiveClearAction === "revert" && isLinkedSeeker) {
        setSeekerFormData((prev: any) => {
          const next = {
            ...prev,
            status: "등록",
            downPaymentDate: "",
            isDownPaymentPaid: false,
          };
          seekerFormDataRef.current = next;
          return next;
        });
      }

      downPaymentDateChangedRef.current = false;

      setSelectedTask((prev) => prev ? ({
        ...prev,
        ...feeUpdates,
      } as Task) : null);
      setFormData((prev) => ({
        ...prev,
        itemizedFees: cleanedItemizedFees,
        balance: nextBalance,
        downPaymentDate: feeUpdates.downPaymentDate,
        isDownPaymentPaid: feeUpdates.isDownPaymentPaid,
        ...(feeUpdates.status ? { status: feeUpdates.status as TaskStatus } : {}),
        ...(feeUpdates.contractDate !== undefined ? { contractDate: feeUpdates.contractDate } : {}),
      }));
      if (options?.exitFeeEditing !== false) {
        setIsFeeEditing(false);
      }
      setToast({
        message: options?.successMessage || "수임료 정보가 저장되었습니다.",
        type: "success",
      });
      return true;
    } catch (err) {
      console.error("Failed to save fee information:", err);
      setToast({ message: "수임료 정보 저장에 실패했습니다.", type: "error" });
      return false;
    }
  };

  const handleSaveFeeDetail = async (values: FeeItemDetailValue) => {
    if (!detailFeeItemId) return;
    const targetId = detailFeeItemId;
    const nextItemized = (formData.itemizedFees || []).map((item: any) =>
      item.id === targetId
        ? {
            ...item,
            counterparty: values.counterparty,
            expensePayerType: values.expensePayerType,
            expensePayerId: values.expensePayerId,
            expensePayerName: values.expensePayerName,
            paymentMethod: values.paymentMethod,
            bankAccount: values.bankAccount,
            memo: values.memo,
          }
        : item,
    );
    const sumItemized = nextItemized
      .filter(
        (item: any) =>
          item.feeType !== "EXPENSE" &&
          item.feeType !== "REFUND" &&
          item.feeType !== "RECEIVABLE",
      )
      .reduce((acc: number, item: any) => acc + (item.amount || 0), 0);
    const balanceVal = Math.max(
      0,
      (formData.totalFee || 0) - (formData.downPayment || 0) - sumItemized,
    );

    clearRequiredError(`expensePayer-${targetId}`);
    setFormData((prev) => ({
      ...prev,
      itemizedFees: nextItemized,
      balance: balanceVal,
    }));

    if (!selectedTask) {
      setDetailFeeItemId(null);
      return;
    }

    const hasEmptyLabel = nextItemized.some((it: any) => !(it.label || "").trim());
    if (hasEmptyLabel) {
      setDetailFeeItemId(null);
      setToast({
        message: "상세 정보가 반영되었습니다. 항목명을 선택한 뒤 저장해주세요.",
        type: "success",
      });
      return;
    }

    setIsSavingFeeDetail(true);
    try {
      const ok = await handleSaveFee(nextItemized, {
        successMessage: "상세 정보를 저장했습니다.",
        exitFeeEditing: false,
      });
      if (ok) {
        setDetailFeeItemId(null);
      }
    } finally {
      setIsSavingFeeDetail(false);
    }
  };

  const addSchedule = () => {
    const newSchedule: TaskSchedule = {
      id: crypto.randomUUID(),
      label: "",
      date: format(new Date(), "yyyy-MM-dd"),
      isAllDay: true,
      type: "meeting",
      memo: "",
      createdById: profile.uid,
      createdByName: profile.displayName,
      completed: false,
    };
    setFormData((prev) => ({
      ...prev,
      schedules: [...(prev.schedules || []), newSchedule],
    }));
  };

  const removeSchedule = (id: string) => {
    setFormData((prev) => ({
      ...prev,
      schedules: (prev.schedules || []).filter((s) => s.id !== id),
    }));
  };

  const updateSchedule = (
    id: string,
    field: keyof TaskSchedule,
    value: any,
  ) => {
    setFormData((prev) => ({
      ...prev,
      schedules: (prev.schedules || []).map((s) =>
        s.id === id ? { ...s, [field]: value } : s,
      ),
    }));
  };

  const formatWithCommas = (num: number | undefined) => {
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

  const exportToExcel = () => {
    if (!canExportTasks) {
      setToast({ message: "업무목록 내보내기 권한이 없습니다.", type: "error" });
      return;
    }
    const exportSourceTasks = isEmbeddedJobSeekersView
      ? searchAndStatusFilteredTasks.filter((t) => Boolean(t.isJobSeeker))
      : filteredTasks;
    const dataToExport = exportSourceTasks.map((task) => ({
      고객명: task.customerName,
      "고객 연락처": task.customerContact,
      "고객 이메일": task.customerEmail || "",
      "고객 생년월일": task.customerBirthDate || "",
      "고객 성별": task.customerGender === "male" ? "남성" : "여성",
      "고객 유형": task.customerType === "domestic" ? "내국인" : "외국인",
      "업무 유형": getWorkFieldLabel(task.type),
      "업무 내용": getTaskContentLabel(task.taskContent, task.customTaskContent),
      "목표 체류자격": task.targetVisaType || "",
      계약일: task.contractDate,
      수임액: task.totalFee ? formatWithCommas(task.totalFee) : "",
      상태: STATUS_LABELS[normalizeTaskStatus(task.status)],
      담당자: task.assignedStaffName,
      비고: getTaskContentLabel(task.taskContent, task.customTaskContent),
    }));

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "업무목록");

    // Generate filename with current month
    const today = new Date();
    const filename = `업무목록_${today.getFullYear()}년${today.getMonth() + 1}월.xlsx`;

    XLSX.writeFile(wb, filename);
  };

  const effectiveIsRecruitmentView = isRecruitmentView && canViewRecruitmentChip;
  const effectiveRecruitmentTab: TaskListRecruitmentTab | null =
    !effectiveIsRecruitmentView
      ? null
      : recruitmentTab === "jobs"
        ? canViewJobsScreen
          ? "jobs"
          : canViewJobSeekersScreen
            ? "jobSeeker"
            : null
        : canViewJobSeekersScreen
          ? "jobSeeker"
          : canViewJobsScreen
            ? "jobs"
            : null;
  const showRecruitmentTabs =
    effectiveIsRecruitmentView && effectiveRecruitmentTab !== null;
  const isEmbeddedJobSeekersView =
    effectiveIsRecruitmentView &&
    effectiveRecruitmentTab === "jobSeeker" &&
    canViewJobSeekersScreen;
  const isEmbeddedJobsView =
    effectiveIsRecruitmentView &&
    effectiveRecruitmentTab === "jobs" &&
    canViewJobsScreen;

  useEffect(() => {
    if (!canViewJobsScreen) {
      setJobsTotalCount(null);
      return;
    }
    if (!effectiveIsRecruitmentView) return;

    let cancelled = false;
    (async () => {
      try {
        const [directDocs, snsDocs] = await Promise.all([
          firestoreReadManager.getQueryOrFetch<any>(
            DIRECT_JOBS_QUERY_KEY,
            query(collection(db, "jobs"), orderBy("createdAt", "desc")),
            {
              ttlMs: JOBS_CACHE_TTL_MS,
              source: "TaskList:jobsCount:direct",
            },
          ),
          firestoreReadManager.getQueryOrFetch<any>(
            SNS_JOBS_QUERY_KEY,
            query(collection(db, "sns_posts"), orderBy("uploadDate", "desc")),
            {
              ttlMs: JOBS_CACHE_TTL_MS,
              source: "TaskList:jobsCount:sns",
            },
          ),
        ]);
        const directCount = directDocs.filter(
          (data) => (!data.source || data.source === "direct") && !data.site,
        ).length;
        if (!cancelled) {
          setJobsTotalCount(directCount + snsDocs.length);
        }
      } catch (err) {
        console.warn("Could not fetch jobs count:", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [effectiveIsRecruitmentView, canViewJobsScreen]);

  const openNewJobSeekerTaskModal = () => {
    if (!canCreateTask) {
      setToast({ message: "업무를 등록할 권한이 없습니다.", type: "error" });
      return;
    }
    handleOpenModal(undefined, false, {
      draftId: `job-seeker-${Date.now()}`,
      type: "출입국(VISA)",
      visaType: "",
      targetVisaType: "",
      taskContent: "",
      sourceChecklistId: "",
      requirements: [],
      requiredDocuments: [],
      selectedRequirementIds: [],
      createdAt: new Date().toISOString(),
      customerType: "foreigner",
      isJobSeeker: true,
      initialTab: "jobSeeker",
    });
  };

  const searchAndStatusFilteredTasks = tasks.filter((t) => {
    if (!canSeeTestRecord(t as any, testAccountUids, profile)) {
      return false;
    }
    // Check permission (admin & manager view all tasks within Task Management only)
    const viewMode = getEffectiveTasksViewMode(profile);
    if (viewMode === "own" && t.assignedStaffId !== profile.uid) {
      return false;
    }

    const customerDisplayName = getTaskCustomerDisplayName(t, customers);
    const fieldDisplayLabel = getWorkFieldLabel(t.type);
    const searchLower = searchTerm.toLowerCase();
    const matchesSearch =
      t.customerName.toLowerCase().includes(searchLower) ||
      (t.customerNameKor &&
        t.customerNameKor.toLowerCase().includes(searchLower)) ||
      customerDisplayName.toLowerCase().includes(searchLower) ||
      t.type.toLowerCase().includes(searchLower) ||
      fieldDisplayLabel.toLowerCase().includes(searchLower) ||
      (t.serialNumber &&
        t.serialNumber.toLowerCase().includes(searchLower)) ||
      (t.taskContent &&
        t.taskContent.toLowerCase().includes(searchLower)) ||
      (t.customTaskContent &&
        t.customTaskContent.toLowerCase().includes(searchLower)) ||
      (t.additionalTasks &&
        t.additionalTasks.some(
          (st) =>
            (st.taskContent &&
              st.taskContent.toLowerCase().includes(searchLower)) ||
            (st.customTaskContent &&
              st.customTaskContent.toLowerCase().includes(searchLower)),
        ));
    const normalizedTaskStatus = normalizeTaskStatus(t.status);
    const matchesStatus = filterStatus === "all" || normalizedTaskStatus === filterStatus;
    return matchesSearch && matchesStatus;
  });

  const allFieldsCount = searchAndStatusFilteredTasks.length;
  const fieldTaskCounts = searchAndStatusFilteredTasks.reduce<Record<string, number>>(
    (acc, task) => {
      acc[task.type] = (acc[task.type] || 0) + 1;
      return acc;
    },
    {},
  );

  const filteredTasks = searchAndStatusFilteredTasks.filter(
    (t) => filterType === "all" || t.type === filterType,
  );

  const openPointsCalcModal = (match: PointsCalculatorMatch, includeSeeker: boolean) => {
    const collected = collectPointsAutoInputs(
      formData,
      includeSeeker ? seekerFormData : null,
    );
    const autoResult = buildAutoSelections(match.calculator, collected);
    setPointsCalcModalState({ match, autoResult, includeSeeker });
  };

  const seekerTabPointsMatches = React.useMemo(() => {
    if (
      !canUsePointsCalc ||
      formData.customerType !== "foreigner" ||
      !formData.isJobSeeker
    ) {
      return [];
    }
    const content = formData.taskContent || "";
    if (!content.includes("체류자격 변경")) return [];
    const targetVisa = resolveChecklistVisaCode(
      content,
      formData.visaType || "",
      formData.targetVisaType || seekerFormData?.desiredVisaType || "",
    );
    return findPointsCalculatorsForTask(pointsCalculators, content, targetVisa);
  }, [
    canUsePointsCalc,
    pointsCalculators,
    formData.customerType,
    formData.isJobSeeker,
    formData.taskContent,
    formData.visaType,
    formData.targetVisaType,
    seekerFormData?.desiredVisaType,
  ]);

  const seekerTabPointsSummary = React.useMemo(() => {
    if (seekerTabPointsMatches.length === 0) return null;
    const primary = seekerTabPointsMatches[0];
    const collected = collectPointsAutoInputs(formData, seekerFormData);
    const autoResult = buildAutoSelections(primary.calculator, collected);
    return buildPointsAutoSummary(primary.calculator, autoResult, primary.switchOn);
  }, [
    seekerTabPointsMatches,
    formData.customerBirthDate,
    formData.annualIncome,
    seekerFormData?.birthDate,
    seekerFormData?.educationLevel,
    seekerFormData?.topikLevel,
    seekerFormData?.kiipLevel,
    seekerFormData?.workPeriod,
    seekerFormData?.residencePeriod,
    seekerFormData?.hasDriverLicense,
  ]);

  const getProgressWidth = (status: TaskStatus) => {
    const index = STATUS_STEPS.indexOf(status);
    return `${((index + 1) / STATUS_STEPS.length) * 100}%`;
  };

  const renderExtendedChecklist = (
    reqs: ChecklistItem[] | undefined,
    docs: ChecklistItem[] | undefined,
    progress: Task["checklistProgress"],
    onProgressUpdate: (p: any) => void,
    isDeletedFlag: boolean,
    masterChecklist?: any,
    pointsTriggerNode?: React.ReactNode,
  ) => {
    const getRequirementPath = (requiredIfGroupId: string | undefined) => {
      if (!requiredIfGroupId) return "";
      const parts = requiredIfGroupId
        .split("&")
        .map((s) => s.trim())
        .filter(Boolean);
      return parts.join(" > ");
    };

    // Sort docs according to reqs group order
    const sortedDocs = [...(docs || [])].sort((a, b) => {
      const getBaseGroup = (g: string) => {
        const parts = g
          .split("&")
          .map((s) => s.trim())
          .filter(Boolean);
        const pos = parts.filter((p) => !p.startsWith("-"));
        return pos.length > 0 ? pos[0] : parts.length > 0 ? parts[0] : g;
      };

      const groupOrder: string[] = [];
      const fullGroupOrder: string[] = [];
      (reqs || []).forEach((item) => {
        if (!item || !item.id) return;
        const text = (item.text || "").trim();
        const parent = item.requiredIfGroupId
          ? item.requiredIfGroupId.trim()
          : "";
        const fullText = parent ? `${parent}&${text}` : text;
        if (!groupOrder.includes(text)) {
          groupOrder.push(text);
        }
        if (!fullGroupOrder.includes(fullText)) {
          fullGroupOrder.push(fullText);
        }
      });

      const getPrimaryGroup = (doc: any) => {
        if (!doc || !doc.requiredIfGroupId) return "공통";
        const explicitGroups = doc.requiredIfGroupId
          .split("@")
          .map((g: string) => g.trim())
          .filter(Boolean);
        const positiveGroups = explicitGroups.filter(
          (g: string) => !g.startsWith("-"),
        );
        if (positiveGroups.length === 0) return "공통";
        positiveGroups.sort((gA: string, gB: string) => {
          const baseA = getBaseGroup(gA);
          const baseB = getBaseGroup(gB);
          const iA = groupOrder.indexOf(baseA);
          const iB = groupOrder.indexOf(baseB);
          if (iA !== -1 && iB !== -1) {
            if (iA !== iB) return iA - iB;
            if (!gA.includes("&") && gB.includes("&")) return -1;
            if (gA.includes("&") && !gB.includes("&")) return 1;

            const fullIdxA = fullGroupOrder.indexOf(gA);
            const fullIdxB = fullGroupOrder.indexOf(gB);
            if (fullIdxA !== -1 && fullIdxB !== -1) {
              return fullIdxA - fullIdxB;
            }

            return gA.localeCompare(gB);
          }
          if (iA !== -1) return -1;
          if (iB !== -1) return 1;
          return gA.localeCompare(gB);
        });
        return positiveGroups[0];
      };

      const groupA = getPrimaryGroup(a);
      const groupB = getPrimaryGroup(b);

      if (groupA === groupB) return 0;
      if (groupA === "공통") return -1;
      if (groupB === "공통") return 1;

      const baseA = getBaseGroup(groupA);
      const baseB = getBaseGroup(groupB);
      const idxA = groupOrder.indexOf(baseA);
      const idxB = groupOrder.indexOf(baseB);

      if (idxA !== -1 && idxB !== -1) {
        if (idxA !== idxB) return idxA - idxB;
        if (!groupA.includes("&") && groupB.includes("&")) return -1;
        if (groupA.includes("&") && !groupB.includes("&")) return 1;

        const fullIdxA = fullGroupOrder.indexOf(groupA);
        const fullIdxB = fullGroupOrder.indexOf(groupB);
        if (fullIdxA !== -1 && fullIdxB !== -1) {
          return fullIdxA - fullIdxB;
        }

        return groupA.localeCompare(groupB);
      }
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return groupA.localeCompare(groupB);
    });

    const getResolvedTemplateId = (item: {
      text: string;
      templateId?: string;
    }) => {
      let resolvedId = item.templateId;
      if (masterChecklist) {
        const masterItem = [
          ...(masterChecklist.requirements || []),
          ...(masterChecklist.requiredDocuments || []),
        ].find((m: any) => m.text === item.text);
        if (masterItem && masterItem.templateId) {
          resolvedId = masterItem.templateId;
        } else if (masterItem && !masterItem.templateId) {
          resolvedId = undefined; // Sync removal
        }
      }

      if (resolvedId && !templates.find((t) => t.id === resolvedId)) {
        // Fallback if template is not found by ID (maybe deleted and re-uploaded), try to match by name
        const matchedTemplate = templates.find(
          (t) => t.name === item.text || t.fileName === item.text,
        );
        if (matchedTemplate) {
          return matchedTemplate.id;
        }
        return undefined; // Template ID is broken and no name match found
      }

      // If no resolvedId, check if there's a template with the same name
      if (!resolvedId) {
        const matchedTemplate = templates.find(
          (t) => t.name === item.text || t.fileName === item.text,
        );
        if (matchedTemplate) {
          return matchedTemplate.id;
        }
      }

      return resolvedId;
    };

    const renderItemText = (item: {
      text: string;
      description?: string;
      templateId?: string;
    }) => {
      let uploadedFile = [...visibleTaskFiles, ...pendingFiles].find((f) =>
        isUploadedFileMatch(f.name, item.text),
      );

      const isPassportDoc = item.text.includes("여권") && !item.text.includes("사진");
      const isArcDoc = item.text.includes("외국인등록증") || item.text.includes("거소증") || item.text.includes("영주증");
      const isProfileImageDoc = item.text.includes("표준규격사진") || item.text.includes("여권 사진") || item.text.includes("여권사진") || item.text.includes("프로필 사진") || item.text.includes("프로필사진");
      let isCommonDoc = false;

      if (!uploadedFile) {
        if (isPassportDoc && effectiveCommonDocs.passport) {
          uploadedFile = {
            id: effectiveCommonDocs.passport.id,
            name: effectiveCommonDocs.passport.fileName,
            size: effectiveCommonDocs.passport.size,
            type: effectiveCommonDocs.passport.mimeType,
            data: effectiveCommonDocs.passport.webViewLink,
            driveFileId: effectiveCommonDocs.passport.driveFileId,
            isCommonDoc: true,
          } as any;
          isCommonDoc = true;
        } else if (isProfileImageDoc && effectiveCommonDocs.profile_image) {
          uploadedFile = {
            id: effectiveCommonDocs.profile_image.id,
            name: effectiveCommonDocs.profile_image.fileName,
            size: effectiveCommonDocs.profile_image.size,
            type: effectiveCommonDocs.profile_image.mimeType,
            data: effectiveCommonDocs.profile_image.webViewLink,
            driveFileId: effectiveCommonDocs.profile_image.driveFileId,
            isCommonDoc: true,
          } as any;
          isCommonDoc = true;
        } else if (isArcDoc && (effectiveCommonDocs.alien_registration_card || effectiveCommonDocs.alien_registration_card_back)) {
          const arcDoc = effectiveCommonDocs.alien_registration_card || effectiveCommonDocs.alien_registration_card_back!;
          uploadedFile = {
            id: arcDoc.id,
            name: arcDoc.fileName,
            size: arcDoc.size,
            type: arcDoc.mimeType,
            data: arcDoc.webViewLink,
            driveFileId: arcDoc.driveFileId,
            isCommonDoc: true,
          } as any;
          isCommonDoc = true;
        }
      }

      const resolvedTemplateId = getResolvedTemplateId(item);
      const linkedTemplate = resolvedTemplateId
        ? templates.find((t) => t.id === resolvedTemplateId)
        : null;
      const previewFile =
        linkedTemplate?.files?.find(
          (f: any) => f.useFor === "preview" || f.useFor === "both",
        ) || linkedTemplate?.files?.[0];
      const previewUrl = previewFile?.fileData || linkedTemplate?.fileData;

      const isClickable = uploadedFile || previewUrl;
      const hoverClass = linkedTemplate
        ? "cursor-pointer transition-colors hover:text-black hover:font-bold dark:hover:text-white"
        : uploadedFile
          ? "cursor-pointer transition-colors hover:text-neutral-400 dark:hover:text-neutral-300"
          : "";

      return (
        <span className="flex-1 whitespace-pre-wrap">
          <span
            className={`relative ${hoverClass}`}
            title={
              linkedTemplate
                ? "서식 미리보기"
                : uploadedFile
                  ? isCommonDoc ? "공통서류 미리보기" : "파일 미리보기"
                  : ""
            }
            onClick={(e) => {
              e.stopPropagation();
              if (linkedTemplate && previewUrl) {
                const tplFiles =
                  linkedTemplate.files && linkedTemplate.files.length > 0
                    ? linkedTemplate.files
                    : [
                        {
                          driveFileId: linkedTemplate.driveFileId,
                          fileData: linkedTemplate.fileData,
                          fileName: linkedTemplate.fileName || linkedTemplate.name,
                          mimeType: linkedTemplate.mimeType,
                        },
                      ];
                const items = tplFiles.map((f: any) => ({
                  driveFileId: f.driveFileId || linkedTemplate?.driveFileId,
                  url: f.fileData || previewUrl,
                  name: f.fileName || linkedTemplate?.fileName || linkedTemplate?.name,
                  mimeType: f.mimeType || linkedTemplate?.mimeType,
                  downloadOnly: f.useFor === "download",
                  allowDownload: f.useFor !== "preview",
                }));
                const clickedIdx = Math.max(
                  0,
                  tplFiles.findIndex((f: any) => f === previewFile || f.fileData === previewUrl)
                );
                openDocumentListPreview(items, clickedIdx);
              } else if (uploadedFile) {
                handleFileDownload(uploadedFile, false);
              }
            }}
          >
            {item.text.split(/\\n|\n/).map((line, i, arr) => (
              <React.Fragment key={i}>
                {line}
                {i < arr.length - 1 && <br />}
              </React.Fragment>
            ))}
          </span>
          {isCommonDoc && (
            <span className="inline-flex items-center gap-1 ml-1.5 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded">
              <CheckCircle2 size={10} className="text-emerald-500 shrink-0" />
              공통서류
            </span>
          )}
          {item.description && (
            <span title="설명 보기">
              <Info
                size={14}
                className="inline-block ml-1 text-blue-500 cursor-pointer opacity-70 hover:opacity-100 transition-opacity"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedDescriptionModal({
                    title: item.text,
                    content: item.description,
                  });
                }}
              />
            </span>
          )}
        </span>
      );
    };

    return (
      <>
        {(reqs && reqs.length > 0) || (sortedDocs && sortedDocs.length > 0) ? (
          <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-6 p-5 bg-neutral-50 dark:bg-neutral-800/50 rounded-2xl border border-neutral-100 dark:border-neutral-800">
            {reqs && reqs.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-neutral-800 dark:text-neutral-300 flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-neutral-400" /> 요건
                  </h4>
                  {pointsTriggerNode}
                </div>

                {/* Mandatory Requirements */}
                {reqs.some((r) => r.isMandatory) && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold text-red-500 dark:text-red-400 uppercase tracking-wider">
                      필수 요건
                    </div>
                    <ul className="space-y-1.5">
                      {(() => {
                        const activeGroupIds = calculateActiveGroupIds(
                          reqs || [],
                          progress?.requirements || [],
                        );
                        const renderedGroups = new Set<string>();
                        const sortedRequirements = buildHierarchy(reqs || []);
                        return (
                          <>
                            {sortedRequirements.map((req, reqIdx) => {
                              if (!req.isMandatory) return null;
                              if (
                                !checkVisibility(
                                  req.requiredIfGroupId,
                                  activeGroupIds,
                                )
                              )
                                return null;

                              if (req.groupId) {
                                if (renderedGroups.has(req.groupId))
                                  return null;
                                renderedGroups.add(req.groupId);
                                const groupItems = (reqs || []).filter(
                                  (r) =>
                                    r.groupId === req.groupId &&
                                    r.isMandatory &&
                                    checkVisibility(
                                      r.requiredIfGroupId,
                                      activeGroupIds,
                                    ),
                                );
                                if (groupItems.length === 0) return null;
                                const isGroupChecked = groupItems.some((item) => progress?.requirements?.includes(item.id) || progress?.requiredDocuments?.includes(item.id));
                                const isAccordion = !req.groupId?.startsWith("+");
                                const isExpanded = isAccordion ? (expandedReqGroups.has(req.groupId) || !isGroupChecked) : true;
                                return (
                                  <li
                                    key={req.groupId ? `group-req-${req.groupId}-${reqIdx}` : `req-man-${req.id || reqIdx}-${reqIdx}`}
                                    className={cn(
                                      "p-2 rounded-lg border space-y-1.5",
                                      req.groupId?.startsWith("+")
                                        ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/30"
                                        : "bg-purple-50/50 dark:bg-purple-900/10 border-purple-100 dark:border-purple-900/30",
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        "text-[9px] font-bold mb-1 w-full text-left flex items-center justify-between", isAccordion && "cursor-pointer",
                                        req.groupId?.startsWith("+")
                                          ? "text-amber-600 dark:text-amber-400"
                                          : "text-purple-600 dark:text-purple-400",
                                      )}
                                      onClick={() => { if (isAccordion) setExpandedReqGroups(prev => { const next = new Set(prev); if (next.has(req.groupId!)) next.delete(req.groupId!); else next.add(req.groupId!); return next; }) }}
                                    >
                                      <div className="flex items-center gap-1 flex-1"><Info size={10} />{" "}
                                      {req.groupId?.startsWith("+")
                                        ? req.groupId.substring(1)
                                        : `다음 중 하나 필수 (${req.groupId})`}
                                      </div>{isAccordion && (
                                        <ChevronDown size={12} className={cn("transition-transform duration-200", isExpanded && "rotate-180")} />
                                      )}
                                    </div>
                                    <div className="space-y-1.5">
                                        {groupItems.filter(item => isExpanded || progress?.requirements?.includes(item.id) || progress?.requiredDocuments?.includes(item.id)).map((groupReq, gIdx) => (
                                      <div
                                        key={groupReq.id ? `${groupReq.id}-${gIdx}` : `greq-man-${gIdx}`}
                                        className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={
                                            progress?.requirements?.includes(
                                              groupReq.id,
                                            ) || false
                                          }
                                          onChange={(e) => {
                                            // @ts-ignore
if (typeof isAccordion !== 'undefined' && isAccordion) {
                                              setExpandedReqGroups(prev => {
                                                const next = new Set(prev);
                                                // @ts-ignore
if (typeof req !== 'undefined' && req.groupId) next.delete(req.groupId);
                                                // @ts-ignore
if (typeof docItem !== 'undefined' && docItem.groupId) next.delete(docItem.groupId);
                                                return next;
                                              });
                                            }
                                            const newReqs = e.target.checked
                                              ? [
                                                  ...(progress?.requirements ||
                                                    []),
                                                  groupReq.id,
                                                ]
                                              : (
                                                  progress?.requirements || []
                                                ).filter(
                                                  (id) => id !== groupReq.id,
                                                );
                                            onProgressUpdate({
                                              ...progress,
                                              requirements: newReqs,
                                            });
                                          }}
                                          disabled={isDeletedFlag}
                                          className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        {renderItemText(groupReq)}

                                        {( () => {
                                          const writableKey = getWritableTemplateKey(groupReq, getResolvedTemplateId(groupReq));
                                          if (writableKey) {
                                            return (
                                              <button
                                                type='button'
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleOpenWritableForm(writableKey);
                                                }}
                                                className='p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors mr-1'
                                                title='작성폼 열기'
                                                aria-label='작성폼 열기'
                                              >
                                                <Edit2 size={14} />
                                              </button>
                                            );
                                          }
                                          return null;
                                        })()}
                                        {getResolvedTemplateId(groupReq) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              downloadTemplate(
                                                getResolvedTemplateId(
                                                  groupReq,
                                                )!,
                                              );
                                            }}
                                            className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                                            title="서식 다운로드"
                                          >
                                            <Download size={14} />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                      </div>
                                  </li>
                                );
                              } else {
                                return (
                                  <li
                                    key={req.id ? `${req.id}-${reqIdx}` : `req-man-${reqIdx}`}
                                    className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={
                                        progress?.requirements?.includes(
                                          req.id,
                                        ) || false
                                      }
                                      onChange={(e) => {
                                            // @ts-ignore
if (typeof isAccordion !== 'undefined' && isAccordion) {
                                              setExpandedReqGroups(prev => {
                                                const next = new Set(prev);
                                                // @ts-ignore
if (typeof req !== 'undefined' && req.groupId) next.delete(req.groupId);
                                                // @ts-ignore
if (typeof docItem !== 'undefined' && docItem.groupId) next.delete(docItem.groupId);
                                                return next;
                                              });
                                            }
                                            const newReqs = e.target.checked
                                          ? [
                                              ...(progress?.requirements || []),
                                              req.id,
                                            ]
                                          : (
                                              progress?.requirements || []
                                            ).filter((id) => id !== req.id);
                                        onProgressUpdate({
                                          ...progress,
                                          requirements: newReqs,
                                        });
                                      }}
                                      disabled={isDeletedFlag}
                                      className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    {renderItemText(req)}
                                    {( () => {
                                      const writableKey = getWritableTemplateKey(req, getResolvedTemplateId(req));
                                      if (writableKey) {
                                        return (
                                          <button
                                            type='button'
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenWritableForm(writableKey);
                                            }}
                                            className='p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors mr-1'
                                            title='작성폼 열기'
                                            aria-label='작성폼 열기'
                                          >
                                            <Edit2 size={14} />
                                          </button>
                                        );
                                      }
                                      return null;
                                    })()}
                                    {getResolvedTemplateId(req) && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          downloadTemplate(
                                            getResolvedTemplateId(req)!,
                                          );
                                        }}
                                        className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                                        title="서식 다운로드"
                                      >
                                        <Download size={14} />
                                      </button>
                                    )}
                                  </li>
                                );
                              }
                            })}
                          </>
                        );
                      })()}
                    </ul>
                  </div>
                )}

                {/* Secondary Requirements */}
                {reqs.some((r) => !r.isMandatory) && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                      선택 요건
                    </div>
                    <ul className="space-y-1.5">
                      {(() => {
                        const activeGroupIds = calculateActiveGroupIds(
                          reqs || [],
                          progress?.requirements || [],
                        );
                        const renderedGroups = new Set<string>();
                        const sortedRequirements = buildHierarchy(reqs || []);
                        return (
                          <>
                            {sortedRequirements.map((req, reqIdx) => {
                              if (req.isMandatory) return null;
                              if (
                                !checkVisibility(
                                  req.requiredIfGroupId,
                                  activeGroupIds,
                                )
                              )
                                return null;

                              if (req.groupId) {
                                if (renderedGroups.has(req.groupId))
                                  return null;
                                renderedGroups.add(req.groupId);
                                const groupItems = (reqs || []).filter(
                                  (r) =>
                                    r.groupId === req.groupId &&
                                    !r.isMandatory &&
                                    checkVisibility(
                                      r.requiredIfGroupId,
                                      activeGroupIds,
                                    ),
                                );
                                if (groupItems.length === 0) return null;
                                const isGroupChecked = groupItems.some((item) => progress?.requirements?.includes(item.id) || progress?.requiredDocuments?.includes(item.id));
                                const isAccordion = !req.groupId?.startsWith("+");
                                const isExpanded = isAccordion ? (expandedReqGroups.has(req.groupId) || !isGroupChecked) : true;
                                return (
                                  <li
                                    key={req.groupId ? `group-req-opt-${req.groupId}-${reqIdx}` : `req-opt-${req.id || reqIdx}-${reqIdx}`}
                                    className={cn(
                                      "p-2 rounded-lg border space-y-1.5",
                                      req.groupId?.startsWith("+")
                                        ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/30"
                                        : "bg-neutral-50/50 dark:bg-neutral-900/10 border-neutral-200 dark:border-neutral-800",
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        "text-[9px] font-bold mb-1 w-full text-left flex items-center justify-between", isAccordion && "cursor-pointer",
                                        req.groupId?.startsWith("+")
                                          ? "text-amber-600 dark:text-amber-400"
                                          : "text-neutral-500 dark:text-neutral-400",
                                      )}
                                      onClick={() => { if (isAccordion) setExpandedReqGroups(prev => { const next = new Set(prev); if (next.has(req.groupId!)) next.delete(req.groupId!); else next.add(req.groupId!); return next; }) }}
                                    >
                                      <div className="flex items-center gap-1 flex-1"><Info size={10} />{" "}
                                      {req.groupId?.startsWith("+")
                                        ? `모두 선택 (${req.groupId.substring(1)})`
                                        : `다음 중 하나 선택 (${req.groupId})`}
                                      </div>{isAccordion && (
                                        <ChevronDown size={12} className={cn("transition-transform duration-200", isExpanded && "rotate-180")} />
                                      )}
                                    </div>
                                    <div className="space-y-1.5">
                                        {groupItems.filter(item => isExpanded || progress?.requirements?.includes(item.id) || progress?.requiredDocuments?.includes(item.id)).map((groupReq, gIdx) => (
                                      <div
                                        key={groupReq.id ? `${groupReq.id}-${gIdx}` : `greq-opt-${gIdx}`}
                                        className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={
                                            progress?.requirements?.includes(
                                              groupReq.id,
                                            ) || false
                                          }
                                          onChange={(e) => {
                                            // @ts-ignore
if (typeof isAccordion !== 'undefined' && isAccordion) {
                                              setExpandedReqGroups(prev => {
                                                const next = new Set(prev);
                                                // @ts-ignore
if (typeof req !== 'undefined' && req.groupId) next.delete(req.groupId);
                                                // @ts-ignore
if (typeof docItem !== 'undefined' && docItem.groupId) next.delete(docItem.groupId);
                                                return next;
                                              });
                                            }
                                            const newReqs = e.target.checked
                                              ? [
                                                  ...(progress?.requirements ||
                                                    []),
                                                  groupReq.id,
                                                ]
                                              : (
                                                  progress?.requirements || []
                                                ).filter(
                                                  (id) => id !== groupReq.id,
                                                );
                                            onProgressUpdate({
                                              ...progress,
                                              requirements: newReqs,
                                            });
                                          }}
                                          disabled={isDeletedFlag}
                                          className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        {renderItemText(groupReq)}
                                        {( () => {
                                          const writableKey = getWritableTemplateKey(groupReq, getResolvedTemplateId(groupReq));
                                          if (writableKey) {
                                            return (
                                              <button
                                                type='button'
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleOpenWritableForm(writableKey);
                                                }}
                                                className='p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors mr-1'
                                                title='작성폼 열기'
                                                aria-label='작성폼 열기'
                                              >
                                                <Edit2 size={14} />
                                              </button>
                                            );
                                          }
                                          return null;
                                        })()}
                                        {getResolvedTemplateId(groupReq) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              downloadTemplate(
                                                getResolvedTemplateId(
                                                  groupReq,
                                                )!,
                                              );
                                            }}
                                            className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                                            title="서식 다운로드"
                                          >
                                            <Download size={14} />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                      </div>
                                  </li>
                                );
                              } else {
                                return (
                                  <li
                                    key={req.id ? `${req.id}-${reqIdx}` : `req-opt-${reqIdx}`}
                                    className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={
                                        progress?.requirements?.includes(
                                          req.id,
                                        ) || false
                                      }
                                      onChange={(e) => {
                                            // @ts-ignore
if (typeof isAccordion !== 'undefined' && isAccordion) {
                                              setExpandedReqGroups(prev => {
                                                const next = new Set(prev);
                                                // @ts-ignore
if (typeof req !== 'undefined' && req.groupId) next.delete(req.groupId);
                                                // @ts-ignore
if (typeof docItem !== 'undefined' && docItem.groupId) next.delete(docItem.groupId);
                                                return next;
                                              });
                                            }
                                            const newReqs = e.target.checked
                                          ? [
                                              ...(progress?.requirements || []),
                                              req.id,
                                            ]
                                          : (
                                              progress?.requirements || []
                                            ).filter((id) => id !== req.id);
                                        onProgressUpdate({
                                          ...progress,
                                          requirements: newReqs,
                                        });
                                      }}
                                      disabled={isDeletedFlag}
                                      className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    {renderItemText(req)}
                                    {( () => {
                                      const writableKey = getWritableTemplateKey(req, getResolvedTemplateId(req));
                                      if (writableKey) {
                                        return (
                                          <button
                                            type='button'
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenWritableForm(writableKey);
                                            }}
                                            className='p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors mr-1'
                                            title='작성폼 열기'
                                            aria-label='작성폼 열기'
                                          >
                                            <Edit2 size={14} />
                                          </button>
                                        );
                                      }
                                      return null;
                                    })()}
                                    {getResolvedTemplateId(req) && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          downloadTemplate(
                                            getResolvedTemplateId(req)!,
                                          );
                                        }}
                                        className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                                        title="서식 다운로드"
                                      >
                                        <Download size={14} />
                                      </button>
                                    )}
                                  </li>
                                );
                              }
                            })}
                          </>
                        );
                      })()}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {sortedDocs && sortedDocs.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-neutral-800 dark:text-neutral-300 flex items-center gap-2">
                      <FileText size={16} className="text-neutral-400" /> 제출서류
                    </h4>
                    {[...taskFiles, ...pendingFiles, ...commonCustomerFiles].length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsDocumentViewerOpen(true)}
                        className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                        title="제출서류 연속 미리보기"
                      >
                        <Eye size={16} />
                      </button>
                    )}
                  </div>
                  {(!reqs || reqs.length === 0) && pointsTriggerNode}
                </div>

                {sortedDocs.some((d) => d.isMandatory) && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold text-red-500 dark:text-red-400 uppercase tracking-wider">
                      필수 서류
                    </div>
                    <ul className="space-y-1.5">
                      {(() => {
                        const activeGroupIds = calculateActiveGroupIds(
                          reqs || [],
                          progress?.requirements || [],
                        );
                        const renderedGroups = new Set<string>();
                        return (
                          <>
                            {buildHierarchy(sortedDocs).map((docItem, docIdx) => { // mandatory
                              if (!docItem.isMandatory) return null;
                              if (
                                !checkVisibility(
                                  docItem.requiredIfGroupId,
                                  activeGroupIds,
                                )
                              )
                                return null;

                              if (docItem.groupId) {
                                if (renderedGroups.has(docItem.groupId))
                                  return null;
                                renderedGroups.add(docItem.groupId);
                                const groupItems = sortedDocs.filter(
                                  (d) =>
                                    d.groupId === docItem.groupId &&
                                    d.isMandatory &&
                                    checkVisibility(
                                      d.requiredIfGroupId,
                                      activeGroupIds,
                                    ),
                                );
                                if (groupItems.length === 0) return null;
                                const isGroupChecked = groupItems.some((item) => progress?.requirements?.includes(item.id) || progress?.requiredDocuments?.includes(item.id));
                                const isAccordion = !docItem.groupId?.startsWith("+");
                                const isExpanded = isAccordion ? (expandedReqGroups.has(docItem.groupId) || !isGroupChecked) : true;
                                return (
                                  <li
                                    key={docItem.groupId ? `gdoc-man-${docItem.groupId}-${docIdx}` : `doc-man-${docItem.id || docIdx}-${docIdx}`}
                                    className={cn(
                                      "p-2 rounded-lg border space-y-1.5",
                                      docItem.groupId?.startsWith("+")
                                        ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/30"
                                        : "bg-purple-50/50 dark:bg-purple-900/10 border-purple-100 dark:border-purple-900/30",
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        "text-[9px] font-bold mb-1 w-full text-left flex items-center justify-between", isAccordion && "cursor-pointer",
                                        docItem.groupId?.startsWith("+")
                                          ? "text-amber-600 dark:text-amber-400"
                                          : "text-purple-600 dark:text-purple-400",
                                      )}
                                      onClick={() => { if (isAccordion) setExpandedReqGroups(prev => { const next = new Set(prev); if (next.has(docItem.groupId!)) next.delete(docItem.groupId!); else next.add(docItem.groupId!); return next; }) }}
                                    >
                                      <div className="flex items-center gap-1 flex-1"><Info size={10} />{" "}
                                      {docItem.groupId?.startsWith("+")
                                        ? docItem.groupId.substring(1)
                                        : `다음 중 하나 필수 (${docItem.groupId})`}
                                      </div>{isAccordion && (
                                        <ChevronDown size={12} className={cn("transition-transform duration-200", isExpanded && "rotate-180")} />
                                      )}
                                    </div>
                                    <div className="space-y-1.5">
                                        {groupItems.filter(item => isExpanded || progress?.requirements?.includes(item.id) || progress?.requiredDocuments?.includes(item.id)).map((groupDoc, gIdx) => (
                                      <div
                                        key={groupDoc.id ? `${groupDoc.id}-${gIdx}` : `gdoc-man-${gIdx}`}
                                        className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={
                                            progress?.requiredDocuments?.includes(
                                              groupDoc.id,
                                            ) || false
                                          }
                                          onChange={(e) => {
                                            // @ts-ignore
if (typeof isAccordion !== 'undefined' && isAccordion) {
                                              setExpandedReqGroups(prev => {
                                                const next = new Set(prev);
                                                // @ts-ignore
if (typeof req !== 'undefined' && req.groupId) next.delete(req.groupId);
                                                // @ts-ignore
if (typeof docItem !== 'undefined' && docItem.groupId) next.delete(docItem.groupId);
                                                return next;
                                              });
                                            }
                                            const newDocs = e.target.checked
                                              ? [
                                                  ...(progress?.requiredDocuments ||
                                                    []),
                                                  groupDoc.id,
                                                ]
                                              : (
                                                  progress?.requiredDocuments ||
                                                  []
                                                ).filter(
                                                  (id) => id !== groupDoc.id,
                                                );
                                            onProgressUpdate({
                                              ...progress,
                                              requiredDocuments: newDocs,
                                            });
                                          }}
                                          disabled={isDeletedFlag}
                                          className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        {renderItemText(groupDoc)}

                                        {( () => {
                                          const writableKey = getWritableTemplateKey(groupDoc, getResolvedTemplateId(groupDoc));
                                          if (writableKey) {
                                            return (
                                              <button
                                                type='button'
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleOpenWritableForm(writableKey);
                                                }}
                                                className='p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors mr-1'
                                                title='작성폼 열기'
                                                aria-label='작성폼 열기'
                                              >
                                                <Edit2 size={14} />
                                              </button>
                                            );
                                          }
                                          return null;
                                        })()}
                                        {getResolvedTemplateId(groupDoc) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              downloadTemplate(
                                                getResolvedTemplateId(
                                                  groupDoc,
                                                )!,
                                              );
                                            }}
                                            className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                                            title="서식 다운로드"
                                          >
                                            <Download size={14} />
                                          </button>
                                        )}
                                        <label
                                          className="cursor-pointer p-1 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/30 rounded transition-colors ml-1"
                                          title="파일 업로드"
                                        >
                                          <Upload size={14} />
                                          <input
                                            type="file"
                                            multiple
                                            className="hidden"
                                            onChange={(e) =>
                                              handleSpecificFileUpload(
                                                e,
                                                groupDoc.text,
                                              )
                                            }
                                            disabled={isUploading}
                                          />
                                        </label>
                                        {(() => {
                                          const isPassport = groupDoc.text.includes("여권") && !groupDoc.text.includes("사진");
                                          const isArc = groupDoc.text.includes("외국인등록증");
                                          const isProfileImage = groupDoc.text.includes("표준규격사진") || groupDoc.text.includes("여권 사진") || groupDoc.text.includes("여권사진") || groupDoc.text.includes("프로필 사진") || groupDoc.text.includes("프로필사진");
                                          if (formData.customerId && (isPassport || isArc || isProfileImage)) {
                                            return (
                                              <button
                                                type="button"
                                                onClick={async (e) => {
                                                  e.stopPropagation();
                                                  const type = isPassport 
                                                    ? "passport" 
                                                    : isProfileImage 
                                                      ? "profile_image" 
                                                      : "alien_registration_card";
                                                  const q = query(
                                                    collection(db, "customer_documents"),
                                                    where("customerId", "==", formData.customerId),
                                                    where("documentType", "==", type),
                                                    orderBy("uploadedAt", "desc")
                                                  );
                                                  const snap = await getDocs(q);
                                                  const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id })) as CustomerDocument[];
                                                  setDocHistoryModal({
                                                    isOpen: true,
                                                    documentType: type,
                                                    docs
                                                  });
                                                }}
                                                className="p-1 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded transition-colors ml-1"
                                                title="문서 이력 보기"
                                              >
                                                <History size={14} />
                                              </button>
                                            );
                                          }
                                          return null;
                                        })()}
                                      </div>
                                    ))}
                                      </div>
                                  </li>
                                );
                              } else {
                                if (docItem.isHeader) {
                                  const pathText = getRequirementPath(docItem.requiredIfGroupId);
                                  return (
                                    <li
                                      key={docItem.id ? `hdr-man-${docItem.id}-${docIdx}` : `hdr-man-${docIdx}`}
                                      className="w-full pt-4 pb-1.5 mt-3 border-b border-neutral-200/60 dark:border-neutral-800/60 list-none"
                                    >
                                      <div className="flex flex-col gap-0.5">
                                        <div className="flex items-center gap-2 font-bold text-neutral-800 dark:text-neutral-100 text-[11px]">
                                          <div className="w-1.5 h-3.5 bg-emerald-500 dark:bg-emerald-600 rounded-sm shrink-0" />
                                          <span>{docItem.text}</span>
                                        </div>
                                        {pathText && (
                                          <div className="text-[10px] text-neutral-400 dark:text-neutral-500 font-medium pl-3.5">
                                            {pathText}
                                          </div>
                                        )}
                                      </div>
                                    </li>
                                  );
                                }
                                return (
                                  <li
                                    key={docItem.id ? `${docItem.id}-${docIdx}` : `doc-man-${docIdx}`}
                                    className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={
                                        progress?.requiredDocuments?.includes(
                                          docItem.id,
                                        ) || false
                                      }
                                      onChange={(e) => {
                                            // @ts-ignore
if (typeof isAccordion !== 'undefined' && isAccordion) {
                                              setExpandedReqGroups(prev => {
                                                const next = new Set(prev);
                                                // @ts-ignore
if (typeof req !== 'undefined' && req.groupId) next.delete(req.groupId);
                                                // @ts-ignore
if (typeof docItem !== 'undefined' && docItem.groupId) next.delete(docItem.groupId);
                                                return next;
                                              });
                                            }
                                            const newDocs = e.target.checked
                                          ? [
                                              ...(progress?.requiredDocuments ||
                                                []),
                                              docItem.id,
                                            ]
                                          : (
                                              progress?.requiredDocuments || []
                                            ).filter((id) => id !== docItem.id);
                                        onProgressUpdate({
                                          ...progress,
                                          requiredDocuments: newDocs,
                                        });
                                      }}
                                      disabled={isDeletedFlag}
                                      className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    {renderItemText(docItem)}

                                    {( () => {
                                      const writableKey = getWritableTemplateKey(docItem, getResolvedTemplateId(docItem));
                                      if (writableKey) {
                                        return (
                                          <button
                                            type='button'
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenWritableForm(writableKey);
                                            }}
                                            className='p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors mr-1'
                                            title='작성폼 열기'
                                            aria-label='작성폼 열기'
                                          >
                                            <Edit2 size={14} />
                                          </button>
                                        );
                                      }
                                      return null;
                                    })()}
                                    {getResolvedTemplateId(docItem) && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          downloadTemplate(
                                            getResolvedTemplateId(docItem)!,
                                          );
                                        }}
                                        className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                                        title="서식 다운로드"
                                      >
                                        <Download size={14} />
                                      </button>
                                    )}
                                    <label
                                      className="cursor-pointer p-1 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/30 rounded transition-colors ml-1"
                                      title="파일 업로드"
                                    >
                                      <Upload size={14} />
                                      <input
                                        type="file"
                                            multiple
                                        className="hidden"
                                        onChange={(e) =>
                                          handleSpecificFileUpload(
                                            e,
                                            docItem.text,
                                          )
                                        }
                                        disabled={isUploading}
                                      />
                                    </label>
                                    {(() => {
                                      const isPassport = docItem.text.includes("여권") && !docItem.text.includes("사진");
                                      const isArc = docItem.text.includes("외국인등록증");
                                      const isProfileImage = docItem.text.includes("표준규격사진") || docItem.text.includes("여권 사진") || docItem.text.includes("여권사진") || docItem.text.includes("프로필 사진") || docItem.text.includes("프로필사진");
                                      if (formData.customerId && (isPassport || isArc || isProfileImage)) {
                                        return (
                                          <button
                                            type="button"
                                            onClick={async (e) => {
                                              e.stopPropagation();
                                              const type = isPassport 
                                                ? "passport" 
                                                : isProfileImage 
                                                  ? "profile_image" 
                                                  : "alien_registration_card";
                                              const q = query(
                                                collection(db, "customer_documents"),
                                                where("customerId", "==", formData.customerId),
                                                where("documentType", "==", type),
                                                orderBy("uploadedAt", "desc")
                                              );
                                              const snap = await getDocs(q);
                                              const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id })) as CustomerDocument[];
                                              setDocHistoryModal({
                                                isOpen: true,
                                                documentType: type,
                                                docs
                                              });
                                            }}
                                            className="p-1 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded transition-colors ml-1"
                                            title="문서 이력 보기"
                                          >
                                            <History size={14} />
                                          </button>
                                        );
                                      }
                                      return null;
                                    })()}
                                  </li>
                                );
                              }
                            })}
                          </>
                        );
                      })()}
                    </ul>
                  </div>
                )}

                {sortedDocs.some((d) => !d.isMandatory) && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                      선택 서류
                    </div>
                    <ul className="space-y-1.5">
                      {(() => {
                        const activeGroupIds = calculateActiveGroupIds(
                          reqs || [],
                          progress?.requirements || [],
                        );
                        const renderedGroups = new Set<string>();
                        return (
                          <>
                            {buildHierarchy(sortedDocs).map((docItem, docIdx) => { // optional
                              if (docItem.isMandatory) return null;
                              if (
                                !checkVisibility(
                                  docItem.requiredIfGroupId,
                                  activeGroupIds,
                                )
                              )
                                return null;

                              if (docItem.groupId) {
                                if (renderedGroups.has(docItem.groupId))
                                  return null;
                                renderedGroups.add(docItem.groupId);
                                const groupItems = sortedDocs.filter(
                                  (d) =>
                                    d.groupId === docItem.groupId &&
                                    !d.isMandatory &&
                                    checkVisibility(
                                      d.requiredIfGroupId,
                                      activeGroupIds,
                                    ),
                                );
                                if (groupItems.length === 0) return null;
                                const isGroupChecked = groupItems.some((item) => progress?.requirements?.includes(item.id) || progress?.requiredDocuments?.includes(item.id));
                                const isAccordion = !docItem.groupId?.startsWith("+");
                                const isExpanded = isAccordion ? (expandedReqGroups.has(docItem.groupId) || !isGroupChecked) : true;
                                return (
                                  <li
                                    key={docItem.groupId ? `gdoc-opt-${docItem.groupId}-${docIdx}` : `doc-opt-${docItem.id || docIdx}-${docIdx}`}
                                    className={cn(
                                      "p-2 rounded-lg border space-y-1.5",
                                      docItem.groupId?.startsWith("+")
                                        ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/30"
                                        : "bg-neutral-50/50 dark:bg-neutral-900/10 border-neutral-200 dark:border-neutral-800",
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        "text-[9px] font-bold mb-1 w-full text-left flex items-center justify-between", isAccordion && "cursor-pointer",
                                        docItem.groupId?.startsWith("+")
                                          ? "text-amber-600 dark:text-amber-400"
                                          : "text-neutral-500 dark:text-neutral-400",
                                      )}
                                      onClick={() => { if (isAccordion) setExpandedReqGroups(prev => { const next = new Set(prev); if (next.has(docItem.groupId!)) next.delete(docItem.groupId!); else next.add(docItem.groupId!); return next; }) }}
                                    >
                                      <div className="flex items-center gap-1 flex-1"><Info size={10} />{" "}
                                      {docItem.groupId?.startsWith("+")
                                        ? `모두 선택 (${docItem.groupId.substring(1)})`
                                        : `다음 중 하나 선택 (${docItem.groupId})`}
                                      </div>{isAccordion && (
                                        <ChevronDown size={12} className={cn("transition-transform duration-200", isExpanded && "rotate-180")} />
                                      )}
                                    </div>
                                    <div className="space-y-1.5">
                                        {groupItems.filter(item => isExpanded || progress?.requirements?.includes(item.id) || progress?.requiredDocuments?.includes(item.id)).map((groupDoc, gIdx) => (
                                      <div
                                        key={groupDoc.id ? `${groupDoc.id}-${gIdx}` : `gdoc-opt-${gIdx}`}
                                        className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={
                                            progress?.requiredDocuments?.includes(
                                              groupDoc.id,
                                            ) || false
                                          }
                                          onChange={(e) => {
                                            // @ts-ignore
if (typeof isAccordion !== 'undefined' && isAccordion) {
                                              setExpandedReqGroups(prev => {
                                                const next = new Set(prev);
                                                // @ts-ignore
if (typeof req !== 'undefined' && req.groupId) next.delete(req.groupId);
                                                // @ts-ignore
if (typeof docItem !== 'undefined' && docItem.groupId) next.delete(docItem.groupId);
                                                return next;
                                              });
                                            }
                                            const newDocs = e.target.checked
                                              ? [
                                                  ...(progress?.requiredDocuments ||
                                                    []),
                                                  groupDoc.id,
                                                ]
                                              : (
                                                  progress?.requiredDocuments ||
                                                  []
                                                ).filter(
                                                  (id) => id !== groupDoc.id,
                                                );
                                            onProgressUpdate({
                                              ...progress,
                                              requiredDocuments: newDocs,
                                            });
                                          }}
                                          disabled={isDeletedFlag}
                                          className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        {renderItemText(groupDoc)}

                                        {( () => {
                                          const writableKey = getWritableTemplateKey(groupDoc, getResolvedTemplateId(groupDoc));
                                          if (writableKey) {
                                            return (
                                              <button
                                                type='button'
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleOpenWritableForm(writableKey);
                                                }}
                                                className='p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors mr-1'
                                                title='작성폼 열기'
                                                aria-label='작성폼 열기'
                                              >
                                                <Edit2 size={14} />
                                              </button>
                                            );
                                          }
                                          return null;
                                        })()}
                                        {getResolvedTemplateId(groupDoc) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              downloadTemplate(
                                                getResolvedTemplateId(
                                                  groupDoc,
                                                )!,
                                              );
                                            }}
                                            className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                                            title="서식 다운로드"
                                          >
                                            <Download size={14} />
                                          </button>
                                        )}
                                        <label
                                          className="cursor-pointer p-1 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/30 rounded transition-colors ml-1"
                                          title="파일 업로드"
                                        >
                                          <Upload size={14} />
                                          <input
                                            type="file"
                                            multiple
                                            className="hidden"
                                            onChange={(e) =>
                                              handleSpecificFileUpload(
                                                e,
                                                groupDoc.text,
                                              )
                                            }
                                            disabled={isUploading}
                                          />
                                        </label>
                                        {(() => {
                                          const isPassport = groupDoc.text.includes("여권") && !groupDoc.text.includes("사진");
                                          const isArc = groupDoc.text.includes("외국인등록증");
                                          const isProfileImage = groupDoc.text.includes("표준규격사진") || groupDoc.text.includes("여권 사진") || groupDoc.text.includes("여권사진") || groupDoc.text.includes("프로필 사진") || groupDoc.text.includes("프로필사진");
                                          if (formData.customerId && (isPassport || isArc || isProfileImage)) {
                                            return (
                                              <button
                                                type="button"
                                                onClick={async (e) => {
                                                  e.stopPropagation();
                                                  const type = isPassport 
                                                    ? "passport" 
                                                    : isProfileImage 
                                                      ? "profile_image" 
                                                      : "alien_registration_card";
                                                  const q = query(
                                                    collection(db, "customer_documents"),
                                                    where("customerId", "==", formData.customerId),
                                                    where("documentType", "==", type),
                                                    orderBy("uploadedAt", "desc")
                                                  );
                                                  const snap = await getDocs(q);
                                                  const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id })) as CustomerDocument[];
                                                  setDocHistoryModal({
                                                    isOpen: true,
                                                    documentType: type,
                                                    docs
                                                  });
                                                }}
                                                className="p-1 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded transition-colors ml-1"
                                                title="문서 이력 보기"
                                              >
                                                <History size={14} />
                                              </button>
                                            );
                                          }
                                          return null;
                                        })()}
                                      </div>
                                    ))}
                                      </div>
                                  </li>
                                );
                              } else {
                                if (docItem.isHeader) {
                                  const pathText = getRequirementPath(docItem.requiredIfGroupId);
                                  return (
                                    <li
                                      key={docItem.id ? `hdr-opt-${docItem.id}-${docIdx}` : `hdr-opt-${docIdx}`}
                                      className="w-full pt-4 pb-1.5 mt-3 border-b border-neutral-200/60 dark:border-neutral-800/60 list-none"
                                    >
                                      <div className="flex flex-col gap-0.5">
                                        <div className="flex items-center gap-2 font-bold text-neutral-800 dark:text-neutral-100 text-[11px]">
                                          <div className="w-1.5 h-3.5 bg-emerald-500 dark:bg-emerald-600 rounded-sm shrink-0" />
                                          <span>{docItem.text}</span>
                                        </div>
                                        {pathText && (
                                          <div className="text-[10px] text-neutral-400 dark:text-neutral-500 font-medium pl-3.5">
                                            {pathText}
                                          </div>
                                        )}
                                      </div>
                                    </li>
                                  );
                                }
                                return (
                                  <li
                                    key={docItem.id ? `${docItem.id}-${docIdx}` : `doc-opt-${docIdx}`}
                                    className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={
                                        progress?.requiredDocuments?.includes(
                                          docItem.id,
                                        ) || false
                                      }
                                      onChange={(e) => {
                                            // @ts-ignore
if (typeof isAccordion !== 'undefined' && isAccordion) {
                                              setExpandedReqGroups(prev => {
                                                const next = new Set(prev);
                                                // @ts-ignore
if (typeof req !== 'undefined' && req.groupId) next.delete(req.groupId);
                                                // @ts-ignore
if (typeof docItem !== 'undefined' && docItem.groupId) next.delete(docItem.groupId);
                                                return next;
                                              });
                                            }
                                            const newDocs = e.target.checked
                                          ? [
                                              ...(progress?.requiredDocuments ||
                                                []),
                                              docItem.id,
                                            ]
                                          : (
                                              progress?.requiredDocuments || []
                                            ).filter((id) => id !== docItem.id);
                                        onProgressUpdate({
                                          ...progress,
                                          requiredDocuments: newDocs,
                                        });
                                      }}
                                      disabled={isDeletedFlag}
                                      className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    {renderItemText(docItem)}

                                    {( () => {
                                      const writableKey = getWritableTemplateKey(docItem, getResolvedTemplateId(docItem));
                                      if (writableKey) {
                                        return (
                                          <button
                                            type='button'
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenWritableForm(writableKey);
                                            }}
                                            className='p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors mr-1'
                                            title='작성폼 열기'
                                            aria-label='작성폼 열기'
                                          >
                                            <Edit2 size={14} />
                                          </button>
                                        );
                                      }
                                      return null;
                                    })()}
                                    {getResolvedTemplateId(docItem) && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          downloadTemplate(
                                            getResolvedTemplateId(docItem)!,
                                          );
                                        }}
                                        className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                                        title="서식 다운로드"
                                      >
                                        <Download size={14} />
                                      </button>
                                    )}
                                    <label
                                      className="cursor-pointer p-1 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/30 rounded transition-colors ml-1"
                                      title="파일 업로드"
                                    >
                                      <Upload size={14} />
                                      <input
                                        type="file"
                                            multiple
                                        className="hidden"
                                        onChange={(e) =>
                                          handleSpecificFileUpload(
                                            e,
                                            docItem.text,
                                          )
                                        }
                                        disabled={isUploading}
                                      />
                                    </label>
                                    {(() => {
                                      const isPassport = docItem.text.includes("여권") && !docItem.text.includes("사진");
                                      const isArc = docItem.text.includes("외국인등록증");
                                      const isProfileImage = docItem.text.includes("표준규격사진") || docItem.text.includes("여권 사진") || docItem.text.includes("여권사진") || docItem.text.includes("프로필 사진") || docItem.text.includes("프로필사진");
                                      if (formData.customerId && (isPassport || isArc || isProfileImage)) {
                                        return (
                                          <button
                                            type="button"
                                            onClick={async (e) => {
                                              e.stopPropagation();
                                              const type = isPassport 
                                                ? "passport" 
                                                : isProfileImage 
                                                  ? "profile_image" 
                                                  : "alien_registration_card";
                                              const q = query(
                                                collection(db, "customer_documents"),
                                                where("customerId", "==", formData.customerId),
                                                where("documentType", "==", type),
                                                orderBy("uploadedAt", "desc")
                                              );
                                              const snap = await getDocs(q);
                                              const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id })) as CustomerDocument[];
                                              setDocHistoryModal({
                                                isOpen: true,
                                                documentType: type,
                                                docs
                                              });
                                            }}
                                            className="p-1 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded transition-colors ml-1"
                                            title="문서 이력 보기"
                                          >
                                            <History size={14} />
                                          </button>
                                        );
                                      }
                                      return null;
                                    })()}
                                  </li>
                                );
                              }
                            })}
                          </>
                        );
                      })()}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : pointsTriggerNode ? (
          <div className="md:col-span-2 flex items-center justify-end p-3 bg-neutral-50 dark:bg-neutral-800/50 rounded-2xl border border-neutral-100 dark:border-neutral-800">
            {pointsTriggerNode}
          </div>
        ) : null}
      </>
    );
  };
  const isPermanentDelete = React.useMemo(() => {
    if (!deleteConfirmId) return false;
    const task = tasks.find((t) => t.id === deleteConfirmId);
    return task?.isDeleted === true;
  }, [deleteConfirmId, tasks]);

  const currentContractTask = React.useMemo(() => {
    if (!selectedTask) return null;
    return tasks.find((t) => t.id === selectedTask.id) || selectedTask;
  }, [selectedTask, tasks]);

  return (
    <div className="space-y-6">
      {/* Sticky Field Chips + Filter Row + Conditional Recruitment Tabs */}
      <div
        className={cn(
          "md:sticky z-30 -mt-8 pt-8 -mx-2 px-2 bg-neutral-50 dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 space-y-4",
          !showRecruitmentTabs && "pb-4",
        )}
        style={{ top: "var(--app-header-h, 64px)" }}
      >
        {/* Work Field Chips (+ quick actions when embedded job seekers screen replaces task filter row) */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => handleSelectFieldChip(null)}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-sm font-semibold border transition-all flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer",
                !effectiveIsRecruitmentView && filterType === "all"
                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                  : "bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 hover:bg-neutral-100/70 dark:hover:bg-neutral-800/70",
              )}
            >
              <span>전체</span>
              <span
                className={cn(
                  "px-1.5 py-0.5 text-[11px] font-bold rounded-md leading-none",
                  !effectiveIsRecruitmentView && filterType === "all"
                    ? "bg-white/20 text-white"
                    : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300",
                )}
              >
                {allFieldsCount}
              </span>
            </button>

            {WORK_FIELDS.map((field) => {
              const count = fieldTaskCounts[field.taskType] || 0;
              const isChipActive =
                !effectiveIsRecruitmentView && filterType === field.taskType;
              const isDimmed = count === 0 && !isChipActive;
              const FieldIcon = field.icon;
              const recruitmentCount = visibleJobSeekersCount;
              const isRecruitmentDimmed =
                recruitmentCount === 0 && !effectiveIsRecruitmentView;

              return (
                <React.Fragment key={`field-chip-${field.id}`}>
                  {field.id === "etc" && canViewRecruitmentChip && (
                    <button
                      type="button"
                      onClick={() => handleSelectFieldChip("recruitment")}
                      className={cn(
                        "px-3.5 py-1.5 rounded-xl text-sm font-semibold border transition-all flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer",
                        effectiveIsRecruitmentView
                          ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                          : "bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 hover:bg-neutral-100/70 dark:hover:bg-neutral-800/70",
                        isRecruitmentDimmed && "opacity-50 hover:opacity-80",
                      )}
                    >
                      <Briefcase
                        size={14}
                        className={cn(
                          "shrink-0",
                          effectiveIsRecruitmentView
                            ? "text-white"
                            : "text-neutral-400 dark:text-neutral-500",
                        )}
                      />
                      <span>구인구직</span>
                      <span
                        className={cn(
                          "px-1.5 py-0.5 text-[11px] font-bold rounded-md leading-none",
                          effectiveIsRecruitmentView
                            ? "bg-white/20 text-white"
                            : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300",
                        )}
                      >
                        {recruitmentCount}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSelectFieldChip(field.id)}
                    className={cn(
                      "px-3.5 py-1.5 rounded-xl text-sm font-semibold border transition-all flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer",
                      isChipActive
                        ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                        : "bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 hover:bg-neutral-100/70 dark:hover:bg-neutral-800/70",
                      isDimmed && "opacity-50 hover:opacity-80",
                    )}
                  >
                    <FieldIcon
                      size={14}
                      className={cn(
                        "shrink-0",
                        isChipActive
                          ? "text-white"
                          : "text-neutral-400 dark:text-neutral-500",
                      )}
                    />
                    <span>{getWorkFieldShortLabel(field)}</span>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 text-[11px] font-bold rounded-md leading-none",
                        isChipActive
                          ? "bg-white/20 text-white"
                          : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300",
                      )}
                    >
                      {count}
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          {isEmbeddedJobSeekersView && (canExportTasks || canCreateTask) && (
            <div className="flex items-center gap-2 shrink-0">
              {canExportTasks && (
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
              {canCreateTask && (
                <button
                  type="button"
                  onClick={() => openNewJobSeekerTaskModal()}
                  title="신규 업무 등록"
                  aria-label="신규 업무 등록"
                  className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                >
                  <Plus size={20} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Header Actions (hidden when recruitment view embeds job seekers or jobs screen) */}
        {!effectiveIsRecruitmentView && (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-1 gap-4 max-w-3xl">
              <div className="relative">
                <Filter
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500"
                  size={16}
                />
                <select
                  className="pl-9 pr-4 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none appearance-none text-sm font-medium dark:text-neutral-300"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                >
                  <option value="all">전체 상태</option>
                  {STATUS_STEPS.map((s, sIdx) => (
                    <option key={`filter-status-${s}-${sIdx}`} value={s}>
                      {STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative flex-1">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500"
                  size={18}
                />
                <input
                  type="text"
                  placeholder="고객명, 업무명으로 검색..."
                  className="w-full pl-10 pr-4 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all shadow-sm dark:text-white dark:placeholder:text-neutral-600"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>
            {(canExportTasks || canCreateTask) && (
              <div className="flex items-center gap-2">
                {canExportTasks && (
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
                {canCreateTask && (
                  <button
                    type="button"
                    onClick={() => handleOpenModal()}
                    title="신규 업무 등록"
                    aria-label="신규 업무 등록"
                    className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                  >
                    <Plus size={20} />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Conditional [구직자 | 채용정보] Tabs (shown only when 구인구직 chip is active) */}
        {showRecruitmentTabs && (
          <div className="-mb-px flex items-center gap-1.5 overflow-x-auto">
            {canViewJobSeekersScreen && (
              <button
                type="button"
                onClick={() => handleSelectRecruitmentTab("jobSeeker")}
                className={cn(
                  "relative px-4 py-2.5 text-sm font-bold rounded-t-xl border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer",
                  effectiveRecruitmentTab === "jobSeeker"
                    ? "border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-indigo-50/60 dark:bg-indigo-950/30"
                    : "border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/50",
                )}
              >
                <UserSearch size={15} />
                <span>구직자</span>
                <span
                  className={cn(
                    "px-1.5 py-0.5 text-[11px] font-bold rounded-md leading-none",
                    effectiveRecruitmentTab === "jobSeeker"
                      ? "bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300"
                      : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300",
                  )}
                >
                  {visibleJobSeekersCount}
                </span>
              </button>
            )}

            {canViewJobsScreen && (
              <button
                type="button"
                onClick={() => handleSelectRecruitmentTab("jobs")}
                className={cn(
                  "relative px-4 py-2.5 text-sm font-bold rounded-t-xl border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer",
                  effectiveRecruitmentTab === "jobs"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-950/30"
                    : "border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/50",
                )}
              >
                <Briefcase size={15} />
                <span>채용정보</span>
                {jobsTotalCount !== null && (
                  <span
                    className={cn(
                      "px-1.5 py-0.5 text-[11px] font-bold rounded-md leading-none",
                      effectiveRecruitmentTab === "jobs"
                        ? "bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300"
                        : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300",
                    )}
                  >
                    {jobsTotalCount}
                  </span>
                )}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Task List or Embedded Recruitment Screens (구직자 / 채용정보) */}
      {isEmbeddedJobSeekersView ? (
        <React.Suspense
          fallback={
            <div className="flex flex-col items-center justify-center py-20 text-neutral-500">
              <Loader2 size={36} className="animate-spin mb-3 text-blue-500" />
              <p className="text-sm font-medium">구직자 화면을 불러오는 중입니다...</p>
            </div>
          }
        >
          <ImmigrationTasksForeigners
            embedded
            profile={profile}
            rolePermissionsMap={rolePermissionsMap}
            onRegisterJobSeeker={() => {
              openNewJobSeekerTaskModal();
              return true;
            }}
            onEditLinkedTask={(taskId, options) => {
              const targetTask = tasks.find((t) => t.id === taskId);
              if (!targetTask) return false;
              handleOpenModal(
                targetTask,
                options?.readOnly ?? false,
                null,
                options?.initialTab || "jobSeeker",
              );
              return true;
            }}
          />
        </React.Suspense>
      ) : isEmbeddedJobsView ? (
        <React.Suspense
          fallback={
            <div className="flex flex-col items-center justify-center py-20 text-neutral-500">
              <Loader2 size={36} className="animate-spin mb-3 text-blue-500" />
              <p className="text-sm font-medium">채용정보 화면을 불러오는 중입니다...</p>
            </div>
          }
        >
          <ImmigrationTasksJobs
            embedded
            profile={profile}
            onTotalJobsCountChange={setJobsTotalCount}
          />
        </React.Suspense>
      ) : (
        <div className="space-y-4">
          {filteredTasks.map((task, tIdx) => {
            const normalizedStatus = normalizeTaskStatus(task.status);
            const stepIndex = Math.max(0, STATUS_STEPS.indexOf(normalizedStatus));

            const checkedRequirementGroupIds = (task.requirements || [])
              .filter((r) =>
                (task.checklistProgress?.requirements || []).includes(r.id),
              )
              .flatMap(
                (r) => [r.groupId, r.text.trim()].filter(Boolean) as string[],
              );

            const reqProgress = calculateProgress(
              task.requirements || [],
              task.checklistProgress?.requirements || [],
              checkedRequirementGroupIds,
            );
            const docProgress = calculateProgress(
              task.requiredDocuments || [],
              task.checklistProgress?.requiredDocuments || [],
              checkedRequirementGroupIds,
            );

            const renderProgressChip = (
              label: "요건" | "서류",
              percentage: number,
            ) => {
              const pct = Math.max(0, Math.min(100, Math.round(percentage)));
              if (pct >= 100) {
                return (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60 whitespace-nowrap">
                    <span className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                      <Check size={11} strokeWidth={3} />
                    </span>
                    <span>{label} 완료</span>
                  </span>
                );
              }

              const radius = 6;
              const circumference = 2 * Math.PI * radius;
              const dashOffset = circumference * (1 - pct / 100);

              return (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-neutral-50 text-neutral-700 border border-neutral-200 dark:bg-neutral-800/80 dark:text-neutral-200 dark:border-neutral-700 whitespace-nowrap tabular-nums">
                  <svg
                    width={16}
                    height={16}
                    viewBox="0 0 16 16"
                    className="-rotate-90 shrink-0"
                    aria-hidden="true"
                  >
                    <circle
                      cx={8}
                      cy={8}
                      r={radius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.2}
                      className="text-neutral-200 dark:text-neutral-700"
                    />
                    <circle
                      cx={8}
                      cy={8}
                      r={radius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      className={
                        label === "요건"
                          ? "text-blue-600 dark:text-blue-400"
                          : "text-emerald-500 dark:text-emerald-400"
                      }
                    />
                  </svg>
                  <span>
                    {label} {pct}%
                  </span>
                </span>
              );
            };

            return (
              <motion.div
                layout
                key={task.id ? `${task.id}-${tIdx}` : `task-${tIdx}`}
                onClick={() => handleOpenModal(task, true)}
                className={cn(
                  "bg-white dark:bg-neutral-900 p-4 sm:p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm hover:shadow-md transition-all group relative cursor-pointer",
                  task.isDeleted && "opacity-60 grayscale-[0.5]",
                )}
              >
                {task.isDeleted && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                    <div className="bg-rose-500/10 text-rose-600 px-4 py-2 rounded-full font-bold text-sm border border-rose-500/20 backdrop-blur-sm flex items-center gap-2 pointer-events-auto">
                      삭제된 업무
                      {canDeleteTask(task) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRestore(task.id);
                          }}
                          className="ml-1 p-1.5 hover:bg-rose-500/20 rounded-full transition-colors cursor-pointer"
                          title="복구하기"
                        >
                          <RotateCcw size={14} />
                        </button>
                      )}
                      {canDeleteTask(task) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteConfirmId(task.id);
                          }}
                          className="p-1.5 hover:bg-rose-500/20 rounded-full transition-colors text-rose-600 cursor-pointer"
                          title="영구 삭제하기"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-6">
                  {/* Basic Info */}
                  <div className="flex-[1.4] min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      {isTestRecord(task as any, testAccountUids) && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                          테스트
                        </span>
                      )}
                      {task.serialNumber && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                          {task.serialNumber}
                        </span>
                      )}
                      <span
                        className={cn(
                          "text-[10px] px-2 py-0.5 rounded-full font-bold uppercase",
                          task.isDeleted
                            ? "bg-neutral-100 text-neutral-400"
                            : STATUS_COLORS[normalizedStatus],
                        )}
                      >
                        {STATUS_LABELS[normalizedStatus]}
                      </span>
                      {task.customerType === "foreigner" && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                          외국인 {task.visaType && `(${task.visaType})`}
                        </span>
                      )}
                      {task.isJobSeeker &&
                        (() => {
                          const linkedSeeker = findLinkedJobSeekerForTask(task);
                          const seekerStatus = linkedSeeker?.status?.trim();
                          return (
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                              {seekerStatus ? `구직 · ${seekerStatus}` : "구직"}
                            </span>
                          );
                        })()}
                      <span className="text-xs text-neutral-400 dark:text-neutral-500 font-medium">
                        {normalizedStatus === "contract" ? "계약일" : "접수일"}:{" "}
                        {formatDate(
                          normalizedStatus === "contract"
                            ? task.contractDate
                            : task.receptionDate || task.contractDate,
                        )}
                      </span>
                    </div>

                    <h3
                      className={cn(
                        "text-lg font-bold truncate dark:text-white",
                        task.isDeleted && "line-through",
                      )}
                    >
                      {getWorkFieldLabel(task.type)}
                      {task.taskContent && (
                        <span className="text-sm font-normal text-neutral-500 dark:text-neutral-400 ml-2">
                          | {getTaskContentLabel(task.taskContent, task.customTaskContent)}
                        </span>
                      )}
                    </h3>

                    <div className="flex flex-col gap-1 mt-1.5">
                      <div className="text-neutral-900 dark:text-white flex items-center gap-2 min-w-0">
                        <User
                          size={16}
                          className="text-neutral-400 dark:text-neutral-500 shrink-0"
                        />
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenTaskPhotoPreview(task);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              e.stopPropagation();
                              handleOpenTaskPhotoPreview(task);
                            }
                          }}
                          className="inline-flex w-fit max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-0.5 min-w-0 cursor-pointer group/name"
                          title="프로필 사진 미리보기"
                        >
                          <span className="text-[21px] leading-snug font-extrabold group-hover/name:text-blue-600 dark:group-hover/name:text-blue-400 transition-colors whitespace-nowrap break-keep">
                            {getTaskCustomerDisplayName(task, customers)}
                          </span>
                          {task.customerNameKor &&
                            task.customerName &&
                            task.customerName.trim() !== task.customerNameKor.trim() && (
                              <span className="text-xs font-normal text-neutral-400 dark:text-neutral-500 group-hover/name:text-neutral-700 dark:group-hover/name:text-neutral-200 break-words">
                                ({task.customerName.trim()})
                              </span>
                            )}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 flex items-center gap-2">
                        <Phone
                          size={12}
                          className="text-neutral-400 dark:text-neutral-500 shrink-0"
                        />{" "}
                        {task.customerContact}
                      </p>
                      {task.customerType === "foreigner" && task.stayEndDate && (
                        <p className="text-[10px] text-amber-600 dark:text-amber-400 font-medium flex items-center gap-2 mt-0.5">
                          <Clock size={10} className="shrink-0" /> 체류만료:{" "}
                          {formatDate(task.stayEndDate)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Progress Bar & Chips */}
                  <div className="flex-1 min-w-0">
                    <div className="grid grid-cols-6 gap-[4px] w-full">
                      {STATUS_STEPS.map((step, i) => {
                        const isCompletedOrCurrent = i <= stepIndex;
                        const isCurrent = i === stepIndex;
                        return (
                          <div
                            key={`prog-step-${step}-${i}`}
                            className="flex flex-col items-center gap-1.5 min-w-0"
                          >
                            <span
                              title={STATUS_LABELS[step]}
                              className={cn(
                                "w-full text-center text-[10px] sm:text-[11px] leading-tight tracking-tighter sm:tracking-normal whitespace-nowrap truncate",
                                isCurrent
                                  ? "text-blue-600 dark:text-blue-400 font-extrabold"
                                  : "text-neutral-400 dark:text-neutral-500 font-medium",
                              )}
                            >
                              {STATUS_LABELS[step]}
                            </span>
                            <div
                              className={cn(
                                "w-full h-[8px] rounded-full transition-colors",
                                isCompletedOrCurrent
                                  ? "bg-blue-600 dark:bg-blue-500"
                                  : "bg-neutral-200 dark:bg-neutral-800",
                              )}
                            />
                          </div>
                        );
                      })}
                    </div>

                    {(reqProgress.total > 0 || docProgress.total > 0) && (
                      <div className="mt-6 grid grid-cols-2 items-center gap-2">
                        <div className="flex justify-center min-w-0">
                          {reqProgress.total > 0 &&
                            renderProgressChip("요건", reqProgress.percentage)}
                        </div>
                        <div className="flex justify-center min-w-0">
                          {docProgress.total > 0 &&
                            renderProgressChip("서류", docProgress.percentage)}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Payment Info */}
                  <div className="flex-1 bg-neutral-50 dark:bg-neutral-800/50 p-3 rounded-xl space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-neutral-500 dark:text-neutral-400">
                        총 수임료:
                      </span>
                      <span className="font-bold text-neutral-900 dark:text-neutral-100">
                        {formatCurrency(task.totalFee || 0)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-neutral-500 dark:text-neutral-400">
                        계약금:
                      </span>
                      <span
                        className={cn(
                          "font-bold",
                          task.isDownPaymentPaid
                            ? "text-green-600 dark:text-green-400"
                            : "text-red-500 dark:text-red-400",
                        )}
                      >
                        {formatCurrency(task.downPayment)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-neutral-500 dark:text-neutral-400">
                        잔금:
                      </span>
                      <span
                        className={cn(
                          "font-bold",
                          task.isBalancePaid
                            ? "text-green-600 dark:text-green-400"
                            : "text-red-500 dark:text-red-400",
                        )}
                      >
                        {formatCurrency(task.balance)}
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                    {canEditTask(task) && !task.isDeleted && (
                      <button
                        type="button"
                        onClick={() => handleOpenModal(task)}
                        className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-500 dark:text-neutral-400 cursor-pointer"
                        title="수정"
                        aria-label="수정"
                      >
                        <Edit2 size={18} />
                      </button>
                    )}
                    {canDeleteTask(task) && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(task.id)}
                        className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-red-500 dark:text-red-400 cursor-pointer"
                        title="삭제"
                        aria-label="삭제"
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Task Form Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div
            className={cn(
              "fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm",
              isModalFullScreen ? "p-0" : "p-4",
            )}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={cn(
                "bg-white dark:bg-neutral-900 flex flex-col shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 relative",
                isModalFullScreen
                  ? "w-screen h-[100dvh] max-w-none max-h-none rounded-none border-0"
                  : "w-full max-w-4xl max-h-[90vh] rounded-3xl",
              )}
            >
              <UploadLockOverlay
                open={isSaving}
                hasFiles={saveHasFiles}
                progress={saveUploadProgress}
              />
              <div className="shrink-0 px-4 sm:px-6 py-4 sm:py-5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-2 sm:gap-3">
                <h3 className="text-lg sm:text-xl font-bold dark:text-white flex items-center gap-2 sm:gap-3 min-w-0 flex-wrap">
                  <span className="truncate">
                    {isReadOnly
                      ? "업무 정보 상세"
                      : selectedTask
                        ? "업무 정보 수정"
                        : "신규 업무 등록"}
                  </span>
                  {formData.serialNumber && (
                    <span className="text-xs px-2 py-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 rounded-lg font-mono shrink-0">
                      {formData.serialNumber}
                    </span>
                  )}
                </h3>
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  {isReadOnly &&
                    selectedTask &&
                    !formData.isDeleted &&
                    canEditTask(selectedTask) && (
                      <button
                        type="button"
                        onClick={() => setIsReadOnly(false)}
                        title="수정하기"
                        aria-label="수정하기"
                        className="w-10 h-10 flex items-center justify-center bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors shrink-0 cursor-pointer"
                      >
                        <Pencil size={18} />
                      </button>
                    )}
                  {selectedTask && canUseTaskDocuments(selectedTask) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setBatchInitialSelectedKeys(null);
                          setIsBatchDocumentModalOpen(true);
                        }}
                        title="서류 작성"
                        aria-label="서류 작성"
                        className="w-10 h-10 flex items-center justify-center bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors shrink-0 cursor-pointer"
                      >
                        <Files size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsContractModalOpen(true)}
                        title="위임계약서 작성"
                        aria-label="위임계약서 작성"
                        className="w-10 h-10 flex items-center justify-center bg-indigo-50 text-indigo-600 dark:bg-indigo-900/20 dark:text-indigo-400 rounded-xl hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors shrink-0 cursor-pointer"
                      >
                        <FileSignature size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedTask && onNavigateToLogs) {
                            onNavigateToLogs(selectedTask.id);
                            setIsModalOpen(false);
                          } else {
                            setToast({
                              message:
                                "업무처리부 탭으로 이동하여 작성해주세요.",
                              type: "info",
                            });
                          }
                        }}
                        title="업무처리부 작성"
                        aria-label="업무처리부 작성"
                        className="w-10 h-10 flex items-center justify-center bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors shrink-0 cursor-pointer"
                      >
                        <ClipboardList size={18} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsModalFullScreen((prev) => !prev)}
                    title={isModalFullScreen ? "원래 크기" : "전체화면"}
                    aria-label={isModalFullScreen ? "원래 크기" : "전체화면"}
                    className="w-10 h-10 flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full text-neutral-500 dark:text-neutral-400 transition-colors shrink-0 cursor-pointer"
                  >
                    {isModalFullScreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={isSaving}
                    title="닫기"
                    aria-label="닫기"
                    className="w-10 h-10 flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 cursor-pointer"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
              <form
                noValidate
                onSubmit={handleSubmit}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className="flex flex-col flex-1 min-h-0 overflow-hidden relative"
              >
                {isDragging && !isReadOnly && (
                  <div className="absolute inset-0 z-50 bg-blue-500/10 backdrop-blur-[2px] border-2 border-dashed border-blue-500 m-2 rounded-3xl flex flex-col items-center justify-center pointer-events-none">
                    <div className="bg-white dark:bg-neutral-900 p-4 rounded-full shadow-xl mb-4">
                      <Plus
                        size={32}
                        className="text-blue-500 animate-bounce"
                      />
                    </div>
                    <p className="text-lg font-bold text-blue-600 dark:text-blue-400">
                      여기에 파일을 드롭하여 업로드
                    </p>
                    <p className="text-sm text-blue-500/70">
                      최대 1GB까지 지원
                    </p>
                  </div>
                )}

                <div
                  ref={modalScrollContainerRef}
                  className="flex-1 overflow-y-auto p-6 space-y-5"
                >
                {formData.isDeleted && (
                  <div className="bg-rose-50 dark:bg-rose-900/20 border border-rose-100 dark:border-rose-800 p-4 rounded-2xl flex items-center gap-3 text-rose-600 dark:text-rose-400">
                    <AlertCircle size={20} />
                    <p className="text-sm font-bold">
                      이 업무는 삭제 처리되어 수정이 불가능합니다.
                    </p>
                  </div>
                )}

                {/* ① 고객 (항상 펼쳐짐) */}
                {(() => {
                  const customerSummary = [
                    formData.customerType === "foreigner" ? "외국인" : "내국인",
                    formData.customerName?.trim(),
                    formData.customerContact?.trim(),
                    formData.customerType === "foreigner" ? formData.visaType?.trim() : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const linkedCust = formData.customerId
                    ? customers.find((c) => c.id === formData.customerId)
                    : undefined;
                  const hasSignature = !!(
                    linkedCust?.activeSignature?.fileId ||
                    (formData as any).activeSignature?.fileId
                  );
                  const sigVersion =
                    linkedCust?.activeSignature?.version ||
                    (formData as any).activeSignature?.version;
                  const linkedInputBg = formData.customerId
                    ? "bg-blue-50/40 dark:bg-blue-950/20"
                    : "bg-neutral-50 dark:bg-neutral-800";
                  const linkedForeignerInputBg = formData.customerId
                    ? "bg-blue-50/40 dark:bg-blue-950/20"
                    : "bg-white dark:bg-neutral-800";

                  return (
                    <div className="rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
                      <div className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800">
                        <div className="flex items-center gap-3 min-w-0">
                          <h4 className="text-sm font-bold text-blue-600 dark:text-blue-400 flex items-center gap-2 shrink-0">
                            <User size={18} /> 고객
                          </h4>
                          <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                            {customerSummary || "미입력"}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                          {formData.customerType === "foreigner" && (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(formData.isJobSeeker)}
                              disabled={isSaving || formData.isDeleted || isReadOnly}
                              onClick={() => handleToggleJobSeeker(!formData.isJobSeeker)}
                              className={cn(
                                "flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all disabled:opacity-60 disabled:cursor-not-allowed",
                                formData.isJobSeeker
                                  ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300"
                                  : "bg-neutral-50 dark:bg-neutral-800/70 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800",
                              )}
                            >
                              <span
                                className={cn(
                                  "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors",
                                  formData.isJobSeeker
                                    ? "bg-indigo-600 dark:bg-indigo-500"
                                    : "bg-neutral-300 dark:bg-neutral-600",
                                )}
                              >
                                <span
                                  className={cn(
                                    "inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform",
                                    formData.isJobSeeker ? "translate-x-3.5" : "translate-x-0.5",
                                  )}
                                />
                              </span>
                              <span>구직자 등록</span>
                            </button>
                          )}

                          <div
                            id="task-field-customerType"
                            className={cn(
                              "flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl",
                              requiredFieldErrors.customerType && "ring-2 ring-red-500",
                            )}
                          >
                            <button
                              type="button"
                              disabled={isSaving || formData.isDeleted || isReadOnly}
                              onClick={() => {
                                clearRequiredError("customerType");
                                setFormData((prev) => ({
                                  ...prev,
                                  customerType: "domestic",
                                  ...(!selectedTask ? { isJobSeeker: false } : {}),
                                }));
                                if (activeFormTab === "jobSeeker") {
                                  setActiveFormTab("task");
                                }
                                setIsJobSeekerNewlyAdded(false);
                              }}
                              className={cn(
                                "px-3.5 py-1 text-xs font-bold rounded-lg transition-all disabled:opacity-60 disabled:cursor-not-allowed",
                                formData.customerType === "domestic"
                                  ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                                  : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200",
                              )}
                            >
                              내국인
                            </button>
                            <button
                              type="button"
                              disabled={isSaving || formData.isDeleted || isReadOnly}
                              onClick={() => {
                                clearRequiredError("customerType");
                                setFormData((prev) => ({
                                  ...prev,
                                  customerType: "foreigner",
                                }));
                              }}
                              className={cn(
                                "px-3.5 py-1 text-xs font-bold rounded-lg transition-all disabled:opacity-60 disabled:cursor-not-allowed",
                                formData.customerType === "foreigner"
                                  ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                                  : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200",
                              )}
                            >
                              외국인
                            </button>
                          </div>
                        </div>
                      </div>

                      <div
                        className={cn(
                          "px-5 pb-5 pt-4 space-y-5",
                          (formData.isDeleted || isReadOnly) && "opacity-95",
                        )}
                      >
                          {/* 기존 고객 연결됨 상태 바 */}
                          {formData.customerId && (
                            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-800/60">
                              <div className="flex items-center gap-2 text-xs font-bold text-blue-700 dark:text-blue-300 min-w-0">
                                <span className="inline-flex items-center justify-center p-1 rounded-md text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 shrink-0">
                                  <UserCheck size={13} />
                                </span>
                                <span className="truncate">
                                  기존 고객 연결됨{linkedCust?.name ? ` · ${linkedCust.name}` : ""}
                                </span>
                                <span className="hidden sm:inline text-[11px] font-medium text-blue-600/70 dark:text-blue-400/70">
                                  (불러온 고객 정보가 표시됩니다)
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {formData.customerType !== "foreigner" && (
                                  <button
                                    type="button"
                                    disabled={isSaving || isReadOnly || formData.isDeleted}
                                    onClick={() => setIsCustomerSignatureModalOpen(true)}
                                    title={
                                      hasSignature
                                        ? `전자서명 등록됨 (v${sigVersion || 1}) - 클릭하여 QR 서명 새로받기/확인`
                                        : "전자서명 없음 - 클릭하여 QR 서명 요청"
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                                      hasSignature
                                        ? "text-purple-600 bg-purple-50 dark:text-purple-400 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800 hover:bg-purple-100 dark:hover:bg-purple-900/50"
                                        : "text-neutral-600 bg-white dark:text-neutral-300 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700"
                                    }`}
                                  >
                                    <PenTool size={12} /> 전자서명
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isSaving || isReadOnly || formData.isDeleted}
                                  onClick={() => {
                                    setFormData((prev) => ({
                                      ...prev,
                                      customerId: undefined,
                                    }));
                                    setIsNewCustomerSelected(false);
                                    setCustomerCandidates([]);
                                    setToast({
                                      message: "고객 연결이 해제되었습니다. 새로운 검색이 가능합니다.",
                                      type: "info",
                                    });
                                  }}
                                  title="고객 연결 해제"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-red-600 bg-red-50 dark:text-red-400 dark:bg-red-950/40 border border-red-200 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Unlink size={12} /> 연결 해제
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving || isReadOnly || formData.isDeleted}
                                  onClick={() => {
                                    setFormData((prev) => ({
                                      ...prev,
                                      customerId: undefined,
                                    }));
                                    setIsNewCustomerSelected(false);
                                    setCustomerCandidates([]);
                                    setToast({
                                      message: "다른 고객을 찾기 위해 검색을 재시작합니다.",
                                      type: "info",
                                    });
                                  }}
                                  title="다른 고객 찾기"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-blue-600 bg-white dark:text-blue-400 dark:bg-neutral-800 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-900/40 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <UserSearch size={12} /> 다른 고객 찾기
                                </button>
                              </div>
                            </div>
                          )}

                          {/* 항상 표시되는 고객 기본/핵심 항목 */}
                          <fieldset
                            disabled={isSaving || isReadOnly || formData.isDeleted}
                            className={cn(
                              "space-y-5",
                              isSaving && "pointer-events-none select-none",
                            )}
                          >
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                              {/* 성명(영문) / 고객명 - 넓게 배치, 라벨에 버튼 없음 */}
                              <div className="space-y-1.5 relative md:col-span-2">
                                <label
                                  htmlFor="task-field-customerName"
                                  className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center gap-1 min-h-[20px]"
                                >
                                  {formData.customerType === "foreigner" ? "성명(영문)" : "고객명"}{" "}
                                  <span className="text-red-500">*</span>
                                </label>
                                <div className="relative">
                                  <User
                                    className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600"
                                    size={16}
                                  />
                                  <input
                                    id="task-field-customerName"
                                    required
                                    type="text"
                                    disabled={formData.isDeleted || isReadOnly}
                                    className={cn(
                                      "w-full pl-10 pr-4 py-3 border rounded-2xl focus:ring-2 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                      linkedInputBg,
                                      requiredFieldErrors.customerName
                                        ? "border-red-400 dark:border-red-500 focus:ring-red-500"
                                        : "border-neutral-100 dark:border-neutral-700 focus:ring-blue-500",
                                    )}
                                    placeholder=""
                                    value={formData.customerName || ""}
                                    onChange={(e) => {
                                      if (e.target.value.trim()) clearRequiredError("customerName");
                                      setFormData({
                                        ...formData,
                                        customerName: e.target.value,
                                      });
                                    }}
                                  />
                                </div>

                                {loading && formData.customerName && formData.customerBirthDate && (
                                  <div className="absolute z-50 left-0 right-0 mt-2 p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl shadow-xl flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 font-medium">
                                    <div className="w-3.5 h-3.5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                                    <span>고객정보를 불러오는 중입니다.</span>
                                  </div>
                                )}

                                {customerCandidates.length > 1 && !isNewCustomerSelected && (
                                  <div className="absolute z-50 left-0 right-0 mt-2 p-4 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl shadow-xl space-y-3">
                                    <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5 leading-snug">
                                      <AlertCircle size={14} className="shrink-0" />
                                      일치하는 고객이 {customerCandidates.length}명 검색되었습니다. 대상을 선택해 주세요:
                                    </p>
                                    <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                                      {customerCandidates.map((cand, candIdx) => (
                                        <button
                                          key={cand.id ? `cand-${cand.id}-${candIdx}` : `cand-${candIdx}`}
                                          type="button"
                                          onClick={() => handleSelectCandidate(cand)}
                                          className="w-full flex items-center justify-between p-2.5 text-left text-xs rounded-xl bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-900/60 dark:hover:bg-neutral-900 border border-neutral-100 dark:border-neutral-800 transition-colors"
                                        >
                                          <div>
                                            <span className="font-bold text-neutral-800 dark:text-neutral-200">{cand.name}</span>
                                            <span className="ml-2 text-neutral-400">{cand.birthDate}</span>
                                            {cand.nationality && (
                                              <span className="ml-2 px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400 rounded-md font-medium text-[10px]">
                                                {cand.nationality}
                                              </span>
                                            )}
                                            {cand.contact && (
                                              <span className="ml-2 px-1.5 py-0.5 bg-neutral-100 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 rounded-md font-medium text-[10px] border border-neutral-200 dark:border-neutral-800">
                                                {maskContact(cand.contact)}
                                              </span>
                                            )}
                                          </div>
                                          <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold hover:underline">
                                            연결하기 →
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                    <div className="flex justify-end pt-1">
                                      <button
                                        type="button"
                                        onClick={handleSelectNewCustomer}
                                        className="px-3 py-1.5 text-xs font-bold text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
                                      >
                                        새로운 고객으로 등록
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {/* Hidden passport upload input */}
                                <input
                                  type="file"
                                  id="passport-upload-input"
                                  accept="image/jpeg, image/png, image/webp, application/pdf"
                                  className="hidden"
                                  onChange={(e) => {
                                    if (e.target.files && e.target.files[0]) {
                                      handlePassportFileSelected(e.target.files[0]);
                                    }
                                    e.target.value = "";
                                  }}
                                />

                                {passportFile && (
                                  <div
                                    className="mt-2 flex flex-col gap-2"
                                    onDragOver={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const dropped = e.dataTransfer?.files?.[0];
                                      if (dropped) {
                                        handlePassportFileSelected(dropped);
                                      }
                                    }}
                                  >
                                    <div className="flex flex-col gap-1.5">
                                      <div className="flex items-center justify-between p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-sm">
                                        <div className="flex items-center gap-2 overflow-hidden">
                                          <FileText size={14} className="text-blue-500 shrink-0" />
                                          <span
                                            className="text-xs text-neutral-700 dark:text-neutral-200 truncate max-w-[200px] font-medium cursor-pointer hover:text-blue-500 transition-colors"
                                            title="클릭하여 미리보기"
                                            onClick={() => {
                                              const items = buildTaskCustomerPreviewItems();
                                              openCustomerDocumentPreview(items, "pending-passport");
                                            }}
                                          >
                                            여권: {passportFile.name}
                                          </span>
                                          <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">
                                            저장 대기
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                          {isOcrAnalyzing && (
                                            <span className="text-[11px] font-bold text-neutral-400 bg-neutral-100 dark:text-neutral-500 dark:bg-neutral-800 px-2 py-1 rounded">
                                              인식 중...
                                            </span>
                                          )}
                                          {ocrResult && !isOcrAnalyzing && (
                                            <button
                                              type="button"
                                              onClick={() => setShowOcrReview(true)}
                                              className="text-[11px] font-bold transition-colors px-2 py-1 rounded text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 bg-blue-50 dark:bg-blue-950/30 cursor-pointer"
                                            >
                                              결과 보기
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => document.getElementById("passport-upload-input")?.click()}
                                            className="text-[11px] font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors cursor-pointer"
                                          >
                                            변경
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handlePassportFileSelected(null)}
                                            className="text-[11px] font-bold text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 transition-colors cursor-pointer"
                                          >
                                            삭제
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>

                              {/* 성명(한글) + 우측 여권/등록증/전자서명 버튼 (외국인일 때) */}
                              {formData.customerType === "foreigner" && (
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 min-h-[24px] ml-1">
                                    <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                                      성명(한글)
                                    </label>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {!isReadOnly && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => document.getElementById("passport-upload-input")?.click()}
                                            onDragOver={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                            }}
                                            onDrop={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              const dropped = e.dataTransfer?.files?.[0];
                                              if (dropped) {
                                                handlePassportFileSelected(dropped);
                                              }
                                            }}
                                            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium transition-all cursor-pointer ${passportFile || formData.linkedDocuments?.passport ? "text-emerald-600 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-900/20 hover:bg-emerald-100/50 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800" : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-neutral-200/80 dark:border-neutral-700"}`}
                                            aria-pressed={!!passportFile || !!formData.linkedDocuments?.passport}
                                            title={passportFile || formData.linkedDocuments?.passport ? "여권 연결됨 (파일 선택 또는 끌어놓기)" : "여권 선택 또는 끌어놓기"}
                                          >
                                            <Plus size={11} /> {passportFile || formData.linkedDocuments?.passport ? "여권 연결됨" : "여권"}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setShowResidenceCardModal(true)}
                                            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium transition-all cursor-pointer ${formData.linkedDocuments?.alien_registration_card ? "text-emerald-600 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-900/20 hover:bg-emerald-100/50 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800" : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-neutral-200/80 dark:border-neutral-700"}`}
                                            title={formData.linkedDocuments?.alien_registration_card ? "등록증 연결됨" : "등록증 추가"}
                                          >
                                            <Plus size={11} /> {formData.linkedDocuments?.alien_registration_card ? "등록증 연결됨" : "등록증"}
                                          </button>
                                        </>
                                      )}
                                      {formData.customerId && (
                                        <button
                                          type="button"
                                          onClick={() => setIsCustomerSignatureModalOpen(true)}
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
                                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors shrink-0 cursor-pointer ${
                                            hasSignature
                                              ? "text-purple-600 bg-purple-50 dark:text-purple-400 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800 hover:bg-purple-100 dark:hover:bg-purple-900/50"
                                              : "text-neutral-500 bg-neutral-100 dark:text-neutral-400 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 hover:text-neutral-700 dark:hover:text-neutral-200"
                                          }`}
                                        >
                                          <PenTool size={11} /> 전자서명
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="relative">
                                    <User
                                      className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600"
                                      size={16}
                                    />
                                    <input
                                      type="text"
                                      disabled={formData.isDeleted || isReadOnly}
                                      className={cn(
                                        "w-full pl-10 pr-4 py-3 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                        linkedInputBg,
                                      )}
                                      placeholder=""
                                      value={formData.customerNameKor || ""}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          customerNameKor: e.target.value,
                                        })
                                      }
                                    />
                                  </div>
                                </div>
                              )}

                              {/* 고객 연락처 */}
                              <div className="space-y-1.5">
                                <label
                                  htmlFor="task-field-customerContact"
                                  className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center gap-1 min-h-[24px]"
                                >
                                  고객 연락처
                                  {!formData.isJobSeeker && <span className="text-red-500">*</span>}
                                </label>
                                <div className="relative">
                                  <Phone
                                    className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600"
                                    size={16}
                                  />
                                  <input
                                    id="task-field-customerContact"
                                    required={!formData.isJobSeeker}
                                    type="text"
                                    disabled={formData.isDeleted || isReadOnly}
                                    className={cn(
                                      "w-full pl-10 pr-4 py-3 border rounded-2xl focus:ring-2 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                      linkedInputBg,
                                      requiredFieldErrors.customerContact
                                        ? "border-red-400 dark:border-red-500 focus:ring-red-500"
                                        : "border-neutral-100 dark:border-neutral-700 focus:ring-blue-500",
                                    )}
                                    placeholder=""
                                    value={formData.customerContact || ""}
                                    onChange={(e) => {
                                      if (e.target.value.trim()) clearRequiredError("customerContact");
                                      setFormData({
                                        ...formData,
                                        customerContact: formatPhoneNumber(
                                          e.target.value,
                                        ),
                                      });
                                    }}
                                  />
                                </div>
                              </div>

                              {/* 생년월일 + 성별 */}
                              <div className={cn("grid grid-cols-2 gap-4", formData.customerType === "foreigner" && "md:col-span-2")}>
                                <div className="space-y-1.5">
                                  <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">
                                    생년월일
                                  </label>
                                  <div className="relative">
                                    <Baby
                                      className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600 z-10"
                                      size={16}
                                    />
                                    <DatePicker
                                      selected={parseDate(formData.customerBirthDate)}
                                      onChange={(date) =>
                                        setFormData({
                                          ...formData,
                                          customerBirthDate: date
                                            ? format(date, "yyyy-MM-dd")
                                            : "",
                                        })
                                      }
                                      disabled={formData.isDeleted || isReadOnly}
                                      dateFormat="yyyy-MM-dd"
                                      locale="ko"
                                      placeholderText="날짜 선택"
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      yearDropdownItemNumber={100}
                                      scrollableYearDropdown
                                      className={cn(
                                        "w-full pl-10 pr-4 py-3 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                        linkedInputBg,
                                      )}
                                    />
                                  </div>
                                </div>

                                <div className="space-y-1.5">
                                  <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">
                                    성별
                                  </label>
                                  <div
                                    className={cn(
                                      "flex gap-2 p-1 border border-neutral-100 dark:border-neutral-700 rounded-2xl h-[50px]",
                                      linkedInputBg,
                                      (formData.isDeleted || isReadOnly) &&
                                        "pointer-events-none opacity-80",
                                    )}
                                  >
                                    <button
                                      type="button"
                                      disabled={formData.isDeleted || isReadOnly}
                                      onClick={() => {
                                        markSharedKeysTouched(["gender"]);
                                        setFormData({
                                          ...formData,
                                          customerGender: "male",
                                        });
                                      }}
                                      className={cn(
                                        "flex-1 text-sm font-bold rounded-xl transition-all",
                                        formData.customerGender === "male"
                                          ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                                          : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300",
                                      )}
                                    >
                                      남성
                                    </button>
                                    <button
                                      type="button"
                                      disabled={formData.isDeleted || isReadOnly}
                                      onClick={() => {
                                        markSharedKeysTouched(["gender"]);
                                        setFormData({
                                          ...formData,
                                          customerGender: "female",
                                        });
                                      }}
                                      className={cn(
                                        "flex-1 text-sm font-bold rounded-xl transition-all",
                                        formData.customerGender === "female"
                                          ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                                          : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300",
                                      )}
                                    >
                                      여성
                                    </button>
                                  </div>
                                </div>
                              </div>

                              {/* 외국인 핵심 체류 정보 (항상 표시) */}
                              {formData.customerType === "foreigner" && (
                                <motion.div
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: "auto" }}
                                  className="md:col-span-2 foreigner-stay-info-container grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4"
                                >
                                  <div className="md:col-span-2 flex items-center justify-between">
                                    <div className="foreigner-stay-info-title">
                                      <span className="foreigner-stay-info-bullet">●</span>
                                      외국인 체류 정보
                                    </div>
                                  </div>

                                  <div
                                    className={cn(
                                      "grid gap-3",
                                      !nationalities.some(
                                        (n) => n.name === (formData.nationality || ""),
                                      ) && formData.nationality !== ""
                                        ? "grid-cols-2"
                                        : "grid-cols-1",
                                    )}
                                  >
                                    <div className="space-y-1.5">
                                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                                        <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                          국적
                                        </label>
                                        {nationalities.find(
                                          (n) =>
                                            n.name === (formData.nationality || ""),
                                        )?.isTuberculosisRisk && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (badgeDescriptions['tuberculosisDescription']) {
                                                setSelectedDescriptionModal({
                                                  title: '결핵진단서',
                                                  content: badgeDescriptions['tuberculosisDescription']
                                                });
                                              }
                                            }}
                                            className="cursor-pointer bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal inline-block transition-colors hover:bg-emerald-200 dark:hover:bg-emerald-900/50"
                                          >
                                            결핵진단서
                                          </button>
                                        )}
                                        {nationalities.find(
                                          (n) =>
                                            n.name === (formData.nationality || ""),
                                        )?.isHighRisk && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (badgeDescriptions['highRiskDescription']) {
                                                setSelectedDescriptionModal({
                                                  title: '불법체류 다발국가',
                                                  content: badgeDescriptions['highRiskDescription']
                                                });
                                              }
                                            }}
                                            className="cursor-pointer bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal inline-block transition-colors hover:bg-red-200 dark:hover:bg-red-900/50"
                                          >
                                            불법체류 다발국가
                                          </button>
                                        )}
                                        {nationalities.find(
                                          (n) =>
                                            n.name === (formData.nationality || ""),
                                        )?.isApostille && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (badgeDescriptions['apostilleDescription']) {
                                                setSelectedDescriptionModal({
                                                  title: '아포스티유',
                                                  content: badgeDescriptions['apostilleDescription']
                                                });
                                              }
                                            }}
                                            className="cursor-pointer bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal inline-block transition-colors hover:bg-purple-200 dark:hover:bg-purple-900/50"
                                          >
                                            아포스티유 국가
                                          </button>
                                        )}
                                      </div>
                                      <SearchableSelect
                                        options={[
                                          ...nationalities.map((n) => ({
                                            value: n.name,
                                            label: n.englishName
                                              ? `${n.name}(${n.englishName})`
                                              : n.name,
                                            id: n.id,
                                          })),
                                          { value: "기타", label: "기타" },
                                        ]}
                                        value={
                                          nationalities.some(
                                            (n) =>
                                              n.name === (formData.nationality || ""),
                                          )
                                            ? formData.nationality || ""
                                            : formData.nationality
                                              ? "기타"
                                              : ""
                                        }
                                        onChange={(val, selectedOption) => {
                                          handleNationalityChange(val, selectedOption);
                                        }}
                                        disabled={formData.isDeleted || isReadOnly}
                                        placeholder="국적 검색 또는 선택"
                                      />
                                    </div>
                                    {!nationalities.some(
                                      (n) => n.name === (formData.nationality || ""),
                                    ) &&
                                      formData.nationality !== "" && (
                                        <div className="space-y-1.5">
                                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1 opacity-0 hidden md:block">
                                            국적 입력
                                          </label>
                                          <input
                                            type="text"
                                            disabled={formData.isDeleted || isReadOnly}
                                            className={cn(
                                              "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                              linkedForeignerInputBg,
                                            )}
                                            value={
                                              formData.nationality === "기타"
                                                ? ""
                                                : formData.nationality || ""
                                            }
                                            onChange={(e) =>
                                              setFormData((prev) => ({
                                                ...prev,
                                                nationality: e.target.value,
                                                nationalityId: undefined,
                                              }))
                                            }
                                            placeholder="국적 입력"
                                          />
                                        </div>
                                      )}
                                  </div>

                                  <div className="space-y-1.5">
                                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                      외국인등록번호
                                    </label>
                                    <input
                                      type="text"
                                      disabled={formData.isDeleted || isReadOnly}
                                      className={cn(
                                        "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                        linkedForeignerInputBg,
                                      )}
                                      value={formData.registrationNumber || ""}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          registrationNumber: formatRegistrationNumber(
                                            e.target.value,
                                          ),
                                        })
                                      }
                                    />
                                  </div>

                                  <div className="space-y-1.5">
                                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                      여권번호
                                    </label>
                                    <input
                                      type="text"
                                      disabled={formData.isDeleted || isReadOnly}
                                      className={cn(
                                        "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                        linkedForeignerInputBg,
                                      )}
                                      value={formData.passportNumber || ""}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          passportNumber: e.target.value,
                                        })
                                      }
                                    />
                                  </div>

                                  <div className="space-y-1.5">
                                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                      체류기간 만료일
                                    </label>
                                    <div className="w-full">
                                      <DatePicker
                                        selected={parseDate(formData.stayEndDate)}
                                        onChange={(date) =>
                                          setFormData({
                                            ...formData,
                                            stayEndDate: date
                                              ? format(date, "yyyy-MM-dd")
                                              : "",
                                          })
                                        }
                                        disabled={formData.isDeleted || isReadOnly}
                                        dateFormat="yyyy-MM-dd"
                                        locale="ko"
                                        showYearDropdown
                                        showMonthDropdown
                                        dropdownMode="select"
                                        yearDropdownItemNumber={100}
                                        scrollableYearDropdown
                                        className={cn(
                                          "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                          linkedForeignerInputBg,
                                        )}
                                        placeholderText="만료일자"
                                      />
                                    </div>
                                  </div>

                                  <div className="space-y-1.5 md:col-span-2">
                                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                      체류자격 (VISA)
                                    </label>
                                    <SearchableSelect
                                      prioritizeMatches
                                      commitOnSelect
                                      options={visaTypes.map((v) => ({
                                        value: v.code,
                                        label: v.name,
                                        description: v.description,
                                      }))}
                                      value={formData.visaType || ""}
                                      onChange={(val) => requestVisaChange("current", val)}
                                      disabled={formData.isDeleted || isReadOnly}
                                      placeholder="체류자격 검색 또는 입력"
                                    />
                                    {formData.visaType &&
                                      (() => {
                                        const selectedVisa = visaTypes.find(
                                          (v) => v.code === formData.visaType,
                                        );
                                        return (
                                          <div className="mt-2 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                                            <div className="flex items-center justify-between gap-2">
                                              <div className="flex items-center gap-2">
                                                <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                                                  {selectedVisa?.name ||
                                                    "직접 입력한 체류자격"}
                                                </p>
                                                {(selectedVisa?.activityScope ||
                                                  selectedVisa?.applicablePersons ||
                                                  selectedVisa?.description) && (
                                                  <span title="설명 보기">
                                                    <Info
                                                      size={14}
                                                      className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity"
                                                      onClick={() =>
                                                        setSelectedDescriptionModal({
                                                          title: selectedVisa.name,
                                                          content:
                                                            formatVisaInfoModal(
                                                              selectedVisa,
                                                            ),
                                                        })
                                                      }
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
                                                  <span
                                                    className={cn(
                                                      "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                                      selectedVisa.stayType === "short"
                                                        ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                                        : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                                                    )}
                                                  >
                                                    {selectedVisa.stayType === "short"
                                                      ? "단기"
                                                      : "장기"}
                                                  </span>
                                                </div>
                                              )}
                                            </div>
                                            {selectedVisa &&
                                              formatVisaCardContent(selectedVisa) && (
                                                <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50">
                                                  <DetailDescriptionRenderer
                                                    content={formatVisaCardContent(
                                                      selectedVisa,
                                                    )}
                                                    compact
                                                    className="text-amber-700 dark:text-amber-400 prose-strong:text-current"
                                                  />
                                                </div>
                                              )}
                                          </div>
                                        );
                                      })()}
                                  </div>
                                </motion.div>
                              )}
                            </div>
                          </fieldset>

                          {/* 신원보증인 버튼 (읽기 전용 상세에서도 조회 가능하도록 fieldset 밖 배치) */}
                          {formData.customerType === "foreigner" && (
                            <div className="flex gap-3">
                              <button
                                type="button"
                                disabled={isSaving || formData.isDeleted}
                                onClick={() => setIsIdentityGuarantorModalOpen(true)}
                                className="flex-1 py-2.5 bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 rounded-xl text-sm font-bold hover:bg-amber-200 dark:hover:bg-amber-900/50 transition-colors disabled:opacity-50"
                              >
                                신원보증인 {isReadOnly ? "조회" : "입력"}
                              </button>
                            </div>
                          )}

                          {/* 추가 정보 더보기 토글 버튼 (읽기 전용에서도 클릭 가능) */}
                          <button
                            type="button"
                            onClick={() => setShowMoreCustomerInfo((prev) => !prev)}
                            className="w-full py-2.5 border-2 border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl text-neutral-500 dark:text-neutral-400 text-xs font-bold hover:border-blue-400 hover:text-blue-600 dark:hover:border-blue-500 dark:hover:text-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-900/10 transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span>
                              {showMoreCustomerInfo ? "추가 정보 접기" : "추가 정보 더보기"}
                            </span>
                            <ChevronDown
                              size={15}
                              className={cn(
                                "transition-transform",
                                showMoreCustomerInfo && "rotate-180",
                              )}
                            />
                          </button>

                          {/* 추가 정보 영역 (이메일, 계좌, 주소, 외국인 부가항목) */}
                          {showMoreCustomerInfo && (
                            <fieldset
                              disabled={isSaving || isReadOnly || formData.isDeleted}
                              className={cn(
                                "space-y-4 pt-2 border-t border-neutral-100 dark:border-neutral-800",
                                isSaving && "pointer-events-none select-none",
                              )}
                            >
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                                <div className="space-y-1.5">
                                  <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">
                                    고객 이메일
                                  </label>
                                  <div className="relative">
                                    <Mail
                                      className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600"
                                      size={16}
                                    />
                                    <input
                                      type="email"
                                      disabled={formData.isDeleted || isReadOnly}
                                      className={cn(
                                        "w-full pl-10 pr-4 py-3 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                        linkedInputBg,
                                      )}
                                      placeholder=""
                                      value={formData.customerEmail || ""}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          customerEmail: e.target.value,
                                        })
                                      }
                                    />
                                  </div>
                                </div>

                                <div className="space-y-1.5">
                                  <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">
                                    계좌정보 (은행 / 계좌번호)
                                  </label>
                                  <div className="flex gap-2">
                                    <input
                                      type="text"
                                      disabled={formData.isDeleted || isReadOnly}
                                      className={cn(
                                        "w-1/3 py-3 px-4 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                        linkedInputBg,
                                      )}
                                      value={formData.bankName || ""}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          bankName: e.target.value,
                                        })
                                      }
                                      placeholder="은행"
                                    />
                                    <input
                                      type="text"
                                      disabled={formData.isDeleted || isReadOnly}
                                      className={cn(
                                        "flex-1 py-3 px-4 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                        linkedInputBg,
                                      )}
                                      value={formData.accountNumber || ""}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          accountNumber: e.target.value,
                                        })
                                      }
                                      placeholder="계좌번호"
                                    />
                                  </div>
                                </div>

                                <div className="space-y-1.5 md:col-span-2">
                                  <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">
                                    주소
                                  </label>
                                  <div className="flex gap-2">
                                    <input
                                      type="text"
                                      className={cn(
                                        "w-24 p-3 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all dark:text-white",
                                        linkedInputBg,
                                      )}
                                      placeholder="우편번호"
                                      value={formData.customerPostalCode || ""}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          customerPostalCode: e.target.value,
                                        })
                                      }
                                      readOnly
                                    />
                                    <div className="relative flex-1">
                                      <MapPin
                                        className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600"
                                        size={16}
                                      />
                                      <input
                                        type="text"
                                        disabled={formData.isDeleted || isReadOnly}
                                        className={cn(
                                          "w-full pl-10 pr-4 py-3 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                          linkedInputBg,
                                        )}
                                        placeholder="도로명 주소 또는 지번 주소"
                                        value={formData.customerAddress || ""}
                                        onChange={(e) =>
                                          setFormData({
                                            ...formData,
                                            customerAddress: e.target.value,
                                          })
                                        }
                                      />
                                    </div>
                                    <button
                                      type="button"
                                      disabled={formData.isDeleted || isReadOnly}
                                      onClick={() => setIsPostcodeOpen(true)}
                                      className="px-4 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all text-sm whitespace-nowrap disabled:opacity-50"
                                    >
                                      주소 검색
                                    </button>
                                  </div>
                                  <div className="relative mt-2">
                                    <input
                                      type="text"
                                      disabled={formData.isDeleted || isReadOnly}
                                      className={cn(
                                        "w-full px-4 py-3 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70",
                                        linkedInputBg,
                                      )}
                                      placeholder="상세 주소 입력"
                                      value={formData.customerAddressDetail || ""}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          customerAddressDetail: e.target.value,
                                        })
                                      }
                                    />
                                  </div>
                                </div>

                                {formData.customerType === "foreigner" && (
                                  <div className="md:col-span-2 foreigner-stay-info-container grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                                    <div className="space-y-1.5">
                                      <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                        직업
                                      </label>
                                      <input
                                        type="text"
                                        disabled={formData.isDeleted || isReadOnly}
                                        className={cn(
                                          "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                          linkedForeignerInputBg,
                                        )}
                                        value={formData.job || ""}
                                        onChange={(e) =>
                                          setFormData({
                                            ...formData,
                                            job: e.target.value,
                                          })
                                        }
                                        placeholder="예: 회사원, 학생 등"
                                      />
                                    </div>

                                    <div className="space-y-1.5">
                                      <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                        근무처
                                      </label>
                                      <input
                                        type="text"
                                        disabled={formData.isDeleted || isReadOnly}
                                        className={cn(
                                          "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                          linkedForeignerInputBg,
                                        )}
                                        value={formData.workplace || ""}
                                        onChange={(e) =>
                                          setFormData({
                                            ...formData,
                                            workplace: e.target.value,
                                          })
                                        }
                                        placeholder="회사명"
                                      />
                                    </div>

                                    <div className="space-y-1.5">
                                      <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                        연 소득금액
                                      </label>
                                      <div className="relative">
                                        <input
                                          type="text"
                                          disabled={formData.isDeleted || isReadOnly}
                                          className={cn(
                                            "w-full p-3 pr-12 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                            linkedForeignerInputBg,
                                          )}
                                          value={
                                            formData.annualIncome
                                              ? Number(
                                                  formData.annualIncome,
                                                ).toLocaleString()
                                              : ""
                                          }
                                          onChange={(e) => {
                                            const val = e.target.value.replace(
                                              /[^\d]/g,
                                              "",
                                            );
                                            setFormData({
                                              ...formData,
                                              annualIncome: val,
                                            });
                                          }}
                                          placeholder="금액 입력"
                                        />
                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none">
                                          만원
                                        </span>
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                      <div className="space-y-1.5">
                                        <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                          재학 여부
                                        </label>
                                        <div className="relative">
                                          <select
                                            disabled={formData.isDeleted || isReadOnly}
                                            className={cn(
                                              "w-full p-3 pr-10 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70 appearance-none",
                                              linkedForeignerInputBg,
                                            )}
                                            value={formData.schoolStatus || "none"}
                                            onChange={(e) =>
                                              setFormData({
                                                ...formData,
                                                schoolStatus: e.target.value as any,
                                              })
                                            }
                                          >
                                            <option value="none">재학 아님</option>
                                            <option value="preschool">미취학</option>
                                            <option value="elementary">초등학교</option>
                                            <option value="middle">중학교</option>
                                            <option value="high">고등학교</option>
                                          </select>
                                          <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-neutral-400">
                                            <ChevronDown className="w-4 h-4" />
                                          </div>
                                        </div>
                                      </div>
                                      {["elementary", "middle", "high"].includes(
                                        formData.schoolStatus || "none",
                                      ) ? (
                                        <div className="space-y-1.5">
                                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                            학교 종류
                                          </label>
                                          <div
                                            className={cn(
                                              "flex gap-2 p-1 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl h-[50px]",
                                              (formData.isDeleted || isReadOnly) &&
                                                "pointer-events-none opacity-50 bg-neutral-100 dark:bg-neutral-900",
                                            )}
                                          >
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setFormData({
                                                  ...formData,
                                                  schoolType: "accredited",
                                                })
                                              }
                                              className={cn(
                                                "flex-1 text-[10px] font-bold rounded-lg transition-all",
                                                formData.schoolType === "accredited"
                                                  ? "bg-amber-100 text-amber-700 shadow-sm"
                                                  : "text-neutral-400 hover:text-neutral-600",
                                              )}
                                            >
                                              인가
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setFormData({
                                                  ...formData,
                                                  schoolType: "non-accredited",
                                                })
                                              }
                                              className={cn(
                                                "flex-1 text-[10px] font-bold rounded-lg transition-all text-center leading-tight",
                                                formData.schoolType === "non-accredited"
                                                  ? "bg-amber-100 text-amber-700 shadow-sm"
                                                  : "text-neutral-400 hover:text-neutral-600",
                                              )}
                                            >
                                              비인가,
                                              <br />
                                              대안학교
                                            </button>
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="hidden md:block"></div>
                                      )}
                                    </div>

                                    {["elementary", "middle", "high"].includes(
                                      formData.schoolStatus || "none",
                                    ) && (
                                      <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="space-y-1.5">
                                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                            학교명
                                          </label>
                                          <input
                                            type="text"
                                            disabled={
                                              formData.isDeleted ||
                                              isReadOnly ||
                                              formData.schoolStatus === "none"
                                            }
                                            className={cn(
                                              "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-50 disabled:bg-neutral-100 dark:disabled:bg-neutral-900",
                                              linkedForeignerInputBg,
                                            )}
                                            value={
                                              formData.schoolStatus === "none"
                                                ? ""
                                                : formData.schoolName || ""
                                            }
                                            onChange={(e) =>
                                              setFormData({
                                                ...formData,
                                                schoolName: e.target.value,
                                              })
                                            }
                                            placeholder="학교명"
                                          />
                                        </div>
                                        <div className="space-y-1.5">
                                          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                            학교 전화번호
                                          </label>
                                          <input
                                            type="text"
                                            disabled={
                                              formData.isDeleted ||
                                              isReadOnly ||
                                              formData.schoolStatus === "none"
                                            }
                                            className={cn(
                                              "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-50 disabled:bg-neutral-100 dark:disabled:bg-neutral-900",
                                              linkedForeignerInputBg,
                                            )}
                                            value={
                                              formData.schoolStatus === "none"
                                                ? ""
                                                : formData.schoolPhoneNumber || ""
                                            }
                                            onChange={(e) =>
                                              setFormData({
                                                ...formData,
                                                schoolPhoneNumber: e.target.value,
                                              })
                                            }
                                            placeholder="숫자만 입력"
                                          />
                                        </div>
                                      </div>
                                    )}

                                    <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4">
                                      <div className="space-y-1.5">
                                        <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                          여권 발급일자
                                        </label>
                                        <div className="w-full">
                                          <DatePicker
                                            selected={parseDate(
                                              formData.passportIssueDate,
                                            )}
                                            onChange={(date) =>
                                              setFormData({
                                                ...formData,
                                                passportIssueDate: date
                                                  ? format(date, "yyyy-MM-dd")
                                                  : "",
                                              })
                                            }
                                            disabled={formData.isDeleted || isReadOnly}
                                            dateFormat="yyyy-MM-dd"
                                            locale="ko"
                                            showYearDropdown
                                            showMonthDropdown
                                            dropdownMode="select"
                                            yearDropdownItemNumber={100}
                                            scrollableYearDropdown
                                            className={cn(
                                              "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                              linkedForeignerInputBg,
                                            )}
                                            placeholderText="발급일자"
                                          />
                                        </div>
                                      </div>
                                      <div className="space-y-1.5">
                                        <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                          여권 유효기간
                                        </label>
                                        <div className="w-full">
                                          <DatePicker
                                            selected={parseDate(
                                              formData.passportExpiryDate,
                                            )}
                                            onChange={(date) =>
                                              setFormData({
                                                ...formData,
                                                passportExpiryDate: date
                                                  ? format(date, "yyyy-MM-dd")
                                                  : "",
                                              })
                                            }
                                            disabled={formData.isDeleted || isReadOnly}
                                            dateFormat="yyyy-MM-dd"
                                            locale="ko"
                                            showYearDropdown
                                            showMonthDropdown
                                            dropdownMode="select"
                                            yearDropdownItemNumber={100}
                                            scrollableYearDropdown
                                            className={cn(
                                              "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                              linkedForeignerInputBg,
                                            )}
                                            placeholderText="만료일자"
                                          />
                                        </div>
                                      </div>
                                      <div className="space-y-1.5">
                                        <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
                                          체류기간 시작일
                                        </label>
                                        <div className="w-full">
                                          <DatePicker
                                            selected={parseDate(formData.stayStartDate)}
                                            onChange={(date) =>
                                              setFormData({
                                                ...formData,
                                                stayStartDate: date
                                                  ? format(date, "yyyy-MM-dd")
                                                  : "",
                                              })
                                            }
                                            disabled={formData.isDeleted || isReadOnly}
                                            dateFormat="yyyy-MM-dd"
                                            locale="ko"
                                            showYearDropdown
                                            showMonthDropdown
                                            dropdownMode="select"
                                            yearDropdownItemNumber={100}
                                            scrollableYearDropdown
                                            className={cn(
                                              "w-full p-3 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm dark:text-white disabled:opacity-70",
                                              linkedForeignerInputBg,
                                            )}
                                            placeholderText="시작일자"
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </fieldset>
                          )}
                      </div>
                    </div>
                  );
                })()}

                {/* Unified 4-Tab Bar (Always clickable even in read-only detail view) */}
                {(() => {
                  const showJobSeekerTab =
                    formData.customerType === "foreigner" && Boolean(formData.isJobSeeker);
                  const canShowValidationDot = !isReadOnly && !formData.isDeleted;
                  const hasSeekerMissingRequired =
                    canShowValidationDot &&
                    showJobSeekerTab &&
                    ((seekerFormData as any).itemizedFees || []).some(
                      (item: any) =>
                        item.feeType === "EXPENSE" &&
                        item._isNewExpense &&
                        (!item.expensePayerType ||
                          (item.expensePayerType === "EMPLOYEE" && !item.expensePayerId)),
                    );
                  const hasTaskMissingRequired =
                    canShowValidationDot &&
                    (!(formData.assignedStaffId || "").trim() ||
                      !(formData.type || "").trim() ||
                      (formData.status === "preparation" && !formData.submissionDeadline) ||
                      (isOtherTaskContent(formData.taskContent) &&
                        !(formData.customTaskContent || "").trim()) ||
                      (formData.additionalTasks || []).some(
                        (st) =>
                          isOtherTaskContent(st.taskContent) &&
                          !(st.customTaskContent || "").trim(),
                      ));
                  const hasFeeMissingRequired =
                    canShowValidationDot &&
                    ((formData.itemizedFees || []).some(
                      (item: any) => !(item.label || "").trim(),
                    ) ||
                      (formData.itemizedFees || []).some(
                        (item: any) =>
                          item.feeType === "EXPENSE" &&
                          item._isNewExpense &&
                          (!item.expensePayerType ||
                            (item.expensePayerType === "EMPLOYEE" && !item.expensePayerId)),
                      ));
                  const hasScheduleMissingRequired = false;

                  const seekerPointsScore =
                    canUsePointsCalc && seekerTabPointsSummary
                      ? seekerTabPointsSummary.totalScore
                      : null;
                  const feeItemCount = (formData.itemizedFees || []).length;
                  const scheduleItemCount = (formData.schedules || []).length;

                  return (
                    <>
                      <div ref={tabBarAnchorRef} className="h-0 !mb-0" aria-hidden="true" />
                      <div className="sticky -top-6 !mt-0 z-20 -mx-6 px-6 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-1.5 pt-2 overflow-x-auto">
                      {showJobSeekerTab && (
                        <button
                          type="button"
                          onClick={() => handleSelectFormTab("jobSeeker")}
                          className={cn(
                            "relative px-4 py-2.5 text-sm font-bold rounded-t-xl border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0",
                            activeFormTab === "jobSeeker"
                              ? "border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-indigo-50/60 dark:bg-indigo-950/30"
                              : "border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/50",
                          )}
                        >
                          <UserSearch size={15} />
                          <span>구직 정보</span>
                          {seekerPointsScore !== null && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 leading-none">
                              계산 {seekerPointsScore}점
                            </span>
                          )}
                          {hasSeekerMissingRequired && (
                            <span
                              className="w-2 h-2 rounded-full bg-red-500 inline-block"
                              title="필수 입력 항목을 확인해주세요"
                            />
                          )}
                          {isJobSeekerNewlyAdded && activeFormTab !== "jobSeeker" && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-indigo-600 text-white leading-none">
                              새로 추가됨
                            </span>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleSelectFormTab("task")}
                        className={cn(
                          "relative px-4 py-2.5 text-sm font-bold rounded-t-xl border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0",
                          activeFormTab === "task"
                            ? "border-blue-600 text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-950/30"
                            : "border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/50",
                        )}
                      >
                        <Briefcase size={15} />
                        <span>업무</span>
                        {hasTaskMissingRequired && (
                          <span
                            className="w-2 h-2 rounded-full bg-red-500 inline-block"
                            title="필수 입력 항목을 확인해주세요"
                          />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectFormTab("fee")}
                        className={cn(
                          "relative px-4 py-2.5 text-sm font-bold rounded-t-xl border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0",
                          activeFormTab === "fee"
                            ? "border-blue-600 text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-950/30"
                            : "border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/50",
                        )}
                      >
                        <Coins size={15} />
                        <span>수임료</span>
                        {feeItemCount > 0 && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 leading-none">
                            {feeItemCount}
                          </span>
                        )}
                        {hasFeeMissingRequired && (
                          <span
                            className="w-2 h-2 rounded-full bg-red-500 inline-block"
                            title="필수 입력 항목을 확인해주세요"
                          />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectFormTab("schedule")}
                        className={cn(
                          "relative px-4 py-2.5 text-sm font-bold rounded-t-xl border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0",
                          activeFormTab === "schedule"
                            ? "border-blue-600 text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-950/30"
                            : "border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/50",
                        )}
                      >
                        <Calendar size={15} />
                        <span>주요 일정</span>
                        {scheduleItemCount > 0 && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 leading-none">
                            {scheduleItemCount}
                          </span>
                        )}
                        {hasScheduleMissingRequired && (
                          <span
                            className="w-2 h-2 rounded-full bg-red-500 inline-block"
                            title="필수 입력 항목을 확인해주세요"
                          />
                        )}
                      </button>
                      </div>
                    </>
                  );
                })()}

                {/* [구직 정보] Tab Panel */}
                {formData.customerType === "foreigner" &&
                  formData.isJobSeeker && (
                    <div
                      className={cn(
                        "space-y-6 animate-fadeIn",
                        activeFormTab !== "jobSeeker" && "hidden",
                      )}
                    >
                      {canUsePointsCalc && seekerTabPointsMatches.length > 0 && (
                        <div className="flex justify-end">
                          <PointsCalculatorTrigger
                            matches={seekerTabPointsMatches}
                            variant="button"
                            summaryText={seekerTabPointsSummary?.summaryText}
                            onSelect={(match) => openPointsCalcModal(match, true)}
                          />
                        </div>
                      )}
                      <ForeignJobSeekerFormFields
                        formData={seekerFormData}
                        setFormData={handleLinkedSeekerFormDataChange}
                        isViewMode={isReadOnly || isSaving || Boolean(formData.isDeleted)}
                        isReadOnly={isReadOnly || isSaving || Boolean(formData.isDeleted)}
                        isEmbedded={true}
                        hideSharedPersonFields={false}
                        linkedFieldNames={LINKED_SEEKER_FIELD_NAMES}
                        showCustomerSelect={true}
                        onExternalCustomerSelect={handleSelectCustomerFromSeekerForm}
                        linkedPostalCode={formData.customerPostalCode || ""}
                        linkedTaskContent={formData.taskContent || ""}
                        linkedTargetVisaType={formData.targetVisaType || ""}
                        seekerTypes={seekerStatusConfig.seekerTypes}
                        onSeekerStatusChange={handleSeekerStatusChange}
                        onDownPaymentDateChange={handleDownPaymentDateChange}
                        customers={customers}
                        onCustomerSelect={() => {}}
                        profilePhotoFile={profilePhotoFile}
                        setProfilePhotoFile={setProfilePhotoFile}
                        passportFile={passportFile}
                        setPassportFile={handlePassportFileSelected}
                        arcFile={arcFile}
                        setArcFile={setArcFile}
                        checklistFile={checklistFile}
                        setChecklistFile={setChecklistFile}
                        additionalFiles={additionalFiles}
                        setAdditionalFiles={setAdditionalFiles}
                        existingFiles={seekerExistingFiles}
                        deletingFileId={deletingSeekerFileId}
                        handleDeleteSingleFile={handleDeleteSeekerFile}
                        isDriveConnected={true}
                        isSyncingDrive={isSyncingDrive}
                        handleDriveSync={handleDriveSync}
                        uploadStatusMsg=""
                        onOpenPostcode={(target: any) => {
                          setPostcodeTarget(target);
                          setIsPostcodeOpen(true);
                        }}
                        onOpenChecklistOcr={() => setIsChecklistOcrModalOpen(true)}
                      />
                    </div>
                  )}

                {/* [업무] Tab Panel */}
                <div
                  className={cn(
                    "space-y-4",
                    activeFormTab !== "task" && "hidden",
                  )}
                >
                    {/* ② 업무 */}
                    {(() => {
                      const assignedStaffName =
                        staff.find((s) => s.uid === formData.assignedStaffId)?.displayName || "";
                      const taskSummary = [
                        STATUS_LABELS[normalizeTaskStatus(formData.status, "consultation")],
                        formData.type,
                        formData.taskContent
                          ? getTaskContentLabel(formData.taskContent, formData.customTaskContent)
                          : "",
                        assignedStaffName,
                      ]
                        .filter(Boolean)
                        .join(" · ");

                      return (
                        <div className="rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
                          <div className="w-full px-5 py-3.5 flex items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800">
                            <div className="flex items-center gap-3 min-w-0">
                              <h4 className="text-sm font-bold text-blue-600 dark:text-blue-400 flex items-center gap-2 shrink-0">
                                <Briefcase size={16} /> 업무
                              </h4>
                              <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                {taskSummary || "미입력"}
                              </span>
                            </div>
                          </div>

                          <div className="px-5 pb-5 pt-4 space-y-4">
                              <fieldset
                                disabled={isSaving || isReadOnly || formData.isDeleted}
                                className={cn(
                                  "space-y-4",
                                  isSaving && "pointer-events-none select-none",
                                  (formData.isDeleted || isReadOnly) && "opacity-90",
                                )}
                              >
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                  <div className="space-y-1">
                                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                      현재 상태
                                    </label>
                                    <div className="flex gap-2">
                                      <select
                                        disabled={formData.isDeleted || isReadOnly}
                                        className="flex-1 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white disabled:opacity-70"
                                        value={normalizeTaskStatus(formData.status, "consultation")}
                                        onChange={(e) => handleTaskStatusChange(e.target.value)}
                                      >
                                        {STATUS_STEPS.map((s, sIdx) => (
                                          <option key={`form-status-${s}-${sIdx}`} value={s}>
                                            {STATUS_LABELS[s]}
                                          </option>
                                        ))}
                                      </select>
                                      {formData.status !== "consultation" && (
                                        <div className="relative flex-1">
                                          <Calendar
                                            className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600 z-10"
                                            size={14}
                                          />
                                          <DatePicker
                                            selected={parseDate(formData.contractDate)}
                                            onChange={(date) =>
                                              setFormData({
                                                ...formData,
                                                contractDate: date
                                                  ? format(date, "yyyy-MM-dd")
                                                  : "",
                                              })
                                            }
                                            disabled={
                                              formData.isDeleted ||
                                              isReadOnly ||
                                              [
                                                "preparation",
                                                "submission",
                                                "supplement",
                                                "completion",
                                              ].includes(formData.status || "consultation")
                                            }
                                            dateFormat="yyyy-MM-dd"
                                            locale="ko"
                                            showYearDropdown
                                            showMonthDropdown
                                            dropdownMode="select"
                                            yearDropdownItemNumber={100}
                                            scrollableYearDropdown
                                            className={cn(
                                              "w-full pl-9 pr-3 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm dark:text-white",
                                              (formData.isDeleted ||
                                                isReadOnly ||
                                                [
                                                  "preparation",
                                                  "submission",
                                                  "supplement",
                                                  "completion",
                                                ].includes(
                                                  formData.status || "consultation",
                                                )) &&
                                                "opacity-60 cursor-not-allowed",
                                            )}
                                          />
                                          <div className="absolute -top-2 left-2 bg-white dark:bg-neutral-900 px-1 text-[9px] font-bold text-blue-500 dark:text-blue-400 uppercase tracking-tighter z-10">
                                            계약일
                                          </div>
                                        </div>
                                      )}
                                      {formData.status === "preparation" && (
                                        <div id="task-field-submissionDeadline" className="relative flex-1">
                                          <Calendar
                                            className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600 z-10"
                                            size={14}
                                          />
                                          <DatePicker
                                            selected={parseDate(
                                              formData.submissionDeadline,
                                            )}
                                            onChange={(date) => {
                                              if (date) clearRequiredError("submissionDeadline");
                                              setFormData({
                                                ...formData,
                                                submissionDeadline: date
                                                  ? format(date, "yyyy-MM-dd")
                                                  : "",
                                              });
                                            }}
                                            disabled={formData.isDeleted || isReadOnly}
                                            dateFormat="yyyy-MM-dd"
                                            locale="ko"
                                            placeholderText="제출마감일 선택"
                                            showYearDropdown
                                            showMonthDropdown
                                            dropdownMode="select"
                                            yearDropdownItemNumber={100}
                                            scrollableYearDropdown
                                            className={cn(
                                              "w-full pl-9 pr-3 py-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl focus:ring-2 outline-none text-sm dark:text-white disabled:opacity-70",
                                              requiredFieldErrors.submissionDeadline
                                                ? "border border-red-400 dark:border-red-500 focus:ring-red-500"
                                                : "border border-transparent focus:ring-blue-500",
                                            )}
                                          />
                                          <div className="absolute -top-2 left-2 bg-white dark:bg-neutral-900 px-1 text-[9px] font-bold text-rose-500 dark:text-rose-400 uppercase tracking-tighter z-10">
                                            제출마감일 <span className="text-red-500">*</span>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="space-y-1 md:col-span-1">
                                    <label
                                      htmlFor="task-field-assignedStaffId"
                                      className="text-xs font-bold text-neutral-500 dark:text-neutral-400"
                                    >
                                      담당자 및 이관 <span className="text-red-500">*</span>
                                    </label>
                                    <div className="flex flex-col gap-2">
                                      <select
                                        id="task-field-assignedStaffId"
                                        disabled={
                                          (profile.role !== "admin" &&
                                            profile.role !== "manager") ||
                                          isReadOnly
                                        }
                                        className={cn(
                                          "w-full p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl focus:ring-2 outline-none dark:text-white disabled:opacity-70",
                                          requiredFieldErrors.assignedStaffId
                                            ? "border border-red-400 dark:border-red-500 focus:ring-red-500"
                                            : "border border-transparent focus:ring-blue-500",
                                        )}
                                        value={formData.assignedStaffId || ""}
                                        onChange={(e) => {
                                          if (e.target.value) clearRequiredError("assignedStaffId");
                                          setFormData({
                                            ...formData,
                                            assignedStaffId: e.target.value,
                                          });
                                        }}
                                      >
                                        {staff.map((s, sIdx) => (
                                          <option key={`staff-${s.uid || sIdx}-${sIdx}`} value={s.uid}>
                                            {s.displayName}
                                          </option>
                                        ))}
                                      </select>

                                      {selectedTask &&
                                        !["admin", "manager"].includes(profile.role) &&
                                        formData.assignedStaffId === profile.uid &&
                                        !isReadOnly && (
                                          <div className="flex flex-col gap-2 w-full p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl mt-2">
                                            <span className="text-[10px] font-bold text-neutral-400 uppercase">
                                              이관 요청
                                            </span>
                                            <select
                                              className="w-full bg-white dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-lg px-2 py-2 text-xs outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white"
                                              value={selectedTransferStaffId}
                                              onChange={(e) =>
                                                setSelectedTransferStaffId(e.target.value)
                                              }
                                            >
                                              <option value="">이관할 직원 선택</option>
                                              {staff
                                                .filter((s) => s.uid !== profile.uid)
                                                .map((s, sIdx) => (
                                                  <option key={`trans-staff-${s.uid || sIdx}-${sIdx}`} value={s.uid}>
                                                    {s.displayName}
                                                  </option>
                                                ))}
                                            </select>
                                            <div className="flex gap-2">
                                              <input
                                                type="text"
                                                placeholder="이관 사유"
                                                className="flex-1 bg-white dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-lg px-2 py-2 text-xs outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white"
                                                value={transferMessage}
                                                onChange={(e) =>
                                                  setTransferMessage(e.target.value)
                                                }
                                              />
                                              <button
                                                type="button"
                                                onClick={handleTransferRequest}
                                                disabled={!selectedTransferStaffId}
                                                className="px-3 py-2 bg-indigo-600 text-white rounded-lg font-bold text-[10px] hover:bg-indigo-700 transition-colors disabled:opacity-50 whitespace-nowrap"
                                              >
                                                요청
                                              </button>
                                            </div>
                                          </div>
                                        )}
                                    </div>
                                  </div>
                                </div>
                                <div className="bg-white dark:bg-neutral-900 rounded-3xl border-2 border-indigo-100 dark:border-indigo-900/40 p-6 shadow-sm space-y-6 relative mt-6">
                                  {isE9Visa(formData.visaType) ? (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:items-center">
                                      <h4 className="text-sm font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-2 min-w-0">
                                        <Briefcase size={18} className="shrink-0" />{" "}
                                        {formData.type && formData.taskContent
                                          ? `[${formData.type}] ${getTaskContentLabel(formData.taskContent, formData.customTaskContent)}`
                                          : "본 업무"}
                                      </h4>
                                      <div className="min-w-0">
                                        <JobCenterJurisdictionField
                                          targetJobId={linkedJobCompanyInfo.targetJobId}
                                          targetJobCompany={
                                            linkedJobCompanyInfo.targetJobCompany
                                          }
                                          targetJobAddress={
                                            linkedJobCompanyInfo.targetJobAddress
                                          }
                                          targetJobLocation={
                                            linkedJobCompanyInfo.targetJobLocation
                                          }
                                          selectedJobCenterId={formData.jobCenterId}
                                          disabled={formData.isDeleted || isReadOnly}
                                          onChangeJobCenterId={(jobCenterId) =>
                                            setFormData((prev) => ({
                                              ...prev,
                                              jobCenterId,
                                            }))
                                          }
                                        />
                                      </div>
                                    </div>
                                  ) : (
                                    <h4 className="text-sm font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                                      <Briefcase size={18} />{" "}
                                      {formData.type && formData.taskContent
                                        ? `[${formData.type}] ${getTaskContentLabel(formData.taskContent, formData.customTaskContent)}`
                                        : "본 업무"}
                                    </h4>
                                  )}
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-1">
                                      <label
                                        htmlFor="task-field-type"
                                        className="text-xs font-bold text-neutral-500 dark:text-neutral-400"
                                      >
                                        업무 유형 <span className="text-red-500">*</span>
                                      </label>
                                      <select
                                        id="task-field-type"
                                        required
                                        disabled={formData.isDeleted || isReadOnly}
                                        className={cn(
                                          "w-full p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl focus:ring-2 outline-none dark:text-white disabled:opacity-70",
                                          requiredFieldErrors.type
                                            ? "border border-red-400 dark:border-red-500 focus:ring-red-500"
                                            : "border border-transparent focus:ring-indigo-500",
                                        )}
                                        value={formData.type || "출입국(VISA)"}
                                        onChange={(e) => {
                                          const newType = e.target.value as any;
                                          if (newType) clearRequiredError("type");
                                          let newSerial = formData.serialNumber;
                                          if (!selectedTask && newSerial) {
                                            const typeMap: Record<string, string> = {
                                              "출입국(VISA)": "0",
                                              인허가: "1",
                                              기업인증: "2",
                                              토지보상: "3",
                                              기타: "4",
                                            };
                                            const typeChar = typeMap[newType] || "4";
                                            newSerial =
                                              newSerial.substring(0, 6) +
                                              typeChar +
                                              newSerial.substring(7);
                                          }
                                          setOtherTaskContentErrors((prev) => ({
                                            ...prev,
                                            main: false,
                                          }));
                                          setFormData({
                                            ...formData,
                                            type: newType,
                                            taskContent: "",
                                            customTaskContent: "",
                                            serialNumber: newSerial,
                                          });
                                        }}
                                      >
                                        {WORK_FIELDS.map((field) => (
                                          <option key={`form-type-${field.id}`} value={field.taskType}>
                                            {field.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    {formData.type === "출입국(VISA)" && (
                                      <ImmigrationJurisdictionField
                                        customerAddress={formData.customerAddress}
                                        selectedOfficeId={formData.immigrationOfficeId}
                                        useWorkplaceAddress={
                                          useWorkplaceAddressForImmigration
                                        }
                                        targetJobId={linkedJobCompanyInfo.targetJobId}
                                        targetJobCompany={
                                          linkedJobCompanyInfo.targetJobCompany
                                        }
                                        targetJobAddress={
                                          linkedJobCompanyInfo.targetJobAddress
                                        }
                                        targetJobLocation={
                                          linkedJobCompanyInfo.targetJobLocation
                                        }
                                        currentWorkplace={
                                          linkedJobCompanyInfo.currentWorkplace
                                        }
                                        currentWorkplaceAddress={
                                          linkedJobCompanyInfo.currentWorkplaceAddress
                                        }
                                        eApplicationStatus={eApplicationDetails.status}
                                        eApplicationMethod={
                                          eApplicationDetails.applicationMethod
                                        }
                                        eApplicationDayPolicy={
                                          eApplicationDetails.dayOfWeekPolicy
                                        }
                                        applicantBirthDate={
                                          formData.customerBirthDate
                                        }
                                        applicantRegistrationNumber={
                                          formData.registrationNumber
                                        }
                                        disabled={formData.isDeleted || isReadOnly}
                                        onChangeOfficeId={(officeId) =>
                                          setFormData((prev) => ({
                                            ...prev,
                                            immigrationOfficeId: officeId,
                                          }))
                                        }
                                      />
                                    )}
                                  </div>

                                  {formData.type === "출입국(VISA)" && (
                                    <motion.div
                                      initial={{ opacity: 0, y: -10 }}
                                      animate={{ opacity: 1, y: 0 }}
                                      className={cn(
                                        "md:col-span-2 grid gap-4",
                                        formData.taskContent?.includes("체류자격 부여") ||
                                          formData.taskContent?.includes("체류자격 변경") ||
                                          formData.taskContent?.includes("체류자격 외 활동")
                                          ? "grid-cols-1 md:grid-cols-2"
                                          : "grid-cols-1",
                                      )}
                                    >
                                      <div className="space-y-1">
                                        <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                          업무 내용
                                        </label>
                                        <SearchableSelect
                                          options={allTaskContents
                                            .filter((content) => {
                                              if (isOtherTaskContent(content)) return true;
                                              if (
                                                content?.includes("체류자격 부여") ||
                                                content?.includes("체류자격 변경") ||
                                                content?.includes("체류자격 외 활동")
                                              ) {
                                                return taskChecklists.some(
                                                  (c) => c.taskContent === content,
                                                );
                                              }
                                              const checklist = findChecklistWithFallback(
                                                content,
                                                formData.visaType,
                                              );
                                              return !!checklist;
                                            })
                                            .map((content) => ({
                                              value: content,
                                              label: content,
                                            }))}
                                          value={formData.taskContent || ""}
                                          onChange={(val) => {
                                            const content = val;
                                            setOtherTaskContentErrors((prev) => ({
                                              ...prev,
                                              main: false,
                                            }));
                                            clearRequiredError("customTaskContent");

                                            if (isOtherTaskContent(content)) {
                                              setFormData({
                                                ...formData,
                                                taskContent: OTHER_TASK_CONTENT,
                                                customTaskContent: isOtherTaskContent(formData.taskContent)
                                                  ? formData.customTaskContent || ""
                                                  : "",
                                                requirements: [],
                                                requiredDocuments: [],
                                                checklistProgress: {
                                                  requirements: [],
                                                  requiredDocuments: [],
                                                },
                                              });
                                              return;
                                            }

                                            // 체류자격 부여/변경/외활동인 경우, 선택된 비자 코드와 일치하는 체크리스트를 찾음
                                            const visaCode =
                                              content?.includes("체류자격 부여") ||
                                              content?.includes("체류자격 변경") ||
                                              content?.includes("체류자격 외 활동")
                                                ? formData.targetVisaType
                                                : formData.visaType;

                                            const checklist = findChecklistWithFallback(
                                              content,
                                              visaCode,
                                            );

                                            const feeUpdate = calculateFeeUpdate(
                                              formData.taskContent,
                                              formData.visaType,
                                              formData.targetVisaType,
                                              formData.additionalTasks,
                                              content,
                                              formData.visaType,
                                              formData.targetVisaType,
                                              formData.additionalTasks,
                                              formData.totalFee,
                                              formData.downPayment
                                            );

                                            setFormData({
                                              ...formData,
                                              taskContent: content,
                                              customTaskContent: "",
                                              requirements: checklist
                                                ? normalizeChecklistItems(
                                                    checklist.requirements,
                                                  )
                                                : [],
                                              requiredDocuments: checklist
                                                ? normalizeChecklistItems(
                                                    checklist.requiredDocuments,
                                                  )
                                                : [],
                                              checklistProgress: {
                                                requirements: [],
                                                requiredDocuments: [],
                                              },
                                              ...feeUpdate,
                                            });
                                          }}
                                          disabled={formData.isDeleted || isReadOnly}
                                          placeholder="업무 내용 검색 또는 선택"
                                        />
                                        {isOtherTaskContent(formData.taskContent) && (
                                          <div className="pt-2 space-y-1">
                                            <div className="flex items-center justify-between">
                                              <label
                                                htmlFor="task-field-customTaskContent"
                                                className="text-xs font-bold text-neutral-500 dark:text-neutral-400"
                                              >
                                                업무 내용 직접 입력{" "}
                                                <span className="text-red-500">*</span>
                                              </label>
                                              <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                                                {(formData.customTaskContent || "").length}/100
                                              </span>
                                            </div>
                                            <input
                                              id="task-field-customTaskContent"
                                              type="text"
                                              maxLength={100}
                                              disabled={formData.isDeleted || isReadOnly}
                                              value={formData.customTaskContent || ""}
                                              onChange={(e) => {
                                                const nextVal = e.target.value;
                                                setFormData({
                                                  ...formData,
                                                  customTaskContent: nextVal,
                                                });
                                                if (nextVal.trim()) {
                                                  clearRequiredError("customTaskContent");
                                                  if (otherTaskContentErrors.main) {
                                                    setOtherTaskContentErrors((prev) => ({
                                                      ...prev,
                                                      main: false,
                                                    }));
                                                  }
                                                }
                                              }}
                                              placeholder="예: 출입국 사실증명 발급 대행"
                                              className={cn(
                                                "w-full p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl focus:ring-2 outline-none dark:text-white disabled:opacity-70 text-sm",
                                                otherTaskContentErrors.main || requiredFieldErrors.customTaskContent
                                                  ? "border border-red-400 dark:border-red-500 focus:ring-red-500"
                                                  : "border border-transparent focus:ring-indigo-500",
                                              )}
                                            />
                                            {(otherTaskContentErrors.main || requiredFieldErrors.customTaskContent) && (
                                              <p className="text-xs font-medium text-red-500 dark:text-red-400">
                                                기타 업무 내용을 입력해 주세요
                                              </p>
                                            )}
                                          </div>
                                        )}
                                      </div>

                          {(formData.taskContent?.includes("체류자격 부여") ||
                            formData.taskContent?.includes("체류자격 변경") ||
                            formData.taskContent?.includes(
                              "체류자격 외 활동",
                            )) && (
                            <div className="space-y-1">
                              <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                희망 체류자격
                              </label>
                              <SearchableSelect
                                prioritizeMatches
                                commitOnSelect
                                options={visaTypes.map((v) => ({
                                  value: v.code,
                                  label: v.name,
                                  description: v.description,
                                }))}
                                value={formData.targetVisaType || ""}
                                onChange={(val) => requestVisaChange("target", val)}
                                disabled={formData.isDeleted || isReadOnly}
                                placeholder="체류자격 검색 또는 입력"
                              />
                            </div>
                          )}

                          {(formData.taskContent?.includes("체류자격 부여") ||
                            formData.taskContent?.includes("체류자격 변경") ||
                            formData.taskContent?.includes(
                              "체류자격 외 활동",
                            )) &&
                            formData.targetVisaType &&
                            (() => {
                              const selectedVisa = visaTypes.find(
                                (v) => v.code === formData.targetVisaType,
                              );
                              return (
                                <div className="md:col-span-2 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                                        {selectedVisa?.name ||
                                          "직접 입력한 체류자격"}
                                      </p>
                                      {(selectedVisa?.activityScope ||
                                        selectedVisa?.applicablePersons ||
                                        selectedVisa?.description) && (
                                        <span title="설명 보기">
                                          <Info
                                            size={14}
                                            className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity"
                                            onClick={() =>
                                              setSelectedDescriptionModal({
                                                title: selectedVisa.name,
                                                content:
                                                  formatVisaInfoModal(
                                                    selectedVisa,
                                                  ),
                                              })
                                            }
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
                                        <span
                                          className={cn(
                                            "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                            selectedVisa.stayType === "short"
                                              ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                              : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                                          )}
                                        >
                                          {selectedVisa.stayType === "short"
                                            ? "단기"
                                            : "장기"}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                  {selectedVisa &&
                                    formatVisaCardContent(selectedVisa) && (
                                      <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50">
                                        <DetailDescriptionRenderer
                                          content={formatVisaCardContent(
                                            selectedVisa,
                                          )}
                                          compact
                                          className="text-amber-700 dark:text-amber-400 prose-strong:text-current"
                                        />
                                      </div>
                                    )}
                                </div>
                              );
                            })()}

                          {formData.taskContent ===
                            "체류기간 연장허가 (Extension of Stay)" &&
                            (() => {
                              const checklist = findChecklistWithFallback(
                                formData.taskContent || "",
                                formData.visaType || "",
                              );
                              if (!checklist?.maxExtensionPeriod) return null;
                              return (
                                <div className="md:col-span-2 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-100 dark:border-blue-800/50">
                                  <p className="text-xs font-bold text-blue-800 dark:text-blue-400 flex items-center gap-2">
                                    <Info size={14} /> 최대 연장기간:{" "}
                                    {checklist.maxExtensionPeriod}
                                  </p>
                                </div>
                              );
                            })()}

                          {(() => {
                            if (isOtherTaskContent(formData.taskContent)) {
                              return (
                                <>
                                  <div className="md:col-span-2 px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700 text-xs text-neutral-600 dark:text-neutral-300 flex items-center gap-2">
                                    <Info size={14} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
                                    <span>기타 업무는 요건·제출서류가 자동으로 나오지 않습니다</span>
                                  </div>
                                  {renderExtendedChecklist(
                                    formData.requirements,
                                    formData.requiredDocuments,
                                    formData.checklistProgress,
                                    (updatedProgress) => {
                                      setFormData({
                                        ...formData,
                                        checklistProgress: updatedProgress,
                                      });
                                      if (isReadOnly && selectedTask) {
                                        updateDoc(doc(db, "tasks", selectedTask.id), {
                                          checklistProgress: updatedProgress,
                                        });
                                      }
                                    },
                                    formData.isDeleted || false,
                                    null,
                                  )}
                                </>
                              );
                            }

                            const mainEffectiveVisa = resolveChecklistVisaCode(
                              formData.taskContent,
                              formData.visaType,
                              formData.targetVisaType,
                            );
                            const mainResolution = resolveChecklistWithMeta(
                              taskChecklists,
                              formData.taskContent || "",
                              mainEffectiveVisa,
                              visaTypes,
                            );
                            const hasSavedItems =
                              (formData.requirements?.length || 0) > 0 ||
                              (formData.requiredDocuments?.length || 0) > 0;
                            const mainPointsMatches = canUsePointsCalc
                              ? findPointsCalculatorsForTask(
                                  pointsCalculators,
                                  formData.taskContent || "",
                                  mainEffectiveVisa,
                                )
                              : [];
                            const mainPointsTrigger =
                              mainPointsMatches.length > 0 ? (
                                <PointsCalculatorTrigger
                                  matches={mainPointsMatches}
                                  variant="icon"
                                  onSelect={(match) =>
                                    openPointsCalcModal(match, Boolean(formData.isJobSeeker))
                                  }
                                />
                              ) : null;
                            const hasRenderedChecklistBox =
                              (formData.requirements?.length || 0) > 0 ||
                              (formData.requiredDocuments?.length || 0) > 0;
                            return (
                              <>
                                {mainResolution.isFallback && (
                                  <div className="md:col-span-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/80 dark:border-amber-800/50 text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex flex-wrap items-center gap-2">
                                    <Info size={13} className="shrink-0 text-amber-600 dark:text-amber-400" />
                                    <span>
                                      선택 체류자격:{" "}
                                      <strong className="font-bold">
                                        {mainResolution.requestedVisaCode}
                                      </strong>
                                    </span>
                                    <span className="text-amber-400 dark:text-amber-600">|</span>
                                    <span>
                                      적용 기준:{" "}
                                      <strong className="font-bold">
                                        {mainResolution.appliedVisaCode} 공통 체크리스트
                                      </strong>
                                    </span>
                                  </div>
                                )}
                                {!mainResolution.checklist &&
                                  mainResolution.status === "fallback_blocked" &&
                                  !hasSavedItems && (
                                    <div className="md:col-span-2 px-3 py-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2 [word-break:keep-all]">
                                      <Info size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                      <span>
                                        선택하신 체류자격(
                                        <strong>
                                          {mainResolution.requestedVisaCode}
                                        </strong>
                                        )은 <strong>{formData.taskContent}</strong>{" "}
                                        업무에 대해 상위 체크리스트 자동 적용 제외로
                                        설정되어 있습니다.
                                      </span>
                                    </div>
                                  )}
                                {!hasRenderedChecklistBox && mainPointsTrigger && (
                                  <div className="md:col-span-2 flex items-center justify-end">
                                    {mainPointsTrigger}
                                  </div>
                                )}
                                {renderExtendedChecklist(
                                  formData.requirements,
                                  formData.requiredDocuments,
                                  formData.checklistProgress,
                                  (updatedProgress) => {
                                    setFormData({
                                      ...formData,
                                      checklistProgress: updatedProgress,
                                    });
                                    if (isReadOnly && selectedTask) {
                                      updateDoc(doc(db, "tasks", selectedTask.id), {
                                        checklistProgress: updatedProgress,
                                      });
                                    }
                                  },
                                  formData.isDeleted || false,
                                  mainResolution.checklist,
                                  mainPointsTrigger,
                                )}
                              </>
                            );
                          })()}
                        </motion.div>
                      )}
                      <div className="grid grid-cols-1 gap-4">
                        <div className="space-y-1 md:col-span-2">
                          <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                            그 밖에 처리에 필요한 사항
                          </label>
                          <textarea
                            disabled={formData.isDeleted || isReadOnly}
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none min-h-[100px] resize-none dark:text-white disabled:opacity-70"
                            placeholder="그 밖에 처리에 필요한 사항을 상세히 기록해주세요."
                            value={formData.description || ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                description: e.target.value,
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>{" "}
                    {/* End of Main Task Card */}
                    {/* Additional Tasks Rendering Section */}
                    {formData.additionalTasks &&
                      formData.additionalTasks.length > 0 && (
                        <div className="space-y-6 pt-6">
                          <h4 className="text-sm font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                            <Briefcase size={18} /> 추가 진행 업무
                          </h4>
                          {formData.additionalTasks.map((subTask, idx) => (
                            <motion.div
                              key={subTask.id ? `${subTask.id}-${idx}` : `subtask-${idx}`}
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="bg-white dark:bg-neutral-900 rounded-3xl border-2 border-indigo-100 dark:border-indigo-900/40 p-6 shadow-sm space-y-6 relative"
                            >
                              <h4 className="text-sm font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-2 pr-8">
                                <Briefcase size={18} />{" "}
                                {subTask.type && subTask.taskContent
                                  ? `[${subTask.type}] ${getTaskContentLabel(subTask.taskContent, subTask.customTaskContent)}`
                                  : "추가 업무"}
                              </h4>
                              <div className="absolute top-4 right-4">
                                {!isReadOnly && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const newAdditional =
                                        formData.additionalTasks!.filter(
                                          (_, i) => i !== idx,
                                        );
                                      setOtherTaskContentErrors((prev) => ({
                                        ...prev,
                                        subIndices: {},
                                      }));

                                      const feeUpdate = calculateFeeUpdate(
                                        formData.taskContent,
                                        formData.visaType,
                                        formData.targetVisaType,
                                        formData.additionalTasks,
                                        formData.taskContent,
                                        formData.visaType,
                                        formData.targetVisaType,
                                        newAdditional,
                                        formData.totalFee,
                                        formData.downPayment
                                      );

                                      setFormData({
                                        ...formData,
                                        additionalTasks: newAdditional,
                                        ...feeUpdate
                                      });
                                    }}
                                    className="text-red-500 hover:text-red-600 p-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                                    title="추가 업무 삭제"
                                  >
                                    <X size={16} />
                                  </button>
                                )}
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                                <div className="space-y-1">
                                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                    업무 유형
                                  </label>
                                  <select
                                    disabled={formData.isDeleted || isReadOnly}
                                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white disabled:opacity-70"
                                    value={subTask.type || ""}
                                    onChange={(e) => {
                                      const newAdd = [
                                        ...formData.additionalTasks!,
                                      ];
                                      newAdd[idx] = {
                                        ...newAdd[idx],
                                        type: e.target.value,
                                        taskContent: "",
                                        customTaskContent: "",
                                      };
                                      setOtherTaskContentErrors((prev) => ({
                                        ...prev,
                                        subIndices: {
                                          ...(prev.subIndices || {}),
                                          [idx]: false,
                                        },
                                      }));
                                      setFormData({
                                        ...formData,
                                        additionalTasks: newAdd,
                                      });
                                    }}
                                  >
                                    {WORK_FIELDS.map((field) => (
                                      <option key={`subtask-type-${field.id}`} value={field.taskType}>
                                        {field.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                    업무 내용
                                  </label>
                                  <SearchableSelect
                                    disabled={formData.isDeleted || isReadOnly}
                                    options={allTaskContents
                                      .filter((content) => {
                                        if (isOtherTaskContent(content)) return true;
                                        if (subTask.type === "출입국(VISA)") {
                                          if (
                                            content?.includes(
                                              "체류자격 부여",
                                            ) ||
                                            content?.includes(
                                              "체류자격 변경",
                                            ) ||
                                            content?.includes(
                                              "체류자격 외 활동",
                                            )
                                          ) {
                                            return taskChecklists.some(
                                              (c) => c.taskContent === content,
                                            );
                                          }
                                          const checklist =
                                            findChecklistWithFallback(
                                              content,
                                              formData.visaType,
                                            );
                                          return !!checklist;
                                        }
                                        return true;
                                      })
                                      .map((content) => ({
                                        value: content,
                                        label: content,
                                      }))}
                                    value={subTask.taskContent || ""}
                                    onChange={(val) => {
                                      const content = val;
                                      setOtherTaskContentErrors((prev) => ({
                                        ...prev,
                                        subIndices: {
                                          ...(prev.subIndices || {}),
                                          [idx]: false,
                                        },
                                      }));

                                      if (isOtherTaskContent(content)) {
                                        const newAdd = [
                                          ...formData.additionalTasks!,
                                        ];
                                        newAdd[idx] = {
                                          ...newAdd[idx],
                                          taskContent: OTHER_TASK_CONTENT,
                                          customTaskContent: isOtherTaskContent(newAdd[idx].taskContent)
                                            ? newAdd[idx].customTaskContent || ""
                                            : "",
                                          requirements: [],
                                          requiredDocuments: [],
                                          checklistProgress: {
                                            requirements: [],
                                            requiredDocuments: [],
                                          },
                                        };
                                        setFormData({
                                          ...formData,
                                          additionalTasks: newAdd,
                                        });
                                        return;
                                      }

                                      const visaCodeForChecklist =
                                        content?.includes("체류자격 부여") ||
                                        content?.includes("체류자격 변경") ||
                                        content?.includes("체류자격 외 활동")
                                          ? subTask.targetVisaType
                                          : formData.visaType;
                                      const checklist =
                                        findChecklistWithFallback(
                                          content,
                                          visaCodeForChecklist,
                                        );

                                      const newAdd = [
                                        ...formData.additionalTasks!,
                                      ];
                                      newAdd[idx] = {
                                        ...newAdd[idx],
                                        taskContent: content || "",
                                        customTaskContent: "",
                                        requirements: checklist
                                          ? normalizeChecklistItems(
                                              checklist.requirements,
                                            )
                                          : [],
                                        requiredDocuments: checklist
                                          ? normalizeChecklistItems(
                                              checklist.requiredDocuments,
                                            )
                                          : [],
                                        checklistProgress: {
                                          requirements: [],
                                          requiredDocuments: [],
                                        },
                                      };

                                      const feeUpdate = calculateFeeUpdate(
                                        formData.taskContent,
                                        formData.visaType,
                                        formData.targetVisaType,
                                        formData.additionalTasks,
                                        formData.taskContent,
                                        formData.visaType,
                                        formData.targetVisaType,
                                        newAdd,
                                        formData.totalFee,
                                        formData.downPayment
                                      );

                                      setFormData({
                                        ...formData,
                                        additionalTasks: newAdd,
                                        ...feeUpdate
                                      });
                                    }}
                                    placeholder="업무 내용 검색 또는 선택"
                                  />
                                </div>
                                {isOtherTaskContent(subTask.taskContent) && (
                                  <div className="space-y-1 md:col-span-2">
                                    <div className="flex items-center justify-between">
                                      <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                        업무 내용 직접 입력{" "}
                                        <span className="text-red-500">*</span>
                                      </label>
                                      <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                                        {(subTask.customTaskContent || "").length}/100
                                      </span>
                                    </div>
                                    <input
                                      id={`task-field-subTaskCustomContent-${idx}`}
                                      type="text"
                                      maxLength={100}
                                      disabled={formData.isDeleted || isReadOnly}
                                      value={subTask.customTaskContent || ""}
                                      onChange={(e) => {
                                        const nextVal = e.target.value;
                                        const newAdd = [
                                          ...formData.additionalTasks!,
                                        ];
                                        newAdd[idx] = {
                                          ...newAdd[idx],
                                          customTaskContent: nextVal,
                                        };
                                        setFormData({
                                          ...formData,
                                          additionalTasks: newAdd,
                                        });
                                        if (nextVal.trim()) {
                                          clearRequiredError(`subTaskCustomContent-${idx}`);
                                          if (otherTaskContentErrors.subIndices?.[idx]) {
                                            setOtherTaskContentErrors((prev) => ({
                                              ...prev,
                                              subIndices: {
                                                ...(prev.subIndices || {}),
                                                [idx]: false,
                                              },
                                            }));
                                          }
                                        }
                                      }}
                                      placeholder="예: 출입국 사실증명 발급 대행"
                                      className={cn(
                                        "w-full p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl focus:ring-2 outline-none dark:text-white disabled:opacity-70 text-sm",
                                        otherTaskContentErrors.subIndices?.[idx] ||
                                          requiredFieldErrors[`subTaskCustomContent-${idx}`]
                                          ? "border border-red-400 dark:border-red-500 focus:ring-red-500"
                                          : "border border-transparent focus:ring-indigo-500",
                                      )}
                                    />
                                    {(otherTaskContentErrors.subIndices?.[idx] ||
                                      requiredFieldErrors[`subTaskCustomContent-${idx}`]) && (
                                      <p className="text-xs font-medium text-red-500 dark:text-red-400">
                                        기타 업무 내용을 입력해 주세요
                                      </p>
                                    )}
                                  </div>
                                )}
                                {(subTask.taskContent?.includes(
                                  "체류자격 부여",
                                ) ||
                                  subTask.taskContent?.includes(
                                    "체류자격 변경",
                                  ) ||
                                  subTask.taskContent?.includes(
                                    "체류자격 외 활동",
                                  )) && (
                                  <div className="space-y-1 md:col-span-2">
                                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                      희망 체류자격
                                    </label>
                                    <SearchableSelect
                                      prioritizeMatches
                                      commitOnSelect
                                      disabled={
                                        formData.isDeleted || isReadOnly
                                      }
                                      options={visaTypes.map((v) => ({
                                        value: v.code,
                                        label: v.name,
                                        description: v.description,
                                      }))}
                                      value={subTask.targetVisaType || ""}
                                      onChange={(val) =>
                                        requestVisaChange("subTaskTarget", val, idx)
                                      }
                                      placeholder="체류자격 선택"
                                    />

                                    {subTask.targetVisaType &&
                                      (() => {
                                        const selectedVisa = visaTypes.find(
                                          (v) =>
                                            v.code === subTask.targetVisaType,
                                        );
                                        return (
                                          <div className="mt-2 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                                            <div className="flex items-center justify-between gap-2">
                                              <div className="flex items-center gap-2">
                                                <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                                                  {selectedVisa?.name ||
                                                    "직접 입력한 체류자격"}
                                                </p>
                                                {(selectedVisa?.activityScope ||
                                                  selectedVisa?.applicablePersons ||
                                                  selectedVisa?.description) && (
                                                  <span title="설명 보기">
                                                    <Info
                                                      size={14}
                                                      className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity"
                                                      onClick={() =>
                                                        setSelectedDescriptionModal(
                                                          {
                                                            title:
                                                              selectedVisa.name,
                                                            content:
                                                              formatVisaInfoModal(
                                                                selectedVisa,
                                                              ),
                                                          },
                                                        )
                                                      }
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
                                                  <span
                                                    className={cn(
                                                      "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                                      selectedVisa.stayType ===
                                                        "short"
                                                        ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                                        : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                                                    )}
                                                  >
                                                    {selectedVisa.stayType ===
                                                    "short"
                                                      ? "단기"
                                                      : "장기"}
                                                  </span>
                                                </div>
                                              )}
                                            </div>
                                            {selectedVisa &&
                                              formatVisaCardContent(
                                                selectedVisa,
                                              ) && (
                                                <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50">
                                                  <DetailDescriptionRenderer
                                                    content={formatVisaCardContent(
                                                      selectedVisa,
                                                    )}
                                                    compact
                                                    className="text-amber-700 dark:text-amber-400 prose-strong:text-current"
                                                  />
                                                </div>
                                              )}
                                          </div>
                                        );
                                      })()}
                                  </div>
                                )}
                              </div>

                              {subTask.taskContent ===
                                "체류기간 연장허가 (Extension of Stay)" &&
                                (() => {
                                  const checklist = findChecklistWithFallback(
                                    subTask.taskContent || "",
                                    formData.visaType || "",
                                  );
                                  if (!checklist?.maxExtensionPeriod)
                                    return null;
                                  return (
                                    <div className="md:col-span-2 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-100 dark:border-blue-800/50 mt-4">
                                      <p className="text-xs font-bold text-blue-800 dark:text-blue-400 flex items-center gap-2">
                                        <Info size={14} /> 최대 연장기간:{" "}
                                        {checklist.maxExtensionPeriod}
                                      </p>
                                    </div>
                                  );
                                })()}

                              {/* Simplified Checklist for Subtask */}
                              {(() => {
                                if (isOtherTaskContent(subTask.taskContent)) {
                                  return (
                                    <>
                                      <div className="px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700 text-xs text-neutral-600 dark:text-neutral-300 flex items-center gap-2">
                                        <Info size={14} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
                                        <span>기타 업무는 요건·제출서류가 자동으로 나오지 않습니다</span>
                                      </div>
                                      {renderExtendedChecklist(
                                        subTask.requirements,
                                        subTask.requiredDocuments,
                                        subTask.checklistProgress,
                                        (newProgress) => {
                                          const newAdd = [...formData.additionalTasks!];
                                          newAdd[idx].checklistProgress = newProgress;
                                          setFormData({
                                            ...formData,
                                            additionalTasks: newAdd,
                                          });
                                          if (isReadOnly && selectedTask) {
                                            updateDoc(
                                              doc(db, "tasks", selectedTask.id),
                                              { additionalTasks: newAdd },
                                            );
                                          }
                                        },
                                        formData.isDeleted || false,
                                        null,
                                      )}
                                    </>
                                  );
                                }

                                const subEffectiveVisa = resolveChecklistVisaCode(
                                  subTask.taskContent,
                                  formData.visaType,
                                  subTask.targetVisaType,
                                );
                                const subResolution = resolveChecklistWithMeta(
                                  taskChecklists,
                                  subTask.taskContent || "",
                                  subEffectiveVisa,
                                  visaTypes,
                                );
                                const hasSavedSubItems =
                                  (subTask.requirements?.length || 0) > 0 ||
                                  (subTask.requiredDocuments?.length || 0) > 0;
                                const subPointsMatches = canUsePointsCalc
                                  ? findPointsCalculatorsForTask(
                                      pointsCalculators,
                                      subTask.taskContent || "",
                                      subEffectiveVisa,
                                    )
                                  : [];
                                const subPointsTrigger =
                                  subPointsMatches.length > 0 ? (
                                    <PointsCalculatorTrigger
                                      matches={subPointsMatches}
                                      variant="icon"
                                      onSelect={(match) =>
                                        openPointsCalcModal(match, Boolean(formData.isJobSeeker))
                                      }
                                    />
                                  ) : null;
                                const hasRenderedSubChecklistBox =
                                  (subTask.requirements?.length || 0) > 0 ||
                                  (subTask.requiredDocuments?.length || 0) > 0;
                                return (
                                  <>
                                    {subResolution.isFallback && (
                                      <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/80 dark:border-amber-800/50 text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex flex-wrap items-center gap-2">
                                        <Info size={13} className="shrink-0 text-amber-600 dark:text-amber-400" />
                                        <span>
                                          선택 체류자격:{" "}
                                          <strong className="font-bold">
                                            {subResolution.requestedVisaCode}
                                          </strong>
                                        </span>
                                        <span className="text-amber-400 dark:text-amber-600">|</span>
                                        <span>
                                          적용 기준:{" "}
                                          <strong className="font-bold">
                                            {subResolution.appliedVisaCode} 공통 체크리스트
                                          </strong>
                                        </span>
                                      </div>
                                    )}
                                    {!subResolution.checklist &&
                                      subResolution.status === "fallback_blocked" &&
                                      !hasSavedSubItems && (
                                        <div className="px-3 py-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2 [word-break:keep-all]">
                                          <Info size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                          <span>
                                            선택하신 체류자격(
                                            <strong>
                                              {subResolution.requestedVisaCode}
                                            </strong>
                                            )은 <strong>{subTask.taskContent}</strong>{" "}
                                            업무에 대해 상위 체크리스트 자동 적용 제외로
                                            설정되어 있습니다.
                                          </span>
                                        </div>
                                      )}
                                    {!hasRenderedSubChecklistBox && subPointsTrigger && (
                                      <div className="flex items-center justify-end">
                                        {subPointsTrigger}
                                      </div>
                                    )}
                                    {renderExtendedChecklist(
                                      subTask.requirements,
                                      subTask.requiredDocuments,
                                      subTask.checklistProgress,
                                      (newProgress) => {
                                        const newAdd = [...formData.additionalTasks!];
                                        newAdd[idx].checklistProgress = newProgress;
                                        setFormData({
                                          ...formData,
                                          additionalTasks: newAdd,
                                        });
                                        if (isReadOnly && selectedTask) {
                                          updateDoc(
                                            doc(db, "tasks", selectedTask.id),
                                            { additionalTasks: newAdd },
                                          );
                                        }
                                      },
                                      formData.isDeleted || false,
                                      subResolution.checklist,
                                      subPointsTrigger,
                                    )}
                                  </>
                                );
                              })()}

                              <div className="space-y-1">
                                <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                  그 밖에 처리에 필요한 사항
                                </label>
                                <textarea
                                  disabled={formData.isDeleted || isReadOnly}
                                  className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none min-h-[100px] resize-none dark:text-white disabled:opacity-70"
                                  placeholder="추가 업무에 관한 기타 사항을 기록해주세요."
                                  value={subTask.description || ""}
                                  onChange={(e) => {
                                    const newAdd = [
                                      ...formData.additionalTasks!,
                                    ];
                                    newAdd[idx] = {
                                      ...newAdd[idx],
                                      description: e.target.value,
                                    };
                                    setFormData({
                                      ...formData,
                                      additionalTasks: newAdd,
                                    });
                                  }}
                                />
                              </div>
                            </motion.div>
                          ))}
                        </div>
                      )}
                    {!isReadOnly && (
                      <div className="mt-6 flex justify-center">
                        <button
                          type="button"
                          onClick={() => {
                            const newTask = {
                              id: "add_" + Date.now(),
                              type: "출입국(VISA)",
                              taskContent: "",
                              customTaskContent: "",
                              targetVisaType: "",
                              requirements: [],
                              requiredDocuments: [],
                              checklistProgress: {
                                requirements: [],
                                requiredDocuments: [],
                              },
                              description: "",
                            };
                            setFormData({
                              ...formData,
                              additionalTasks: [
                                ...(formData.additionalTasks || []),
                                newTask,
                              ],
                            });
                          }}
                          title="업무 추가"
                          aria-label="업무 추가"
                          className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                        >
                          <Plus size={20} />
                        </button>
                      </div>
                    )}
                              </fieldset>
                              {selectedTask && (
                                <button
                                  type="button"
                                  disabled={isSaving || formData.isDeleted}
                                  onClick={() => {
                                    setCurrentApplicationTask(selectedTask);
                                    setIsAgencyReceiptLedgerModalOpen(true);
                                  }}
                                  className="w-full py-3 mt-4 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 text-sm font-bold rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                                >
                                  <FileText size={18} /> 출입국민원 대행 접수대장 작성
                                </button>
                              )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* ③ 첨부파일 */}
                    {(() => {
                      const seenIds = new Set<string>();
                      let uploadedCount = 0;
                      [...visibleTaskFiles, ...commonCustomerFiles].forEach((f: any) => {
                        if (f?.driveFileId) {
                          if (!seenIds.has(f.driveFileId)) {
                            seenIds.add(f.driveFileId);
                            uploadedCount += 1;
                          }
                        } else {
                          uploadedCount += 1;
                        }
                      });
                      const totalFileCount = uploadedCount + pendingFiles.length;

                      return (
                        <div className="rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
                          <div className="w-full px-5 py-3.5 flex items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800">
                            <div className="flex items-center gap-3 min-w-0">
                              <h4 className="text-sm font-bold text-blue-600 dark:text-blue-400 flex items-center gap-2 shrink-0">
                                <FileText size={18} /> 첨부파일
                              </h4>
                              <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                {totalFileCount > 0 ? `파일 ${totalFileCount}개` : "첨부된 파일 없음"}
                              </span>
                            </div>
                          </div>

                          <fieldset
                            disabled={isSaving || formData.isDeleted}
                            className={cn(
                              "px-5 pb-5 pt-4 space-y-4",
                              isSaving && "pointer-events-none select-none",
                            )}
                          >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-3">
                                  <div
                                    className={cn(
                                      "flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold",
                                      "bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400",
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        "w-1.5 h-1.5 rounded-full bg-green-500",
                                      )}
                                    />
                                    구글 드라이브 연결됨
                                  </div>
                                </div>
                        <div className="flex items-center gap-2">
                          <DriveSyncStatusBadge />
                          {selectedTask && (selectedTask.driveFolderId || selectedTask.customerId) && (
                            <button
                              type="button"
                              onClick={handleDriveSync}
                              disabled={isSyncingDrive}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 transition-colors animate-pulse"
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
                          {!isReadOnly && (
                            <label
                              title="파일 추가"
                              aria-label="파일 추가"
                              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
                            >
                              <Plus size={14} />
                              <input
                                type="file"
                                multiple
                                className="hidden"
                                onChange={handleFileUpload}
                                disabled={isUploading}
                              />
                            </label>
                          )}
                        </div>
                      </div>
                      <div className="space-y-2">
                        {isUploading && (
                          <div className="space-y-1.5 p-3 bg-blue-50/50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30 rounded-xl">
                            <div className="flex justify-between text-xs font-semibold text-blue-600 dark:text-blue-400">
                              <span className="flex items-center gap-1">
                                {uploadStatusText || "파일 업로드 중..."}
                                <button
                                  type="button"
                                  onClick={cancelUpload}
                                  className="text-neutral-400 hover:text-red-500 transition-colors ml-1"
                                  title="업로드 취소"
                                >
                                  <X size={14} />
                                </button>
                              </span>
                              <span>{Math.round(uploadProgress)}%</span>
                            </div>
                            <div className="w-full h-2 bg-blue-100 dark:bg-blue-900/50 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-blue-500 transition-all duration-300 ease-out"
                                style={{ width: `${uploadProgress}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {failedTaskUploads.length > 0 && !isReadOnly && (
                          <div className="p-3 bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-xl space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-red-700 dark:text-red-300">
                                업로드 실패 파일 ({failedTaskUploads.length}건)
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isUploading}
                                  onClick={() => {
                                    const grouped = new Map<string, File[]>();
                                    failedTaskUploads.forEach((item) => {
                                      const key = item.docName || "";
                                      const list = grouped.get(key) || [];
                                      list.push(item.file);
                                      grouped.set(key, list);
                                    });
                                    grouped.forEach((groupFiles, key) => {
                                      void uploadMultipleFiles(groupFiles, key || undefined);
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-xs font-bold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
                                >
                                  실패 파일 다시 업로드
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setFailedTaskUploads([])}
                                  className="p-1 text-red-400 hover:text-red-600 dark:hover:text-red-200 transition-colors"
                                  title="실패 목록 닫기"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            </div>
                            <div className="space-y-1">
                              {failedTaskUploads.map((item, idx) => (
                                <div
                                  key={`failed-upload-${idx}-${item.file.name}`}
                                  className="text-xs text-red-700 dark:text-red-300 truncate"
                                >
                                  {item.file.name} ({item.message})
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Queued Residence Card Files (저장 대기) */}
                        {pendingResidenceCardFiles.map((rf, idx) => (
                          <div
                            key={`pending-res-${rf.id}`}
                            className="flex items-center justify-between p-3 bg-amber-50/50 dark:bg-amber-900/10 rounded-xl border border-amber-200/80 dark:border-amber-800/60"
                          >
                            <div className="flex items-center gap-3 overflow-hidden flex-1 mr-2">
                              <span className="text-xs font-bold text-amber-600 dark:text-amber-400 shrink-0">
                                {idx + 1}
                              </span>
                              <FileText size={16} className="text-amber-500 shrink-0" />
                              <span
                                className="text-sm font-medium truncate dark:text-white cursor-pointer hover:text-blue-500 transition-colors"
                                title="클릭하여 미리보기"
                                onClick={() => {
                                  const items = buildTaskCustomerPreviewItems();
                                  openCustomerDocumentPreview(items, `pending-res-${rf.id}`);
                                }}
                              >
                                {rf.docName} ({rf.file.name})
                              </span>
                              <span className="text-xs text-neutral-400 shrink-0">
                                ({Math.round(rf.file.size / 1024)} KB)
                              </span>
                              <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">
                                저장 대기
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingResidenceCardFiles((prev) =>
                                  prev.filter((item) => item.id !== rf.id)
                                )
                              }
                              className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-red-500 transition-all shrink-0"
                              title="삭제"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}

                        {/* Queued Local Task Files (저장 대기) */}
                        {pendingLocalTaskFiles.map((lf, idx) => {
                          const isEditing = editingFileId === `pending-local-${lf.id}`;
                          return (
                            <div
                              key={`pending-local-${lf.id}`}
                              className="flex items-center justify-between p-3 bg-amber-50/50 dark:bg-amber-900/10 rounded-xl border border-amber-200/80 dark:border-amber-800/60"
                            >
                              <div className="flex items-center gap-3 overflow-hidden flex-1 mr-2">
                                <span className="text-xs font-bold text-amber-600 dark:text-amber-400 shrink-0">
                                  {pendingResidenceCardFiles.length + idx + 1}
                                </span>
                                <FileText size={16} className="text-amber-500 shrink-0" />
                                {isEditing ? (
                                  <div className="flex items-center gap-1.5 flex-1 max-w-[250px] md:max-w-[400px]">
                                    <input
                                      type="text"
                                      value={editingFileName}
                                      onChange={(e) => setEditingFileName(e.target.value)}
                                      className="text-sm font-medium bg-white dark:bg-neutral-800 border border-blue-400 dark:border-blue-500 focus:outline-none px-2 py-0.5 rounded-lg w-full dark:text-white"
                                      autoFocus
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          if (e.nativeEvent.isComposing) return;
                                          handleSaveRename({ name: lf.name, __localTaskId: lf.id }, false);
                                        } else if (e.key === "Escape") {
                                          setEditingFileId(null);
                                          setEditingFileName("");
                                        }
                                      }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleSaveRename({ name: lf.name, __localTaskId: lf.id }, false)}
                                      className="p-1 text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded transition-colors"
                                      title="확인"
                                    >
                                      <Check size={14} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingFileId(null);
                                        setEditingFileName("");
                                      }}
                                      className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-colors"
                                      title="취소"
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                ) : (
                                  <span
                                    className="text-sm font-medium truncate dark:text-white cursor-pointer hover:text-blue-500 transition-colors"
                                    title="클릭하여 미리보기"
                                    onClick={() => {
                                      const items = buildTaskCustomerPreviewItems();
                                      openCustomerDocumentPreview(items, `pending-local-${lf.id}`);
                                    }}
                                  >
                                    {lf.name}
                                  </span>
                                )}
                                {!isEditing && (
                                  <span className="text-xs text-neutral-400 shrink-0">
                                    ({Math.round(lf.size / 1024)} KB)
                                  </span>
                                )}
                                <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">
                                  저장 대기
                                </span>
                                {lf.registerAsLatestDocType && (
                                  <span className="text-[10px] bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded font-bold shrink-0">
                                    고객 최신문서
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {!isEditing && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingFileId(`pending-local-${lf.id}`);
                                      const lastDot = lf.name.lastIndexOf(".");
                                      setEditingFileName(lastDot !== -1 ? lf.name.substring(0, lastDot) : lf.name);
                                    }}
                                    className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-blue-500 transition-all"
                                    title="파일명 변경"
                                  >
                                    <Edit2 size={14} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingLocalTaskFiles((prev) =>
                                      prev.filter((item) => item.id !== lf.id)
                                    )
                                  }
                                  className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-red-500 transition-all"
                                  title="삭제"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            </div>
                          );
                        })}

                        {/* Pending Files (for new tasks) */}
                        {(() => {
                          const getFileSortScore = (file: any) => {
                            let score = 9999;
                            const reqDocs = formData.requiredDocuments || [];
                            for (let i = 0; i < reqDocs.length; i++) {
                              if (
                                file.name.includes(reqDocs[i].text) ||
                                (reqDocs[i].text.includes("표준규격사진") &&
                                  file.name.includes("여권 사진"))
                              )
                                return i;
                            }
                            const reqs = formData.requirements || [];
                            for (let i = 0; i < reqs.length; i++) {
                              if (file.name.includes(reqs[i].text))
                                return 1000 + i;
                            }
                            return score;
                          };
                          const pendingWithIndex = pendingFiles
                            .map((f, idx) => ({ f, idx }))
                            .sort(
                              (a, b) =>
                                getFileSortScore(a.f) - getFileSortScore(b.f),
                            );
                          return pendingWithIndex.map(
                            ({ f: file, idx: originalIndex }, index) => {
                              const isEditing = editingFileId === `pending-${originalIndex}`;
                              return (
                                <div
                                  key={`pending-${originalIndex}`}
                                  className="flex items-center justify-between p-3 bg-blue-50/50 dark:bg-blue-900/10 rounded-xl border border-blue-100 dark:border-blue-800"
                                >
                                  <div className="flex items-center gap-3 overflow-hidden flex-1 mr-2">
                                    <span className="text-xs font-bold text-blue-500 shrink-0">
                                      {index + 1}
                                    </span>
                                    <FileText
                                      size={16}
                                      className="text-blue-400 shrink-0"
                                    />
                                    {isEditing ? (
                                      <div className="flex items-center gap-1.5 flex-1 max-w-[250px] md:max-w-[400px]">
                                        <input
                                          type="text"
                                          value={editingFileName}
                                          onChange={(e) => setEditingFileName(e.target.value)}
                                          className="text-sm font-medium bg-white dark:bg-neutral-800 border border-blue-400 dark:border-blue-500 focus:outline-none px-2 py-0.5 rounded-lg w-full dark:text-white"
                                          autoFocus
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                              if (e.nativeEvent.isComposing) return;
                                              handleSaveRename(file, true, originalIndex);
                                            } else if (e.key === "Escape") {
                                              setEditingFileId(null);
                                              setEditingFileName("");
                                            }
                                          }}
                                        />
                                        <button
                                          type="button"
                                          onClick={() => handleSaveRename(file, true, originalIndex)}
                                          className="p-1 text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded transition-colors"
                                          title="확인"
                                        >
                                          <Check size={14} />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingFileId(null);
                                            setEditingFileName("");
                                          }}
                                          className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-colors"
                                          title="취소"
                                        >
                                          <X size={14} />
                                        </button>
                                      </div>
                                    ) : (
                                      <span
                                        className="text-sm font-medium truncate dark:text-white cursor-pointer hover:text-blue-500 transition-colors"
                                        title="클릭하여 미리보기"
                                        onClick={() => {
                                          const items = buildTaskCustomerPreviewItems();
                                          openCustomerDocumentPreview(items, `pending-${originalIndex}`);
                                        }}
                                      >
                                        {file.name}
                                      </span>
                                    )}
                                    {!isEditing && (
                                      <span className="text-xs text-neutral-400 shrink-0">
                                        ({Math.round(file.size / 1024)} KB)
                                      </span>
                                    )}
                                    <span className="text-[10px] bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded font-bold shrink-0">
                                      대기 중
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {!isEditing && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingFileId(`pending-${originalIndex}`);
                                          const lastDot = file.name.lastIndexOf(".");
                                          setEditingFileName(lastDot !== -1 ? file.name.substring(0, lastDot) : file.name);
                                        }}
                                        className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-blue-500 transition-all"
                                        title="파일명 변경"
                                      >
                                        <Edit2 size={14} />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleFileDelete("", originalIndex)
                                      }
                                      className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-red-500 transition-all"
                                      title="삭제"
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                </div>
                              );
                            }
                          );
                        })()}

                        {/* Uploaded Files */}
                        {(() => {
                          const getFileSortScore = (file: any) => {
                            let score = 9999;
                            const reqDocs = formData.requiredDocuments || [];
                            for (let i = 0; i < reqDocs.length; i++) {
                              if (
                                file.name.includes(reqDocs[i].text) ||
                                (reqDocs[i].text.includes("표준규격사진") &&
                                  file.name.includes("여권 사진"))
                              )
                                return i;
                            }
                            const reqs = formData.requirements || [];
                            for (let i = 0; i < reqs.length; i++) {
                              if (file.name.includes(reqs[i].text))
                                return 1000 + i;
                            }
                            return score;
                          };
                          const sortedTaskFiles = [...visibleTaskFiles].sort(
                            (a, b) => getFileSortScore(a) - getFileSortScore(b),
                          );
                          const rawList = [
                            ...sortedTaskFiles,
                            ...commonCustomerFiles,
                          ];
                          // Deduplicate files by driveFileId
                          const deduplicatedList: any[] = [];
                          const seenDriveFileIds = new Set<string>();

                          rawList.forEach((file) => {
                            const dfId = file.driveFileId;
                            if (dfId) {
                              if (!seenDriveFileIds.has(dfId)) {
                                seenDriveFileIds.add(dfId);
                                deduplicatedList.push(file);
                              }
                            } else {
                              deduplicatedList.push(file);
                            }
                          });

                          return deduplicatedList.map((file, index) => {
                            const isEditing = editingFileId === file.id;

                            // Resolve source origin badge
                            let originLabel = "업무";
                            let originColor = "bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border-blue-100 dark:border-blue-800";
                            
                            if (file.isCommonDoc || file.fileScope === "CUSTOMER") {
                              originLabel = "고객 공통";
                              originColor = "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-100 dark:border-emerald-800";
                            } else if (file.fileScope === "JOB_SEEKER") {
                              originLabel = "구직자 카드";
                              originColor = "bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border-purple-100 dark:border-purple-800";
                            }

                            return (
                              <div
                                key={file.id ? `${file.id}-${index}` : `file-${index}`}
                                className="flex items-center justify-between p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl border border-neutral-100 dark:border-neutral-700"
                              >
                                <div className="flex items-center gap-3 overflow-hidden flex-1 mr-2">
                                  <span className="text-xs font-bold text-neutral-400 shrink-0">
                                    {pendingFiles.length + index + 1}
                                  </span>
                                  <FileText
                                    size={16}
                                    className="text-neutral-400 shrink-0"
                                  />
                                  {isEditing ? (
                                    <div className="flex items-center gap-1.5 flex-1 max-w-[250px] md:max-w-[400px]">
                                      <input
                                        type="text"
                                        value={editingFileName}
                                        onChange={(e) => setEditingFileName(e.target.value)}
                                        className="text-sm font-medium bg-white dark:bg-neutral-800 border border-blue-400 dark:border-blue-500 focus:outline-none px-2 py-0.5 rounded-lg w-full dark:text-white"
                                        autoFocus
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            if (e.nativeEvent.isComposing) return;
                                            handleSaveRename(file, false);
                                          } else if (e.key === "Escape") {
                                            setEditingFileId(null);
                                            setEditingFileName("");
                                          }
                                        }}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleSaveRename(file, false)}
                                        className="p-1 text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded transition-colors"
                                        title="확인"
                                      >
                                        <Check size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingFileId(null);
                                          setEditingFileName("");
                                        }}
                                        className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-colors"
                                        title="취소"
                                      >
                                        <X size={14} />
                                      </button>
                                    </div>
                                  ) : (
                                    <span
                                      className="text-sm font-medium truncate dark:text-white cursor-pointer hover:text-blue-500 transition-colors"
                                      onClick={() =>
                                        handleFileDownload(file, false)
                                      }
                                    >
                                      {file.name}
                                    </span>
                                  )}
                                  {!isEditing && (
                                    <span className="text-xs text-neutral-400 shrink-0">
                                      ({Math.round(file.size / 1024)} KB)
                                    </span>
                                  )}
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${originColor}`}>
                                    {originLabel}{" "}
                                    {file.isCommonDoc
                                      ? file.dateLabel || getCommonDocDateLabel(file, allCustomerDocs)
                                      : file.fileScope === "CUSTOMER" && resolveCommonDocumentType(file.category, file.name)
                                        ? getCommonDocDateLabel(
                                            {
                                              ...file,
                                              documentType: resolveCommonDocumentType(file.category, file.name)?.documentType,
                                              documentSide: resolveCommonDocumentType(file.category, file.name)?.documentSide,
                                            },
                                            allCustomerDocs
                                          )
                                        : file.version
                                          ? `v${file.version}`
                                          : ""}
                                  </span>
                                  {(file.syncStatus === "MISSING" || file.isDriveMissing) && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800">
                                      Drive에서 삭제됨
                                    </span>
                                  )}
                                  {file.syncStatus === "NEEDS_REVIEW" && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 border-orange-200 dark:border-orange-800">
                                      Drive 위치 변경됨
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {!isEditing && !file.isCommonDoc && !isReadOnly && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingFileId(file.id);
                                        const lastDot = file.name.lastIndexOf(".");
                                        setEditingFileName(lastDot !== -1 ? file.name.substring(0, lastDot) : file.name);
                                      }}
                                      className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-blue-500 transition-all"
                                      title="파일명 변경"
                                    >
                                      <Edit2 size={14} />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleFileDownload(file, true)}
                                    className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-blue-500 transition-all"
                                    title="다운로드"
                                  >
                                    <Download size={14} />
                                  </button>
                                  {!isReadOnly && (
                                    <button
                                      type="button"
                                      onClick={() => handleFileDelete(file.id || file.driveFileId)}
                                      className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-red-500 transition-all"
                                      title="삭제"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          });
                        })()}

                        {visibleTaskFiles.length === 0 &&
                          pendingFiles.length === 0 &&
                          commonCustomerFiles.length === 0 &&
                          !isUploading && (
                            <p className="text-center py-4 text-sm text-neutral-400 italic">
                              첨부된 파일이 없습니다.
                            </p>
                          )}
                      </div>
                          </fieldset>
                        </div>
                      );
                    })()}
                </div>

                {/* [수임료] Tab Panel */}
                <div
                  className={cn(
                    "space-y-4",
                    activeFormTab !== "fee" && "hidden",
                  )}
                >
                    {/* ④ 수임료 */}
                    {(() => {
                      const isFeeManager = canManageTaskFeeForProfile(profile);
                      const canEditFee = !formData.isDeleted && (!isReadOnly || isFeeEditing) && isFeeManager;
                      const hasAnyFeeData = Boolean(
                        (formData.totalFee || 0) > 0 ||
                          (formData.downPayment || 0) > 0 ||
                          (formData.balance || 0) > 0 ||
                          (formData.itemizedFees?.length || 0) > 0,
                      );
                      const feeSummary = hasAnyFeeData
                        ? `총 ${formatWithCommas(formData.totalFee || 0)}원 / 잔금 ${formatWithCommas(formData.balance || 0)}원`
                        : "미입력";

                      return (
                        <div className="rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
                          <div className="w-full px-5 py-3.5 flex items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800">
                            <div className="flex items-center gap-3 min-w-0">
                              <h4 className="text-sm font-bold text-blue-600 dark:text-blue-400 flex items-center gap-2 shrink-0">
                                <Coins size={16} /> 수임료
                              </h4>
                              <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                {feeSummary}
                              </span>
                            </div>
                          </div>

                          <fieldset
                            disabled={isSaving || formData.isDeleted}
                            className={cn(
                              "px-5 pb-5 pt-4 space-y-4",
                              isSaving && "pointer-events-none select-none",
                            )}
                          >
                              <div className="space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                    수임료 내역
                                  </span>
                                  {!formData.isDeleted && isFeeManager && (
                                    <div className="flex flex-wrap items-center gap-2">
                              {isReadOnly ? (
                                !isFeeEditing ? (
                                  <button
                                    type="button"
                                    onClick={() => setIsFeeEditing(true)}
                                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-blue-200 dark:border-neutral-700 transition-all shadow-sm"
                                  >
                                    <Pencil size={14} /> 수정
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={addReceivableFee}
                                      className="text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-red-200 dark:border-red-900/40 transition-all shadow-sm"
                                    >
                                      <Plus size={14} /> 미수금
                                    </button>
                                    <button
                                      type="button"
                                      onClick={addExpenseFee}
                                      className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-rose-200 dark:border-rose-900/40 transition-all shadow-sm"
                                    >
                                      <Plus size={14} /> 지출/정산
                                    </button>
                                    <button
                                      type="button"
                                      onClick={addRefundFee}
                                      className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-amber-200 dark:border-amber-900/40 transition-all shadow-sm"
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
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void handleSaveFee();
                                      }}
                                      className="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shadow-sm"
                                    >
                                      저장
                                    </button>
                                  </>
                                )
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={addReceivableFee}
                                    className="text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-red-200 dark:border-red-900/40 transition-all shadow-sm"
                                  >
                                    <Plus size={14} /> 미수금
                                  </button>
                                  <button
                                    type="button"
                                    onClick={addExpenseFee}
                                    className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-rose-200 dark:border-rose-900/40 transition-all shadow-sm"
                                  >
                                    <Plus size={14} /> 지출/정산
                                  </button>
                                  <button
                                    type="button"
                                    onClick={addRefundFee}
                                    className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-neutral-800 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 border border-amber-200 dark:border-amber-900/40 transition-all shadow-sm"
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
                                </>
                              )}
                            </div>
                          )}
                        </div>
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
                                  className="w-full p-3 pr-8 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-sm dark:text-white disabled:opacity-70"
                                  value={formatWithCommas(formData.totalFee)}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    const val = parseCommas(e.target.value);
                                    if (isNaN(val)) return;
                                    const currentItemized = formData.itemizedFees || [];
                                    const sumItemized = currentItemized.filter(item => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc, item) => acc + (item.amount || 0), 0);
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
                            <div className="w-full sm:w-64 shrink-0 flex items-center gap-2">
                              <div className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                              <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200">계약금</span>
                            </div>

                            <div className="flex-1 max-w-md">
                              <div className="relative">
                                <input
                                  type="text"
                                  disabled={!canEditFee}
                                  className="w-full p-3 pr-8 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-sm dark:text-white disabled:opacity-70"
                                  value={formatWithCommas(formData.downPayment)}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    const val = parseCommas(e.target.value);
                                    if (isNaN(val)) return;
                                    const cappedVal = (formData.totalFee && formData.totalFee > 0) ? Math.min(val, formData.totalFee) : val;
                                    const currentItemized = formData.itemizedFees || [];
                                    const sumItemized = currentItemized.filter(item => item.feeType !== 'EXPENSE' && item.feeType !== 'REFUND' && item.feeType !== 'RECEIVABLE').reduce((acc, item) => acc + (item.amount || 0), 0);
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
                                    handleDownPaymentDateChange(dateStr);
                                  }}
                                  dateFormat="yyyy-MM-dd"
                                  locale="ko"
                                  disabled={!canEditFee}
                                  className="w-full text-xs p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl outline-none dark:text-white"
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
                          {formData.itemizedFees?.map((item, feeIdx) => {
                            const isExpense = item.feeType === 'EXPENSE';
                            const isReceivable = item.feeType === 'RECEIVABLE';
                            const isRefund = item.feeType === 'REFUND';
                            const allowedCategories = getAllowedFeeCategories(item.feeType);
                            const currentLabel = item.label || "";
                            const isLegacyLabel =
                              Boolean(currentLabel.trim()) &&
                              !allowedCategories.includes(currentLabel);
                            const hasLabelError = Boolean(
                              requiredFieldErrors[`feeLabel-${item.id}`],
                            );
                            const hasDetail = hasFeeItemDetail(item);
                            const needsExpensePayer = isExpensePayerMissing(item);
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
                                    <select
                                      id={`task-field-feeLabel-${item.id}`}
                                      disabled={!canEditFee}
                                      value={currentLabel}
                                      onChange={(e) => {
                                        const nextVal = e.target.value;
                                        if (nextVal.trim()) {
                                          clearRequiredError(`feeLabel-${item.id}`);
                                        }
                                        updateItemizedFeeItem(item.id, {
                                          label: nextVal,
                                        });
                                      }}
                                      className={cn(
                                        "flex-1 min-w-0 text-xs font-bold px-2.5 py-2 bg-white dark:bg-neutral-800 border rounded-xl outline-none focus:ring-2 transition-all disabled:opacity-70",
                                        hasLabelError
                                          ? "border-red-500 ring-2 ring-red-500/40 focus:ring-red-500 text-red-700 dark:text-red-300"
                                          : isExpense
                                            ? "border-rose-200 dark:border-rose-900/60 focus:ring-rose-500 text-rose-700 dark:text-rose-300"
                                            : isReceivable
                                              ? "border-red-200 dark:border-red-900/60 focus:ring-red-500 text-red-700 dark:text-red-300"
                                              : isRefund
                                                ? "border-amber-200 dark:border-amber-900/60 focus:ring-amber-500 text-amber-700 dark:text-amber-300"
                                                : "border-neutral-200 dark:border-neutral-700 focus:ring-blue-500 text-neutral-800 dark:text-neutral-200",
                                        !currentLabel && "text-neutral-400 dark:text-neutral-500",
                                      )}
                                    >
                                      <option value="">항목 선택</option>
                                      {isLegacyLabel && (
                                        <option value={currentLabel}>
                                          (기존) {currentLabel}
                                        </option>
                                      )}
                                      {allowedCategories.map((cat) => (
                                        <option key={cat} value={cat}>
                                          {cat}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  <div className="flex-1 max-w-md">
                                    <div className="relative">
                                      <input
                                        type="text"
                                        disabled={!canEditFee}
                                        className={`w-full p-3 pr-8 bg-white dark:bg-neutral-800 border rounded-xl focus:ring-2 outline-none font-bold text-sm dark:text-white disabled:opacity-70 ${
                                          isExpense
                                            ? 'border-rose-300 dark:border-rose-900/60 focus:ring-rose-500 text-rose-600 dark:text-rose-400'
                                            : isReceivable
                                            ? 'border-red-200 dark:border-red-900/60 focus:ring-red-500 text-red-600 dark:text-red-400'
                                            : isRefund
                                            ? 'border-amber-300 dark:border-amber-900/60 focus:ring-amber-500 text-amber-600 dark:text-amber-400'
                                            : 'border-neutral-200 dark:border-neutral-700 focus:ring-blue-500'
                                        }`}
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
                                    <p className={`text-[10px] font-bold mt-1 pl-1 ${
                                      isExpense
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : isReceivable
                                        ? 'text-red-600 dark:text-red-400'
                                        : isRefund
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-blue-600 dark:text-blue-400'
                                    }`}>
                                      {isExpense ? '지출/정산액: ' : isRefund ? '환불액: ' : ''}{numberToKorean(item.amount || 0)}
                                    </p>
                                  </div>

                                  {/* Divider */}
                                  <div className="hidden sm:block h-8 w-px bg-neutral-200 dark:bg-neutral-700 mx-2 shrink-0" />

                                  {/* Right slot - DatePicker, Detail Modal Icon & Delete button */}
                                  <div className="flex-1 max-w-xs flex items-center gap-1.5">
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
                                        className="w-full text-xs p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl outline-none dark:text-white"
                                        placeholderText={isExpense ? "지출일자 선택" : isRefund ? "환불일자 선택" : isReceivable ? "납부일자 선택" : "입금일자 선택"}
                                      />
                                      {item.date && (
                                        <CheckCircle2
                                          size={14}
                                          className="absolute right-3 top-1/2 -translate-y-1/2 text-green-500"
                                        />
                                      )}
                                    </div>
                                    <button
                                      id={`task-field-expensePayer-${item.id}`}
                                      type="button"
                                      onClick={() => setDetailFeeItemId(item.id)}
                                      className={cn(
                                        "relative p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shrink-0",
                                        hasDetail
                                          ? "text-blue-600 dark:text-blue-400"
                                          : "text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200",
                                        requiredFieldErrors[`expensePayer-${item.id}`] &&
                                          "ring-2 ring-red-500",
                                      )}
                                      title="상세 정보"
                                      aria-label="상세 정보"
                                    >
                                      <FileText size={16} />
                                      {needsExpensePayer && (
                                        <span
                                          className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-red-500"
                                          title="비용 부담자 미선택"
                                        />
                                      )}
                                    </button>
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
                                  className="w-full p-3 pr-8 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-sm dark:text-white disabled:opacity-70"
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
                                  className="w-full text-xs p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl outline-none dark:text-white"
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
                              </div>

                              {/* Linked Expense Accordion */}
                              <LinkedExpenseAccordion
                                taskId={formData.id}
                                taskSerialNumber={formData.serialNumber}
                                jobSeekerId={formData.foreignJobSeekerId || formData.jobSeekerId}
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
                          </fieldset>
                        </div>
                      );
                    })()}
                </div>

                {/* [주요 일정] Tab Panel */}
                <div
                  className={cn(
                    "space-y-4",
                    activeFormTab !== "schedule" && "hidden",
                  )}
                >
                    {/* ⑤ 주요 일정 (연락 관리 + 일정 관리 통합) */}
                    {(() => {
                      const scheduleCount = formData.schedules?.length || 0;
                      const scheduleSummaryParts: string[] = [];
                      if (formData.nextContactDate) {
                        scheduleSummaryParts.push(
                          `연락 예정 ${formData.nextContactDate.slice(5).replace("-", "/")}`,
                        );
                      } else if (formData.isContactRequired) {
                        scheduleSummaryParts.push("연락 요망");
                      }
                      if (scheduleCount > 0) {
                        scheduleSummaryParts.push(`일정 ${scheduleCount}건`);
                      }

                      return (
                        <div className="rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
                          <div className="w-full px-5 py-3.5 flex items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800">
                            <div className="flex items-center gap-3 min-w-0">
                              <h4 className="text-sm font-bold text-blue-600 dark:text-blue-400 flex items-center gap-2 shrink-0">
                                <Calendar size={16} /> 주요 일정
                              </h4>
                              <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                {scheduleSummaryParts.join(" · ") || "등록된 일정 없음"}
                              </span>
                            </div>
                          </div>

                          <fieldset
                            disabled={isSaving || isReadOnly || formData.isDeleted}
                            className={cn(
                              "px-5 pb-5 pt-4 space-y-5",
                              isSaving && "pointer-events-none select-none",
                              (formData.isDeleted || isReadOnly) && "opacity-90",
                            )}
                          >
                              {/* 하위 영역 1: 연락 관리 */}
                              <ContactScheduleSection
                                asSubSection
                                lastContactAt={formData.lastContactAt}
                                nextContactDate={formData.nextContactDate}
                                isContactRequired={formData.isContactRequired}
                                onLastContactChange={(val) =>
                                  setFormData((prev) => ({ ...prev, lastContactAt: val }))
                                }
                                onNextContactDateChange={(val) =>
                                  setFormData((prev) => ({ ...prev, nextContactDate: val }))
                                }
                                onContactRequiredChange={(val) =>
                                  setFormData((prev) => ({ ...prev, isContactRequired: val }))
                                }
                                isReadOnly={isReadOnly}
                              />

                              <div className="h-px bg-neutral-100 dark:bg-neutral-800" />

                              {/* 하위 영역 2: 일정 관리 */}
                              <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                  <h5 className="text-xs font-bold text-neutral-600 dark:text-neutral-300 flex items-center gap-1.5">
                                    <Calendar size={14} className="text-blue-600 dark:text-blue-400" /> 일정 관리
                                  </h5>
                                  {!isReadOnly && (
                                    <button
                                      type="button"
                                      onClick={addSchedule}
                                      title="일정 추가"
                                      aria-label="일정 추가"
                                      className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
                                    >
                                      <Plus size={14} />
                                    </button>
                                  )}
                                </div>

                                <div className="space-y-3">
                                  {formData.schedules?.map((schedule, index) => (
                                    <div
                                      key={`${schedule.id}-${index}`}
                                      className={cn(
                                        "bg-neutral-50 dark:bg-neutral-800/60 p-4 rounded-2xl border border-neutral-100 dark:border-neutral-800 space-y-3 transition-all",
                                        schedule.completed && "opacity-60 grayscale-[0.5]",
                                      )}
                                    >
                                      <div className="flex items-center gap-3">
                                        <select
                                          disabled={schedule.completed || isReadOnly}
                                          className="w-32 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-neutral-100 dark:text-white"
                                          value={schedule.type || "meeting"}
                                          onChange={(e) =>
                                            updateSchedule(
                                              schedule.id,
                                              "type",
                                              e.target.value,
                                            )
                                          }
                                        >
                                          {Object.entries(SCHEDULE_TYPES).map(
                                            ([val, label], sIdx) => (
                                              <option key={`sched-type-${val}-${sIdx}`} value={val}>
                                                {label}
                                              </option>
                                            ),
                                          )}
                                        </select>
                                        <input
                                          disabled={schedule.completed || isReadOnly}
                                          type="text"
                                          placeholder="일정 제목"
                                          className="flex-1 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-neutral-100 dark:text-white"
                                          value={schedule.label || ""}
                                          onChange={(e) =>
                                            updateSchedule(
                                              schedule.id,
                                              "label",
                                              e.target.value,
                                            )
                                          }
                                        />
                                        {!isReadOnly && (
                                          <button
                                            type="button"
                                            onClick={() => removeSchedule(schedule.id)}
                                            className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                                          >
                                            <Trash2 size={16} />
                                          </button>
                                        )}
                                      </div>

                                      <div className="flex items-center justify-between gap-4">
                                        <div className="flex items-center gap-4 flex-1">
                                          <div className="flex items-center gap-2">
                                            <DatePicker
                                              selected={parseDate(schedule.date)}
                                              onChange={(date) =>
                                                updateSchedule(
                                                  schedule.id,
                                                  "date",
                                                  date ? format(date, "yyyy-MM-dd") : "",
                                                )
                                              }
                                              disabled={schedule.completed || isReadOnly}
                                              dateFormat="yyyy-MM-dd"
                                              locale="ko"
                                              className="w-32 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-neutral-100 dark:text-white"
                                            />
                                            {!schedule.isAllDay && (
                                              <DatePicker
                                                selected={parseDate(
                                                  `2000-01-01T${schedule.time}`,
                                                )}
                                                onChange={(date) =>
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
                                                disabled={schedule.completed || isReadOnly}
                                                locale="ko"
                                                className="w-24 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-neutral-100 dark:text-white"
                                              />
                                            )}
                                          </div>
                                          <label
                                            className={cn(
                                              "flex items-center gap-2 text-xs font-medium cursor-pointer text-neutral-500 dark:text-neutral-400",
                                              schedule.completed && "pointer-events-none",
                                            )}
                                          >
                                            <input
                                              disabled={schedule.completed || isReadOnly}
                                              type="checkbox"
                                              checked={schedule.isAllDay}
                                              onChange={(e) =>
                                                updateSchedule(
                                                  schedule.id,
                                                  "isAllDay",
                                                  e.target.checked,
                                                )
                                              }
                                              className="w-4 h-4 rounded border-neutral-300 text-blue-600"
                                            />
                                            종일
                                          </label>
                                        </div>
                                      </div>

                                      <textarea
                                        disabled={schedule.completed || isReadOnly}
                                        placeholder="메모를 입력하세요..."
                                        className={cn(
                                          "w-full bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500 min-h-[60px] resize-none disabled:bg-neutral-100 dark:text-white",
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
                                  {(!formData.schedules ||
                                    formData.schedules.length === 0) && (
                                    <p className="text-center py-4 text-sm text-neutral-400 italic">
                                      추가된 일정이 없습니다.
                                    </p>
                                  )}
                                </div>
                              </div>
                          </fieldset>
                        </div>
                      );
                    })()}
                </div>
                </div>

                {/* Sticky Bottom Save Bar */}
                {(() => {
                  const isForeignerJobSeeker =
                    formData.customerType === "foreigner" && Boolean(formData.isJobSeeker);
                  let missingRequiredCount = 0;
                  if (!formData.customerType) missingRequiredCount += 1;
                  if (!(formData.customerName || "").trim()) missingRequiredCount += 1;
                  if (!formData.isJobSeeker && !(formData.customerContact || "").trim())
                    missingRequiredCount += 1;
                  if (!(formData.assignedStaffId || "").trim()) missingRequiredCount += 1;
                  if (!(formData.type || "").trim()) missingRequiredCount += 1;
                  if (formData.status === "preparation" && !formData.submissionDeadline)
                    missingRequiredCount += 1;
                  if (
                    isOtherTaskContent(formData.taskContent) &&
                    !(formData.customTaskContent || "").trim()
                  )
                    missingRequiredCount += 1;
                  missingRequiredCount += (formData.additionalTasks || []).filter(
                    (st) =>
                      isOtherTaskContent(st.taskContent) &&
                      !(st.customTaskContent || "").trim(),
                  ).length;
                  missingRequiredCount += (formData.itemizedFees || []).filter(
                    (item: any) => !(item.label || "").trim(),
                  ).length;
                  missingRequiredCount += (formData.itemizedFees || []).filter(
                    (item: any) =>
                      item.feeType === "EXPENSE" &&
                      item._isNewExpense &&
                      (!item.expensePayerType ||
                        (item.expensePayerType === "EMPLOYEE" && !item.expensePayerId)),
                  ).length;
                  if (isForeignerJobSeeker) {
                    missingRequiredCount += ((seekerFormData as any).itemizedFees || []).filter(
                      (item: any) =>
                        item.feeType === "EXPENSE" &&
                        item._isNewExpense &&
                        (!item.expensePayerType ||
                          (item.expensePayerType === "EMPLOYEE" && !item.expensePayerId)),
                    ).length;
                  }

                  return (
                    <div className="shrink-0 sticky bottom-0 z-20 px-6 py-4 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-sm border-t border-neutral-100 dark:border-neutral-800 flex flex-col gap-3">
                      {saveFailedFiles.length > 0 && !isReadOnly && (
                        <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-bold text-red-700 dark:text-red-300">
                              업무는 저장되었지만 아래 파일 {saveFailedFiles.length}건 업로드에 실패했습니다.
                            </p>
                            <div className="space-y-0.5 max-h-24 overflow-y-auto">
                              {saveFailedFiles.map((f, i) => (
                                <p key={`save-fail-${i}`} className="text-xs text-red-600 dark:text-red-400 truncate">
                                  • {f.name}: {f.message || "업로드 실패"}
                                </p>
                              ))}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSubmit(undefined, undefined, true)}
                            disabled={isSaving}
                            className="shrink-0 px-3 py-1.5 text-xs font-bold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            다시 올리기
                          </button>
                        </div>
                      )}
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center">
                        {!formData.isDeleted && !isReadOnly && (
                          missingRequiredCount > 0 ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
                              <AlertCircle size={15} />
                              필수 {missingRequiredCount}개 남음
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 size={15} />
                              등록 준비 완료
                            </span>
                          )
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 sm:min-w-[360px]">
                        <button
                          type="button"
                          onClick={handleCancel}
                          disabled={isSaving}
                          className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-3 px-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-sm whitespace-nowrap"
                        >
                          {formData.isDeleted || isReadOnly ? "닫기" : "취소"}
                        </button>
                        {selectedTask && formData.isDeleted && !isReadOnly && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRestore(selectedTask.id)}
                              disabled={isSaving}
                              className="flex-1 bg-emerald-50 dark:bg-emerald-900/10 text-emerald-500 dark:text-emerald-400 font-bold py-3 px-4 rounded-2xl hover:bg-emerald-100 dark:hover:bg-emerald-900/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-sm whitespace-nowrap"
                            >
                              복구
                            </button>
                            {canDeleteTask(selectedTask) && (
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(selectedTask.id)}
                                disabled={isSaving}
                                className="flex-1 bg-rose-50 dark:bg-rose-900/10 text-rose-600 dark:text-rose-400 font-bold py-3 px-4 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-sm whitespace-nowrap"
                              >
                                영구 삭제
                              </button>
                            )}
                          </>
                        )}
                        {selectedTask && !formData.isDeleted && !isReadOnly && canDeleteTask(selectedTask) && (
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(selectedTask.id)}
                            disabled={isSaving}
                            className="flex-1 bg-rose-50 dark:bg-rose-900/10 text-rose-600 dark:text-rose-400 font-bold py-3 px-4 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-sm whitespace-nowrap"
                          >
                            삭제
                          </button>
                        )}
                        {!formData.isDeleted && !isReadOnly && (
                          <button
                            type="submit"
                            disabled={isSaving}
                            className="flex-[2] bg-blue-600 text-white font-bold py-3 px-5 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed text-sm whitespace-nowrap"
                          >
                            {isSaving ? (
                              <Loader2 size={18} className="animate-spin" />
                            ) : (
                              <Save size={18} />
                            )}
                            {isSaving ? "저장 중..." : "저장"}
                          </button>
                        )}
                      </div>
                      </div>
                    </div>
                  );
                })()}
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Itemized Fee Detail Modal */}
      <FeeItemDetailModal
        isOpen={Boolean(
          isModalOpen &&
            detailFeeItemId &&
            (formData.itemizedFees || []).some((it: any) => it.id === detailFeeItemId),
        )}
        onClose={() => setDetailFeeItemId(null)}
        item={
          detailFeeItemId
            ? ((formData.itemizedFees || []).find((it: any) => it.id === detailFeeItemId) ||
                null)
            : null
        }
        staff={staff}
        canEditFee={
          !formData.isDeleted &&
          (!isReadOnly || isFeeEditing) &&
          canManageTaskFeeForProfile(profile)
        }
        isSaving={isSavingFeeDetail}
        onSave={handleSaveFeeDetail}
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
                <button
                  onClick={() => {
                    setIsPostcodeOpen(false);
                    setPostcodeTarget(null);
                  }}
                  className="p-2 hover:bg-neutral-100 rounded-full"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-2">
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
            onApply={handleChecklistOcrApply}
          />
        )}
      </React.Suspense>
      <ConfirmModal
        isOpen={isCancelConfirmOpen}
        title={selectedTask ? "저장하지 않고 닫기" : "업무 등록 취소"}
        message={
          selectedTask
            ? "저장 대기 중인 파일이 있습니다. 저장하지 않고 닫으면 대기 중인 파일이 사라집니다. 닫으시겠습니까?"
            : "저장 대기 중인 파일이 있습니다. 정말 업무 등록을 취소하시겠습니까?"
        }
        confirmText="취소하기"
        cancelText="계속 작성"
        onConfirm={handleCancelConfirm}
        onCancel={() => setIsCancelConfirmOpen(false)}
        type="danger"
        isLoading={isDeleting}
      />
      <ConfirmModal
        isOpen={isUnlinkSeekerConfirmOpen}
        title="구직 등록 해제"
        message="구직 등록을 해제할까요? 구직자 정보는 업무목록의 구직자 탭에 남아 있습니다"
        confirmText="해제"
        cancelText="취소"
        onConfirm={handleConfirmUnlinkJobSeeker}
        onCancel={() => setIsUnlinkSeekerConfirmOpen(false)}
        type="warning"
      />

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteConfirmId}
        title={isPermanentDelete ? "업무 영구 삭제" : "업무 삭제"}
        message={
          isPermanentDelete
            ? "정말 이 업무를 영구적으로 완전히 삭제하시겠습니까?\n\n이 작업은 되돌릴 수 없으며 복구가 불가능합니다.\n\n• 해당 업무와 연동된 구직 외국인 등록 내역이 있다면 함께 삭제됩니다.\n• 고객 목록의 고객 카드는 안전하게 보존됩니다.\n• 고객 공통 서류 및 다른 업무는 안전하게 유지됩니다."
            : "정말 이 업무를 삭제(휴지통 이동)하시겠습니까?"
        }
        confirmText={isPermanentDelete ? "영구 삭제" : "삭제"}
        onConfirm={() => deleteConfirmId && handleDelete(deleteConfirmId)}
        onCancel={() => setDeleteConfirmId(null)}
        type="danger"
        isLoading={isDeleting}
      />

      <ConfirmModal
        isOpen={saveConfirm}
        title="업무 저장"
        message="입력하신 내용으로 업무를 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={() => handleSubmit()}
        onCancel={() => setSaveConfirm(false)}
        type="info"
        isLoading={isSaving}
      />

      <ConfirmModal
        isOpen={Boolean(pendingDepositRevertConfirm)}
        title="계약금 입금일 삭제"
        message="업무를 상담, 구직자를 등록으로 되돌릴까요?"
        confirmText="예"
        cancelText="아니오"
        onConfirm={() => {
          const pending = pendingDepositRevertConfirm;
          setPendingDepositRevertConfirm(null);
          if (!pending) return;
          if (pending.source === "feeOnly") {
            handleSaveFee(pending.overrideItemizedFees, {
              ...pending.feeOptions,
              depositClearDecision: "revert",
            });
          } else {
            handleSubmit(undefined, "revert");
          }
        }}
        onCancel={() => {
          const pending = pendingDepositRevertConfirm;
          setPendingDepositRevertConfirm(null);
          if (!pending) return;
          if (pending.source === "feeOnly") {
            handleSaveFee(pending.overrideItemizedFees, {
              ...pending.feeOptions,
              depositClearDecision: "keep",
            });
          } else {
            handleSubmit(undefined, "keep");
          }
        }}
        type="warning"
        isLoading={isSaving}
      />

      <ConfirmModal
        isOpen={!!fileToDelete}
        title="첨부파일 삭제"
        message={fileToDelete?.warningMessage || "해당 제출서류를 삭제하시겠습니까?"}
        confirmText="삭제"
        onConfirm={() => {
          if (fileToDelete) {
            executeFileDelete(fileToDelete.id, fileToDelete.index);
          }
        }}
        onCancel={() => setFileToDelete(null)}
        type="danger"
        isLoading={isDeleting}
      />

      {isWarrantModalOpen && currentApplicationTask && profile && (
        <WarrantModal
          isOpen={isWarrantModalOpen}
          onClose={() => setIsWarrantModalOpen(false)}
          task={currentApplicationTask}
          profile={profile}
          isImmigration={warrantType === "immigration"}
        />
      )}

      {isAgencyConfirmationModalOpen && currentApplicationTask && profile && (
        <AgencyConfirmationModal
          isOpen={isAgencyConfirmationModalOpen}
          onClose={() => setIsAgencyConfirmationModalOpen(false)}
          task={currentApplicationTask}
          profile={profile}
        />
      )}

      {isAgencyReceiptLedgerModalOpen && profile && (
        <AgencyReceiptLedgerModal
          isOpen={isAgencyReceiptLedgerModalOpen}
          onClose={() => setIsAgencyReceiptLedgerModalOpen(false)}
          tasks={tasks}
          profile={profile}
          initialSelectedTaskId={currentApplicationTask?.id}
        />
      )}

      {isIntegratedApplicationModalOpen &&
        currentApplicationTask &&
        profile && (
          <IntegratedApplicationModal
            isOpen={isIntegratedApplicationModalOpen}
            onClose={() => setIsIntegratedApplicationModalOpen(false)}
            task={currentApplicationTask}
            profile={profile}
          />
        )}

      {isContractModalOpen && currentContractTask && (
        <DelegationContractModal
          isOpen={isContractModalOpen}
          onClose={() => setIsContractModalOpen(false)}
          task={currentContractTask}
          profile={profile}
        />
      )}

      {isBatchDocumentModalOpen && selectedTask && profile && (
        <BatchDocumentModal
          isOpen={isBatchDocumentModalOpen}
          onClose={() => {
            setIsBatchDocumentModalOpen(false);
            setBatchInitialSelectedKeys(null);
          }}
          initialSelectedTemplateKeys={batchInitialSelectedKeys}
          task={selectedTask}
          profile={profile}
          templates={templates}
          taskChecklists={taskChecklists}
          visaTypes={visaTypes}
          users={staff}
          customers={customers}
          nationalities={nationalities}
          visaTaskContents={visaTaskContents}
          onTaskUpdated={(updatedTask) => {
            setSelectedTask(updatedTask);
            setFormData((prev: any) =>
              prev && prev.id === updatedTask.id
                ? { ...prev, ...updatedTask }
                : prev,
            );
          }}
        />
      )}

      <ResidenceProviderModal
        isOpen={isResidenceProviderModalOpen}
        onClose={() => setIsResidenceProviderModalOpen(false)}
        onSave={(data) => setFormData({ ...formData, residenceProvider: data })}
        profile={profile}
        assignedStaffId={selectedTask?.assignedStaffId || formData.assignedStaffId}
        assignedStaffName={selectedTask?.assignedStaffName || formData.assignedStaffName}
        initialData={
          formData.residenceProvider || {
            id: crypto.randomUUID(),
            name: "",
            nationality: "",
            gender: "male",
            registrationNumber: "",
            contact: "",
            relationship: "relative",
            ownershipType: "self",
            housingType: "house",
            providerDate: "",
            foreignerName: formData.customerName || "",
            foreignerRegistrationNumber: formData.registrationNumber || "",
            foreignerNationality: formData.nationality || "",
            foreignerContact: formData.customerContact || "",
            foreignerAddress:
              [formData.customerAddress, formData.customerAddressDetail]
                .filter(Boolean)
                .join(" ") || "",
            companyName: "",
          }
        }
      />

      <IdentityGuarantorModal
        isOpen={isIdentityGuarantorModalOpen}
        onClose={() => setIsIdentityGuarantorModalOpen(false)}
        onSave={(data) => setFormData({ ...formData, identityGuarantor: data })}
        initialData={formData.identityGuarantor}
      />

      {isCustomerSignatureModalOpen && formData.customerId && (() => {
        const linkedCust = customers.find(c => c.id === formData.customerId);
        const signatureTargetCust: Customer = linkedCust || {
          id: formData.customerId,
          name: formData.customerName || "고객",
          nameKor: formData.customerNameKor || "",
          contact: formData.customerContact || "",
          email: formData.customerEmail || "",
          birthDate: formData.customerBirthDate || "",
          gender: formData.customerGender || "male",
          type: formData.customerType === "domestic" ? "domestic" : "foreigner",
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
              setToast({
                message: `고객 전자서명이 성공적으로 등록되었습니다. (v${newSig.version})`,
                type: "success",
              });
              setFormData(prev => ({
                ...prev,
                activeSignature: newSig,
              }));
            }}
          />
        );
      })()}

      {selectedDescriptionModal && (
        <AnimatePresence>
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
            >
              <div className="p-4 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-3">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white [word-break:keep-all]">
                  {selectedDescriptionModal.title}
                </h3>
                <button
                  onClick={() => setSelectedDescriptionModal(null)}
                  className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors shrink-0"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar">
                <DetailDescriptionRenderer
                  content={selectedDescriptionModal.content}
                  onImageClick={(src, e) => {
                    const markdownContainer = e.currentTarget.closest(
                      ".namu-description-content",
                    );
                    const allImages = Array.from(
                      markdownContainer?.querySelectorAll("img") || [],
                    ).map((img) => img.src);
                    const index = allImages.indexOf(src);
                    setSelectedImage({
                      src,
                      index: Math.max(0, index),
                      images: allImages.length > 0 ? allImages : [src],
                    });
                  }}
                />
              </div>
            </motion.div>
          </div>
        </AnimatePresence>
      )}

      {/* Target Image Modal */}
      <AnimatePresence>
        {selectedImage && (
          <ImageViewerModal
            selectedImage={selectedImage}
            onClose={() => setSelectedImage(null)}
            onNavigate={(newIndex) => {
              setSelectedImage((prev) =>
                prev
                  ? {
                      ...prev,
                      index: newIndex,
                      src: prev.images[newIndex],
                    }
                  : null,
              );
            }}
          />
        )}
      </AnimatePresence>

      {/* Photo Preview Modal */}
      <PhotoPreviewModal
        isOpen={!!previewPhotoData}
        onClose={() => setPreviewPhotoData(null)}
        photoUrl={previewPhotoData?.url || ""}
        title={previewPhotoData?.title}
        subtitle={previewPhotoData?.subtitle}
      />

      {/* Document Viewer Modal */}
      <AnimatePresence>
        {isDocumentViewerOpen && (
          <DocumentViewerModal
            files={sortCustomerDocuments(buildTaskCustomerPreviewItems())}
            onClose={() => setIsDocumentViewerOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Upload Choice Modal */}
      {/* Upload Rename Modal */}
      <AnimatePresence>
        {uploadRenameModal && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-md overflow-hidden"
            >
              <div className="p-5 border-b border-neutral-100 dark:border-neutral-800 flex justify-between items-center bg-neutral-50 dark:bg-neutral-900/50">
                <h3 className="text-base font-bold text-neutral-950 dark:text-neutral-50 flex items-center gap-2">
                  <Paperclip className="w-5 h-5 text-blue-500" />
                  첨부 파일명 확인 및 수정
                </h3>
                <button
                  type="button"
                  onClick={() => setUploadRenameModal(null)}
                  className="p-1 hover:bg-neutral-200 dark:hover:bg-neutral-800 rounded-lg text-neutral-500 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {uploadRenameModal.docName && (
                  <div className="flex items-center gap-2 p-2.5 bg-blue-50/60 dark:bg-blue-950/30 rounded-xl border border-blue-200 dark:border-blue-900/50 text-xs text-blue-700 dark:text-blue-300">
                    <FileText size={15} className="shrink-0 text-blue-500" />
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-neutral-500 dark:text-neutral-400">구분 항목: </span>
                      <span className="font-bold">{uploadRenameModal.docName}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    저장할 파일명
                  </label>
                  <input
                    type="text"
                    value={uploadRenameModal.customName}
                    onChange={(e) =>
                      setUploadRenameModal((prev) =>
                        prev ? { ...prev, customName: e.target.value } : null
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        if (e.nativeEvent.isComposing) return;
                        e.preventDefault();
                        handleConfirmUploadRename();
                      } else if (e.key === "Escape") {
                        setUploadRenameModal(null);
                      }
                    }}
                    autoFocus
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 focus:border-blue-500 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl text-sm font-medium text-neutral-900 dark:text-neutral-100 outline-none transition"
                    placeholder="저장할 파일명을 입력하세요"
                  />
                  <p className="text-[11px] text-neutral-400 dark:text-neutral-500 flex items-center justify-between">
                    <span>원본: {uploadRenameModal.file.name}</span>
                    <span>({(uploadRenameModal.file.size / 1024).toFixed(1)} KB)</span>
                  </p>
                </div>
              </div>

              <div className="p-4 bg-neutral-50 dark:bg-neutral-900/80 border-t border-neutral-100 dark:border-neutral-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUploadRenameModal(null)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 rounded-xl transition"
                >
                  취소 (Esc)
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUploadRename}
                  className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition flex items-center gap-1.5"
                >
                  <Upload size={14} />
                  첨부 및 등록 (Enter)
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {uploadChoiceModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 rounded-xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex justify-between items-center bg-neutral-50 dark:bg-neutral-900/50">
                <h3 className="text-lg font-bold text-neutral-950 dark:text-neutral-50 flex items-center gap-2">
                  <Upload className="w-5 h-5 text-emerald-500" />
                  새로운 문서 업로드 선택
                </h3>
                <button
                  onClick={() => setUploadChoiceModal(null)}
                  className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded text-neutral-500 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  고객 보관함에 이미 등록된{" "}
                  <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                    {uploadChoiceModal.documentType === "passport" ? "여권" : "외국인등록증"}
                  </span>{" "}
                  문서가 존재합니다. 어떤 방식으로 업로드하시겠습니까?
                </p>

                <div className="space-y-3">
                  {/* Option 1: Register as Latest */}
                  <button
                    onClick={() =>
                      queueLocalTaskFile(
                        uploadChoiceModal.file,
                        uploadChoiceModal.docName,
                        uploadChoiceModal.documentType
                      )
                    }
                    className="w-full text-left p-4 border border-emerald-200 hover:border-emerald-500 bg-emerald-50/30 hover:bg-emerald-50/60 dark:border-emerald-900/30 dark:hover:border-emerald-800 dark:bg-emerald-950/10 dark:hover:bg-emerald-950/20 rounded-lg transition group"
                  >
                    <div className="font-semibold text-sm text-emerald-900 dark:text-emerald-300 group-hover:text-emerald-700 dark:group-hover:text-emerald-200 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      고객 최신 문서로 등록
                    </div>
                    <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-400/80 leading-relaxed">
                      저장 버튼을 누르면 고객 보관함의 기존 문서를 보관(Archived) 처리하고 새 문서를 최신(Current) 대표 문서로 설정합니다.
                    </p>
                  </button>

                  {/* Option 2: Use for task only */}
                  <button
                    onClick={() =>
                      queueLocalTaskFile(
                        uploadChoiceModal.file,
                        uploadChoiceModal.docName
                      )
                    }
                    className="w-full text-left p-4 border border-neutral-200 hover:border-neutral-400 bg-neutral-50/50 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:border-neutral-700 dark:bg-neutral-900/30 dark:hover:bg-neutral-900/50 rounded-lg transition"
                  >
                    <div className="font-semibold text-sm text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-neutral-500" />
                      현재 업무에만 사용
                    </div>
                    <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      고객 보관함의 문서를 변경하지 않고, 업로드한 파일을 현재 업무의 제출서류로만 사용합니다.
                    </p>
                  </button>
                </div>
              </div>

              <div className="p-4 bg-neutral-50 dark:bg-neutral-900/50 border-t border-neutral-100 dark:border-neutral-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUploadChoiceModal(null)}
                  className="px-4 py-2 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-sm text-neutral-700 dark:text-neutral-300 transition"
                >
                  취소
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Document History Modal */}
      <AnimatePresence>
        {docHistoryModal?.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 rounded-xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-lg overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex justify-between items-center bg-neutral-50 dark:bg-neutral-900/50 shrink-0">
                <h3 className="text-lg font-bold text-neutral-950 dark:text-neutral-50 flex items-center gap-2">
                  <History className="w-5 h-5 text-neutral-500" />
                  {docHistoryModal.documentType === "passport"
                    ? "여권"
                    : docHistoryModal.documentType === "profile_image"
                      ? "프로필 사진"
                      : "외국인등록증"} 이력 관리
                </h3>
                <button
                  onClick={() => setDocHistoryModal(null)}
                  className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded text-neutral-500 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 overflow-y-auto flex-1 bg-neutral-50/50 dark:bg-neutral-950/20">
                {docHistoryModal.docs.length === 0 ? (
                  <div className="text-center py-12 text-neutral-500 dark:text-neutral-400">
                    등록된 문서 이력이 없습니다.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {docHistoryModal.docs.map((doc, idx) => {
                      const isCurrent = doc.isCurrent;
                      const linkedEntry = (formData.linkedDocuments as any)?.[docHistoryModal.documentType];
                      const isLinkedToThisTask = Boolean(
                        linkedEntry?.customerDocumentId === doc.id ||
                          linkedEntry?.front?.customerDocumentId === doc.id ||
                          linkedEntry?.back?.customerDocumentId === doc.id
                      );
                      const uploadedDate = doc.uploadedAt 
                        ? format(new Date(doc.uploadedAt), "yyyy.MM.dd HH:mm")
                        : "알수없음";
                      const docDateLabel = getCommonDocDateLabel(doc, docHistoryModal.docs);
                        
                      return (
                        <div
                          key={doc.id ? `doc-hist-${doc.id}-${idx}` : `doc-hist-${idx}`}
                          className={`p-4 border rounded-xl transition flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                            isLinkedToThisTask
                              ? "border-blue-300 dark:border-blue-700 bg-blue-50/30 dark:bg-blue-950/20"
                              : isCurrent
                                ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/10"
                                : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                          }`}
                        >
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-sm text-neutral-900 dark:text-neutral-100 break-all">
                                {doc.fileName}
                              </span>
                              {(doc as any).documentSide && (
                                <span className="px-1.5 py-0.5 text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded">
                                  {(doc as any).documentSide === "front" ? "앞면" : "뒷면"}
                                </span>
                              )}
                              {isLinkedToThisTask && (
                                <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded-full">
                                  이 업무에 연결됨
                                </span>
                              )}
                              {isCurrent ? (
                                <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 rounded-full">
                                  고객 최신 ({docDateLabel})
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 rounded-full">
                                  이전 문서 ({docDateLabel})
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400 space-y-0.5">
                              <div><strong>등록일:</strong> {uploadedDate}</div>
                              <div><strong>등록자:</strong> {doc.uploadedByName || "알수없음"}</div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap shrink-0">
                            {/* Document OCR Button */}
                            <DocumentOcrButton
                              isAdmin={profile.role === "admin"}
                              documentId={doc.id}
                              documentType={docHistoryModal.documentType}
                              driveFileId={doc.driveFileId}
                              mimeType={doc.mimeType || "image/jpeg"}
                              ocrStatus={doc.ocrStatus || null}
                              ocrData={doc.ocrData || null}
                              customerData={formData}
                              onOcrComplete={(status, data, conf, errs) =>
                                handleOcrComplete(doc.id, status, data, conf, errs)
                              }
                              onApplyToCustomer={handleApplyOcrToCustomer}
                            />

                            {/* Preview */}
                            {(doc.driveFileId || doc.webViewLink) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const items = docHistoryModal.docs.map((d: any) => ({
                                    driveFileId: d.driveFileId,
                                    url: d.webViewLink,
                                    fallbackUrl: d.webViewLink,
                                    name: d.fileName,
                                    mimeType: d.mimeType,
                                    subtitle: getCommonDocDateLabel(d, docHistoryModal.docs),
                                  }));
                                  openDocumentListPreview(items, idx);
                                }}
                                className="p-2 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 transition bg-white dark:bg-neutral-900 cursor-pointer"
                                title="미리보기"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            )}
                            {/* Download */}
                            {(doc.driveFileId || doc.webViewLink) && (
                              <button
                                type="button"
                                onClick={() => downloadAuthenticatedDriveFile(doc.driveFileId, doc.fileName, doc.webViewLink).catch((err) => console.error("[TaskList] doc download failed:", err))}
                                className="p-2 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 transition bg-white dark:bg-neutral-900 cursor-pointer"
                                title="다운로드"
                              >
                                <Download className="w-4 h-4" />
                              </button>
                            )}
                            {/* Apply only to this task */}
                            {!isLinkedToThisTask && !isReadOnly && !formData.isDeleted && (
                              <button
                                type="button"
                                onClick={() => handleApplyVersionToCurrentTask(doc, docHistoryModal.documentType)}
                                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg transition border bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 cursor-pointer"
                                title="다른 업무와 고객 최신 서류는 유지하고 이 업무에만 이 버전을 연결합니다"
                              >
                                이 업무에만 적용
                              </button>
                            )}
                            {/* Set as Current (Customer Latest) */}
                            {!isCurrent && (
                              <button
                                type="button"
                                onClick={() => handleSetRepresentativeDoc(doc.id, docHistoryModal.documentType)}
                                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition border ${
                                  profile.role === "admin" || profile.role === "manager"
                                    ? "bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700"
                                    : "bg-neutral-100 text-neutral-400 border-neutral-200 cursor-not-allowed dark:bg-neutral-800/50 dark:text-neutral-500"
                                }`}
                                disabled={profile.role !== "admin" && profile.role !== "manager"}
                                title={profile.role !== "admin" && profile.role !== "manager" ? "관리자 권한 필요" : "고객 대표(최신) 문서로 설정"}
                              >
                                {profile.role !== "admin" && profile.role !== "manager" ? "권한없음" : "대표 설정"}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="p-4 bg-neutral-50 dark:bg-neutral-900/50 border-t border-neutral-100 dark:border-neutral-800 flex justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => setDocHistoryModal(null)}
                  className="px-4 py-2 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 rounded-lg text-sm font-semibold text-white dark:text-neutral-950 transition"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* OCR Suggestion Modal */}
      <AnimatePresence>
        {postUploadOcrModal && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 rounded-xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-sm p-6 overflow-hidden space-y-4"
            >
              <div className="flex items-center gap-2.5 text-blue-600 dark:text-blue-400">
                <Sparkles className="w-5 h-5 animate-pulse" />
                <h3 className="font-bold text-lg text-neutral-950 dark:text-neutral-50">
                  문서 업로드 완료
                </h3>
              </div>
              <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
                문서 업로드가 완료되었습니다.<br />
                문서 정보를 자동으로 인식하시겠습니까?
              </p>
              <div className="flex flex-col gap-2 pt-2">
                <div>
                  <DocumentOcrButton
                    isAdmin={profile.role === "admin"}
                    documentId={postUploadOcrModal.documentId}
                    documentType={postUploadOcrModal.documentType}
                    driveFileId={postUploadOcrModal.driveFileId}
                    mimeType={postUploadOcrModal.mimeType}
                    file={postUploadOcrModal.file}
                    ocrStatus={null}
                    ocrData={null}
                    customerData={formData}
                    variant="primary"
                    onOcrComplete={(status, data, conf, errs) => 
                      handleOcrComplete(postUploadOcrModal.documentId, status, data, conf, errs)
                    }
                    onApplyToCustomer={handleApplyOcrToCustomer}
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPostUploadOcrModal(null)}
                    className="flex-1 py-2 px-3 font-sans text-xs font-medium text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg transition"
                  >
                    나중에 분석
                  </button>
                  <button
                    onClick={() => setPostUploadOcrModal(null)}
                    className="flex-1 py-2 px-3 font-sans text-xs font-medium text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg transition"
                  >
                    닫기
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <React.Suspense fallback={null}>
        {showResidenceCardModal && (
          <ResidenceCardUploadModal
            isOpen={showResidenceCardModal}
            onClose={() => setShowResidenceCardModal(false)}
            onSave={handleResidenceCardSave}
            frontStatus={frontStatus}
            backStatus={backStatus}
            setFrontStatus={setFrontStatus}
            setBackStatus={setBackStatus}
            existingValues={{
              customerName: formData.customerName,
              customerBirthDate: formData.customerBirthDate,
              nationality: formData.nationality,
              registrationNumber: formData.registrationNumber,
              visaType: formData.visaType,
              stayEndDate: formData.stayEndDate,
            }}
          />
        )}
      </React.Suspense>
      <OcrProgressModal
        isOpen={isOcrAnalyzing}
        step={ocrStep}
        progress={ocrProgress}
        onCancel={() => {
          if (ocrAbortControllerRef.current) {
            ocrAbortControllerRef.current.abort();
            ocrAbortControllerRef.current = null;
          }
          if (ocrAbortController) ocrAbortController.abort();
          setIsOcrAnalyzing(false);
          setOcrAbortController(null);
        }}
        documentType={ocrDocumentType}
      />

      {showOcrReview && ocrResult && (
        <OcrReviewModal
          isAdmin={profile.role === "admin"}
          isOpen={showOcrReview}
          onClose={() => {
            if (ocrAbortControllerRef.current) {
              ocrAbortControllerRef.current.abort();
              ocrAbortControllerRef.current = null;
            }
            if (ocrAbortController) ocrAbortController.abort();
            setIsOcrAnalyzing(false);
            setOcrAbortController(null);
            setShowOcrReview(false);
          }}
          documentType="passport"
          ocrStatus={ocrResult.ocrStatus || ""}
          ocrData={ocrResult.ocrData}
          diagnostic={ocrResult.ocrDiagnostic}
          customerData={formData}
          sourceFile={passportFile}
          onNationalityChange={resolveOcrNationality}
          onGenderChange={resolveOcrGender}
          ocrNationalityCandidates={ocrNationalityCandidates}
          ocrNationalityStatus={ocrNationalityStatus}
          ocrSelectedNationalityId={ocrSelectedNationalityId}
          onOcrSelectedNationalityIdChange={setOcrSelectedNationalityId}
          ocrResolvedGender={ocrResolvedGender}
          ocrFields={ocrFields}
          onOcrFieldsChange={setOcrFields}
          ocrEditedValues={ocrEditedValues}
          onOcrEditedValuesChange={setOcrEditedValues}
          onReRecognize={() => handleStartPassportOcr(true)}
          isRecognizing={isOcrAnalyzing}
          onApply={(selectedFields, saveOnlyOcr) => {
            if (saveOnlyOcr) {
              setToast({ message: "여권 OCR 원본 인식 결과가 보관되었습니다.", type: "info" });
              setShowOcrReview(false);
              return;
            }

            const checkedFields = ocrFields.filter(f => f.shouldApply);
            if (checkedFields.length === 0) {
              setToast({ message: "선택된 반영 항목이 없습니다.", type: "error" });
              return;
            }

            const updates: Partial<Task> = {};
            const appliedList: string[] = [];
            const skippedList: { label: string; reason: string }[] = [];

            checkedFields.forEach(f => {
              const rawValue = ocrEditedValues[f.key];
              if (f.key === "customerName") {
                const val = (rawValue || "").trim();
                if (val) {
                  updates.customerName = val;
                  appliedList.push("영문성명/이름");
                } else {
                  skippedList.push({ label: "영문성명/이름", reason: "인식된 영문성명이 비어있습니다." });
                }
              } else if (f.key === "customerBirthDate") {
                const normalized = normalizeBirthDate(rawValue);
                if (normalized) {
                  updates.customerBirthDate = normalized;
                  appliedList.push("생년월일");
                } else {
                  skippedList.push({ label: "생년월일", reason: "유효하지 않은 날짜 형식입니다." });
                }
              } else if (f.key === "passportNumber") {
                const val = (rawValue || "").trim();
                if (val) {
                  updates.passportNumber = val;
                  appliedList.push("여권번호");
                } else {
                  skippedList.push({ label: "여권번호", reason: "인식된 여권번호가 비어있습니다." });
                }
              } else if (f.key === "passportExpiryDate") {
                const normalized = normalizeBirthDate(rawValue);
                if (normalized) {
                  updates.passportExpiryDate = normalized;
                  appliedList.push("여권만료일");
                } else {
                  skippedList.push({ label: "여권만료일", reason: "유효하지 않은 날짜 형식입니다." });
                }
              } else if (f.key === "passportIssueDate") {
                const normalized = normalizeBirthDate(rawValue);
                if (!normalized) {
                  skippedList.push({ label: "여권발급일", reason: "유효하지 않은 날짜 형식입니다." });
                } else {
                  const todayStr = format(new Date(), "yyyy-MM-dd");
                  let targetExpiryDate = updates.passportExpiryDate;
                  if (!targetExpiryDate) {
                    const expiryField = checkedFields.find(cf => cf.key === "passportExpiryDate");
                    if (expiryField) {
                      const rawExpiry = ocrEditedValues["passportExpiryDate"];
                      const normalizedExpiry = normalizeBirthDate(rawExpiry);
                      if (normalizedExpiry) {
                        targetExpiryDate = normalizedExpiry;
                      }
                    }
                  }
                  if (!targetExpiryDate) {
                    targetExpiryDate = normalizeBirthDate(formData.passportExpiryDate) || undefined;
                  }

                  if (normalized > todayStr) {
                    skippedList.push({ label: "여권발급일", reason: "미래의 날짜는 발급일이 될 수 없습니다." });
                  } else if (targetExpiryDate && normalized >= targetExpiryDate) {
                    skippedList.push({ label: "여권발급일", reason: "발급일은 만료일보다 이전이어야 합니다." });
                  } else {
                    updates.passportIssueDate = normalized;
                    appliedList.push("여권발급일");
                  }
                }
              } else if (f.key === "nationality") {
                if (ocrNationalityStatus === "invalid") {
                  skippedList.push({ label: "국적", reason: "유효하지 않은 국적 코드입니다." });
                } else if (ocrNationalityStatus === "no_match") {
                  skippedList.push({ label: "국적", reason: "일치하는 관리자 국적 설정이 없습니다." });
                } else if (ocrNationalityStatus === "multiple" && !ocrSelectedNationalityId) {
                  skippedList.push({ label: "국적", reason: "복수 후보 중 선택된 국적이 없습니다." });
                } else {
                  const candidate = ocrNationalityCandidates.find(c => c.id === ocrSelectedNationalityId);
                  if (candidate) {
                    updates.nationality = candidate.name;
                    updates.nationalityId = candidate.id;
                    appliedList.push("국적");
                  } else {
                    skippedList.push({ label: "국적", reason: "선택한 국적 후보를 찾을 수 없습니다." });
                  }
                }
              } else if (f.key === "customerGender") {
                if (ocrResolvedGender === "male" || ocrResolvedGender === "female") {
                  updates.customerGender = ocrResolvedGender;
                  appliedList.push("성별");
                } else {
                  skippedList.push({ label: "성별", reason: "성별이 매칭되지 않았습니다." });
                }
              }
            });

            if (Object.keys(updates).length > 0) {
              markTaskPropRecordTouched(updates);
              setFormData(prev => ({
                ...prev,
                ...updates
              }));
            }

            let toastMessage = "";
            if (appliedList.length > 0) {
              toastMessage += `적용 완료:\n- 적용: ${appliedList.join(", ")}\n`;
            }
            if (skippedList.length > 0) {
              toastMessage += `제외됨:\n` + skippedList.map(s => `- ${s.label}: ${s.reason}`).join("\n");
            }

            setToast({
              message: toastMessage.trim() || "정보 반영을 완료했습니다.",
              type: appliedList.length > 0 ? "success" : "info"
            });

            setShowOcrReview(false);
          }}
        />
      )}

      {/* Visa Change Impact / Unregistered Checklist Protection Modal */}
      {pendingVisaChange && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
          <div className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle
                  className={cn(
                    "w-5 h-5 shrink-0",
                    pendingVisaChange.plan.isBlocked
                      ? "text-rose-500"
                      : "text-amber-500",
                  )}
                />
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  {pendingVisaChange.plan.isBlocked
                    ? "체류자격 변경 불가 (미등록 체크리스트)"
                    : "체류자격 변경 및 체크리스트 영향 확인"}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setPendingVisaChange(null)}
                className="p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm text-neutral-700 dark:text-neutral-300">
              <div
                className={cn(
                  "p-3 rounded-xl border space-y-1",
                  pendingVisaChange.plan.isBlocked
                    ? "bg-rose-50 dark:bg-rose-900/20 border-rose-200/70 dark:border-rose-800/50"
                    : "bg-amber-50 dark:bg-amber-900/20 border-amber-200/70 dark:border-amber-800/50",
                )}
              >
                <div
                  className={cn(
                    "text-xs font-semibold",
                    pendingVisaChange.plan.isBlocked
                      ? "text-rose-700 dark:text-rose-400"
                      : "text-amber-700 dark:text-amber-400",
                  )}
                >
                  {pendingVisaChange.scopeLabel}
                </div>
                <div className="font-bold text-neutral-900 dark:text-white">
                  {getVisaDisplayLabel(pendingVisaChange.plan.prevVisa)} →{" "}
                  {getVisaDisplayLabel(pendingVisaChange.plan.nextVisa)}
                </div>
              </div>

              {pendingVisaChange.plan.isBlocked ? (
                <div className="space-y-2.5 text-xs leading-relaxed">
                  <p className="font-semibold text-rose-600 dark:text-rose-400 [word-break:keep-all]">
                    선택한 체류자격에 적용할 수 있는 체크리스트가 없거나 상위 체크리스트
                    적용 제외 업무로 설정되어 있어 기존 요건·제출서류·진행률 보호를 위해
                    변경을 중단했습니다.
                  </p>
                  <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200/70 dark:border-neutral-700/70 space-y-1">
                    <div className="font-bold text-neutral-800 dark:text-neutral-200">
                      변경 제한 대상 업무
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-neutral-600 dark:text-neutral-300">
                      {pendingVisaChange.plan.blockedItems.map((item) => (
                        <li key={item.key}>
                          <span>{item.label}</span>{" "}
                          <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                            (
                            {item.transition.nextResolution.status ===
                            "fallback_blocked"
                              ? "상위 체크리스트 적용 제외 업무"
                              : "미등록 체크리스트"}
                            )
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p className="text-neutral-500 dark:text-neutral-400">
                    기존 체류자격, 요건, 제출서류, 진행 상태, 수임료 및 첨부파일은 모두
                    그대로 유지됩니다.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 text-xs leading-relaxed">
                  <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200/70 dark:border-neutral-700/70 space-y-1.5">
                    <div className="font-bold text-neutral-800 dark:text-neutral-200">
                      체크리스트 재평가 대상 업무 ({pendingVisaChange.plan.affectedItems.length}건)
                    </div>
                    <ul className="space-y-1 text-neutral-600 dark:text-neutral-300">
                      {pendingVisaChange.plan.affectedItems.map((item) => (
                        <li key={item.key} className="flex flex-col">
                          <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                            • {item.label}
                          </span>
                          <span className="pl-3 text-[11px] text-neutral-500 dark:text-neutral-400">
                            {item.transition.nextChecklist
                              ? `새 체크리스트 적용 (요건 ${item.transition.nextChecklist.requirements?.length || 0}개 · 제출서류 ${item.transition.nextChecklist.requiredDocuments?.length || 0}개)`
                              : "등록 체크리스트 없음"}
                            {(item.transition.checkedReqCount > 0 ||
                              item.transition.checkedDocCount > 0) &&
                              ` · 기존 체크 초기화 (요건 ${item.transition.checkedReqCount}건, 서류 ${item.transition.checkedDocCount}건)`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {(pendingVisaChange.plan.totalCheckedReqCount > 0 ||
                    pendingVisaChange.plan.totalCheckedDocCount > 0) && (
                    <p className="font-semibold text-rose-600 dark:text-rose-400">
                      총 체크된 요건 {pendingVisaChange.plan.totalCheckedReqCount}건,
                      제출서류 {pendingVisaChange.plan.totalCheckedDocCount}건의 진행 상태가
                      초기화됩니다. (동일 체크리스트가 유지되는 업무의 체크 상태는 보존됩니다.)
                    </p>
                  )}
                  {pendingVisaChange.feeDelta !== 0 && (
                    <p className="text-blue-700 dark:text-blue-400 font-semibold">
                      수임료 자동 계산 변동:{" "}
                      {formatCurrency(pendingVisaChange.prevTotalFee)} →{" "}
                      {formatCurrency(pendingVisaChange.nextTotalFee)}
                    </p>
                  )}
                  <p className="text-neutral-500 dark:text-neutral-400">
                    기존 첨부파일, 파일 이력 및 서식 연결 정보는 삭제되지 않고 그대로 유지됩니다.
                  </p>
                </div>
              )}
            </div>
            <div className="px-5 py-3.5 bg-neutral-50 dark:bg-neutral-800/60 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingVisaChange(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-neutral-600 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
              >
                {pendingVisaChange.plan.isBlocked
                  ? "확인 (기존 유지)"
                  : "취소 (기존 유지)"}
              </button>
              {!pendingVisaChange.plan.isBlocked && (
                <button
                  type="button"
                  onClick={() => {
                    const targetPlan = pendingVisaChange.plan;
                    setPendingVisaChange(null);
                    applyCommittedVisaChangePlan(targetPlan);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 transition-colors cursor-pointer"
                >
                  체류자격 변경 적용
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Draft vs Existing Customer Visa Mismatch Confirmation Modal */}
      {visaMismatchDialog && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
          <div className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  고객정보와 조회 체류자격 불일치 확인
                </h4>
              </div>
              <button
                type="button"
                onClick={handleKeepDraftVisaFromMismatch}
                className="p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm text-neutral-700 dark:text-neutral-300">
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                연결된 {visaMismatchDialog.sourceLabel}(
                <span className="font-bold text-neutral-900 dark:text-white">
                  {visaMismatchDialog.customerName}
                </span>
                )의 현재 체류자격과 출입국 업무 조회에서 선택한 체류자격이 서로 다릅니다.
                사용할 체류자격을 선택해 주세요.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200/70 dark:border-blue-800/50">
                  <div className="text-[11px] font-bold text-blue-700 dark:text-blue-400">
                    출입국 업무 조회 선택
                  </div>
                  <div className="mt-1 font-bold text-neutral-900 dark:text-white text-xs">
                    {getVisaDisplayLabel(visaMismatchDialog.draftVisaType)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/70 dark:border-amber-800/50">
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    {visaMismatchDialog.sourceLabel}
                  </div>
                  <div className="mt-1 font-bold text-neutral-900 dark:text-white text-xs">
                    {getVisaDisplayLabel(visaMismatchDialog.customerVisaType)}
                  </div>
                </div>
              </div>

              {isTargetVisaTaskContent(visaMismatchDialog.taskContent) &&
                visaMismatchDialog.targetVisaType && (
                  <div className="px-3 py-2 rounded-lg bg-neutral-50 dark:bg-neutral-800 text-xs text-neutral-600 dark:text-neutral-300">
                    희망 체류자격(
                    <span className="font-bold">
                      {getVisaDisplayLabel(visaMismatchDialog.targetVisaType)}
                    </span>
                    ) 기준 업무이므로 현재 체류자격 변경 시에도 희망 체류자격과 체크리스트 기준이 유지됩니다.
                  </div>
                )}

              <div className="space-y-1.5 text-xs leading-relaxed">
                {visaMismatchDialog.plan.isBlocked ? (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200/70 dark:border-rose-800/50 space-y-1 text-rose-700 dark:text-rose-300">
                    <div className="font-bold">
                      고객정보 체류자격({visaMismatchDialog.customerVisaType})에
                      적용 가능한 체크리스트가 없습니다.
                    </div>
                    <p className="[word-break:keep-all]">
                      체크리스트 미등록 또는 상위 체크리스트 적용 제외 설정으로 인해
                      기존 조회 초안의 요건·제출서류·선택 상태가 사라지지 않도록 고객
                      체류자격 적용이 제한됩니다. (대상:{" "}
                      {visaMismatchDialog.plan.blockedItems
                        .map(
                          (i) =>
                            `${i.label} [${
                              i.transition.nextResolution.status ===
                              "fallback_blocked"
                                ? "상위 적용 제외"
                                : "미등록"
                            }]`,
                        )
                        .join(", ")}
                      )
                    </p>
                  </div>
                ) : visaMismatchDialog.plan.affectedItems.length === 0 ? (
                  <p className="text-emerald-700 dark:text-emerald-400">
                    고객정보의 체류자격을 적용해도 동일 체크리스트 기준이 적용되어 기존 선택
                    요건(
                    {visaMismatchDialog.plan.mainEvaluation?.transition
                      .checkedReqCount || 0}
                    건)이 그대로 유지됩니다.
                  </p>
                ) : (
                  <>
                    <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200/70 dark:border-neutral-700/70 space-y-1">
                      <div className="font-bold text-neutral-800 dark:text-neutral-200">
                        고객 체류자격 적용 시 재평가 대상 (
                        {visaMismatchDialog.plan.affectedItems.length}건)
                      </div>
                      <ul className="space-y-0.5 text-neutral-600 dark:text-neutral-300">
                        {visaMismatchDialog.plan.affectedItems.map((item) => (
                          <li key={item.key}>
                            • {item.label}:{" "}
                            {item.transition.nextChecklist
                              ? `요건 ${item.transition.nextChecklist.requirements?.length || 0}개 · 제출서류 ${item.transition.nextChecklist.requiredDocuments?.length || 0}개 적용`
                              : "등록 체크리스트 없음"}
                          </li>
                        ))}
                      </ul>
                    </div>
                    {(visaMismatchDialog.plan.totalCheckedReqCount > 0 ||
                      visaMismatchDialog.plan.totalCheckedDocCount > 0) && (
                      <p className="font-semibold text-rose-600 dark:text-rose-400">
                        기존 조회에서 선택한 요건{" "}
                        {visaMismatchDialog.plan.totalCheckedReqCount}건의 체크 상태는
                        초기화됩니다.
                      </p>
                    )}
                  </>
                )}
                {!visaMismatchDialog.plan.isBlocked &&
                  visaMismatchDialog.feeDelta !== 0 && (
                    <p className="text-blue-700 dark:text-blue-400 font-semibold">
                      고객정보 체류자격 적용 시 예상 수임료:{" "}
                      {formatCurrency(visaMismatchDialog.prevTotalFee)} →{" "}
                      {formatCurrency(visaMismatchDialog.nextTotalFee)}
                    </p>
                  )}
                <p className="text-neutral-500 dark:text-neutral-400">
                  이 선택은 현재 신규 업무등록 화면에만 반영되며, 기존 고객 원본 데이터는
                  수정되지 않습니다.
                </p>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-neutral-50 dark:bg-neutral-800/60 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleKeepDraftVisaFromMismatch}
                className="px-4 py-2 rounded-xl text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors cursor-pointer"
              >
                조회 체류자격 유지 ({visaMismatchDialog.draftVisaType})
              </button>
              {!visaMismatchDialog.plan.isBlocked && (
                <button
                  type="button"
                  onClick={handleApplyCustomerVisaFromMismatch}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 transition-colors cursor-pointer"
                >
                  고객 체류자격 적용 ({visaMismatchDialog.customerVisaType})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <PointsCalculatorModal
        isOpen={Boolean(pointsCalcModalState)}
        onClose={() => setPointsCalcModalState(null)}
        calculator={pointsCalcModalState?.match.calculator || null}
        initialSwitches={pointsCalcModalState?.match.switchOn}
        initialSelections={pointsCalcModalState?.autoResult.selections}
        autoInfo={pointsCalcModalState?.autoResult}
        onReloadAuto={
          pointsCalcModalState
            ? () => {
                const collected = collectPointsAutoInputs(
                  formData,
                  pointsCalcModalState.includeSeeker ? seekerFormData : null,
                );
                const autoRes = buildAutoSelections(
                  pointsCalcModalState.match.calculator,
                  collected,
                );
                return {
                  selections: autoRes.selections,
                  switches: pointsCalcModalState.match.switchOn,
                  autoInfo: autoRes,
                };
              }
            : undefined
        }
        profile={profile}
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
    </div>
  );
}
