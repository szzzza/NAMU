import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Files,
  FolderCheck,
  FolderUp,
  Loader2,
  Maximize2,
  Minimize2,
  Printer,
  RefreshCw,
  Save,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Document, Page, pdfjs } from 'react-pdf';
import DatePicker, { registerLocale } from 'react-datepicker';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale/ko';
import {
  Customer,
  CustomerActiveSignature,
  Task,
  TaskChecklist,
  UserProfile,
} from '../types';
import { ResolvedPdfMapping } from '../services/pdfTemplateMappingService';
import {
  AGENCY_CONFIRMATION_TASKS,
  aggregateMissingFieldsForSelection,
  BatchDriveSaveResult,
  BatchEnteredValues,
  BatchLogicalFieldDef,
  BatchMissingFieldItem,
  BatchTemplateCandidate,
  CANONICAL_TEMPLATE_KEYS,
  checkBatchSignatureStatus,
  generateBatchPreviewPdfs,
  GeneratedBatchDocument,
  getMissingLogicalFieldsForTemplate,
  IMMIGRATION_WARRANT_MATTERS,
  loadMappingsForTemplates,
  mergeBatchPdfsForPrint,
  regenerateSingleBatchPreviewPdf,
  resolveTaskBatchCandidates,
  saveBatchDocumentsToCustomerDrive,
  saveBatchEnteredValuesToTaskAndCustomer,
} from '../services/batchDocumentService';
import { loadStaffPdfTemplateIdSet } from '../utils/templateAutoFillUtils';
import { PdfSignatureOptionBanner } from './PdfSignatureOptionBanner';
import { StaffStampSelectorBanner } from './StaffStampSelectorBanner';
import { listStaffTemplatePdfs } from '../services/staffTemplatePdfService';
import {
  STAMP_NONE_VALUE,
  StaffStampMap,
  canSelectAnyStaffStamp,
  loadAccessibleStaffStamps,
  resolveDefaultStampOwnerUid,
  templateHasAssigneeStampMapping,
} from '../services/staffStampService';
import SearchableSelect from './SearchableSelect';
import { openDocumentPreview } from '../utils/documentPreviewStore';
import {
  cn,
  formatPhoneNumber,
  formatRegistrationNumber,
  parseDate,
} from '../lib/utils';

registerLocale('ko', ko);
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

const FALLBACK_TASK_CONTENTS = [
  '외국인 등록 (Alien Registration)',
  '등록사항 변경신고 (Report of Changes in Registered Information)',
  '등록증 재발급 (Re-issuance of Registration Card)',
  '체류자격 부여 (Granting Status of Residence)',
  '체류기간 연장허가 (Extension of Stay)',
  '체류자격 변경허가 (Change of Status of Residence)',
  '체류자격 외 활동허가 (Permission for Activities outside Status of Residence)',
  '근무처변경·추가 (Change or Addition of Workplace)',
  '재입국 허가(단수, 복수) (Re-entry Permit (Single, Multiple))',
];

const SECTION_LABELS: Record<'person' | 'passport_visa' | 'workplace' | 'document', string> = {
  person: '기본 인적사항',
  passport_visa: '여권 · 체류 정보',
  workplace: '근무처 · 소득 · 계좌',
  document: '서류별 항목',
};

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;
const ZOOM_STEP = 0.15;

interface BatchDocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task;
  profile: UserProfile;
  templates: any[];
  taskChecklists: TaskChecklist[];
  visaTypes: any[];
  users: UserProfile[];
  customers: Customer[];
  nationalities: any[];
  visaTaskContents: any[];
  onTaskUpdated?: (updatedTask: Task) => void;
  initialSelectedTemplateKeys?: string[] | null;
}

export default function BatchDocumentModal({
  isOpen,
  onClose,
  task,
  profile,
  templates,
  taskChecklists,
  visaTypes,
  users,
  customers,
  nationalities,
  visaTaskContents,
  onTaskUpdated,
  initialSelectedTemplateKeys,
}: BatchDocumentModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [workingTask, setWorkingTask] = useState<Task>(task);
  const [isLoadingMappings, setIsLoadingMappings] = useState(false);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const [mappingsByKey, setMappingsByKey] = useState<
    Partial<Record<string, ResolvedPdfMapping>>
  >({});

  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [staffPdfTemplateIds, setStaffPdfTemplateIds] = useState<Set<string>>(new Set());
  const [enteredValues, setEnteredValues] = useState<BatchEnteredValues>({});
  const [cameFromMissingStep, setCameFromMissingStep] = useState(false);

  const [useSignature, setUseSignature] = useState(true);
  const [sigStatus, setSigStatus] = useState<{
    hasAnySignatureField: boolean;
    activeSignature: CustomerActiveSignature | null;
  }>({ hasAnySignatureField: false, activeSignature: null });

  const [isSavingAndGenerating, setIsSavingAndGenerating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [generatedDocs, setGeneratedDocs] = useState<GeneratedBatchDocument[]>([]);
  const [activeDocKey, setActiveDocKey] = useState<string | null>(null);
  const [pageCounts, setPageCounts] = useState<Record<string, number>>({});

  // Stage 2 ("최종 확인") states
  const [currentPageByKey, setCurrentPageByKey] = useState<Record<string, number>>({});
  const [zoom, setZoom] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [confirmedKeys, setConfirmedKeys] = useState<string[]>([]);
  const [docOverridesByKey, setDocOverridesByKey] = useState<
    Partial<Record<string, BatchEnteredValues>>
  >({});
  const [editedFieldKeysByDoc, setEditedFieldKeysByDoc] = useState<
    Partial<Record<string, string[]>>
  >({});
  const [unsavedDocKeys, setUnsavedDocKeys] = useState<string[]>([]);
  const [regeneratingKey, setRegeneratingKey] = useState<string | null>(null);
  const [isSavingDocToEntity, setIsSavingDocToEntity] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isSavingToDrive, setIsSavingToDrive] = useState(false);
  const [savedDriveKeys, setSavedDriveKeys] = useState<string[]>([]);
  const [driveFailures, setDriveFailures] = useState<
    Array<{ templateKey: string; displayName: string; error: string }>
  >([]);
  const [staffStamps, setStaffStamps] = useState<StaffStampMap>({});
  const [isLoadingStamps, setIsLoadingStamps] = useState(false);
  const [selectedStampOwnerUid, setSelectedStampOwnerUid] = useState<string>(STAMP_NONE_VALUE);

  const generatedDocsRef = useRef<GeneratedBatchDocument[]>([]);
  generatedDocsRef.current = generatedDocs;

  const docOverridesRef = useRef(docOverridesByKey);
  docOverridesRef.current = docOverridesByKey;

  const regenTimerRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const fullscreenContainerRef = useRef<HTMLDivElement | null>(null);
  const printIframeRef = useRef<HTMLIFrameElement | null>(null);

  const [containerWidth, setContainerWidth] = useState<number>(620);

  const revokeUrl = (url?: string | null) => {
    if (!url) return;
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  const revokeDocs = (docs: GeneratedBatchDocument[]) => {
    for (const d of docs) {
      revokeUrl(d.url);
    }
  };

  useEffect(() => {
    return () => {
      Object.values(regenTimerRef.current).forEach((t) => clearTimeout(t));
      revokeDocs(generatedDocsRef.current);
      if (printIframeRef.current) {
        try {
          document.body.removeChild(printIframeRef.current);
        } catch {
          // ignore
        }
        printIframeRef.current = null;
      }
    };
  }, []);

  // Measure preview pane width smoothly for responsive PDF sizing
  useEffect(() => {
    const updateWidth = () => {
      const target = isFullscreen ? fullscreenContainerRef.current : previewContainerRef.current;
      if (target) {
        const w = target.clientWidth;
        if (w > 120) {
          setContainerWidth(Math.max(260, Math.min(isFullscreen ? 980 : 680, w - (isFullscreen ? 96 : 36))));
        }
      } else if (typeof window !== 'undefined') {
        setContainerWidth(Math.max(260, Math.min(640, window.innerWidth - 64)));
      }
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    const raf = requestAnimationFrame(updateWidth);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateWidth);
    };
  }, [step, isFullscreen, activeDocKey]);

  // ESC key exits fullscreen back to final confirmation screen (never closes outer modal)
  useEffect(() => {
    if (!isFullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isFullscreen]);

  const linkedCustomer = useMemo(() => {
    if (!workingTask?.customerId) return null;
    return customers.find((c) => c.id === workingTask.customerId) || null;
  }, [customers, workingTask?.customerId]);

  const allTaskContents = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (val?: string) => {
      if (val && !seen.has(val)) {
        seen.add(val);
        list.push(val);
      }
    };
    if (visaTaskContents?.length) {
      visaTaskContents.forEach((v) => add(v.content));
    } else {
      FALLBACK_TASK_CONTENTS.forEach((c) => add(c));
    }
    taskChecklists?.forEach((c) => add(c.taskContent));
    return list;
  }, [visaTaskContents, taskChecklists]);

  const candidates: BatchTemplateCandidate[] = useMemo(() => {
    if (!workingTask) return [];
    return resolveTaskBatchCandidates({
      task: workingTask,
      templates,
      taskChecklists,
      visaTypes,
      staffPdfTemplateIds,
    });
  }, [workingTask, templates, taskChecklists, visaTypes, staffPdfTemplateIds]);

  const linkedCandidates = useMemo(
    () => candidates.filter((c) => c.linked),
    [candidates]
  );
  const remainingCandidates = useMemo(
    () => candidates.filter((c) => !c.linked),
    [candidates]
  );

  // Initialize modal state whenever opened
  useEffect(() => {
    if (!isOpen || !task) return;

    Object.values(regenTimerRef.current).forEach((t) => clearTimeout(t));
    regenTimerRef.current = {};

    setStep(1);
    setWorkingTask(task);
    setEnteredValues({});
    setDocOverridesByKey({});
    setEditedFieldKeysByDoc({});
    setUnsavedDocKeys([]);
    setConfirmedKeys([]);
    setSavedDriveKeys([]);
    setDriveFailures([]);
    setCurrentPageByKey({});
    setZoom(1);
    setIsFullscreen(false);
    setCameFromMissingStep(false);
    setActionError(null);
    setActionNotice(null);
    setMappingError(null);
    setUseSignature(true);
    setPageCounts({});
    setRegeneratingKey(null);
    revokeDocs(generatedDocsRef.current);
    setGeneratedDocs([]);
    setActiveDocKey(null);
    setSelectedStampOwnerUid(
      resolveDefaultStampOwnerUid({
        profile,
        assignedStaffId: task.assignedStaffId,
      })
    );

    let cancelled = false;
    const presetKeys =
      Array.isArray(initialSelectedTemplateKeys) && initialSelectedTemplateKeys.length > 0
        ? initialSelectedTemplateKeys.filter(Boolean)
        : null;

    const initialCandidates = resolveTaskBatchCandidates({
      task,
      templates,
      taskChecklists,
      visaTypes,
    });
    const defaultKeys = presetKeys
      ? presetKeys
      : initialCandidates
          .filter((c) => c.defaultSelected && c.templateKey)
          .map((c) => c.templateKey as string);
    setSelectedKeys(defaultKeys);

    const allTemplateIds = (templates || []).map((t: any) => t?.id).filter(Boolean) as string[];
    const initCustomKeys = Array.from(
      new Set([
        ...CANONICAL_TEMPLATE_KEYS,
        ...(presetKeys || []),
        ...initialCandidates.filter((c) => c.templateKey).map((c) => c.templateKey as string),
      ])
    );

    setIsLoadingMappings(true);
    setIsLoadingStaffPdfs(true);

    (async () => {
      try {
        const presentStaffPdfSet = await loadStaffPdfTemplateIdSet(allTemplateIds);
        if (cancelled) return;
        setStaffPdfTemplateIds(presentStaffPdfSet);

        const refreshedCandidates = resolveTaskBatchCandidates({
          task,
          templates,
          taskChecklists,
          visaTypes,
          staffPdfTemplateIds: presentStaffPdfSet,
        });
        const keysToLoad = Array.from(
          new Set([
            ...initCustomKeys,
            ...refreshedCandidates
              .filter((c) => c.templateKey)
              .map((c) => c.templateKey as string),
          ])
        );
        if (!presetKeys) {
          setSelectedKeys(
            refreshedCandidates
              .filter((c) => c.defaultSelected && c.templateKey)
              .map((c) => c.templateKey as string)
          );
        }

        const loaded = await loadMappingsForTemplates(keysToLoad);
        if (!cancelled) {
          setMappingsByKey(loaded);
        }

        const staffPdfEntries = await Promise.all(
          keysToLoad.map(async (key) => {
            const map = await listStaffTemplatePdfs(key);
            return [key, new Set(Object.keys(map || {}))] as const;
          })
        );
        if (!cancelled) {
          const next: Partial<Record<string, Set<string>>> = {};
          for (const [k, set] of staffPdfEntries) {
            next[k] = set;
          }
          setStaffPdfUidsByKey(next);
        }
      } catch (err: any) {
        if (!cancelled) {
          setMappingError(err?.message || '서식 좌표 매핑을 불러오지 못했습니다.');
        }
      } finally {
        if (!cancelled) {
          setIsLoadingMappings(false);
          setIsLoadingStaffPdfs(false);
        }
      }
    })();

    setIsLoadingStamps(true);
    loadAccessibleStaffStamps(profile)
      .then((loaded) => {
        if (!cancelled) setStaffStamps(loaded);
      })
      .catch((err) => {
        console.warn('[BatchDocumentModal] Failed to load staff stamps:', err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingStamps(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, task?.id]);

  const [staffPdfUidsByKey, setStaffPdfUidsByKey] = useState<
    Partial<Record<string, Set<string>>>
  >({});
  const [isLoadingStaffPdfs, setIsLoadingStaffPdfs] = useState(false);

  const hasAnyStampField = useMemo(() => {
    return selectedKeys.some((key) =>
      templateHasAssigneeStampMapping(mappingsByKey[key]?.mapping?.fields)
    );
  }, [selectedKeys, mappingsByKey]);

  const effectiveStampOwnerUid = !canSelectAnyStaffStamp(profile?.role)
    ? (profile?.uid || STAMP_NONE_VALUE)
    : selectedStampOwnerUid;

  const selectedStaffPdfUnion = useMemo(() => {
    const union = new Set<string>();
    for (const key of selectedKeys) {
      const s = staffPdfUidsByKey[key];
      if (!s) continue;
      s.forEach((uid) => union.add(uid));
    }
    return union;
  }, [selectedKeys, staffPdfUidsByKey]);

  const selectedCustomPdfCount = useMemo(() => {
    if (!effectiveStampOwnerUid || effectiveStampOwnerUid === STAMP_NONE_VALUE) return 0;
    let count = 0;
    for (const key of selectedKeys) {
      if (staffPdfUidsByKey[key]?.has(effectiveStampOwnerUid)) {
        count += 1;
      }
    }
    return count;
  }, [selectedKeys, staffPdfUidsByKey, effectiveStampOwnerUid]);

  const batchPdfStatusLabel = useMemo(() => {
    if (selectedKeys.length === 0 || selectedCustomPdfCount === 0) return undefined;
    if (selectedCustomPdfCount === selectedKeys.length) return '개별 서식 사용';
    return `개별 서식 ${selectedCustomPdfCount}/${selectedKeys.length}건`;
  }, [selectedKeys.length, selectedCustomPdfCount]);

  // Check signature status whenever selection or mappings change
  useEffect(() => {
    if (!isOpen || selectedKeys.length === 0) {
      setSigStatus({ hasAnySignatureField: false, activeSignature: null });
      return;
    }
    let cancelled = false;
    checkBatchSignatureStatus({
      templateKeys: selectedKeys,
      mappingsByKey,
      customerId: workingTask?.customerId,
      customers,
    })
      .then((status) => {
        if (!cancelled) setSigStatus(status);
      })
      .catch(() => {
        if (!cancelled) {
          setSigStatus({ hasAnySignatureField: false, activeSignature: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedKeys, mappingsByKey, workingTask?.customerId, customers]);

  // Missing field counts per template for Step 1 badges
  const missingCountByTemplate = useMemo(() => {
    const counts: Partial<Record<string, number>> = {};
    for (const c of candidates) {
      if (!c.templateKey || !c.hasWritablePdf) continue;
      const resolved = mappingsByKey[c.templateKey];
      if (!resolved?.mapping) continue;
      const missing = getMissingLogicalFieldsForTemplate({
        templateKey: c.templateKey,
        mapping: resolved.mapping,
        task: workingTask,
        customer: linkedCustomer,
        users,
        profile,
      });
      counts[c.templateKey] = missing.length;
    }
    return counts;
  }, [candidates, mappingsByKey, workingTask, linkedCustomer, users, profile]);

  // Deduplicated missing fields for currently selected templates
  const aggregatedMissingFields: BatchMissingFieldItem[] = useMemo(() => {
    return aggregateMissingFieldsForSelection({
      selectedTemplateKeys: selectedKeys,
      mappingsByKey,
      templates,
      task: workingTask,
      customer: linkedCustomer,
      users,
      profile,
    });
  }, [selectedKeys, mappingsByKey, templates, workingTask, linkedCustomer, users, profile]);

  const groupedMissingFields = useMemo(() => {
    const groups: Array<{
      section: 'person' | 'passport_visa' | 'workplace' | 'document';
      title: string;
      items: BatchMissingFieldItem[];
    }> = [];
    const order: Array<'person' | 'passport_visa' | 'workplace' | 'document'> = [
      'person',
      'passport_visa',
      'workplace',
      'document',
    ];
    for (const sec of order) {
      const items = aggregatedMissingFields.filter((i) => i.def.section === sec);
      if (items.length > 0) {
        groups.push({ section: sec, title: SECTION_LABELS[sec], items });
      }
    }
    return groups;
  }, [aggregatedMissingFields]);

  const toggleSelectKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const runGenerate = async (params: {
    taskForGen: Task;
    overridesForGen: BatchEnteredValues;
    signatureFlag: boolean;
    preserveConfirmations?: boolean;
    stampOwnerUidOverride?: string;
    keepDocOverrides?: boolean;
    docOverridesSnapshot?: Partial<Record<string, BatchEnteredValues>>;
  }) => {
    const {
      taskForGen,
      overridesForGen,
      signatureFlag,
      preserveConfirmations,
      stampOwnerUidOverride,
      keepDocOverrides,
      docOverridesSnapshot,
    } = params;
    const ownerUidForGen = !canSelectAnyStaffStamp(profile?.role)
      ? (profile?.uid || STAMP_NONE_VALUE)
      : (stampOwnerUidOverride !== undefined ? stampOwnerUidOverride : selectedStampOwnerUid);
    const activeDocOverrides =
      docOverridesSnapshot !== undefined
        ? docOverridesSnapshot
        : preserveConfirmations || keepDocOverrides
          ? docOverridesRef.current
          : {};
    setIsSavingAndGenerating(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const docs = await generateBatchPreviewPdfs({
        templateKeys: selectedKeys,
        mappingsByKey,
        templates,
        task: taskForGen,
        customer: linkedCustomer,
        customers,
        users,
        profile,
        overrides: overridesForGen,
        docOverridesByKey: activeDocOverrides,
        useSignature: signatureFlag,
        stampOwnerUid: ownerUidForGen,
        stampMap: staffStamps,
      });

      revokeDocs(generatedDocsRef.current);
      setGeneratedDocs(docs);
      setPageCounts({});
      setCurrentPageByKey({});
      if (!preserveConfirmations) {
        setConfirmedKeys([]);
        setSavedDriveKeys([]);
        setDriveFailures([]);
        if (!keepDocOverrides) {
          setDocOverridesByKey({});
          setEditedFieldKeysByDoc({});
          setUnsavedDocKeys([]);
          setZoom(1);
        }
      }
      const firstValid = docs.find((d) => d.blob) || docs[0] || null;
      setActiveDocKey((prev) =>
        keepDocOverrides && prev && docs.some((d) => d.templateKey === prev)
          ? prev
          : firstValid
            ? firstValid.templateKey
            : null
      );
      setStep(3);
    } catch (err: any) {
      setActionError(err?.message || '서류 작성 중 오류가 발생했습니다.');
    } finally {
      setIsSavingAndGenerating(false);
    }
  };

  const handleChangeStampOwner = async (nextOwnerUid: string) => {
    if (!canSelectAnyStaffStamp(profile?.role)) return;
    setSelectedStampOwnerUid(nextOwnerUid);

    // Strip any prior delegateeName override so the new stamp owner's name matches everywhere
    const cleanedEntered: BatchEnteredValues = { ...enteredValues };
    delete cleanedEntered.delegateeName;
    if (enteredValues.delegateeName !== undefined) {
      setEnteredValues(cleanedEntered);
    }

    const cleanedDocOverrides: Partial<Record<string, BatchEnteredValues>> = {};
    for (const key of Object.keys(docOverridesRef.current) as string[]) {
      const existing = docOverridesRef.current[key];
      if (!existing) continue;
      const copy = { ...existing };
      delete copy.delegateeName;
      cleanedDocOverrides[key] = copy;
    }
    docOverridesRef.current = cleanedDocOverrides;
    setDocOverridesByKey(cleanedDocOverrides);

    // Changing the stamp always reverts confirmed / Drive-saved status to "확인 전"
    setConfirmedKeys([]);
    setSavedDriveKeys([]);
    setDriveFailures([]);

    if (step === 3) {
      await runGenerate({
        taskForGen: workingTask,
        overridesForGen: cleanedEntered,
        signatureFlag: useSignature,
        preserveConfirmations: false,
        keepDocOverrides: true,
        docOverridesSnapshot: cleanedDocOverrides,
        stampOwnerUidOverride: nextOwnerUid,
      });
    }
  };

  const handleStartFromStep1 = async () => {
    if (selectedKeys.length === 0) return;
    setActionError(null);
    setActionNotice(null);

    if (aggregatedMissingFields.length > 0) {
      setCameFromMissingStep(true);
      setStep(2);
      return;
    }

    setCameFromMissingStep(false);
    await runGenerate({
      taskForGen: workingTask,
      overridesForGen: {},
      signatureFlag: useSignature,
    });
  };

  const handleSaveAndGenerate = async () => {
    setIsSavingAndGenerating(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const { updatedTask, didSave } = await saveBatchEnteredValuesToTaskAndCustomer({
        task: workingTask,
        enteredValues,
        missingFieldDefs: aggregatedMissingFields.map((m) => m.def),
      });

      if (didSave) {
        setWorkingTask(updatedTask);
        onTaskUpdated?.(updatedTask);
      }

      await runGenerate({
        taskForGen: updatedTask,
        overridesForGen: enteredValues,
        signatureFlag: useSignature,
      });
    } catch (err: any) {
      console.error('[BatchDocumentModal] Save/generate failed:', err);
      setActionError(err?.message || '정보 저장 또는 서류 생성 중 오류가 발생했습니다.');
      setIsSavingAndGenerating(false);
    }
  };

  const handleSkipAndGenerate = async () => {
    await runGenerate({
      taskForGen: workingTask,
      overridesForGen: {},
      signatureFlag: useSignature,
    });
  };

  const handleToggleSignatureInPreview = async (nextVal: boolean) => {
    setUseSignature(nextVal);
    await runGenerate({
      taskForGen: workingTask,
      overridesForGen: enteredValues,
      signatureFlag: nextVal,
      preserveConfirmations: false,
    });
  };

  const regenerateSingleDoc = useCallback(
    async (
      docKey: string,
      nextDocOverrides: BatchEnteredValues,
      taskOverride?: Task
    ) => {
      setRegeneratingKey(docKey);
      try {
        const updatedDoc = await regenerateSingleBatchPreviewPdf({
          templateKey: docKey,
          mappingsByKey,
          templates,
          task: taskOverride || workingTask,
          customer: linkedCustomer,
          customers,
          users,
          profile,
          overrides: {
            ...enteredValues,
            ...nextDocOverrides,
          },
          useSignature,
          stampOwnerUid: effectiveStampOwnerUid,
          stampMap: staffStamps,
        });

        setGeneratedDocs((prev) =>
          prev.map((d) => {
            if (d.templateKey !== docKey) return d;
            // Revoke old URL slightly later to avoid preview flicker
            const oldUrl = d.url;
            if (oldUrl && oldUrl !== updatedDoc.url) {
              setTimeout(() => revokeUrl(oldUrl), 800);
            }
            return updatedDoc;
          })
        );
      } catch (err: any) {
        setActionError(err?.message || '미리보기를 다시 만들지 못했습니다.');
      } finally {
        setRegeneratingKey((prev) => (prev === docKey ? null : prev));
      }
    },
    [
      mappingsByKey,
      workingTask,
      linkedCustomer,
      customers,
      users,
      profile,
      enteredValues,
      useSignature,
      effectiveStampOwnerUid,
      staffStamps,
    ]
  );

  // Editing a field in Step 3 right panel applies ONLY to that document & reverts confirmation
  const handleRightPanelFieldChange = (
    docKey: string,
    fieldKey: string,
    nextVal: any
  ) => {
    const nextOverrides: BatchEnteredValues = {
      ...(docOverridesRef.current[docKey] || {}),
      [fieldKey]: nextVal,
    };

    setDocOverridesByKey((prev) => ({
      ...prev,
      [docKey]: nextOverrides,
    }));

    setEditedFieldKeysByDoc((prev) => {
      const existing = prev[docKey] || [];
      if (existing.includes(fieldKey)) return prev;
      return { ...prev, [docKey]: [...existing, fieldKey] };
    });

    setUnsavedDocKeys((prev) => (prev.includes(docKey) ? prev : [...prev, docKey]));

    // Rule 6: If confirmed and then edited, revert back to "확인 전"
    setConfirmedKeys((prev) => prev.filter((k) => k !== docKey));

    // Also clear Drive saved status since content changed
    setSavedDriveKeys((prev) => prev.filter((k) => k !== docKey));

    // Debounced live regeneration for ONLY this document
    if (regenTimerRef.current[docKey]) {
      clearTimeout(regenTimerRef.current[docKey]);
    }
    regenTimerRef.current[docKey] = setTimeout(() => {
      regenerateSingleDoc(docKey, nextOverrides);
    }, 260);
  };

  // Explicit save of right-panel edits back to Task + Customer + active tasks
  const handleSaveDocEditsToEntity = async (docItem: GeneratedBatchDocument) => {
    const docKey = docItem.templateKey;
    const overridesForDoc = docOverridesByKey[docKey];
    if (!overridesForDoc || Object.keys(overridesForDoc).length === 0) return;

    setIsSavingDocToEntity(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const { updatedTask, didSave } = await saveBatchEnteredValuesToTaskAndCustomer({
        task: workingTask,
        enteredValues: overridesForDoc,
        missingFieldDefs: docItem.editableFields || [],
      });

      if (didSave) {
        setWorkingTask(updatedTask);
        onTaskUpdated?.(updatedTask);
        setActionNotice(`'${docItem.displayName}'의 수정 내용을 고객·업무 정보에 저장했습니다.`);
      } else {
        setActionNotice('고객·업무 정보와 다른 내용이 없어 변경 사항이 없습니다.');
      }
      setUnsavedDocKeys((prev) => prev.filter((k) => k !== docKey));
    } catch (err: any) {
      setActionError(err?.message || '고객·업무 정보 저장 중 오류가 발생했습니다.');
    } finally {
      setIsSavingDocToEntity(false);
    }
  };

  const activeDoc = useMemo(
    () => generatedDocs.find((d) => d.templateKey === activeDocKey) || generatedDocs[0] || null,
    [generatedDocs, activeDocKey]
  );

  const activeDocIndex = useMemo(() => {
    if (!activeDoc) return -1;
    return generatedDocs.findIndex((d) => d.templateKey === activeDoc.templateKey);
  }, [generatedDocs, activeDoc]);

  const activePageCount = activeDoc ? pageCounts[activeDoc.templateKey] || 1 : 1;
  const activeCurrentPage = activeDoc
    ? Math.min(activePageCount, Math.max(1, currentPageByKey[activeDoc.templateKey] || 1))
    : 1;

  const setActivePage = (page: number) => {
    if (!activeDoc) return;
    const clamped = Math.max(1, Math.min(activePageCount, page));
    setCurrentPageByKey((prev) => ({ ...prev, [activeDoc.templateKey]: clamped }));
  };

  const goToDocOffset = (offset: number) => {
    if (activeDocIndex === -1 || generatedDocs.length <= 1) return;
    const nextIdx = activeDocIndex + offset;
    if (nextIdx < 0 || nextIdx >= generatedDocs.length) return;
    setActiveDocKey(generatedDocs[nextIdx].templateKey);
  };

  const validDocsCount = useMemo(
    () => generatedDocs.filter((d) => !d.error && d.blob).length,
    [generatedDocs]
  );

  const allDocsConfirmed = useMemo(() => {
    return (
      generatedDocs.length > 0 &&
      generatedDocs.every((d) => !d.error && d.blob && confirmedKeys.includes(d.templateKey))
    );
  }, [generatedDocs, confirmedKeys]);

  const isActiveDocConfirmed = useMemo(() => {
    return !!activeDoc && !activeDoc.error && confirmedKeys.includes(activeDoc.templateKey);
  }, [activeDoc, confirmedKeys]);

  const handleConfirmCurrentDoc = () => {
    if (!activeDoc || activeDoc.error || !activeDoc.blob) return;
    setConfirmedKeys((prev) =>
      prev.includes(activeDoc.templateKey) ? prev : [...prev, activeDoc.templateKey]
    );
    // In normal mode, if there's a next unconfirmed doc, subtly advance to it
    if (!isFullscreen) {
      const nextUnconfirmed = generatedDocs.find(
        (d) =>
          !d.error &&
          d.templateKey !== activeDoc.templateKey &&
          !confirmedKeys.includes(d.templateKey)
      );
      if (nextUnconfirmed) {
        setActiveDocKey(nextUnconfirmed.templateKey);
      }
    }
  };

  // Print clean PDF via hidden iframe (avoids window.open inside AI Studio iframe)
  const triggerPrintBlobUrl = (blobUrl: string, shouldRevokeAfter = false) => {
    if (printIframeRef.current) {
      try {
        document.body.removeChild(printIframeRef.current);
      } catch {
        // ignore
      }
    }
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = blobUrl;
    printIframeRef.current = iframe;
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // Fallback: open in preview viewer if browser blocks iframe print
      } finally {
        if (shouldRevokeAfter) {
          setTimeout(() => revokeUrl(blobUrl), 60000);
        }
      }
    };
    document.body.appendChild(iframe);
  };

  const handlePrintAll = async () => {
    if (!allDocsConfirmed || isPrinting) return;
    setIsPrinting(true);
    setActionError(null);
    try {
      const { url } = await mergeBatchPdfsForPrint(generatedDocs);
      triggerPrintBlobUrl(url, true);
    } catch (err: any) {
      setActionError(err?.message || '인쇄 준비 중 오류가 발생했습니다.');
    } finally {
      setIsPrinting(false);
    }
  };

  const handlePrintActive = () => {
    if (!allDocsConfirmed || !activeDoc?.url) return;
    triggerPrintBlobUrl(activeDoc.url, false);
  };

  const handleSaveToDrive = async (onlyFailed = false) => {
    if (!allDocsConfirmed || isSavingToDrive) return;
    const targets = onlyFailed
      ? generatedDocs.filter((d) =>
          driveFailures.some((f) => f.templateKey === d.templateKey)
        )
      : generatedDocs.filter(
          (d) => !d.error && d.blob && !savedDriveKeys.includes(d.templateKey)
        );

    if (targets.length === 0) {
      setActionNotice('모든 서류가 이미 고객 폴더에 저장되었습니다.');
      return;
    }

    setIsSavingToDrive(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res: BatchDriveSaveResult = await saveBatchDocumentsToCustomerDrive({
        docs: targets,
        task: workingTask,
        profile,
      });

      if (res.folderId && res.folderId !== workingTask.driveFolderId) {
        const nextTask = {
          ...workingTask,
          driveFolderId: res.folderId,
          driveFolderWebViewLink: res.folderWebViewLink || workingTask.driveFolderWebViewLink,
        };
        setWorkingTask(nextTask);
        onTaskUpdated?.(nextTask);
      }

      if (res.succeededKeys.length > 0) {
        setSavedDriveKeys((prev) => Array.from(new Set([...prev, ...res.succeededKeys])));
      }
      setDriveFailures(res.failed);

      if (res.failed.length === 0) {
        setActionNotice(
          `${res.succeededKeys.length}개 서류를 고객 드라이브 폴더에 저장하고 업무 첨부에 연결했습니다.`
        );
      } else {
        const failedNames = res.failed.map((f) => f.displayName).join(', ');
        setActionError(
          `일부 서류 저장 실패 (${res.failed.length}개): ${failedNames}`
        );
      }
    } catch (err: any) {
      setActionError(err?.message || '고객 폴더 저장 중 오류가 발생했습니다.');
    } finally {
      setIsSavingToDrive(false);
    }
  };

  // Touch pinch-to-zoom handlers (for mobile fullscreen / preview)
  const getTouchDistance = (touches: React.TouchList) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      pinchStartDistRef.current = getTouchDistance(e.touches);
      pinchStartZoomRef.current = zoom;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dist = getTouchDistance(e.touches);
      const scale = dist / pinchStartDistRef.current;
      const nextZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, pinchStartZoomRef.current * scale));
      setZoom(Number(nextZoom.toFixed(2)));
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  const handleCloseModal = () => {
    if (isSavingAndGenerating || isSavingToDrive) return;
    setIsFullscreen(false);
    revokeDocs(generatedDocsRef.current);
    setGeneratedDocs([]);
    onClose();
  };

  const renderCandidateRow = (item: BatchTemplateCandidate) => {
    const isWritable = item.hasWritablePdf && item.templateKey !== null;
    const isChecked = isWritable && selectedKeys.includes(item.templateKey!);
    const missingCount =
      isWritable && item.templateKey ? missingCountByTemplate[item.templateKey] : undefined;

    return (
      <label
        key={item.id}
        className={cn(
          'flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-colors',
          isWritable
            ? isChecked
              ? 'bg-blue-50/60 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800/60 cursor-pointer'
              : 'bg-white dark:bg-neutral-800/40 border-neutral-200 dark:border-neutral-700/70 hover:bg-neutral-50 dark:hover:bg-neutral-800 cursor-pointer'
            : 'bg-neutral-50/70 dark:bg-neutral-800/20 border-neutral-200/70 dark:border-neutral-800 opacity-75 cursor-not-allowed'
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <input
            type="checkbox"
            checked={isChecked}
            disabled={!isWritable || isLoadingMappings}
            onChange={() => {
              if (item.templateKey) toggleSelectKey(item.templateKey);
            }}
            className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                {item.displayName}
              </span>
              {item.linkedSourceLabel && (
                <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400">
                  {item.linkedSourceLabel}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0">
          {!isWritable ? (
            <span className="inline-flex items-center text-xs font-medium px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400">
              {item.unwritableReason || '서식 없음(작성용 PDF 없음)'}
            </span>
          ) : isLoadingMappings || missingCount === undefined ? (
            <span className="inline-flex items-center gap-1 text-xs text-neutral-400">
              <Loader2 size={12} className="animate-spin" />
              확인 중
            </span>
          ) : missingCount === 0 ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-900/50">
              <CheckCircle2 size={13} />
              바로 작성 가능
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-200/70 dark:border-amber-900/50">
              <AlertCircle size={13} />
              빠진 정보 {missingCount}개
            </span>
          )}
        </div>
      </label>
    );
  };

  // Shared input renderer for both Step 2 ("빠진 정보") and Step 3 ("채워진 내용")
  const renderLogicalFieldInput = (
    def: BatchLogicalFieldDef,
    val: any,
    setField: (next: any) => void,
    extras?: {
      agencyOtherTaskDetail?: string;
      setAgencyOtherTaskDetail?: (next: string) => void;
      generalQty?: string;
      setGeneralQty?: (next: string) => void;
      generalUsage?: string;
      setGeneralUsage?: (next: string) => void;
      compact?: boolean;
    }
  ) => {
    const baseInputClass = cn(
      'w-full bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all dark:text-white text-sm',
      extras?.compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-sm'
    );

    if (def.inputType === 'checkbox') {
      const checked = val === true || val === 'true';
      return (
        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setField(e.target.checked)}
            className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
          />
          <span className="text-xs font-medium text-neutral-700 dark:text-neutral-200">
            {checked ? '체크함 (표시)' : '체크 안 함'}
          </span>
        </label>
      );
    }

    if (def.inputType === 'date') {
      return (
        <DatePicker
          selected={parseDate(val)}
          onChange={(date) => setField(date ? format(date, 'yyyy-MM-dd') : '')}
          dateFormat="yyyy-MM-dd"
          locale="ko"
          placeholderText={def.placeholder || 'YYYY-MM-DD'}
          showYearDropdown
          showMonthDropdown
          dropdownMode="select"
          yearDropdownItemNumber={100}
          scrollableYearDropdown
          className={baseInputClass}
        />
      );
    }

    if (def.inputType === 'gender') {
      return (
        <div
          className={cn(
            'flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl',
            extras?.compact ? 'h-[36px]' : 'h-[42px]'
          )}
        >
          <button
            type="button"
            onClick={() => setField('male')}
            className={cn(
              'flex-1 font-semibold rounded-lg transition-colors cursor-pointer',
              extras?.compact ? 'text-xs' : 'text-sm',
              val === 'male'
                ? 'bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-neutral-500 dark:text-neutral-400'
            )}
          >
            남성
          </button>
          <button
            type="button"
            onClick={() => setField('female')}
            className={cn(
              'flex-1 font-semibold rounded-lg transition-colors cursor-pointer',
              extras?.compact ? 'text-xs' : 'text-sm',
              val === 'female'
                ? 'bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-neutral-500 dark:text-neutral-400'
            )}
          >
            여성
          </button>
        </div>
      );
    }

    if (def.inputType === 'nationality') {
      const isKnown = nationalities.some((n) => n.name === val);
      return (
        <div className={cn('grid gap-2', !isKnown && val !== '' ? 'grid-cols-2' : 'grid-cols-1')}>
          <SearchableSelect
            options={[
              ...nationalities.map((n) => ({
                value: n.name,
                label: n.englishName ? `${n.name}(${n.englishName})` : n.name,
              })),
              { value: '기타', label: '기타' },
            ]}
            value={isKnown ? val : val ? '기타' : ''}
            onChange={(selected) => setField(selected === '기타' ? '기타' : selected)}
            placeholder={def.placeholder || '국적 검색 또는 선택'}
          />
          {!isKnown && val !== '' && (
            <input
              type="text"
              value={val === '기타' ? '' : val}
              onChange={(e) => setField(e.target.value)}
              placeholder="국적 직접 입력"
              className={baseInputClass}
            />
          )}
        </div>
      );
    }

    if (def.inputType === 'visaType') {
      return (
        <SearchableSelect
          options={visaTypes.map((v) => ({
            value: v.code,
            label: v.name ? `${v.code} (${v.name})` : v.code,
            description: v.description,
          }))}
          value={val}
          onChange={(selected) =>
            setField(selected.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
          }
          placeholder={def.placeholder || '체류자격 검색 또는 입력'}
        />
      );
    }

    if (def.inputType === 'applicationType') {
      return (
        <SearchableSelect
          options={allTaskContents.map((c) => ({ value: c, label: c }))}
          value={val}
          onChange={(selected) => setField(selected)}
          placeholder={def.placeholder || '신청/신고 유형 선택'}
        />
      );
    }

    if (def.inputType === 'phone') {
      return (
        <input
          type="text"
          value={val}
          onChange={(e) => setField(formatPhoneNumber(e.target.value))}
          placeholder={def.placeholder}
          className={baseInputClass}
        />
      );
    }

    if (def.inputType === 'registrationNumber') {
      return (
        <input
          type="text"
          value={val}
          onChange={(e) => setField(formatRegistrationNumber(e.target.value))}
          placeholder={def.placeholder}
          className={baseInputClass}
        />
      );
    }

    if (def.inputType === 'number') {
      const numeric = String(val).replace(/[^\d]/g, '');
      return (
        <div className="space-y-1">
          <input
            type="text"
            inputMode="numeric"
            value={numeric}
            onChange={(e) => setField(e.target.value.replace(/[^\d]/g, ''))}
            placeholder={def.placeholder}
            className={baseInputClass}
          />
          {numeric && Number(numeric) > 0 && (
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 pl-1">
              ₩{Number(numeric).toLocaleString('ko-KR')}
            </p>
          )}
        </div>
      );
    }

    if (def.inputType === 'immigrationMatters') {
      const selectedList: string[] = Array.isArray(val) ? val : [];
      return (
        <div
          className={cn(
            'grid gap-1.5',
            extras?.compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          )}
        >
          {IMMIGRATION_WARRANT_MATTERS.map((matter) => {
            const checked = selectedList.includes(matter);
            return (
              <label
                key={matter}
                className={cn(
                  'flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors',
                  checked
                    ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...selectedList, matter]
                      : selectedList.filter((m) => m !== matter);
                    setField(next);
                  }}
                  className="w-3.5 h-3.5 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                />
                <span className="truncate">{matter}</span>
              </label>
            );
          })}
        </div>
      );
    }

    if (def.inputType === 'agencyDelegatedTasks') {
      const selectedList: string[] = Array.isArray(val) ? val : [];
      const otherDetail = extras?.agencyOtherTaskDetail ?? '';
      return (
        <div className="space-y-2">
          <div
            className={cn(
              'grid gap-1.5',
              extras?.compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            )}
          >
            {AGENCY_CONFIRMATION_TASKS.map((taskLabel) => {
              const checked = selectedList.includes(taskLabel);
              return (
                <label
                  key={taskLabel}
                  className={cn(
                    'flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors',
                    checked
                      ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...selectedList, taskLabel]
                        : selectedList.filter((m) => m !== taskLabel);
                      setField(next);
                    }}
                    className="w-3.5 h-3.5 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                  />
                  <span className="truncate">{taskLabel}</span>
                </label>
              );
            })}
          </div>
          {selectedList.includes('기타신고') && extras?.setAgencyOtherTaskDetail && (
            <input
              type="text"
              value={otherDetail}
              onChange={(e) => extras.setAgencyOtherTaskDetail?.(e.target.value)}
              placeholder="기타신고 내용 입력"
              className={baseInputClass}
            />
          )}
        </div>
      );
    }

    if (def.inputType === 'generalDelegatedMatter') {
      return (
        <div
          className={cn(
            'grid gap-2',
            extras?.compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-12'
          )}
        >
          <div className={extras?.compact ? '' : 'sm:col-span-6'}>
            <input
              type="text"
              value={val}
              onChange={(e) => setField(e.target.value)}
              placeholder="민원명 (예: 출입국사실증명)"
              className={baseInputClass}
            />
          </div>
          <div className={cn(extras?.compact ? 'grid grid-cols-3 gap-2' : 'contents')}>
            <div className={extras?.compact ? 'col-span-1' : 'sm:col-span-2'}>
              <input
                type="number"
                min="1"
                value={extras?.generalQty ?? '1'}
                onChange={(e) => extras?.setGeneralQty?.(e.target.value)}
                placeholder="통수"
                className={baseInputClass}
              />
            </div>
            <div className={extras?.compact ? 'col-span-2' : 'sm:col-span-4'}>
              <input
                type="text"
                value={extras?.generalUsage ?? ''}
                onChange={(e) => extras?.setGeneralUsage?.(e.target.value)}
                placeholder="용도 (선택)"
                className={baseInputClass}
              />
            </div>
          </div>
        </div>
      );
    }

    return (
      <input
        type="text"
        value={val}
        onChange={(e) => setField(e.target.value)}
        placeholder={def.placeholder}
        className={baseInputClass}
      />
    );
  };

  // Shared PDF viewer toolbar rendered in the EXACT same position in both Step 3 and Fullscreen
  const renderPreviewToolbar = (inFullscreen: boolean) => {
    const canInteract = !!activeDoc && !activeDoc.error && !!activeDoc.blob;
    const isRegen = activeDoc ? regeneratingKey === activeDoc.templateKey : false;

    return (
      <div className="shrink-0 h-12 px-3 sm:px-4 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0">
          {!inFullscreen && activeDoc && (
            <span className="hidden sm:inline-block text-xs font-bold text-neutral-800 dark:text-neutral-200 truncate max-w-[160px] mr-2">
              {activeDoc.displayName}
            </span>
          )}
          {isRegen && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
              <Loader2 size={12} className="animate-spin" />
              반영 중
            </span>
          )}
        </div>

        {/* Center controls: prev/next page, page #, zoom out/in, fullscreen toggle (+ print in fullscreen) */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setActivePage(activeCurrentPage - 1)}
            disabled={!canInteract || activeCurrentPage <= 1}
            title="이전 쪽"
            aria-label="이전 쪽"
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="text-xs font-semibold tabular-nums text-neutral-700 dark:text-neutral-300 min-w-[44px] text-center">
            {canInteract ? `${activeCurrentPage} / ${activePageCount}` : '- / -'}
          </span>
          <button
            type="button"
            onClick={() => setActivePage(activeCurrentPage + 1)}
            disabled={!canInteract || activeCurrentPage >= activePageCount}
            title="다음 쪽"
            aria-label="다음 쪽"
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ChevronRight size={16} />
          </button>

          <div className="w-px h-4 bg-neutral-200 dark:bg-neutral-700 mx-1" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(ZOOM_MIN, Number((z - ZOOM_STEP).toFixed(2))))}
            disabled={!canInteract || zoom <= ZOOM_MIN}
            title="축소"
            aria-label="축소"
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ZoomOut size={16} />
          </button>
          <span className="text-xs font-semibold tabular-nums text-neutral-700 dark:text-neutral-300 min-w-[40px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(ZOOM_MAX, Number((z + ZOOM_STEP).toFixed(2))))}
            disabled={!canInteract || zoom >= ZOOM_MAX}
            title="확대"
            aria-label="확대"
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ZoomIn size={16} />
          </button>

          <div className="w-px h-4 bg-neutral-200 dark:bg-neutral-700 mx-1" />

          {/* Exact same slot: Maximize2 in normal view, Minimize2 in fullscreen */}
          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            disabled={!canInteract}
            title={inFullscreen ? '전체화면 해제 (ESC)' : '서류 전체화면'}
            aria-label={inFullscreen ? '전체화면 해제' : '서류 전체화면'}
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            {inFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>

          {inFullscreen && (
            <button
              type="button"
              onClick={handlePrintActive}
              disabled={!allDocsConfirmed || !canInteract}
              title={
                allDocsConfirmed
                  ? '인쇄'
                  : '모든 서류 확인 완료 후 인쇄할 수 있습니다.'
              }
              aria-label="인쇄"
              className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Printer size={16} />
            </button>
          )}
        </div>

        {/* Right utility actions (only in non-fullscreen Step 3 toolbar) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!inFullscreen && canInteract && activeDoc?.url && (
            <>
              <button
                type="button"
                disabled={!allDocsConfirmed}
                onClick={() => {
                  if (!allDocsConfirmed || !activeDoc?.url) return;
                  openDocumentPreview({
                    blob: activeDoc.blob || undefined,
                    url: activeDoc.url!,
                    name: activeDoc.fileName,
                    mimeType: 'application/pdf',
                  });
                }}
                title={
                  allDocsConfirmed
                    ? '새 미리보기 열기'
                    : '모든 서류를 확인 완료한 뒤 열 수 있습니다.'
                }
                aria-label="새 미리보기 열기"
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ExternalLink size={14} />
              </button>
              <button
                type="button"
                disabled={!allDocsConfirmed}
                onClick={() => {
                  if (!allDocsConfirmed || !activeDoc?.url) return;
                  const a = document.createElement('a');
                  a.href = activeDoc.url;
                  a.download = activeDoc.fileName;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                }}
                title={
                  allDocsConfirmed
                    ? '다운로드'
                    : '모든 서류를 확인 완료한 뒤 내려받을 수 있습니다.'
                }
                aria-label="다운로드"
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Download size={14} />
                <span className="hidden xl:inline">내려받기</span>
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  // Shared PDF page canvas with screen-only pale yellow highlight overlays (NEVER in PDF bytes)
  const renderPdfPageWithHighlights = (forFullscreen: boolean) => {
    if (!activeDoc) {
      return (
        <div className="text-sm text-neutral-500 m-auto my-12">표시할 서류가 없습니다.</div>
      );
    }

    if (isSavingAndGenerating) {
      return (
        <div className="m-auto flex flex-col items-center justify-center py-16 text-neutral-500 dark:text-neutral-400 gap-2">
          <Loader2 size={24} className="animate-spin text-blue-600" />
          <p className="text-sm font-medium">PDF를 생성하는 중입니다...</p>
        </div>
      );
    }

    if (activeDoc.error) {
      return (
        <div className="w-full max-w-md m-auto my-10 p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-red-200 dark:border-red-900/40 text-center space-y-2">
          <AlertCircle size={28} className="text-red-500 mx-auto" />
          <p className="text-sm font-bold text-neutral-900 dark:text-white">
            서류를 생성하지 못했습니다
          </p>
          <p className="text-xs text-red-600 dark:text-red-400">{activeDoc.error}</p>
        </div>
      );
    }

    if (!activeDoc.blob) return null;

    const editedSet = new Set(editedFieldKeysByDoc[activeDoc.templateKey] || []);
    const pageHighlights = (activeDoc.highlights || []).filter(
      (h) => h.pageIndex === activeCurrentPage - 1 && !editedSet.has(h.logicalKey)
    );
    const scaledWidth = Math.round(containerWidth * zoom);

    return (
      <div className="inline-block m-auto shrink-0">
        <Document
          key={`${forFullscreen ? 'fs' : 'std'}_${activeDoc.templateKey}_${activeDoc.url || ''}`}
          file={activeDoc.blob}
          onLoadSuccess={({ numPages }) => {
            setPageCounts((prev) => ({
              ...prev,
              [activeDoc.templateKey]: numPages,
            }));
          }}
          loading={
            <div className="flex items-center gap-2 text-sm text-neutral-500 my-16">
              <Loader2 size={18} className="animate-spin" />
              PDF 미리보기 불러오는 중...
            </div>
          }
          error={
            <div className="text-sm text-red-500 my-16">
              PDF 미리보기를 표시하지 못했습니다.
            </div>
          }
        >
          <div className="relative inline-block shadow-lg bg-white leading-none">
            <Page
              key={`${activeDoc.templateKey}_page_${activeCurrentPage}`}
              pageNumber={activeCurrentPage}
              renderTextLayer={false}
              renderAnnotationLayer={false}
              width={scaledWidth}
            />
            {/* Screen-only pale yellow highlight overlay for auto-filled fields */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              {pageHighlights.map((hl) => (
                <div
                  key={hl.id}
                  title={`자동 입력: ${hl.label}`}
                  style={{
                    left: `${hl.leftPct}%`,
                    top: `${hl.topPct}%`,
                    width: `${hl.widthPct}%`,
                    height: `${hl.heightPct}%`,
                  }}
                  className="absolute bg-yellow-300/35 ring-1 ring-yellow-400/45 rounded-[2px] mix-blend-multiply"
                />
              ))}
            </div>
          </div>
        </Document>
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 backdrop-blur-sm p-2 sm:p-4">
        <motion.div
          initial={{ scale: 0.96, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.96, opacity: 0 }}
          className={cn(
            'bg-white dark:bg-neutral-900 flex flex-col shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 rounded-3xl w-full',
            step === 3
              ? 'max-w-[98vw] xl:max-w-[1440px] h-[94vh]'
              : 'max-w-3xl max-h-[90vh]'
          )}
        >
          {/* Header */}
          <div className="shrink-0 px-5 sm:px-6 py-3.5 sm:py-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Files size={18} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white truncate">
                  {step === 1
                    ? '서류 작성'
                    : step === 2
                      ? '빠진 정보 입력'
                      : '최종 확인'}
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {step === 1
                    ? '이 업무의 요건·제출서류에 연결된 서식을 선택해 한 번에 작성합니다.'
                    : step === 2
                      ? '입력한 값은 업무에 저장되고 고객 정보와 진행 중 업무에도 반영됩니다.'
                      : `확인 ${confirmedKeys.filter((k) => generatedDocs.some((d) => d.templateKey === k && !d.error)).length} / ${validDocsCount}개 · 모든 서류를 확인하면 인쇄·내려받기·고객 폴더 저장이 가능합니다.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseModal}
              disabled={isSavingAndGenerating || isSavingToDrive}
              title="닫기"
              aria-label="닫기"
              className="w-10 h-10 flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full text-neutral-500 dark:text-neutral-400 transition-colors shrink-0 cursor-pointer disabled:opacity-40"
            >
              <X size={20} />
            </button>
          </div>

          {/* Alerts */}
          {(actionError || actionNotice || mappingError) && (
            <div className="shrink-0 px-5 sm:px-6 pt-3 space-y-2">
              {actionError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 text-red-700 dark:text-red-300 text-xs flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <span className="break-words">{actionError}</span>
                  </div>
                  {step === 3 && driveFailures.length > 0 && (
                    <button
                      type="button"
                      disabled={isSavingToDrive || !allDocsConfirmed}
                      onClick={() => handleSaveToDrive(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw size={12} className={isSavingToDrive ? 'animate-spin' : ''} />
                      실패한 서류 다시 시도
                    </button>
                  )}
                </div>
              )}
              {actionNotice && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 size={15} className="shrink-0" />
                  <span>{actionNotice}</span>
                </div>
              )}
              {mappingError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 text-amber-700 dark:text-amber-300 text-xs flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{mappingError}</span>
                </div>
              )}
            </div>
          )}

          {/* Body */}
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {/* STEP 1: Document Picker */}
            {step === 1 && (
              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    이 업무에 연결된 서식 ({linkedCandidates.length})
                  </h4>
                  {linkedCandidates.length === 0 ? (
                    <div className="px-4 py-5 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-700 text-center text-xs text-neutral-500 dark:text-neutral-400">
                      이 업무의 요건·제출서류에 연결된 서식이 없습니다. 아래 나머지 서식에서 선택해 작성할 수 있습니다.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {linkedCandidates.map((item) => renderCandidateRow(item))}
                    </div>
                  )}
                </div>

                {remainingCandidates.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      나머지 서식 ({remainingCandidates.length})
                    </h4>
                    <div className="space-y-2">
                      {remainingCandidates.map((item) => renderCandidateRow(item))}
                    </div>
                  </div>
                )}

                <StaffStampSelectorBanner
                  hasStampField={hasAnyStampField}
                  profile={profile}
                  users={users}
                  stamps={staffStamps}
                  selectedOwnerUid={effectiveStampOwnerUid}
                  onChangeOwnerUid={handleChangeStampOwner}
                  defaultAssigneeUid={workingTask.assignedStaffId}
                  defaultAssigneeName={workingTask.assignedStaffName}
                  isLoading={isLoadingStamps}
                  isLoadingPdf={isLoadingStaffPdfs}
                  staffPdfUids={selectedStaffPdfUnion}
                  hasCustomPdfForSelected={selectedCustomPdfCount > 0}
                  pdfStatusLabel={batchPdfStatusLabel}
                />

                {sigStatus.hasAnySignatureField && (
                  <PdfSignatureOptionBanner
                    hasSignatureField={sigStatus.hasAnySignatureField}
                    activeSignature={sigStatus.activeSignature}
                    useSignature={useSignature}
                    onToggleUseSignature={setUseSignature}
                  />
                )}
              </div>
            )}

            {/* STEP 2: Missing Info Input */}
            {step === 2 && (
              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
                {groupedMissingFields.map((group) => (
                  <div
                    key={group.section}
                    className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-800/30 p-5 space-y-4"
                  >
                    <h4 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 border-b border-neutral-200/70 dark:border-neutral-700/60 pb-2.5">
                      {group.title}
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {group.items.map((item) => {
                        const isWide =
                          item.def.inputType === 'immigrationMatters' ||
                          item.def.inputType === 'agencyDelegatedTasks' ||
                          item.def.inputType === 'generalDelegatedMatter' ||
                          item.def.key === 'customerAddress' ||
                          item.def.key === 'homeCountryAddress' ||
                          item.def.key === 'contractArticle1';

                        return (
                          <div
                            key={item.def.key}
                            className={cn('space-y-1.5', isWide && 'md:col-span-2')}
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                                {item.def.label}
                              </label>
                              <div className="flex items-center gap-1 flex-wrap">
                                {item.neededBy.map((docInfo) => (
                                  <span
                                    key={docInfo.templateKey}
                                    className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-300"
                                  >
                                    {docInfo.displayName}
                                  </span>
                                ))}
                              </div>
                            </div>
                            {renderLogicalFieldInput(
                              item.def,
                              enteredValues[item.def.key] ?? '',
                              (next) =>
                                setEnteredValues((prev) => ({
                                  ...prev,
                                  [item.def.key]: next,
                                })),
                              {
                                agencyOtherTaskDetail: enteredValues.agencyOtherTaskDetail || '',
                                setAgencyOtherTaskDetail: (next) =>
                                  setEnteredValues((prev) => ({
                                    ...prev,
                                    agencyOtherTaskDetail: next,
                                  })),
                                generalQty: enteredValues.generalDelegatedMatterQuantity ?? '1',
                                setGeneralQty: (next) =>
                                  setEnteredValues((prev) => ({
                                    ...prev,
                                    generalDelegatedMatterQuantity: next,
                                  })),
                                generalUsage: enteredValues.generalDelegatedMatterUsage ?? '',
                                setGeneralUsage: (next) =>
                                  setEnteredValues((prev) => ({
                                    ...prev,
                                    generalDelegatedMatterUsage: next,
                                  })),
                              }
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* STEP 3: Final Confirmation (3-column on desktop, vertical stack on mobile) */}
            {step === 3 && (
              <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
                {/* 1. LEFT: Document List */}
                <aside className="lg:w-60 shrink-0 border-b lg:border-b-0 lg:border-r border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 lg:overflow-y-auto">
                  <div className="flex items-center justify-between px-2 mb-2">
                    <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      서류 목록 ({generatedDocs.length})
                    </p>
                    <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                      확인 {confirmedKeys.filter((k) => generatedDocs.some((d) => d.templateKey === k && !d.error)).length}/{validDocsCount}
                    </span>
                  </div>
                  <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-x-visible pb-1 lg:pb-0">
                    {generatedDocs.map((docItem) => {
                      const isActive = activeDoc?.templateKey === docItem.templateKey;
                      const isConfirmed = confirmedKeys.includes(docItem.templateKey);
                      const isSavedDrive = savedDriveKeys.includes(docItem.templateKey);
                      const isFailedDrive = driveFailures.some(
                        (f) => f.templateKey === docItem.templateKey
                      );
                      const statusLabel = docItem.error
                        ? '생성 실패'
                        : isConfirmed
                          ? '확인함'
                          : isActive
                            ? '보는 중'
                            : '확인 전';

                      return (
                        <button
                          key={docItem.templateKey}
                          type="button"
                          onClick={() => setActiveDocKey(docItem.templateKey)}
                          className={cn(
                            'flex items-start gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors shrink-0 lg:shrink lg:w-full cursor-pointer border min-w-[168px] lg:min-w-0',
                            isActive
                              ? 'bg-blue-50/80 dark:bg-blue-900/25 border-blue-300 dark:border-blue-700'
                              : 'bg-white dark:bg-neutral-900 border-neutral-200/70 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/70'
                          )}
                        >
                          {docItem.error ? (
                            <AlertCircle size={16} className="text-red-500 shrink-0 mt-0.5" />
                          ) : isConfirmed ? (
                            <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <FileText
                              size={16}
                              className={cn(
                                'shrink-0 mt-0.5',
                                isActive ? 'text-blue-600 dark:text-blue-400' : 'text-neutral-400'
                              )}
                            />
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <p
                              className={cn(
                                'text-xs font-bold truncate',
                                isActive
                                  ? 'text-blue-700 dark:text-blue-300'
                                  : 'text-neutral-800 dark:text-neutral-200'
                              )}
                            >
                              {docItem.displayName}
                            </p>
                            <div className="flex items-center gap-1 flex-wrap">
                              <span
                                className={cn(
                                  'text-[10px] font-semibold px-1.5 py-0.5 rounded-md',
                                  docItem.error
                                    ? 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400'
                                    : isConfirmed
                                      ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                                      : isActive
                                        ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300'
                                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'
                                )}
                              >
                                {statusLabel}
                              </span>
                              {isSavedDrive && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400">
                                  저장됨
                                </span>
                              )}
                              {isFailedDrive && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400">
                                  저장 실패
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {/* 2. CENTER: Toolbar + PDF Preview */}
                <section className="lg:flex-1 min-w-0 min-h-[420px] lg:min-h-0 flex flex-col bg-neutral-100 dark:bg-neutral-950 border-b lg:border-b-0 lg:border-r border-neutral-200 dark:border-neutral-800">
                  {renderPreviewToolbar(false)}

                  <div
                    ref={previewContainerRef}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    className="flex-1 overflow-auto p-3 sm:p-5 flex flex-col touch-pan-x touch-pan-y"
                  >
                    <div className="w-full max-w-[680px] mx-auto mb-3 shrink-0">
                      <StaffStampSelectorBanner
                        hasStampField={hasAnyStampField}
                        profile={profile}
                        users={users}
                        stamps={staffStamps}
                        selectedOwnerUid={effectiveStampOwnerUid}
                        onChangeOwnerUid={handleChangeStampOwner}
                        defaultAssigneeUid={workingTask.assignedStaffId}
                        defaultAssigneeName={workingTask.assignedStaffName}
                        isLoading={isLoadingStamps}
                        isLoadingPdf={isLoadingStaffPdfs}
                        staffPdfUids={selectedStaffPdfUnion}
                        hasCustomPdfForSelected={
                          activeDoc
                            ? !!activeDoc.isStaffCustomPdf
                            : selectedCustomPdfCount > 0
                        }
                        pdfStatusLabel={
                          activeDoc
                            ? activeDoc.isStaffCustomPdf
                              ? '이 서류: 개별 서식'
                              : '이 서류: 공통 서식'
                            : batchPdfStatusLabel
                        }
                      />
                    </div>

                    {sigStatus.hasAnySignatureField && (
                      <div className="w-full max-w-[680px] mx-auto mb-3 shrink-0">
                        <PdfSignatureOptionBanner
                          hasSignatureField={sigStatus.hasAnySignatureField}
                          activeSignature={sigStatus.activeSignature}
                          useSignature={useSignature}
                          onToggleUseSignature={handleToggleSignatureInPreview}
                        />
                      </div>
                    )}

                    {renderPdfPageWithHighlights(false)}

                    {activeDoc && !activeDoc.error && (
                      <p className="mt-3 mx-auto text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 shrink-0">
                        <span className="inline-block w-3 h-2.5 rounded-[2px] bg-yellow-300/60 border border-yellow-400/70" />
                        연노랑 표시는 자동 입력된 항목으로, 화면 미리보기에서만 보이며 인쇄·저장 PDF에는 포함되지 않습니다.
                      </p>
                    )}
                  </div>
                </section>

                {/* 3. RIGHT: Filled Content Editor */}
                <aside className="lg:w-80 xl:w-[340px] shrink-0 bg-white dark:bg-neutral-900 flex flex-col lg:min-h-0">
                  <div className="shrink-0 px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                        채워진 내용
                      </h4>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                        수정 값은 이 서류에만 즉시 반영됩니다.
                      </p>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                    {!activeDoc || activeDoc.error ? (
                      <p className="text-xs text-neutral-400 py-8 text-center">
                        편집할 항목이 없습니다.
                      </p>
                    ) : !activeDoc.editableFields || activeDoc.editableFields.length === 0 ? (
                      <p className="text-xs text-neutral-400 py-8 text-center">
                        매핑된 입력 항목이 없습니다.
                      </p>
                    ) : (
                      activeDoc.editableFields.map((def) => {
                        const docOv = docOverridesByKey[activeDoc.templateKey] || {};
                        const liveVal =
                          docOv[def.key] !== undefined
                            ? docOv[def.key]
                            : activeDoc.currentValues?.[def.key] ?? '';
                        const isEditedHere = (editedFieldKeysByDoc[activeDoc.templateKey] || []).includes(
                          def.key
                        );

                        return (
                          <div key={def.key} className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300 truncate">
                                {def.label}
                              </label>
                              {isEditedHere ? (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 shrink-0">
                                  수정됨
                                </span>
                              ) : liveVal !== '' &&
                                (!Array.isArray(liveVal) || liveVal.length > 0) ? (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-yellow-100/80 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300 shrink-0">
                                  자동 입력
                                </span>
                              ) : null}
                            </div>
                            {renderLogicalFieldInput(
                              def,
                              liveVal,
                              (next) =>
                                handleRightPanelFieldChange(activeDoc.templateKey, def.key, next),
                              {
                                compact: true,
                                agencyOtherTaskDetail:
                                  docOv.agencyOtherTaskDetail !== undefined
                                    ? docOv.agencyOtherTaskDetail
                                    : activeDoc.currentValues?.agencyOtherTaskDetail || '',
                                setAgencyOtherTaskDetail: (next) =>
                                  handleRightPanelFieldChange(
                                    activeDoc.templateKey,
                                    'agencyOtherTaskDetail',
                                    next
                                  ),
                                generalQty:
                                  docOv.generalDelegatedMatterQuantity !== undefined
                                    ? docOv.generalDelegatedMatterQuantity
                                    : activeDoc.currentValues?.generalDelegatedMatterQuantity || '1',
                                setGeneralQty: (next) =>
                                  handleRightPanelFieldChange(
                                    activeDoc.templateKey,
                                    'generalDelegatedMatterQuantity',
                                    next
                                  ),
                                generalUsage:
                                  docOv.generalDelegatedMatterUsage !== undefined
                                    ? docOv.generalDelegatedMatterUsage
                                    : activeDoc.currentValues?.generalDelegatedMatterUsage || '',
                                setGeneralUsage: (next) =>
                                  handleRightPanelFieldChange(
                                    activeDoc.templateKey,
                                    'generalDelegatedMatterUsage',
                                    next
                                  ),
                              }
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {activeDoc && !activeDoc.error && (
                    <div className="shrink-0 p-3 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900">
                      <button
                        type="button"
                        disabled={
                          isSavingDocToEntity || !unsavedDocKeys.includes(activeDoc.templateKey)
                        }
                        onClick={() => handleSaveDocEditsToEntity(activeDoc)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-white text-white dark:text-neutral-900 text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {isSavingDocToEntity ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Save size={14} />
                        )}
                        고객·업무 정보에도 저장
                      </button>
                    </div>
                  )}
                </aside>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-neutral-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex items-center justify-between gap-2.5 flex-wrap">
            {step === 1 && (
              <>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={isSavingAndGenerating}
                  className="px-4 py-2.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  닫기
                </button>
                <button
                  type="button"
                  onClick={handleStartFromStep1}
                  disabled={
                    selectedKeys.length === 0 || isLoadingMappings || isSavingAndGenerating
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 dark:disabled:bg-blue-900/40 text-white text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {isSavingAndGenerating && <Loader2 size={16} className="animate-spin" />}
                  선택한 {selectedKeys.length}개 작성
                </button>
              </>
            )}

            {step === 2 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setActionNotice(null);
                    setStep(1);
                  }}
                  disabled={isSavingAndGenerating}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ChevronLeft size={16} />
                  이전
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSkipAndGenerate}
                    disabled={isSavingAndGenerating}
                    className="px-4 py-2.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    비워 두고 작성
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAndGenerate}
                    disabled={isSavingAndGenerating}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-sm font-bold transition-colors cursor-pointer"
                  >
                    {isSavingAndGenerating && <Loader2 size={16} className="animate-spin" />}
                    저장 후 작성
                  </button>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setActionNotice(null);
                      setStep(1);
                    }}
                    disabled={isSavingAndGenerating || isSavingToDrive}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <ChevronLeft size={15} />
                    서류 다시 고르기
                  </button>
                  {cameFromMissingStep && aggregatedMissingFields.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setActionNotice(null);
                        setStep(2);
                      }}
                      disabled={isSavingAndGenerating || isSavingToDrive}
                      className="px-3.5 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      빠진 정보 입력
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={!activeDoc || !!activeDoc.error || isActiveDocConfirmed}
                    onClick={handleConfirmCurrentDoc}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed',
                      isActiveDocConfirmed
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40'
                    )}
                  >
                    <Check size={15} />
                    {isActiveDocConfirmed ? '확인 완료됨' : '이 서류 확인 완료'}
                  </button>

                  <button
                    type="button"
                    disabled={!allDocsConfirmed || isPrinting}
                    onClick={handlePrintAll}
                    title={
                      allDocsConfirmed
                        ? '선택한 모든 서류 인쇄'
                        : '모든 서류를 확인한 뒤 인쇄할 수 있습니다.'
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isPrinting ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Printer size={15} />
                    )}
                    인쇄
                  </button>

                  <button
                    type="button"
                    disabled={!allDocsConfirmed || isSavingToDrive}
                    onClick={() => handleSaveToDrive(false)}
                    title={
                      allDocsConfirmed
                        ? '고객 드라이브 폴더에 저장하고 업무 첨부에 연결'
                        : '모든 서류를 확인한 뒤 저장할 수 있습니다.'
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 dark:disabled:bg-blue-900/40 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isSavingToDrive ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : savedDriveKeys.length === validDocsCount && validDocsCount > 0 ? (
                      <FolderCheck size={15} />
                    ) : (
                      <FolderUp size={15} />
                    )}
                    {savedDriveKeys.length === validDocsCount && validDocsCount > 0
                      ? '저장 완료'
                      : '고객 폴더에 저장'}
                  </button>

                  <button
                    type="button"
                    onClick={handleCloseModal}
                    disabled={isSavingAndGenerating || isSavingToDrive}
                    className="px-4 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    닫기
                  </button>
                </div>
              </>
            )}
          </div>
        </motion.div>

        {/* Fullscreen Document Viewer (Requirement 3) */}
        {isFullscreen && step === 3 && activeDoc && (
          <div className="fixed inset-0 z-[150] bg-white dark:bg-neutral-900 flex flex-col">
            {/* Top bar: Document name + "2 / 3", ONLY close X on right */}
            <div className="shrink-0 h-14 px-5 sm:px-6 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 bg-white dark:bg-neutral-900">
              <div className="flex items-center gap-3 min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white truncate">
                  {activeDoc.displayName}
                </h3>
                <span className="text-xs font-semibold tabular-nums px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 shrink-0">
                  {activeDocIndex + 1} / {generatedDocs.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                title="닫기 (ESC)"
                aria-label="닫기"
                className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 transition-colors cursor-pointer shrink-0"
              >
                <X size={20} />
              </button>
            </div>

            {/* Center: Light gray bg, EXACT same toolbar at top (with Minimize2 & Print), large PDF flanked by round prev/next doc arrows */}
            <div className="flex-1 min-h-0 flex flex-col bg-neutral-100 dark:bg-neutral-950 relative">
              {renderPreviewToolbar(true)}

              <div className="flex-1 min-h-0 relative flex items-center">
                {/* Left round previous document arrow */}
                {generatedDocs.length > 1 && (
                  <button
                    type="button"
                    disabled={activeDocIndex <= 0}
                    onClick={() => goToDocOffset(-1)}
                    title="이전 서류"
                    aria-label="이전 서류"
                    className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/95 dark:bg-neutral-800/95 hover:bg-white dark:hover:bg-neutral-700 border border-neutral-200 dark:border-neutral-700 shadow-md flex items-center justify-center text-neutral-700 dark:text-neutral-200 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronLeft size={20} />
                  </button>
                )}

                <div
                  ref={fullscreenContainerRef}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  className="w-full h-full overflow-auto p-4 sm:p-8 flex touch-pan-x touch-pan-y"
                >
                  {renderPdfPageWithHighlights(true)}
                </div>

                {/* Right round next document arrow */}
                {generatedDocs.length > 1 && (
                  <button
                    type="button"
                    disabled={activeDocIndex >= generatedDocs.length - 1}
                    onClick={() => goToDocOffset(1)}
                    title="다음 서류"
                    aria-label="다음 서류"
                    className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/95 dark:bg-neutral-800/95 hover:bg-white dark:hover:bg-neutral-700 border border-neutral-200 dark:border-neutral-700 shadow-md flex items-center justify-center text-neutral-700 dark:text-neutral-200 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronRight size={20} />
                  </button>
                )}
              </div>
            </div>

            {/* Bottom bar: Gray "닫기" and blue "이 서류 확인 완료" */}
            <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="px-5 py-2.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-sm font-semibold transition-colors cursor-pointer"
              >
                닫기
              </button>
              <button
                type="button"
                disabled={!!activeDoc.error || isActiveDocConfirmed}
                onClick={handleConfirmCurrentDoc}
                className={cn(
                  'inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed',
                  isActiveDocConfirmed
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40'
                )}
              >
                <Check size={16} />
                {isActiveDocConfirmed ? '확인 완료됨' : '이 서류 확인 완료'}
              </button>
            </div>
          </div>
        )}
      </div>
    </AnimatePresence>
  );
}
